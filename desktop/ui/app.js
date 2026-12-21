const invoke = window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;
const services = ["main", "builder", "runtime"];
const logServices = [...services, "previewProxy"];
let busy = false;
let refreshTimer = null;

const byId = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const formatBytes = (bytes) => {
  if (bytes === null || bytes === undefined) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = Number(bytes), index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index += 1; }
  return value.toFixed(index === 0 ? 0 : 1) + " " + units[index];
};
const formatUptime = (seconds) => {
  if (seconds === null || seconds === undefined) return "—";
  const days = Math.floor(seconds / 86400), hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? days + "d " + hours + "h" : hours ? hours + "h " + minutes + "m" : minutes + "m";
};
function toast(message) {
  const element = byId("toast");
  element.textContent = message;
  element.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => element.classList.remove("show"), 3200);
}
function setBusy(value) {
  busy = value;
  document.querySelectorAll("button[data-action], #choose-project, #refresh, #open-control-panel").forEach((button) => { button.disabled = value; });
}
function renderServices(items) {
  const root = byId("service-grid");
  root.replaceChildren();
  const ordered = services.map((name) => items.find((item) => item.service === name)).filter(Boolean);
  for (const service of ordered) {
    const status = service.status || "offline";
    const metrics = service.metrics || {};
    const cpu = Number(metrics.cpuPercent);
    const memory = Number(metrics.memoryBytes);
    const cpuLabel = Number.isFinite(cpu) ? cpu.toFixed(1) + "%" : "—";
    const cpuWidth = Number.isFinite(cpu) ? Math.min(100, Math.max(0, cpu)) : 0;
    const name = service.service;
    const card = document.createElement("article");
    card.className = "service-card";
    card.innerHTML =
      '<div class="service-top"><div class="service-name">' + escapeHtml(name.toUpperCase()) + '</div><span class="status ' + escapeHtml(status) + '">' + escapeHtml(status.toUpperCase()) + '</span></div>' +
      '<div class="service-port">127.0.0.1:' + escapeHtml(service.port) + (service.pid ? " · PID " + escapeHtml(service.pid) : "") + '</div>' +
      '<div class="service-meta"><div><div class="metric-label">CPU USAGE</div><div class="metric-value">' + cpuLabel + '</div><div class="meter"><span style="width:' + cpuWidth + '%"></span></div></div>' +
      '<div><div class="metric-label">MEMORY</div><div class="metric-value">' + formatBytes(Number.isFinite(memory) ? memory : null) + '</div><div class="metric-label" style="margin-top:11px">UPTIME</div><div class="metric-value" style="font-size:12px">' + formatUptime(service.uptimeSeconds) + '</div></div></div>' +
      '<div class="service-actions"><button class="button secondary" data-action="start" data-service="' + name + '">Start</button><button class="button secondary" data-action="restart" data-service="' + name + '">Restart</button><button class="button danger" data-action="stop" data-service="' + name + '">Stop</button></div>';
    root.append(card);
  }
  root.querySelectorAll("button[data-action]").forEach((button) => button.addEventListener("click", () => runAction(button.dataset.action, button.dataset.service)));
}
function renderLogs(logs) {
  const selected = byId("log-service").value;
  const keys = selected === "all" ? logServices : [selected];
  const content = keys.map((name) => "===== " + name.toUpperCase() + " =====\n" + (logs[name] || "(no log output yet)")).join("\n\n");
  byId("log-output").textContent = content;
  const pre = byId("log-output");
  pre.scrollTop = pre.scrollHeight;
}
async function refresh() {
  if (!invoke || busy) return;
  try {
    const data = await invoke("get_dashboard_data");
    byId("connection-label").textContent = "Local manager connected";
    byId("project-path").textContent = data.projectRoot;
    renderServices(data.services || []);
    renderLogs(data.logs || {});
    byId("updated").textContent = "Updated " + new Date().toLocaleTimeString();
  } catch (error) {
    byId("connection-label").textContent = "Manager unavailable";
    byId("updated").textContent = String(error);
    byId("service-grid").innerHTML = '<article class="service-card loading">Cannot read service status. Choose the OneCoreAI-M project folder and check that Node.js 22.6+ is installed.</article>';
  }
}
async function runAction(action, service, verify) {
  if (!invoke || busy) return;
  setBusy(true);
  byId("task-output").textContent = "Running " + action + (service ? " · " + service : "") + "…";
  try {
    const output = await invoke("run_service_action", { action, service: service || null, verify: Boolean(verify) });
    byId("task-output").textContent = output || "Completed.";
    toast("Action completed: " + action);
  } catch (error) {
    byId("task-output").textContent = "ERROR\n" + String(error);
    toast("Action failed. See diagnostics output.");
  } finally {
    setBusy(false);
    await refresh();
  }
}
async function openControlPanel() {
  if (!invoke || busy) return;
  try {
    await invoke("open_control_panel");
    toast("Control panel opened in browser.");
  } catch (error) {
    byId("task-output").textContent = "ERROR\n" + String(error);
    toast(String(error));
  }
}
async function chooseProject() {
  if (!invoke || busy) return;
  try {
    const path = await invoke("pick_project_root");
    if (path) { byId("project-path").textContent = path; await refresh(); toast("Project folder selected."); }
  } catch (error) { toast(String(error)); }
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || button.closest(".service-card")) return;
  runAction(button.dataset.action, null, button.dataset.verify === "true");
});
byId("choose-project").addEventListener("click", chooseProject);
byId("open-control-panel").addEventListener("click", openControlPanel);
byId("refresh").addEventListener("click", refresh);
byId("log-service").addEventListener("change", refresh);
if (!invoke) {
  byId("connection-label").textContent = "Open this window through the desktop app";
  byId("service-grid").innerHTML = '<article class="service-card loading">The control panel must run inside the Tauri desktop application.</article>';
} else {
  refresh();
  refreshTimer = window.setInterval(refresh, 2500);
}
