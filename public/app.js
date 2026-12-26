const state = {
  user: null,
  mode: "login",
  apis: [],
  activeApiId: null,
  detail: null,
  activeTab: "overview",
};

const $ = (id) => document.getElementById(id);

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("apishield_theme", theme);
  const btn = $("themeBtn");
  if (btn) btn.textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function checkSession() {
  try {
    const { user } = await api("/api/auth/me");
    state.user = user;
    showApp();
    await loadFleet();
  } catch {
    state.user = null;
    showAuth();
  }
}

function showAuth() {
  $("authView").classList.remove("hidden");
  $("appView").classList.add("hidden");
  $("logoutBtn").classList.add("hidden");
}

function showApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
  $("userBadge").textContent = `${state.user.full_name} (${state.user.email})`;
}

async function loadFleet() {
  const { apis, global } = await api("/api/apis");
  state.apis = apis;
  $("globalKpis").innerHTML = `
    <span>APIs: <strong>${global.apis}</strong></span>
    <span>Requests: <strong>${global.requests}</strong></span>
    <span>Blocked: <strong>${global.blocked}</strong></span>
    <span>Errors: <strong>${global.errors}</strong></span>
  `;
  renderCards();
}

function renderCards() {
  const grid = $("cardsGrid");
  if (!state.apis.length) {
    grid.innerHTML = `<div class="panel"><p class="subtitle-sm">No APIs registered yet. Add your first API URL above.</p></div>`;
    return;
  }

  grid.innerHTML = state.apis
    .map(
      (a) => `
      <article class="card anim-rise">
        <div class="card-top">
          <div>
            <h3>${esc(a.name)}</h3>
            <div class="url-line">${esc(a.upstream_url)}</div>
          </div>
          <span class="pill">${esc(a.environment)}</span>
        </div>
        <div class="card-stats">
          <div><span>Traffic</span><strong>${a.total_requests}</strong></div>
          <div><span>Blocked</span><strong>${a.blocked_requests}</strong></div>
          <div><span>Avg ms</span><strong>${a.avg_latency_ms}</strong></div>
        </div>
        <div class="card-actions">
          <button type="button" class="btn primary sm" data-manage="${a.id}">Manage</button>
          <button type="button" class="btn ghost sm" data-edit="${a.id}">Edit</button>
          <button type="button" class="btn danger sm" data-del="${a.id}">Delete</button>
        </div>
      </article>`
    )
    .join("");
}

async function openWorkspace(id) {
  state.activeApiId = id;
  const detail = await api(`/api/apis/${id}`);
  state.detail = detail;
  $("fleetView").classList.add("hidden");
  $("workspace").classList.remove("hidden");
  $("wsTitle").textContent = detail.api.name;
  $("wsMeta").textContent = `${detail.api.upstream_url} · Gateway: /gateway/${detail.api.id}/ · Key prefix: ${detail.api.shield_key_prefix}…`;
  renderWorkspaceTabs();
}

