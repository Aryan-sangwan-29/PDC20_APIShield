import crypto from "crypto";
import { getApiById, insertTelemetry, isIpBlocked } from "../db/store.js";
import { checkRateLimit } from "../middleware/rateLimit.js";
import { inspectThreat } from "../middleware/waf.js";

export async function proxyGateway(req, res) {
  const started = Date.now();
  const apiId = Number(req.params.apiId);
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "0.0.0.0";
  const providedKey = String(req.headers["x-shield-key"] || "");
  const keyHash = crypto.createHash("sha256").update(providedKey).digest("hex");

  const api = await getApiById(apiId);
  if (!api) return res.status(404).json({ error: "Registered API not found." });

  const logEvent = (status, blocked, threatLevel, reason, sampleJson = null, bytes = 0) =>
    insertTelemetry({
      api_id: api.id,
      ip,
      method: req.method,
      path: req.originalUrl,
      status,
      blocked,
      threat_level: threatLevel,
      reason,
      latency_ms: Date.now() - started,
      payload_bytes: bytes,
      sample_json: sampleJson,
    });

  if (api.shield_key_hash !== keyHash) {
    await logEvent(401, true, "medium", "invalid_shield_key");
    return res.status(401).json({ error: "Invalid x-shield-key header." });
  }
  if (await isIpBlocked(api.id, ip)) {
    await logEvent(403, true, "high", "quarantined_ip");
    return res.status(403).json({ error: "Source IP quarantined by APIShield." });
  }
  if (api.waf_enabled) {
    const threat = inspectThreat(req);
    if (threat) {
      await logEvent(403, true, threat.threatLevel, threat.reason);
      return res.status(403).json({ error: "Blocked by APIShield WAF", reason: threat.reason });
    }
  }
  const rl = await checkRateLimit(`api:${api.id}:${ip}`, api.rpm_limit);
  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.allowed) {
    await logEvent(429, true, "medium", "rate_limit_exceeded");
    return res.status(429).json({ error: "Rate limit exceeded." });
  }

  const restPath = String(req.params[0] || "").replace(/^\/+/, "");
  const queryPart = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
  const targetUrl = `${api.upstream_url}${restPath ? "/" + restPath : ""}${queryPart}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: { "Content-Type": "application/json" },
      body: ["GET", "HEAD"].includes(req.method) ? undefined : JSON.stringify(req.body || {}),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const bodyText = await upstream.text();
    await logEvent(upstream.status, false, "none", null, bodyText.slice(0, 2500), Buffer.byteLength(bodyText, "utf8"));
    return res.status(upstream.status).type(upstream.headers.get("content-type") || "application/json").send(bodyText);
  } catch (err) {
    await logEvent(502, false, "low", `upstream_error:${err.message}`);
    return res.status(502).json({ error: "Upstream endpoint unreachable." });
  }
}
