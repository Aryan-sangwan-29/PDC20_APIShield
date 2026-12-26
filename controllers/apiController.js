import {
  addApiMember,
  blockApiIp,
  createManagedApi,
  deleteManagedApi,
  getApiDetailForUser,
  listApisForUser,
  updateManagedApi,
} from "../db/store.js";

function buildActionPlan({ total, blocked, errors, avgLatency, membersCount, wafEnabled }) {
  const actions = [];
  if (!wafEnabled) actions.push({ severity: "high", title: "Enable WAF Inspection", detail: "Turn on SQLi, XSS, and traversal checks." });
  if (blocked > 0) actions.push({ severity: "high", title: "Quarantine Repeat Offenders", detail: `${blocked} request(s) blocked.` });
  if (errors > Math.max(2, Math.floor(total * 0.2))) actions.push({ severity: "medium", title: "Investigate Upstream Errors", detail: `${errors} non-2xx responses recorded.` });
  if (avgLatency > 850) actions.push({ severity: "medium", title: "Reduce Gateway Latency", detail: `Average latency is ${avgLatency}ms.` });
  if (membersCount > 4) actions.push({ severity: "low", title: "Audit Member Access", detail: `${membersCount} members have access.` });
  if (!actions.length) actions.push({ severity: "ok", title: "Perimeter Nominal", detail: "No active attacks or anomalies detected." });
  return actions;
}

export async function listApis(req, res) {
  const apis = await listApisForUser(req.user);
  const global = apis.reduce(
    (acc, r) => ({
      apis: acc.apis + 1,
      requests: acc.requests + r.total_requests,
      blocked: acc.blocked + r.blocked_requests,
      errors: acc.errors + r.error_requests,
    }),
    { apis: 0, requests: 0, blocked: 0, errors: 0 }
  );
  return res.json({ apis, global });
}

export async function createApi(req, res) {
  const { name, upstream_url, environment = "production", rpm_limit = 120, waf_enabled = true } = req.body || {};
  if (!name || !upstream_url) return res.status(400).json({ error: "API name and upstream URL are required." });
  try {
    const parsed = new URL(String(upstream_url).trim());
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("protocol");
  } catch {
    return res.status(400).json({ error: "Enter a valid http:// or https:// endpoint URL." });
  }
  const created = await createManagedApi(req.user, {
    name: String(name).trim(),
    upstream_url: String(upstream_url).trim().replace(/\/+$/, ""),
    environment: ["production", "staging", "sandbox"].includes(environment) ? environment : "production",
    rpm_limit: Math.max(5, Math.min(100000, Number(rpm_limit) || 120)),
    waf_enabled: Boolean(waf_enabled),
  });
  return res.status(201).json(created);
}

export async function getApiDetail(req, res) {
  const detail = await getApiDetailForUser(Number(req.params.id), req.user);
  if (!detail) return res.status(404).json({ error: "API workspace not found." });
  const actions = buildActionPlan({
    total: detail.stats.total_requests,
    blocked: detail.stats.blocked_requests,
    errors: detail.stats.error_requests,
    avgLatency: detail.stats.avg_latency_ms,
    membersCount: detail.members.length,
    wafEnabled: detail.api.waf_enabled,
  });
  return res.json({ ...detail, actions });
}

export async function updateApi(req, res) {
  const detail = await getApiDetailForUser(Number(req.params.id), req.user);
  if (!detail) return res.status(404).json({ error: "API not found." });
  const patch = {
    name: String(req.body?.name ?? detail.api.name).trim(),
    upstream_url: String(req.body?.upstream_url ?? detail.api.upstream_url).trim().replace(/\/+$/, ""),
    environment: ["production", "staging", "sandbox"].includes(req.body?.environment) ? req.body.environment : detail.api.environment,
    rpm_limit: Math.max(5, Math.min(100000, Number(req.body?.rpm_limit ?? detail.api.rpm_limit) || 120)),
    waf_enabled: req.body?.waf_enabled !== undefined ? Boolean(req.body.waf_enabled) : detail.api.waf_enabled,
  };
  const out = await updateManagedApi(detail.api.id, req.user, patch);
  if (out.error) return res.status(out.status).json({ error: out.error });
  return res.json(out);
}

export async function deleteApi(req, res) {
  const out = await deleteManagedApi(Number(req.params.id), req.user);
  if (out.error) return res.status(out.status).json({ error: out.error });
  return res.json(out);
}

export async function addMember(req, res) {
  const email = String(req.body?.member_email || "").trim().toLowerCase();
  const role = ["editor", "viewer"].includes(req.body?.role) ? req.body.role : "viewer";
  if (!email) return res.status(400).json({ error: "Member email is required." });
  const out = await addApiMember(Number(req.params.id), req.user, email, role);
  if (out.error) return res.status(out.status).json({ error: out.error });
  return res.json(out);
}

export async function quarantineIp(req, res) {
  const ip = String(req.body?.ip || "").trim();
  const reason = String(req.body?.reason || "manual_quarantine").trim();
  if (!ip) return res.status(400).json({ error: "IP address is required." });
  const out = await blockApiIp(Number(req.params.id), req.user, ip, reason);
  if (out.error) return res.status(out.status).json({ error: out.error });
  return res.json(out);
}