function renderWorkspaceTabs() {
  const d = state.detail;
  if (!d) return;

  $("tab-overview").innerHTML = `
    <div class="stat-grid">
      <div class="stat-box"><span>Total Requests</span><strong>${d.stats.total_requests}</strong></div>
      <div class="stat-box"><span>Blocked Threats</span><strong>${d.stats.blocked_requests}</strong></div>
      <div class="stat-box"><span>4xx/5xx Errors</span><strong>${d.stats.error_requests}</strong></div>
      <div class="stat-box"><span>Avg Latency</span><strong>${d.stats.avg_latency_ms} ms</strong></div>
    </div>
    <div class="panel">
      <h3>Recommended Actions &amp; Alerts</h3>
      <ul>
        ${d.actions.map((x) => `<li><strong>[${esc(x.severity.toUpperCase())}] ${esc(x.title)}:</strong> ${esc(x.detail)}</li>`).join("")}
      </ul>
    </div>
  `;

  $("tab-traffic").innerHTML = `
    <div class="panel">
      <h3>Live Telemetry Log</h3>
      <table>
        <thead><tr><th>Method</th><th>Path</th><th>Status</th><th>IP</th><th>Threat</th><th>Latency</th></tr></thead>
        <tbody>
          ${
            d.logs.length
              ? d.logs
                  .map(
                    (l) => `<tr>
                      <td>${esc(l.method)}</td>
                      <td>${esc(l.path)}</td>
                      <td>${l.status}</td>
                      <td>${esc(l.ip)}</td>
                      <td>${l.blocked ? esc(l.reason || l.threat_level) : "clean"}</td>
                      <td>${l.latency_ms} ms</td>
                    </tr>`
                  )
                  .join("")
              : `<tr><td colspan="6">No traffic recorded yet. Send a test probe or route through /gateway/${d.api.id}/.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;

  const samples = d.logs.filter((l) => l.sample_json).slice(0, 5);
  $("tab-storage").innerHTML = `
    <div class="panel">
      <h3>Stored Payload Volume: ${Number(d.stats.total_bytes || 0)} bytes</h3>
      <p class="subtitle-sm">Recent captured response snapshots from this API gateway.</p>
      ${
        samples.length
          ? samples.map((s) => `<pre style="margin-top:12px">${esc(s.sample_json)}</pre>`).join("")
          : `<p class="subtitle-sm" style="margin-top:12px">No response snapshots captured yet.</p>`
      }
    </div>
  `;

  $("tab-members").innerHTML = `
    <div class="grid-2">
      <div class="panel">
        <h3>Members (${d.members.length})</h3>
        <form id="memberForm" class="stack" style="margin-bottom:14px">
          <input type="email" id="memberEmail" placeholder="teammate@company.com" required />
          <select id="memberRole">
            <option value="viewer">viewer</option>
            <option value="editor">editor</option>
          </select>
          <button type="submit" class="btn primary sm">Grant Access</button>
        </form>
        <ul>${d.members.map((m) => `<li>${esc(m.member_email)} — <strong>${esc(m.role)}</strong></li>`).join("")}</ul>
      </div>
      <div class="panel">
        <h3>Quarantined IPs (${d.blockedIps.length})</h3>
        <form id="banForm" class="stack" style="margin-bottom:14px">
          <input type="text" id="banIp" placeholder="203.0.113.42" required />
          <input type="text" id="banReason" placeholder="Reason (e.g. brute_force)" />
          <button type="submit" class="btn danger sm">Quarantine IP</button>
        </form>
        <ul>${d.blockedIps.map((b) => `<li>${esc(b.ip)} — ${esc(b.reason)}</li>`).join("")}</ul>
      </div>
    </div>
  `;

  const memberForm = $("memberForm");
  if (memberForm) {
    memberForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      await api(`/api/apis/${d.api.id}/members`, {
        method: "POST",
        body: JSON.stringify({ member_email: $("memberEmail").value, role: $("memberRole").value }),
      });
      await openWorkspace(d.api.id);
    });
  }

  const banForm = $("banForm");
  if (banForm) {
    banForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      await api(`/api/apis/${d.api.id}/block-ip`, {
        method: "POST",
        body: JSON.stringify({ ip: $("banIp").value, reason: $("banReason").value || "manual_quarantine" }),
      });
      await openWorkspace(d.api.id);
    });
  }
}

document.querySelectorAll(".seg").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
    $("fullName").classList.toggle("hidden", state.mode !== "signup");
    $("authMsg").textContent = "";
  });
});

$("authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("authMsg").textContent = "";
  try {
    const endpoint = state.mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
    const payload = { email: $("email").value, password: $("password").value };
    if (state.mode === "signup") payload.full_name = $("fullName").value;
    const { user } = await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
    state.user = user;
    showApp();
    await loadFleet();
  } catch (err) {
    $("authMsg").textContent = err.message;
  }
});

$("logoutBtn").addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST" });
  state.user = null;
  $("workspace").classList.add("hidden");
  $("fleetView").classList.remove("hidden");
  showAuth();
});

