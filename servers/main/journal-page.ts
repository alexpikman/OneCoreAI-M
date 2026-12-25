export function journalPageHtml(): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Журнал и все логи — OneCoreAI-M</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  :root {
    color-scheme: light;
    --bg: #f5f8fb;
    --surface: #ffffff;
    --surface-subtle: #eff7f7;
    --border: #dce8eb;
    --border-strong: #c8d9df;
    --text: #1d2b3a;
    --text-secondary: #536b77;
    --text-muted: #7a909a;
    --accent: #7187e8;
    --accent-hover: #5f73d2;
    --accent-soft: #eef0ff;
    --ok: #269f83;
    --warn: #b87936;
    --err: #cf6477;
    --brand-gradient: linear-gradient(118deg, #72cfc2 0%, #8298ed 52%, #ad8de8 100%);
    --shadow-soft: 0 12px 34px rgba(72, 105, 132, .08);
  }
  :root[data-theme="dark"] {
    color-scheme: dark;
    --bg: #111825;
    --surface: #172232;
    --surface-subtle: #1d2d3d;
    --border: #2b3e50;
    --border-strong: #40566b;
    --text: #eaf0f8;
    --text-secondary: #c2d0de;
    --text-muted: #8da1b3;
    --accent: #9eafff;
    --accent-hover: #b6c1ff;
    --accent-soft: rgba(143, 151, 240, 0.16);
    --ok: #65d8bf;
    --warn: #e5bf7c;
    --err: #f18a9a;
    --brand-gradient: linear-gradient(118deg, #287f79 0%, #5368b8 52%, #7858a8 100%);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: radial-gradient(ellipse at 6% 0%, rgba(112,207,194,.14), transparent 34%), radial-gradient(ellipse at 94% 6%, rgba(167,139,232,.12), transparent 32%), var(--bg);
    color: var(--text);
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; text-decoration: none; }
  button, input, select, textarea { font: inherit; color: inherit; }
  .mono { font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }

  .topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    background: color-mix(in srgb, var(--surface) 84%, transparent);
    backdrop-filter: blur(18px);
    border-bottom: 1px solid var(--border);
  }
  .topbar-inner {
    max-width: 1480px;
    margin: 0 auto;
    height: 58px;
    padding: 0 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .brand { display: inline-flex; align-items: center; gap: 9px; font-size: 14px; font-weight: 700; white-space: nowrap; }
  .brand svg { color: var(--accent); }
  .top-nav { display: flex; align-items: center; gap: 6px; overflow-x: auto; }
  .nav-link { padding: 6px 12px; border-radius: 6px; font-size: 13px; font-weight: 500; color: var(--text-secondary); white-space: nowrap; border: 1px solid transparent; }
  .nav-link:hover { color: var(--text); background: var(--surface-subtle); }
  .nav-link.active { background: var(--accent-soft); color: var(--accent); border-color: var(--border-strong); font-weight: 600; }
  .top-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

  .btn, .btn-primary, .btn-icon, .btn-danger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    padding: 0 11px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    white-space: nowrap;
  }
  .btn:hover, .btn-icon:hover { border-color: var(--border-strong); background: var(--surface-subtle); }
  .btn-primary { background: var(--brand-gradient); border-color: transparent; color: #fff; box-shadow: 0 6px 16px rgba(117,143,218,.2); }
  .btn-danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, var(--border)); }
  .btn-icon { width: 32px; padding: 0; }
  .btn-sm { height: 26px; padding: 0 8px; font-size: 11px; }

  .container { max-width: 1480px; margin: 0 auto; padding: 20px 20px 48px; display: flex; flex-direction: column; gap: 16px; }
  .hero-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px;
  }
  .hero-bar h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .hero-bar p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
  .bulk-actions { display: flex; flex-wrap: wrap; gap: 8px; }

  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
  }
  .stat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 12px 14px;
    box-shadow: var(--shadow-soft);
    cursor: pointer;
    text-align: left;
  }
  .stat-card:hover { border-color: var(--border-strong); }
  .stat-card.active { border-color: var(--accent); background: var(--accent-soft); }
  .stat-label { font-size: 11px; color: var(--text-muted); }
  .stat-val { font-size: 20px; font-weight: 700; margin-top: 2px; }
  .stat-val.err { color: var(--err); }
  .stat-val.ok { color: var(--ok); }
  .stat-val.warn { color: var(--warn); }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 8px;
  }
  .tab {
    padding: 6px 11px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    cursor: pointer;
    white-space: nowrap;
  }
  .tab:hover { background: var(--surface-subtle); color: var(--text); }
  .tab.active { background: var(--accent); color: #fff; }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 12px;
  }
  .toolbar input, .toolbar select {
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    font-size: 12px;
  }
  .toolbar input[type="search"] { flex: 1; min-width: 220px; }

  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    box-shadow: var(--shadow-soft);
  }
  .panel-head {
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
  }
  .log-list { display: flex; flex-direction: column; max-height: 68vh; overflow-y: auto; }
  .log-row {
    border-bottom: 1px solid var(--border);
    padding: 10px 14px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 10px;
    align-items: start;
  }
  .log-row:last-child { border-bottom: none; }
  .log-row:hover { background: color-mix(in srgb, var(--surface-subtle) 55%, transparent); }
  .log-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; font-size: 11px; margin-bottom: 4px; }
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    background: var(--surface-subtle);
    color: var(--text-secondary);
    border: 1px solid var(--border);
  }
  .pill.error, .pill.failed, .pill.offline, .pill.open { color: var(--err); border-color: color-mix(in srgb, var(--err) 40%, var(--border)); }
  .pill.warn, .pill.warning, .pill.timeout, .pill.degraded { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 40%, var(--border)); }
  .pill.info, .pill.ok, .pill.online, .pill.running, .pill.active, .pill.closed { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }
  .log-title { font-size: 12px; font-weight: 600; color: var(--text); }
  .log-pre {
    margin: 4px 0 0;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--bg);
    border: 1px solid var(--border);
    font-size: 11px;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 220px;
    overflow: auto;
    color: var(--text-secondary);
  }
  .empty { padding: 36px 20px; text-align: center; font-size: 13px; color: var(--text-muted); }
  .raw-pre {
    margin: 0;
    padding: 14px;
    font-size: 11px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 70vh;
    overflow: auto;
    background: var(--bg);
  }
  .toast {
    position: fixed;
    right: 20px;
    bottom: 20px;
    padding: 9px 14px;
    border-radius: 8px;
    background: var(--text);
    color: var(--surface);
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 10px 30px rgba(0,0,0,.22);
    z-index: 50;
  }
  .note-form {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
    display: grid;
    gap: 10px;
  }
  .note-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
  .note-form input, .note-form select, .note-form textarea {
    padding: 7px 9px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    font-size: 12px;
  }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="/">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" />
        <rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55" />
        <rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55" />
        <rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor" />
      </svg>
      <span>OneCoreAI-M</span>
    </a>

    <nav class="top-nav" aria-label="Разделы">
      <a class="nav-link" href="/chat">1. Чат</a>
      <a class="nav-link" href="/studio/">2. OneCore Studio</a>
      <a class="nav-link" href="/ui/">3. Управление системой</a>
      <a class="nav-link active" href="/journal">4. Журнал</a>
      <a class="nav-link" href="/agents">5. Агенты</a>
      <a class="nav-link" href="/roadmap">6. Дорожная карта</a>
    </nav>

    <div class="top-actions">
      <span id="sse-indicator" class="pill mono">SSE…</span>
      <button id="refresh-btn" class="btn" type="button">Обновить</button>
      <button id="theme-toggle" class="btn-icon" type="button" aria-label="Переключить тему" title="Переключить тему">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
      </button>
    </div>
  </div>
