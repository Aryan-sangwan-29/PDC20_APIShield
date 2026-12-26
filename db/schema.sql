CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'owner',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS managed_apis (
  id SERIAL PRIMARY KEY,
  owner_id INT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  upstream_url TEXT NOT NULL,
  environment TEXT DEFAULT 'production',
  rpm_limit INT DEFAULT 120,
  shield_key_hash TEXT UNIQUE NOT NULL,
  shield_key_prefix TEXT NOT NULL,
  waf_enabled BOOLEAN DEFAULT TRUE,
  status TEXT DEFAULT 'healthy',
  updated_at TIMESTAMP DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS api_members (
  id SERIAL PRIMARY KEY,
  api_id INT REFERENCES managed_apis(id) ON DELETE CASCADE,
  member_email TEXT NOT NULL,
  role TEXT DEFAULT 'viewer',
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(api_id, member_email)
);

CREATE TABLE IF NOT EXISTS blocked_ips (
  id SERIAL PRIMARY KEY,
  api_id INT REFERENCES managed_apis(id) ON DELETE CASCADE,
  ip TEXT NOT NULL,
  reason TEXT DEFAULT 'manual_block',
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(api_id, ip)
);

CREATE TABLE IF NOT EXISTS api_telemetry (
  id SERIAL PRIMARY KEY,
  api_id INT REFERENCES managed_apis(id) ON DELETE CASCADE,
  ip TEXT,
  method TEXT,
  path TEXT,
  status INT,
  blocked BOOLEAN DEFAULT FALSE,
  threat_level TEXT DEFAULT 'none',
  reason TEXT,
  latency_ms INT,
  payload_bytes INT DEFAULT 0,
  sample_json TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);