$("createApiForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = await api("/api/apis", {
    method: "POST",
    body: JSON.stringify({
      name: $("apiName").value,
      upstream_url: $("apiUrl").value,
      environment: $("apiEnv").value,
      rpm_limit: Number($("apiRpm").value),
    }),
  });
  $("keyNotice").classList.remove("hidden");
  $("keyNotice").textContent = `Created "${data.api.name}". Copy x-shield-key once: ${data.shield_key}`;
  $("createApiForm").reset();
  await loadFleet();
});

$("cardsGrid").addEventListener("click", async (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.manage) return openWorkspace(Number(btn.dataset.manage));
  if (btn.dataset.del) {
    if (!confirm("Delete this API and all its telemetry?")) return;
    await api(`/api/apis/${Number(btn.dataset.del)}`, { method: "DELETE" });
    await loadFleet();
  }
  if (btn.dataset.edit) {
    const item = state.apis.find((x) => x.id === Number(btn.dataset.edit));
    if (!item) return;
    $("editId").value = item.id;
    $("editName").value = item.name;
    $("editUrl").value = item.upstream_url;
    $("editEnv").value = item.environment;
    $("editRpm").value = item.rpm_limit;
    $("editWaf").checked = Boolean(item.waf_enabled);
    $("editModal").classList.remove("hidden");
  }
});

$("closeEditBtn").addEventListener("click", () => $("editModal").classList.add("hidden"));

$("editApiForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = Number($("editId").value);
  await api(`/api/apis/${id}`, {
    method: "PATCH",
    body: JSON.stringify({
      name: $("editName").value,
      upstream_url: $("editUrl").value,
      environment: $("editEnv").value,
      rpm_limit: Number($("editRpm").value),
      waf_enabled: $("editWaf").checked,
    }),
  });
  $("editModal").classList.add("hidden");
  await loadFleet();
  if (state.activeApiId === id) await openWorkspace(id);
});

$("backBtn").addEventListener("click", async () => {
  $("workspace").classList.add("hidden");
  $("fleetView").classList.remove("hidden");
  state.activeApiId = null;
  await loadFleet();
});

$("probeBtn").addEventListener("click", async () => {
  if (!state.activeApiId) return;
  const key = prompt("Paste the x-shield-key for this API to log a live probe:");
  if (!key) return;
  await fetch(`/gateway/${state.activeApiId}/`, { headers: { "x-shield-key": key.trim() } });
  await openWorkspace(state.activeApiId);
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    state.activeTab = tab.dataset.tab;
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    $(`tab-${state.activeTab}`).classList.remove("hidden");
  });
});

$("themeBtn").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  setTheme(next);
});

setTheme(localStorage.getItem("apishield_theme") || "dark");
checkSession();

// Live auto-refresh polling every 5s when workspace is open
setInterval(async () => {
  if (!state.user || !state.activeApiId) return;
  const ws = $("workspace");
  if (!ws || ws.classList.contains("hidden")) return;
  try {
    state.detail = await api(`/api/apis/${state.activeApiId}`);
    renderWorkspaceTabs();
  } catch {}
}, 5000);

let trafficChart = null;
let statusChart = null;
let latencyChart = null;

function destroyCharts() {
  if (trafficChart) { trafficChart.destroy(); trafficChart = null; }
  if (statusChart) { statusChart.destroy(); statusChart = null; }
  if (latencyChart) { latencyChart.destroy(); latencyChart = null; }
}

