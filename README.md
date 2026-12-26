# APIShield (`PDC20_APIShield`)

## Problem Statement
Real-world engineering teams rarely run a single isolated API. A college fest portal, a fintech checkout service, or an event-management platform like **Prera** usually depends on multiple external and internal endpoints at the same time. When traffic suddenly spikes—say during ticket drops, live scoreboards, or market swings—teams often find out too late: logs are scattered across raw terminals, brute-force or injection probes go unquarantined, a single misconfigured client can starve everyone else, and sharing credentials across teammates creates security blind spots. Traditional gateways solve parts of this behind heavy enterprise setups, leaving small teams stuck staring at plain text tables instead of actionable, per-API telemetry.

## Live Deployment
- **Vercel Hosted App:** https://pdc-20-api-shield.vercel.app/
## Solution
**APIShield** wraps any registered HTTP/HTTPS endpoint behind a multi-user control plane and proxy gateway (`/gateway/:apiId/*`). Each API gets its own isolated workspace, hashed `x-shield-key` verification, WAF pattern checks (SQL injection, XSS, path traversal), per-API RPM rate limiting, IP quarantine, role-based member sharing, and rolling **Chart.js** visualizations covering live traffic flow, response health, latency waves, payload sizes, and cumulative storage growth. For resilience during setup and local development, the data layer supports **Neon PostgreSQL** as primary storage with a local JSON fallback (`data/store.json`) when `DATABASE_URL` is not yet attached.

## Project Structure
```text
PDC20_APIShield/
├── api/
│   └── index.js                 # Vercel serverless entry wrapping Express & DB init
├── config/
│   └── env.js                   # Environment loader (PORT, JWT_SECRET, DATABASE_URL, REDIS_URL)
├── controllers/
│   ├── apiController.js         # CRUD, workspace stats, action plan, members, IP quarantine
│   ├── authController.js        # Signup, login, logout, session lookup, HttpOnly cookies
│   └── gatewayController.js     # Key auth, IP ban check, WAF, rate limit, upstream proxy & logging
├── db/
│   ├── pool.js                  # PostgreSQL / Neon SSL pool & schema bootstrapper
│   ├── schema.sql               # Relational tables (users, managed_apis, api_members, blocked_ips, api_telemetry)
│   └── store.js                 # Unified storage adapter (Neon PostgreSQL + local file fallback)
├── middleware/
│   ├── auth.js                  # JWT signing & route protection
│   ├── rateLimit.js             # Redis-backed sliding minute counter with in-memory fallback
│   └── waf.js                   # Request/payload threat inspection rules
├── public/
│   ├── app.css                  # Dark/Light theme tokens, glass surfaces, responsive layout, chart cards
│   ├── app.js                   # Client state, auth/CRUD flows, 5s polling, 2s rolling Chart.js streams
│   └── index.html               # Control plane UI, modals, workspace tabs, Chart.js CDN
├── routes/
│   ├── apis.js                  # Authenticated API management endpoints
│   ├── auth.js                  # Auth routes (/api/auth/*)
│   └── gateway.js               # Proxy gateway routes (/gateway/*)
├── .env                         # Local environment variables (gitignored)
├── .gitignore                   # Ignores node_modules, .env, .vercel, logs
├── package.json                 # Project metadata & dependencies
├── server.js                    # Express app, static hosting, health check, standalone runner
└── vercel.json                  # Rewrite rules routing /api/* and /gateway/* to api/index.js
```

## How It Works
1. **Auth:** Sign up or log in to receive a JWT `HttpOnly` cookie and load your owned/shared APIs.
2. **Register API:** Add name, upstream URL, environment (`production`/`staging`/`sandbox`), and RPM limit; get a one-time `x-shield-key` (stored as SHA-256).
3. **Fleet Controls:** **Manage** opens the workspace; **Edit** updates URL/RPM/WAF; **Delete** removes the API and logs.
4. **Gateway Checks:** `/gateway/:apiId/*` enforces key auth (`401`), IP quarantine (`403`), WAF rules (`403`), and RPM limits (`429`) before proxying.
5. **Live Telemetry:** Probes record status, latency, IP, threat reason, bytes, and JSON snapshots with 5s polling + 2s rolling Chart.js graphs across workspace tabs.

## Tech Stack
- **Backend:** Node.js (ESM), Express
- **Data & Cache:** Neon (PostgreSQL) + local JSON fallback, optional Redis
- **Security:** `bcryptjs`, JWT, `cookie-parser`, SHA-256 keys, WAF rules
- **Frontend:** HTML5, CSS3 (Dark/Light), Vanilla JS, Chart.js (CDN)
- **Deploy:** GitHub, Vercel (serverless rewrites + Neon integration)

## Dependencies
- `bcryptjs` (`^2.4.3`) — Password hashing
- `cookie-parser` (`^1.4.7`) — Cookie parsing
- `dotenv` (`^16.4.7`) — Local env loading
- `express` (`^4.21.2`) — API & gateway routing
- `jsonwebtoken` (`^9.0.2`) — Auth tokens
- `pg` (`^8.13.1`) — PostgreSQL/Neon pool
- `redis` (`^4.7.0`) — Optional rate-limit store