</header>

<main class="container">
  <section class="hero-bar">
    <div>
      <h1>Единый журнал и все логи платформы</h1>
      <p>Консоль сервера, системные логи, журнал действий, ошибки маршрутизации, события EventBus/SSE, межсервисные коммуникации, HUB-сессии, телеметрия процессов, Circuit Breakers, топология и Capabilities.</p>
    </div>
    <div class="bulk-actions">
      <button id="copy-visible-text" class="btn-primary" type="button">Копировать всё (текст)</button>
      <button id="copy-full-json" class="btn" type="button">Копировать полный дамп (JSON)</button>
      <button id="download-log" class="btn" type="button">Скачать .log</button>
      <button id="download-json" class="btn" type="button">Скачать .json</button>
      <button id="add-note-toggle" class="btn" type="button">+ Запись в журнал</button>
    </div>
  </section>

  <form id="note-form" class="note-form" hidden>
    <div style="font-size:13px;font-weight:700;">Добавить запись в персистентный журнал (journal.record@1)</div>
    <div class="note-grid">
      <input id="note-module" type="text" value="journal-ui" placeholder="moduleId" required />
      <input id="note-action" type="text" value="manual.note" placeholder="action" required />
      <select id="note-severity">
        <option value="info">info</option>
        <option value="warning">warning</option>
        <option value="error">error</option>
      </select>
      <input id="note-corr" type="text" placeholder="correlationId (необяз.)" />
    </div>
    <textarea id="note-payload" rows="2" class="mono" placeholder='{"note": "Текст заметки"}'>{"note": "Проверка записи"}</textarea>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button id="note-cancel" class="btn" type="button">Отмена</button>
      <button class="btn-primary" type="submit">Записать</button>
    </div>
  </form>

  <section id="stats-grid" class="stats-grid"></section>

  <section id="tabs" class="tabs" role="tablist"></section>

  <section class="toolbar">
    <input id="search-input" type="search" placeholder="Поиск по всем полям, ID, модулю, ошибке, тексту…" />
    <select id="level-filter">
      <option value="all">Все уровни</option>
      <option value="error">Только ошибки (error)</option>
      <option value="warn">Предупреждения (warn)</option>
      <option value="info">Информация (info)</option>
    </select>
    <button id="auto-toggle" class="btn" type="button">Авто: ВКЛ (5с)</button>
    <button id="clear-diag-btn" class="btn-danger" type="button">Очистить диагностику</button>
    <button id="clear-console-btn" class="btn-danger" type="button">Очистить консоль</button>
  </section>

  <section class="panel">
    <div class="panel-head">
      <div>
        <strong id="active-tab-title">Все логи (объединённая лента)</strong>
        <span id="active-tab-count" class="mono" style="color:var(--text-muted);margin-left:8px;">0 записей</span>
        <span id="last-updated" class="mono" style="color:var(--text-muted);margin-left:10px;"></span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="copy-tab-btn" class="btn btn-sm" type="button">Копировать вкладку</button>
        <button id="toggle-raw-btn" class="btn btn-sm" type="button">Показать JSON</button>
      </div>
    </div>
    <div id="content-area">
      <div class="empty">Загрузка всех источников логов…</div>
    </div>
  </section>