function drawLiveCharts(d) {
  if (typeof Chart === "undefined") return;
  const isDark = document.documentElement.getAttribute("data-theme") !== "light";
  const textCol = isDark ? "#cbd5e1" : "#334155";
  const gridCol = isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.08)";

  const logs = [...(d.logs || [])].reverse();
  const labels = logs.length
    ? logs.map((l, i) => {
        const dt = l.created_at ? new Date(l.created_at) : null;
        return dt && !isNaN(dt) ? dt.toLocaleTimeString([], { hour12: false, minute: "2-digit", second: "2-digit" }) : `#${i + 1}`;
      })
    : ["Start"];
  const latencyData = logs.length ? logs.map((l) => Number(l.latency_ms || 0)) : [0];
  const okSeries = logs.length ? logs.map((l) => (l.blocked || l.status >= 400 ? 0 : 1)) : [0];
  const blockedSeries = logs.length ? logs.map((l) => (l.blocked || l.status >= 400 ? 1 : 0)) : [0];

  const tCanvas = $("trafficChartCanvas");
  if (tCanvas) {
    if (trafficChart) trafficChart.destroy();
    trafficChart = new Chart(tCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Clean Requests (2xx)",
            data: okSeries,
            borderColor: "#38bdf8",
            backgroundColor: "rgba(56, 189, 248, 0.22)",
            fill: true,
            tension: 0.38,
            pointRadius: 3,
          },
          {
            label: "Blocked / Errors",
            data: blockedSeries,
            borderColor: "#f43f5e",
            backgroundColor: "rgba(244, 63, 94, 0.22)",
            fill: true,
            tension: 0.38,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textCol } } },
        scales: {
          x: { ticks: { color: textCol, maxTicksLimit: 8 }, grid: { color: gridCol } },
          y: { beginAtZero: true, ticks: { color: textCol, stepSize: 1 }, grid: { color: gridCol } },
        },
      },
    });
  }

  const sCanvas = $("statusChartCanvas");
  if (sCanvas) {
    if (statusChart) statusChart.destroy();
    const okCount = Math.max(0, d.stats.total_requests - d.stats.error_requests - d.stats.blocked_requests);
    statusChart = new Chart(sCanvas, {
      type: "doughnut",
      data: {
        labels: ["Clean 2xx", "Blocked (WAF/RL)", "Errors (4xx/5xx)"],
        datasets: [
          {
            data: [okCount || (d.stats.total_requests === 0 ? 1 : 0), d.stats.blocked_requests, d.stats.error_requests],
            backgroundColor: ["#34d399", "#f43f5e", "#f59e0b"],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { color: textCol } } },
      },
    });
  }

  const lCanvas = $("latencyChartCanvas");
  if (lCanvas) {
    if (latencyChart) latencyChart.destroy();
    latencyChart = new Chart(lCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Latency (ms)",
            data: latencyData,
            borderColor: "#a855f7",
            backgroundColor: "rgba(168, 85, 247, 0.2)",
            fill: true,
            tension: 0.4,
            pointRadius: 4,
            pointBackgroundColor: "#c084fc",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textCol } } },
        scales: {
          x: { ticks: { color: textCol, maxTicksLimit: 8 }, grid: { color: gridCol } },
          y: { beginAtZero: true, ticks: { color: textCol }, grid: { color: gridCol } },
        },
      },
    });
  }
}

const origRenderTabs = renderWorkspaceTabs;
renderWorkspaceTabs = function () {
  origRenderTabs();
  const d = state.detail;
  if (!d) return;

  const overview = $("tab-overview");
  if (overview) {
    overview.insertAdjacentHTML(
      "afterbegin",
      `<div class="charts-grid">
        <div class="chart-card">
          <h3>Live Traffic &amp; Threat Flow</h3>
          <div class="chart-wrap"><canvas id="trafficChartCanvas"></canvas></div>
        </div>
        <div class="chart-card">
          <h3>Response Health</h3>
          <div class="chart-wrap"><canvas id="statusChartCanvas"></canvas></div>
        </div>
      </div>`
    );
  }

  const traffic = $("tab-traffic");
  if (traffic) {
    traffic.insertAdjacentHTML(
      "afterbegin",
      `<div class="chart-card" style="margin-bottom:18px">
        <h3>Live Latency Fluctuation (ms)</h3>
        <div class="chart-wrap"><canvas id="latencyChartCanvas"></canvas></div>
      </div>`
    );
  }

  setTimeout(() => drawLiveCharts(d), 30);
};

let payloadBarChart = null;
let storageGrowthChart = null;

