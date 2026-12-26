import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import { getPool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const storePath = path.join(__dirname, "..", "data", "store.json");

function readLocal() {
  if (!fs.existsSync(storePath)) {
    const initial = {
      seq: { users: 1, apis: 1, members: 1, ips: 1, telemetry: 1 },
      users: [],
      apis: [],
      members: [],
      blockedIps: [],
      telemetry: [],
    };
    fs.writeFileSync(storePath, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(storePath, "utf8"));
}

function writeLocal(data) {
  fs.writeFileSync(storePath, JSON.stringify(data, null, 2));
}

export function usingPostgres() {
  return Boolean(getPool());
}

export async function createUser({ full_name, email, password_hash }) {
  const pool = getPool();
  const normEmail = email.trim().toLowerCase();
  if (pool) {
    try {
      const { rows } = await pool.query(
        `INSERT INTO users (full_name, email, password_hash)
         VALUES ($1, $2, $3) RETURNING id, full_name, email, role, created_at`,
        [full_name.trim(), normEmail, password_hash]
      );
      return { user: rows[0] };
    } catch (err) {
      if (err.code === "23505") return { conflict: true };
      throw err;
    }
  }
  const db = readLocal();
  if (db.users.some((u) => u.email === normEmail)) return { conflict: true };
  const user = {
    id: db.seq.users++,
    full_name: full_name.trim(),
    email: normEmail,
    password_hash,
    role: "owner",
    created_at: new Date().toISOString(),
  };
  db.users.push(user);
  writeLocal(db);
  const { password_hash: _, ...safe } = user;
  return { user: safe };
}

export async function findUserByEmail(email) {
  const pool = getPool();
  const normEmail = String(email || "").trim().toLowerCase();
  if (pool) {
    const { rows } = await pool.query(
      "SELECT id, full_name, email, password_hash, role FROM users WHERE email = $1",
      [normEmail]
    );
    return rows[0] || null;
  }
  const db = readLocal();
  return db.users.find((u) => u.email === normEmail) || null;
}

export async function findUserById(id) {
  const pool = getPool();
  if (pool) {
    const { rows } = await pool.query(
      "SELECT id, full_name, email, role FROM users WHERE id = $1",
      [id]
    );
    return rows[0] || null;
  }
  const db = readLocal();
  const u = db.users.find((x) => x.id === Number(id));
  if (!u) return null;
  return { id: u.id, full_name: u.full_name, email: u.email, role: u.role };
}

export async function listApisForUser(user) {
  const pool = getPool();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT a.id, a.name, a.upstream_url, a.environment, a.rpm_limit, a.shield_key_prefix,
              a.waf_enabled, a.status, a.created_at, a.updated_at,
              CASE WHEN a.owner_id = $1 THEN 'owner' ELSE m.role END AS access_role,
              COUNT(t.id)::int AS total_requests,
              COUNT(t.id) FILTER (WHERE t.blocked = TRUE)::int AS blocked_requests,
              COUNT(t.id) FILTER (WHERE t.status >= 400)::int AS error_requests,
              COALESCE(AVG(t.latency_ms), 0)::int AS avg_latency_ms
       FROM managed_apis a
       LEFT JOIN api_members m ON m.api_id = a.id AND LOWER(m.member_email) = LOWER($2)
       LEFT JOIN api_telemetry t ON t.api_id = a.id
       WHERE a.owner_id = $1 OR m.member_email IS NOT NULL
       GROUP BY a.id, m.role
       ORDER BY a.updated_at DESC, a.id DESC`,
      [user.id, user.email]
    );
    return rows;
  }
  const db = readLocal();
  const emailLower = user.email.toLowerCase();
  return db.apis
    .filter(
      (a) =>
        a.owner_id === user.id ||
        db.members.some((m) => m.api_id === a.id && m.member_email.toLowerCase() === emailLower)
    )
    .map((a) => {
      const logs = db.telemetry.filter((t) => t.api_id === a.id);
      const total_requests = logs.length;
      const blocked_requests = logs.filter((t) => t.blocked).length;
      const error_requests = logs.filter((t) => t.status >= 400).length;
      const avg_latency_ms = total_requests
        ? Math.round(logs.reduce((s, t) => s + (t.latency_ms || 0), 0) / total_requests)
        : 0;
      const mem = db.members.find((m) => m.api_id === a.id && m.member_email.toLowerCase() === emailLower);
      return {
        ...a,
        access_role: a.owner_id === user.id ? "owner" : mem?.role || "viewer",
        total_requests,
        blocked_requests,
        error_requests,
        avg_latency_ms,
      };
    })
    .sort((a, b) => b.id - a.id);
}

export async function createManagedApi(user, payload) {
  const pool = getPool();
  const rawKey = `shd_live_${crypto.randomBytes(18).toString("hex")}`;
  const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");

  if (pool) {
    const { rows } = await pool.query(
      `INSERT INTO managed_apis
         (owner_id, name, upstream_url, environment, rpm_limit, shield_key_hash, shield_key_prefix, waf_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, name, upstream_url, environment, rpm_limit, shield_key_prefix, waf_enabled, status, created_at`,
      [
        user.id,
        payload.name,
        payload.upstream_url,
        payload.environment,
        payload.rpm_limit,
        keyHash,
        rawKey.slice(0, 16),
        payload.waf_enabled,
      ]
    );
    await pool.query(
      `INSERT INTO api_members (api_id, member_email, role) VALUES ($1, $2, 'owner') ON CONFLICT DO NOTHING`,
      [rows[0].id, user.email]
    );
    return { api: rows[0], shield_key: rawKey };
  }

  const db = readLocal();
  const api = {
    id: db.seq.apis++,
    owner_id: user.id,
    name: payload.name,
    upstream_url: payload.upstream_url,
    environment: payload.environment,
    rpm_limit: payload.rpm_limit,
    shield_key_hash: keyHash,
    shield_key_prefix: rawKey.slice(0, 16),
    waf_enabled: payload.waf_enabled,
    status: "healthy",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  db.apis.push(api);
  db.members.push({
    id: db.seq.members++,
    api_id: api.id,
    member_email: user.email.toLowerCase(),
    role: "owner",
    created_at: new Date().toISOString(),
  });
  writeLocal(db);
  return { api, shield_key: rawKey };
}

export async function getApiById(apiId) {
  const pool = getPool();
  if (pool) {
    const { rows } = await pool.query("SELECT * FROM managed_apis WHERE id = $1", [apiId]);
    return rows[0] || null;
  }
  const db = readLocal();
  return db.apis.find((a) => a.id === Number(apiId)) || null;
}

export async function getApiDetailForUser(apiId, user) {
  const pool = getPool();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT a.*,
              CASE WHEN a.owner_id = $2 THEN 'owner' ELSE m.role END AS access_role
       FROM managed_apis a
       LEFT JOIN api_members m ON m.api_id = a.id AND LOWER(m.member_email) = LOWER($3)
       WHERE a.id = $1 AND (a.owner_id = $2 OR m.member_email IS NOT NULL)`,
      [apiId, user.id, user.email]
    );
    const api = rows[0];
    if (!api) return null;
    const [statsRes, logsRes, membersRes, ipsRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total_requests,
                COUNT(*) FILTER (WHERE blocked = TRUE)::int AS blocked_requests,
                COUNT(*) FILTER (WHERE status >= 400)::int AS error_requests,
                COALESCE(AVG(latency_ms), 0)::int AS avg_latency_ms,
                COALESCE(SUM(payload_bytes), 0)::bigint AS total_bytes
         FROM api_telemetry WHERE api_id = $1`,
        [api.id]
      ),
      pool.query(
        `SELECT id, ip, method, path, status, blocked, threat_level, reason, latency_ms, payload_bytes, sample_json, created_at
         FROM api_telemetry WHERE api_id = $1 ORDER BY id DESC LIMIT 60`,
        [api.id]
      ),
      pool.query(`SELECT id, member_email, role, created_at FROM api_members WHERE api_id = $1 ORDER BY id ASC`, [api.id]),
      pool.query(`SELECT id, ip, reason, created_at FROM blocked_ips WHERE api_id = $1 ORDER BY id DESC`, [api.id]),
    ]);
    return { api, stats: statsRes.rows[0], logs: logsRes.rows, members: membersRes.rows, blockedIps: ipsRes.rows };
  }

  const db = readLocal();
  const api = db.apis.find((a) => a.id === Number(apiId));
  if (!api) return null;
  const emailLower = user.email.toLowerCase();
  const mem = db.members.find((m) => m.api_id === api.id && m.member_email.toLowerCase() === emailLower);
  if (api.owner_id !== user.id && !mem) return null;

  const logs = db.telemetry.filter((t) => t.api_id === api.id).slice(-60).reverse();
  const total_requests = logs.length;
  const blocked_requests = logs.filter((t) => t.blocked).length;
  const error_requests = logs.filter((t) => t.status >= 400).length;
  const avg_latency_ms = total_requests
    ? Math.round(logs.reduce((s, t) => s + (t.latency_ms || 0), 0) / total_requests)
    : 0;
  const total_bytes = logs.reduce((s, t) => s + (t.payload_bytes || 0), 0);

  return {
    api: { ...api, access_role: api.owner_id === user.id ? "owner" : mem.role },
    stats: { total_requests, blocked_requests, error_requests, avg_latency_ms, total_bytes },
    logs,
    members: db.members.filter((m) => m.api_id === api.id),
    blockedIps: db.blockedIps.filter((b) => b.api_id === api.id),
  };
}

export async function updateManagedApi(apiId, user, patch) {
  const pool = getPool();
  if (pool) {
    const detail = await getApiDetailForUser(apiId, user);
    if (!detail) return { error: "API not found.", status: 404 };
    if (detail.api.access_role === "viewer") return { error: "Viewers cannot edit.", status: 403 };
    const { rows } = await pool.query(
      `UPDATE managed_apis
       SET name = $1, upstream_url = $2, environment = $3, rpm_limit = $4, waf_enabled = $5, updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [patch.name, patch.upstream_url, patch.environment, patch.rpm_limit, patch.waf_enabled, apiId]
    );
    return { api: rows[0] };
  }
  const db = readLocal();
  const api = db.apis.find((a) => a.id === Number(apiId));
  if (!api) return { error: "API not found.", status: 404 };
  if (api.owner_id !== user.id) return { error: "Only owner can edit.", status: 403 };
  Object.assign(api, patch, { updated_at: new Date().toISOString() });
  writeLocal(db);
  return { api };
}

export async function deleteManagedApi(apiId, user) {
  const pool = getPool();
  if (pool) {
    const detail = await getApiDetailForUser(apiId, user);
    if (!detail) return { error: "API not found.", status: 404 };
    if (detail.api.owner_id !== user.id) return { error: "Only owner can delete.", status: 403 };
    await pool.query("DELETE FROM managed_apis WHERE id = $1", [apiId]);
    return { deleted: true };
  }
  const db = readLocal();
  const idx = db.apis.findIndex((a) => a.id === Number(apiId));
  if (idx === -1) return { error: "API not found.", status: 404 };
  if (db.apis[idx].owner_id !== user.id) return { error: "Only owner can delete.", status: 403 };
  db.apis.splice(idx, 1);
  db.telemetry = db.telemetry.filter((t) => t.api_id !== Number(apiId));
  db.members = db.members.filter((m) => m.api_id !== Number(apiId));
  db.blockedIps = db.blockedIps.filter((b) => b.api_id !== Number(apiId));
  writeLocal(db);
  return { deleted: true };
}

export async function addApiMember(apiId, user, member_email, role) {
  const pool = getPool();
  const norm = member_email.trim().toLowerCase();
  if (pool) {
    const detail = await getApiDetailForUser(apiId, user);
    if (!detail || detail.api.owner_id !== user.id) return { error: "Owner permission required.", status: 403 };
    await pool.query(
      `INSERT INTO api_members (api_id, member_email, role) VALUES ($1, $2, $3)
       ON CONFLICT (api_id, member_email) DO UPDATE SET role = EXCLUDED.role`,
      [apiId, norm, role]
    );
    return { ok: true };
  }
  const db = readLocal();
  const api = db.apis.find((a) => a.id === Number(apiId));
  if (!api || api.owner_id !== user.id) return { error: "Owner permission required.", status: 403 };
  const existing = db.members.find((m) => m.api_id === Number(apiId) && m.member_email === norm);
  if (existing) existing.role = role;
  else db.members.push({ id: db.seq.members++, api_id: Number(apiId), member_email: norm, role, created_at: new Date().toISOString() });
  writeLocal(db);
  return { ok: true };
}

export async function isIpBlocked(apiId, ip) {
  const pool = getPool();
  if (pool) {
    const r = await pool.query("SELECT id FROM blocked_ips WHERE api_id = $1 AND ip = $2", [apiId, ip]);
    return r.rowCount > 0;
  }
  const db = readLocal();
  return db.blockedIps.some((b) => b.api_id === Number(apiId) && b.ip === ip);
}

export async function blockApiIp(apiId, user, ip, reason) {
  const pool = getPool();
  if (pool) {
    const detail = await getApiDetailForUser(apiId, user);
    if (!detail || detail.api.access_role === "viewer") return { error: "Insufficient permission.", status: 403 };
    await pool.query(
      `INSERT INTO blocked_ips (api_id, ip, reason) VALUES ($1, $2, $3)
       ON CONFLICT (api_id, ip) DO UPDATE SET reason = EXCLUDED.reason`,
      [apiId, ip, reason]
    );
    return { ok: true };
  }
  const db = readLocal();
  const api = db.apis.find((a) => a.id === Number(apiId));
  if (!api || api.owner_id !== user.id) return { error: "Owner permission required.", status: 403 };
  const existing = db.blockedIps.find((b) => b.api_id === Number(apiId) && b.ip === ip);
  if (existing) existing.reason = reason;
  else db.blockedIps.push({ id: db.seq.ips++, api_id: Number(apiId), ip, reason, created_at: new Date().toISOString() });
  writeLocal(db);
  return { ok: true };
}

export async function insertTelemetry(entry) {
  const pool = getPool();
  if (pool) {
    await pool.query(
      `INSERT INTO api_telemetry
         (api_id, ip, method, path, status, blocked, threat_level, reason, latency_ms, payload_bytes, sample_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        entry.api_id,
        entry.ip,
        entry.method,
        entry.path,
        entry.status,
        entry.blocked,
        entry.threat_level,
        entry.reason,
        entry.latency_ms,
        entry.payload_bytes,
        entry.sample_json,
      ]
    );
    return;
  }
  const db = readLocal();
  db.telemetry.push({ id: db.seq.telemetry++, ...entry, created_at: new Date().toISOString() });
  if (db.telemetry.length > 500) db.telemetry = db.telemetry.slice(-500);
  writeLocal(db);
}