</main>

<div id="toast" class="toast" hidden></div>

<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  try { if (localStorage.getItem('onecore-theme-v2') === 'dark') root.dataset.theme = 'dark'; } catch {}
  $('theme-toggle').addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    if (next === 'dark') root.dataset.theme = 'dark'; else delete root.dataset.theme;
    try { localStorage.setItem('onecore-theme-v2', next); } catch {}
  });

  const TABS = [
    { id: 'all', label: 'Все логи' },
    { id: 'errors', label: 'Ошибки' },
    { id: 'console', label: 'Консоль сервера' },
    { id: 'system', label: 'Системные логи' },
    { id: 'events', label: 'События (EventBus)' },
    { id: 'comms', label: 'Коммуникации' },
    { id: 'journal', label: 'Журнал действий' },
    { id: 'hub', label: 'HUB-сессии' },
    { id: 'processes', label: 'Процессы' },
    { id: 'breakers', label: 'Breakers & План' },
    { id: 'modules', label: 'Контуры и модули' },
    { id: 'capabilities', label: 'Capabilities' },
    { id: 'topology', label: 'Топология' },
    { id: 'live', label: 'Live SSE' },
  ];

  let activeTab = 'all';
  let rawMode = false;
  let autoRefresh = true;
  let timer = null;
  let liveEvents = [];
  let store = {
    generatedAt: null,
    consoleLogs: [],
    systemLogs: [],
    breakers: {},
    launchPlan: null,
    diagEvents: [],
    comms: [],
    journalEntries: [],
    journalTotal: 0,
    hubSessions: [],
    processes: [],
    sseClients: 0,
    status: null,
    capabilities: [],
    topology: null,
    fetchErrors: [],
  };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 1900);
  }

  async function copyText(text, label = 'Скопировано в буфер обмена') {
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {}
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
    }
    toast(ok ? label : 'Не удалось скопировать');
  }

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Файл ' + name + ' скачан');
  }

  function normLevel(raw) {
    const s = String(raw || 'info').toLowerCase();
    if (s === 'error' || s === 'failed' || s === 'offline' || s === 'open') return 'error';
    if (s === 'warn' || s === 'warning' || s === 'timeout' || s === 'degraded' || s === 'half-open') return 'warn';
    return 'info';
  }

  function buildUnifiedRows() {
    const rows = [];
    for (const c of store.consoleLogs) {
      rows.push({
        timestamp: c.timestamp || '',
        source: 'console:' + (c.stream || 'stdout'),
        level: normLevel(c.level),
        title: (c.stream || 'console') + ' · ' + (c.level || 'info'),
        body: c.message || '',
        raw: c,
      });
    }
    for (const l of store.systemLogs) {
      rows.push({
        timestamp: l.timestamp || '',
        source: 'system:' + (l.moduleId || 'core'),
        level: normLevel(l.level),
        title: (l.moduleId || 'module') + ' · ' + (l.action || 'log'),
        body: l.message || '',
        raw: l,
      });
    }
    for (const d of store.diagEvents) {
      rows.push({
        timestamp: d.timestamp || '',
        source: d.type === 'error' ? 'diag:error' : 'diag:event',
        level: d.type === 'error' ? 'error' : 'info',
        title: (d.type || 'event').toUpperCase() + ' · ' + (d.name || 'diagnostic'),
        body: typeof d.data === 'string' ? d.data : JSON.stringify(d.data, null, 2),
        raw: d,
      });
    }
    for (const cm of store.comms) {
      rows.push({
        timestamp: cm.startedAt || cm.timestamp || '',
        source: 'comm:' + (cm.mechanism || 'ipc'),
        level: normLevel(cm.status),
        title: (cm.source || '?') + ' → ' + (cm.target || '?') + ' · ' + (cm.operation || '') + (cm.durationMs != null ? ' (' + Math.round(cm.durationMs) + 'ms)' : ''),
        body: cm.error ? cm.error + '\n' + JSON.stringify(cm.details || {}, null, 2) : JSON.stringify(cm.details || {}, null, 2),
        raw: cm,
      });
    }
    for (const j of store.journalEntries) {
      rows.push({
        timestamp: j.timestamp || '',
        source: 'journal:' + (j.moduleId || 'app'),
        level: normLevel(j.severity),
        title: (j.moduleId || '') + ' · ' + (j.action || '') + (j.correlationId ? ' · ' + j.correlationId : ''),
        body: JSON.stringify(j.payload, null, 2),
        raw: j,
      });
    }
    for (const le of liveEvents) {
      rows.push({
        timestamp: le.timestamp || '',
        source: 'sse:live',
        level: normLevel(String(le.event || '').includes('error') || String(le.event || '').includes('fail') ? 'error' : 'info'),
        title: 'SSE · ' + (le.event || 'message'),
        body: JSON.stringify(le.data, null, 2),
        raw: le,
      });
    }
    return rows.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  }

  function rowsForTab(tabId) {
    if (tabId === 'all') return buildUnifiedRows();
    if (tabId === 'errors') return buildUnifiedRows().filter(r => r.level === 'error' || r.level === 'warn');
    if (tabId === 'console') return store.consoleLogs.map(c => ({
      timestamp: c.timestamp || '', source: 'console:' + (c.stream || 'stdout'), level: normLevel(c.level),
      title: (c.stream || 'console') + ' · ' + (c.level || 'info'), body: c.message || '', raw: c,
    }));
    if (tabId === 'system') return store.systemLogs.map(l => ({
      timestamp: l.timestamp || '', source: 'system:' + (l.moduleId || ''), level: normLevel(l.level),
      title: (l.moduleId || '') + ' · ' + (l.action || ''), body: l.message || '', raw: l,
    }));
    if (tabId === 'events') return store.diagEvents.map(d => ({
      timestamp: d.timestamp || '', source: 'diag:' + d.type, level: d.type === 'error' ? 'error' : 'info',
      title: (d.type || '').toUpperCase() + ' · ' + (d.name || ''), body: JSON.stringify(d.data, null, 2), raw: d,
    }));
    if (tabId === 'comms') return store.comms.map(cm => ({
      timestamp: cm.startedAt || '', source: 'comm:' + cm.mechanism, level: normLevel(cm.status),
      title: (cm.source || '?') + ' → ' + (cm.target || '?') + ' · ' + (cm.operation || '') + (cm.durationMs != null ? ' (' + Math.round(cm.durationMs) + 'ms)' : ''),
      body: JSON.stringify(cm, null, 2), raw: cm,
    }));
    if (tabId === 'journal') return store.journalEntries.map(j => ({
      timestamp: j.timestamp || '', source: 'journal:' + j.moduleId, level: normLevel(j.severity),
      title: j.moduleId + ' · ' + j.action + (j.correlationId ? ' · ' + j.correlationId : ''),
      body: JSON.stringify(j, null, 2), raw: j,
    }));
    if (tabId === 'hub') return store.hubSessions.map(s => ({
      timestamp: s.updatedAt || s.createdAt || '', source: 'hub:session', level: s.recoveryState?.status === 'recoverable' ? 'warn' : 'info',
      title: (s.agentId || 'agent') + ' · ' + (s.modelId || '') + ' · ' + (s.sessionId || '') + ' (' + ((s.conversationContext || []).length) + ' сообщ.)',
      body: JSON.stringify(s, null, 2), raw: s,
    }));
    if (tabId === 'processes') return store.processes.map(p => ({
      timestamp: p.startedAt || store.generatedAt || '', source: 'process:' + p.service, level: p.status === 'online' ? 'info' : 'error',
      title: String(p.service || '').toUpperCase() + ' · port=' + (p.port ?? '—') + ' · pid=' + (p.pid ?? '—') + ' · status=' + p.status + ' · req=' + (p.incomingRequests ?? 0) + ' · err=' + (p.errors ?? 0),
      body: JSON.stringify(p, null, 2), raw: p,
    }));
    if (tabId === 'breakers') {
      const items = [];
      for (const [svc, state] of Object.entries(store.breakers || {})) {
        items.push({ timestamp: store.generatedAt || '', source: 'breaker:' + svc, level: normLevel(state), title: 'Circuit Breaker · ' + svc + ' = ' + state, body: JSON.stringify({ service: svc, state }, null, 2), raw: { service: svc, state } });
      }
      if (store.launchPlan) {
        items.push({ timestamp: store.generatedAt || '', source: 'planner', level: 'info', title: 'Dependency Launch Plan (' + (store.launchPlan.order || []).length + ' модулей)', body: JSON.stringify(store.launchPlan, null, 2), raw: store.launchPlan });
      }
      return items;
    }
    if (tabId === 'modules') {
      const rows = [];
      if (store.status?.contours) {
        for (const [name, c] of Object.entries(store.status.contours)) {
          if (!c) continue;
          rows.push({ timestamp: store.generatedAt || '', source: 'contour:' + name, level: c.status === 'online' ? 'info' : 'error', title: 'Контур ' + name.toUpperCase() + ' · :' + c.port + ' · ' + c.status, body: JSON.stringify(c, null, 2), raw: c });
        }
      }
      for (const m of (store.status?.modules || [])) {
        rows.push({ timestamp: m.updatedAt || store.generatedAt || '', source: 'module:' + (m.manifest?.id || ''), level: m.status === 'running' ? 'info' : m.status === 'failed' ? 'error' : 'warn', title: (m.manifest?.id || '') + ' · v' + (m.manifest?.version || '') + ' · ' + m.status, body: JSON.stringify(m, null, 2), raw: m });
      }
      return rows;
    }
    if (tabId === 'capabilities') return store.capabilities.map(c => ({
      timestamp: store.generatedAt || '', source: 'cap:' + (c.providerModule || ''), level: c.status === 'active' ? 'info' : c.status === 'degraded' ? 'warn' : 'error',
      title: (c.address || '') + ' · ' + (c.providerModule || '') + ' · ' + (c.status || ''), body: JSON.stringify(c, null, 2), raw: c,
    }));
    if (tabId === 'topology') {
      if (!store.topology) return [];
      const rows = (store.topology.modules || []).map(m => ({
        timestamp: store.topology.generatedAt || '', source: 'topology:module', level: m.availability?.reachable ? 'info' : 'error',
        title: (m.id || '') + ' · ' + (m.lifecycleStatus || ''), body: JSON.stringify(m, null, 2), raw: m,
      }));
      for (const l of (store.topology.links || [])) {
        rows.push({ timestamp: store.topology.generatedAt || '', source: 'topology:link', level: 'info', title: l.kind + ': ' + l.fromModuleId + ' → ' + l.toModuleId, body: JSON.stringify(l, null, 2), raw: l });
      }
      return rows;
    }
    if (tabId === 'live') return liveEvents.slice().reverse().map(le => ({
      timestamp: le.timestamp || '', source: 'sse:live', level: normLevel(String(le.event || '').includes('error') ? 'error' : 'info'),
      title: 'SSE · ' + (le.event || 'message'), body: JSON.stringify(le.data, null, 2), raw: le,
    }));
    return [];
  }

  function filteredRows() {
    const q = $('search-input').value.trim().toLowerCase();
    const lvl = $('level-filter').value;
    return rowsForTab(activeTab).filter(r => {
      if (lvl !== 'all' && r.level !== lvl) return false;
      if (q) {
        const hay = (r.timestamp + ' ' + r.source + ' ' + r.title + ' ' + r.body).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function formatRowsAsText(rows) {
    return rows.map(r => '[' + (r.timestamp || '—') + '] [' + r.source + '] [' + r.level.toUpperCase() + '] ' + r.title + (r.body ? '\n' + r.body : '')).join('\n\n---\n\n');
  }

  function renderStats() {
    const unified = buildUnifiedRows();
    const errCount = unified.filter(r => r.level === 'error').length;
    const stats = [
      { id: 'all', label: 'Всего записей', val: unified.length, cls: '' },
      { id: 'errors', label: 'Ошибки / Warn', val: errCount + ' / ' + unified.filter(r => r.level === 'warn').length, cls: errCount > 0 ? 'err' : 'ok' },
      { id: 'console', label: 'Консоль сервера', val: store.consoleLogs.length, cls: '' },
      { id: 'system', label: 'Системные логи', val: store.systemLogs.length, cls: '' },
      { id: 'comms', label: 'Коммуникации', val: store.comms.length, cls: '' },
      { id: 'journal', label: 'Журнал действий', val: store.journalTotal || store.journalEntries.length, cls: '' },
      { id: 'hub', label: 'HUB-сессии', val: store.hubSessions.length, cls: '' },
      { id: 'live', label: 'Live SSE', val: liveEvents.length, cls: '' },
    ];
    $('stats-grid').replaceChildren(...stats.map(s => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'stat-card' + (activeTab === s.id ? ' active' : '');
      const lbl = document.createElement('div');
      lbl.className = 'stat-label';
      lbl.textContent = s.label;
      const val = document.createElement('div');
      val.className = 'stat-val mono ' + s.cls;
      val.textContent = String(s.val);
      card.append(lbl, val);
      card.addEventListener('click', () => { activeTab = s.id; renderAll(); });
      return card;
    }));
  }

  function renderTabs() {
    $('tabs').replaceChildren(...TABS.map(t => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab' + (activeTab === t.id ? ' active' : '');
      btn.textContent = t.label + ' (' + rowsForTab(t.id).length + ')';
      btn.addEventListener('click', () => { activeTab = t.id; renderAll(); });
      return btn;
    }));
  }

  function renderContent() {
    const tabMeta = TABS.find(t => t.id === activeTab) || TABS[0];
    const rows = filteredRows();
    $('active-tab-title').textContent = tabMeta.label;
    $('active-tab-count').textContent = rows.length + ' записей';
    $('last-updated').textContent = store.generatedAt ? 'Обновлено ' + new Date(store.generatedAt).toLocaleTimeString() : '';
    const area = $('content-area');
    area.replaceChildren();

    if (rawMode) {
      const pre = document.createElement('pre');
      pre.className = 'raw-pre mono';
      pre.textContent = JSON.stringify(activeTab === 'all' ? store : rows.map(r => r.raw), null, 2);
      area.append(pre);
      return;
    }

    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'По текущему фильтру записей нет.';
      area.append(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'log-list';
    for (const r of rows) {
      const row = document.createElement('article');
      row.className = 'log-row';
      const left = document.createElement('div');
      left.style.minWidth = '0';
      const meta = document.createElement('div');
      meta.className = 'log-meta mono';
      const lvl = document.createElement('span');
      lvl.className = 'pill ' + r.level;
      lvl.textContent = r.level;
      const src = document.createElement('span');
      src.className = 'pill';
      src.textContent = r.source;
      const ts = document.createElement('span');
      ts.style.color = 'var(--text-muted)';
      ts.textContent = r.timestamp ? new Date(r.timestamp).toLocaleString() : '—';
      meta.append(lvl, src, ts);

      const title = document.createElement('div');
      title.className = 'log-title';
      title.textContent = r.title;
      left.append(meta, title);

      if (r.body) {
        const pre = document.createElement('pre');
        pre.className = 'log-pre mono';
        pre.textContent = r.body;
        left.append(pre);
      }

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-sm';
      copyBtn.textContent = 'Копировать';
      copyBtn.addEventListener('click', () => void copyText(formatRowsAsText([r]), 'Запись скопирована'));
      row.append(left, copyBtn);
      list.append(row);
    }
    area.append(list);
  }

  function renderAll() {
    renderStats();
    renderTabs();
    renderContent();
  }

  async function safeJson(url, opts) {
    const res = await fetch(url, { ...opts, cache: 'no-store' });
    if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
    return res.json();
  }

  async function refreshAll() {
    const errors = [];
    const settled = await Promise.allSettled([
      safeJson('/api/diagnostics/server-console?limit=500'),
      safeJson('/api/diagnostics/logs?limit=500'),
      safeJson('/api/diagnostics/events?type=all&limit=200'),
      safeJson('/api/diagnostics/communications?limit=250'),
      safeJson('/api/capabilities/invoke', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capability: 'journal.query@1', payload: { limit: 200, offset: 0 } }),
      }),
      safeJson('/api/hub/sessions'),
      safeJson('/api/diagnostics/processes'),
      safeJson('/status'),
      safeJson('/api/capabilities'),
      safeJson('/api/diagnostics/topology'),
    ]);
    const pick = (idx, label) => {
      const r = settled[idx];
      if (r.status === 'fulfilled') return r.value;
      errors.push(label + ': ' + (r.reason?.message || 'error'));
      return null;
    };
    const consoleRes = pick(0, 'console');
    const sysRes = pick(1, 'system-logs');
    const diagRes = pick(2, 'diag-events');
    const commsRes = pick(3, 'communications');
    const journalRes = pick(4, 'journal');
    const hubRes = pick(5, 'hub');
    const procRes = pick(6, 'processes');
    const statusRes = pick(7, 'status');
    const capRes = pick(8, 'capabilities');
    const topoRes = pick(9, 'topology');

    store = {
      generatedAt: new Date().toISOString(),
      consoleLogs: consoleRes?.logs || [],
      systemLogs: sysRes?.logs || [],
      breakers: sysRes?.breakers || {},
      launchPlan: sysRes?.launchPlan || null,
      diagEvents: diagRes?.entries || [],
      comms: commsRes?.entries || [],
      journalEntries: journalRes?.result?.entries || [],
      journalTotal: journalRes?.result?.total ?? (journalRes?.result?.entries?.length || 0),
      hubSessions: hubRes?.sessions || [],
      processes: procRes?.processes || [],
      sseClients: procRes?.sseClients ?? 0,
      status: statusRes,
      capabilities: capRes?.capabilities || [],
      topology: topoRes,
      fetchErrors: errors,
    };
    renderAll();
  }

  function connectSse() {
    const ind = $('sse-indicator');
    try {
      const es = new EventSource('/api/events/stream');
      es.onopen = () => { ind.className = 'pill online mono'; ind.textContent = 'SSE: LIVE'; };
      es.onerror = () => { ind.className = 'pill warn mono'; ind.textContent = 'SSE: RETRY'; };
      const pushEvent = (name, e) => {
        let parsed = e.data;
        try { parsed = JSON.parse(e.data); } catch {}
        liveEvents.push({ timestamp: new Date().toISOString(), event: name, data: parsed });
        if (liveEvents.length > 300) liveEvents.shift();
        if (activeTab === 'live' || activeTab === 'all') renderAll();
        else renderStats();
      };
      es.addEventListener('connected', (e) => pushEvent('connected', e));
      es.addEventListener('event', (e) => pushEvent('event', e));
      es.addEventListener('message', (e) => pushEvent('message', e));
      es.addEventListener('lifecycle', (e) => pushEvent('lifecycle', e));
      es.addEventListener('health', (e) => pushEvent('health', e));
    } catch {
      ind.className = 'pill offline mono';
      ind.textContent = 'SSE: OFF';
    }
  }

  $('refresh-btn').addEventListener('click', () => void refreshAll());
  $('search-input').addEventListener('input', () => renderContent());
  $('level-filter').addEventListener('change', () => renderContent());
  $('toggle-raw-btn').addEventListener('click', () => {
    rawMode = !rawMode;
    $('toggle-raw-btn').textContent = rawMode ? 'Показать список' : 'Показать JSON';
    renderContent();
  });
  $('copy-visible-text').addEventListener('click', () => {
    void copyText(formatRowsAsText(filteredRows()), 'Все видимые логи скопированы');
  });
  $('copy-tab-btn').addEventListener('click', () => {
    const text = rawMode ? JSON.stringify(filteredRows().map(r => r.raw), null, 2) : formatRowsAsText(filteredRows());
    void copyText(text, 'Содержимое вкладки скопировано');
  });
  $('copy-full-json').addEventListener('click', () => {
    void copyText(JSON.stringify({ ...store, liveEvents }, null, 2), 'Полный JSON-дамп всех логов скопирован');
  });
  $('download-log').addEventListener('click', () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadFile('onecore-logs-' + stamp + '.log', formatRowsAsText(buildUnifiedRows()), 'text/plain;charset=utf-8');
  });
  $('download-json').addEventListener('click', () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadFile('onecore-logs-' + stamp + '.json', JSON.stringify({ ...store, liveEvents }, null, 2), 'application/json;charset=utf-8');
  });
  $('auto-toggle').addEventListener('click', () => {
    autoRefresh = !autoRefresh;
    $('auto-toggle').textContent = autoRefresh ? 'Авто: ВКЛ (5с)' : 'Авто: ВЫКЛ';
    if (timer) { clearInterval(timer); timer = null; }
    if (autoRefresh) timer = setInterval(() => void refreshAll(), 5000);
  });
  $('clear-diag-btn').addEventListener('click', async () => {
    try { await fetch('/api/diagnostics/events', { method: 'DELETE' }); toast('Диагностика очищена'); await refreshAll(); }
    catch (err) { toast('Ошибка: ' + err.message); }
  });
  $('clear-console-btn').addEventListener('click', async () => {
    try { await fetch('/api/diagnostics/server-console', { method: 'DELETE' }); toast('Консоль очищена'); await refreshAll(); }
    catch (err) { toast('Ошибка: ' + err.message); }
  });
  $('add-note-toggle').addEventListener('click', () => { $('note-form').hidden = !$('note-form').hidden; });
  $('note-cancel').addEventListener('click', () => { $('note-form').hidden = true; });
  $('note-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = JSON.parse($('note-payload').value || '{}');
      const res = await fetch('/api/capabilities/invoke', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          capability: 'journal.record@1',
          payload: {
            moduleId: $('note-module').value.trim() || 'journal-ui',
            action: $('note-action').value.trim() || 'manual.note',
            severity: $('note-severity').value,
            ...($('note-corr').value.trim() ? { correlationId: $('note-corr').value.trim() } : {}),
            payload,
          },
        }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      $('note-form').hidden = true;
      toast('Запись добавлена в журнал');
      await refreshAll();
    } catch (err) {
      toast('Ошибка записи: ' + err.message);
    }
  });

  renderAll();
  void refreshAll();
  connectSse();
  timer = setInterval(() => void refreshAll(), 5000);
})();
</script>
</body>
</html>`;
}