function drawStorageCharts(d) {
  if (typeof Chart === "undefined") return;
  const isDark = document.documentElement.getAttribute("data-theme") !== "light";
  const textCol = isDark ? "#cbd5e1" : "#334155";
  const gridCol = isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.08)";

  const logs = [...(d.logs || [])].reverse();
  const labels = logs.length
    ? logs.map((l, i) => {
        const dt = l.created_at ? new Date(l.created_at) : null;
        return dt && !isNaN(dt)
          ? dt.toLocaleTimeString([], { hour12: false, minute: "2-digit", second: "2-digit" })
          : `#${i + 1}`;
      })
    : ["Start"];

  const bytesSeries = logs.length ? logs.map((l) => Number(l.payload_bytes || 0)) : [0];
  let running = 0;
  const cumulative = bytesSeries.map((b) => (running += b));

  const pCanvas = $("payloadBarCanvas");
  if (pCanvas) {
    if (payloadBarChart) payloadBarChart.destroy();
    payloadBarChart = new Chart(pCanvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Payload Size (bytes)",
            data: bytesSeries,
            backgroundColor: "rgba(56, 189, 248, 0.72)",
            borderColor: "#38bdf8",
            borderWidth: 1,
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textCol } } },
        scales: {
          x: { ticks: { color: textCol, maxTicksLimit: 8 }, grid: { color: gridCol } },
          y: { beginAtZero: true, ticks: { color: textCol }, grid: { color: gridCol } },
        },
      },
    });
  }

  const gCanvas = $("storageGrowthCanvas");
  if (gCanvas) {
    if (storageGrowthChart) storageGrowthChart.destroy();
    storageGrowthChart = new Chart(gCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Total Stored Data (bytes)",
            data: cumulative,
            borderColor: "#34d399",
            backgroundColor: "rgba(52, 211, 153, 0.2)",
            fill: true,
            tension: 0.35,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textCol } } },
        scales: {
          x: { ticks: { color: textCol, maxTicksLimit: 8 }, grid: { color: gridCol } },
          y: { beginAtZero: true, ticks: { color: textCol }, grid: { color: gridCol } },
        },
      },
    });
  }
}

const origRenderTabsForStorage = renderWorkspaceTabs;
renderWorkspaceTabs = function () {
  origRenderTabsForStorage();
  const d = state.detail;
  if (!d) return;

  const storage = $("tab-storage");
  if (storage) {
    storage.insertAdjacentHTML(
      "afterbegin",
      `<div class="charts-grid">
        <div class="chart-card">
          <h3>Payload Size per Request (bytes)</h3>
          <div class="chart-wrap"><canvas id="payloadBarCanvas"></canvas></div>
        </div>
        <div class="chart-card">
          <h3>Cumulative Storage Growth (bytes)</h3>
          <div class="chart-wrap"><canvas id="storageGrowthCanvas"></canvas></div>
        </div>
      </div>`
    );
  }

  setTimeout(() => drawStorageCharts(d), 40);
};

// ===== LIVE STREAMING TIME-SERIES GRAPHS (Rolling 30-point History) =====
const liveHistory = {}; // { [apiId]: { labels: [], ok: [], blocked: [], latency: [], bytes: [], cumBytes: [] } }
let liveLastTotalBytes = {};
let liveCharts = { traffic: null, status: null, latency: null, payload: null, storage: null };

function getOrInitHistory(apiId, d) {
  if (!liveHistory[apiId]) {
    const logs = [...(d.logs || [])].slice(-20);
    const labels = [];
    const ok = [];
    const blocked = [];
    const latency = [];
    const bytes = [];
    const cumBytes = [];
    let running = 0;

    if (logs.length) {
      logs.forEach((l) => {
        const dt = l.created_at ? new Date(l.created_at) : new Date();
        labels.push(dt.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }));
        const isBad = l.blocked || l.status >= 400;
        ok.push(isBad ? 0 : 1);
        blocked.push(isBad ? 1 : 0);
        latency.push(Number(l.latency_ms || 0));
        const b = Number(l.payload_bytes || 0);
        bytes.push(b);
        running += b;
        cumBytes.push(running);
      });
    } else {
      const now = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
      labels.push(now);
      ok.push(0);
      blocked.push(0);
      latency.push(0);
      bytes.push(0);
      cumBytes.push(0);
    }

    liveHistory[apiId] = { labels, ok, blocked, latency, bytes, cumBytes };
    liveLastTotalBytes[apiId] = Number(d.stats?.total_bytes || running);
  }
  return liveHistory[apiId];
}

function pushLiveTick(apiId, d) {
  const h = getOrInitHistory(apiId, d);
  const nowLabel = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const latestLog = (d.logs || [])[0];

  const isBad = latestLog ? (latestLog.blocked || latestLog.status >= 400) : false;
  const lat = latestLog ? Number(latestLog.latency_ms || 0) : 0;
  const b = latestLog ? Number(latestLog.payload_bytes || 0) : 0;
  const totalBytes = Number(d.stats?.total_bytes || (h.cumBytes[h.cumBytes.length - 1] || 0));

  h.labels.push(nowLabel);
  h.ok.push(latestLog ? (isBad ? 0 : 1) : 0);
  h.blocked.push(latestLog ? (isBad ? 1 : 0) : 0);
  h.latency.push(lat);
  h.bytes.push(b);
  h.cumBytes.push(totalBytes);

  const MAX_POINTS = 30;
  if (h.labels.length > MAX_POINTS) {
    h.labels.shift();
    h.ok.shift();
    h.blocked.shift();
    h.latency.shift();
    h.bytes.shift();
    h.cumBytes.shift();
  }
}

function updateOrCreateLiveCharts(apiId, d) {
  if (typeof Chart === "undefined") return;
  const h = getOrInitHistory(apiId, d);
  const isDark = document.documentElement.getAttribute("data-theme") !== "light";
  const textCol = isDark ? "#cbd5e1" : "#334155";
  const gridCol = isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.08)";

  const commonOpts = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: { legend: { labels: { color: textCol } } },
    scales: {
      x: { ticks: { color: textCol, maxTicksLimit: 10 }, grid: { color: gridCol } },
      y: { beginAtZero: true, ticks: { color: textCol }, grid: { color: gridCol } },
    },
  };

  // 1. Traffic & Threat Flow (Scrolling)
  const tCanvas = $("trafficChartCanvas");
  if (tCanvas) {
    if (liveCharts.traffic && liveCharts.traffic.canvas === tCanvas) {
      liveCharts.traffic.data.labels = h.labels;
      liveCharts.traffic.data.datasets[0].data = h.ok;
      liveCharts.traffic.data.datasets[1].data = h.blocked;
      liveCharts.traffic.update("none");
    } else {
      if (liveCharts.traffic) liveCharts.traffic.destroy();
      liveCharts.traffic = new Chart(tCanvas, {
        type: "line",
        data: {
          labels: h.labels,
          datasets: [
            {
              label: "Clean Requests (2xx)",
              data: h.ok,
              borderColor: "#38bdf8",
              backgroundColor: "rgba(56, 189, 248, 0.22)",
              fill: true,
              tension: 0.35,
              pointRadius: 3,
            },
            {
              label: "Blocked / Errors",
              data: h.blocked,
              borderColor: "#f43f5e",
              backgroundColor: "rgba(244, 63, 94, 0.22)",
              fill: true,
              tension: 0.35,
              pointRadius: 3,
            },
          ],
        },
        options: commonOpts,
      });
    }
  }

  // 2. Response Health Doughnut
  const sCanvas = $("statusChartCanvas");
  if (sCanvas) {
    const okCount = Math.max(0, d.stats.total_requests - d.stats.error_requests - d.stats.blocked_requests);
    const pieData = [okCount || (d.stats.total_requests === 0 ? 1 : 0), d.stats.blocked_requests, d.stats.error_requests];
    if (liveCharts.status && liveCharts.status.canvas === sCanvas) {
      liveCharts.status.data.datasets[0].data = pieData;
      liveCharts.status.update("none");
    } else {
      if (liveCharts.status) liveCharts.status.destroy();
      liveCharts.status = new Chart(sCanvas, {
        type: "doughnut",
        data: {
          labels: ["Clean 2xx", "Blocked (WAF/RL)", "Errors (4xx/5xx)"],
          datasets: [{ data: pieData, backgroundColor: ["#34d399", "#f43f5e", "#f59e0b"], borderWidth: 0 }],
        },
        options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { position: "bottom", labels: { color: textCol } } } },
      });
    }
  }

  // 3. Live Latency Fluctuation (Scrolling)
  const lCanvas = $("latencyChartCanvas");
  if (lCanvas) {
    if (liveCharts.latency && liveCharts.latency.canvas === lCanvas) {
      liveCharts.latency.data.labels = h.labels;
      liveCharts.latency.data.datasets[0].data = h.latency;
      liveCharts.latency.update("none");
    } else {
      if (liveCharts.latency) liveCharts.latency.destroy();
      liveCharts.latency = new Chart(lCanvas, {
        type: "line",
        data: {
          labels: h.labels,
          datasets: [
            {
              label: "Latency (ms)",
              data: h.latency,
              borderColor: "#a855f7",
              backgroundColor: "rgba(168, 85, 247, 0.22)",
              fill: true,
              tension: 0.38,
              pointRadius: 4,
              pointBackgroundColor: "#c084fc",
            },
          ],
        },
        options: commonOpts,
      });
    }
  }

  // 4. Payload Size per Tick (Scrolling Bar)
  const pCanvas = $("payloadBarCanvas");
  if (pCanvas) {
    if (liveCharts.payload && liveCharts.payload.canvas === pCanvas) {
      liveCharts.payload.data.labels = h.labels;
      liveCharts.payload.data.datasets[0].data = h.bytes;
      liveCharts.payload.update("none");
    } else {
      if (liveCharts.payload) liveCharts.payload.destroy();
      liveCharts.payload = new Chart(pCanvas, {
        type: "bar",
        data: {
          labels: h.labels,
          datasets: [
            {
              label: "Payload Size (bytes)",
              data: h.bytes,
              backgroundColor: "rgba(56, 189, 248, 0.72)",
              borderColor: "#38bdf8",
              borderWidth: 1,
              borderRadius: 6,
            },
          ],
        },
        options: commonOpts,
      });
    }
  }

  // 5. Cumulative Storage Growth (Scrolling Area)
  const gCanvas = $("storageGrowthCanvas");
  if (gCanvas) {
    if (liveCharts.storage && liveCharts.storage.canvas === gCanvas) {
      liveCharts.storage.data.labels = h.labels;
      liveCharts.storage.data.datasets[0].data = h.cumBytes;
      liveCharts.storage.update("none");
    } else {
      if (liveCharts.storage) liveCharts.storage.destroy();
      liveCharts.storage = new Chart(gCanvas, {
        type: "line",
        data: {
          labels: h.labels,
          datasets: [
            {
              label: "Total Stored Data (bytes)",
              data: h.cumBytes,
              borderColor: "#34d399",
              backgroundColor: "rgba(52, 211, 153, 0.2)",
              fill: true,
              tension: 0.35,
              pointRadius: 3,
            },
          ],
        },
        options: commonOpts,
      });
    }
  }
}

// Override old draw functions to use rolling history
drawLiveCharts = function (d) {
  if (state.activeApiId) updateOrCreateLiveCharts(state.activeApiId, d);
};
drawStorageCharts = function (d) {
  if (state.activeApiId) updateOrCreateLiveCharts(state.activeApiId, d);
};

// Smooth 2-second live ticker so graphs continuously build left-to-right
setInterval(async () => {
  if (!state.user || !state.activeApiId) return;
  const ws = $("workspace");
  if (!ws || ws.classList.contains("hidden")) return;
  try {
    const fresh = await api(`/api/apis/${state.activeApiId}`);
    state.detail = fresh;
    pushLiveTick(state.activeApiId, fresh);
    updateOrCreateLiveCharts(state.activeApiId, fresh);
  } catch {}
}, 2000);
