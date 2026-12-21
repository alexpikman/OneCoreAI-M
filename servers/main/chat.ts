export function chatPageHtml(): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Чат и модели — OneCoreAI-M</title>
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
    --brand-gradient-soft: linear-gradient(118deg, rgba(114,207,194,.16), rgba(130,152,237,.14) 52%, rgba(173,141,232,.16));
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
    --brand-gradient-soft: linear-gradient(118deg, rgba(104,201,189,.13), rgba(130,152,237,.13) 52%, rgba(173,141,232,.14));
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: radial-gradient(ellipse at 6% 0%, rgba(112,207,194,.14), transparent 34%), radial-gradient(ellipse at 94% 6%, rgba(167,139,232,.12), transparent 32%), var(--bg);
    color: var(--text);
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; text-decoration: none; }
  button, input, select, textarea { font: inherit; color: inherit; }
  .mono { font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .app-shell { display: grid; grid-template-rows: 58px minmax(0, 1fr); height: 100vh; }

  .topbar {
    background: color-mix(in srgb, var(--surface) 84%, transparent);
    backdrop-filter: blur(18px);
    border-bottom: 1px solid var(--border);
    padding: 0 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .brand { display: inline-flex; align-items: center; gap: 9px; font-size: 14px; font-weight: 700; letter-spacing: -0.02em; white-space: nowrap; }
  .brand svg { color: var(--accent); }
  .top-nav { display: flex; align-items: center; gap: 6px; overflow-x: auto; }
  .nav-link {
    padding: 6px 12px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-secondary);
    white-space: nowrap;
    border: 1px solid transparent;
  }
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
  .btn-primary:hover { filter: saturate(1.08) brightness(.97); }
  .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
  .btn-danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, var(--border)); }
  .btn-icon { width: 32px; padding: 0; }
  .btn-sm { height: 26px; padding: 0 8px; font-size: 11px; }

  .workspace {
    display: grid;
    grid-template-columns: 270px minmax(0, 1fr) 320px;
    min-height: 0;
    overflow: hidden;
  }
  .pane {
    background: var(--surface);
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .pane-left { border-right: 1px solid var(--border); }
  .pane-right { border-left: 1px solid var(--border); }
  .pane-head {
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .pane-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
  .pane-scroll { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }

  .section-block { display: flex; flex-direction: column; gap: 8px; }
  .section-label { font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }

  .agent-item, .session-item {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 9px 10px;
    background: var(--bg);
    cursor: pointer;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .agent-item:hover, .session-item:hover { border-color: var(--border-strong); }
  .agent-item.active, .session-item.active {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .item-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; font-weight: 600; }
  .item-sub { font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Center chat */
  .chat-pane { background: var(--bg); }
  .chat-header {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    padding: 10px 18px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .chat-header-title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }
  .badge.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }
  .badge.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 40%, var(--border)); }

  .messages {
    flex: 1;
    overflow-y: auto;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .empty-chat {
    margin: auto;
    max-width: 520px;
    text-align: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 28px;
    box-shadow: var(--shadow-soft);
  }
  .empty-chat h2 { margin: 0 0 8px; font-size: 18px; }
  .empty-chat p { margin: 0 0 16px; font-size: 13px; color: var(--text-secondary); }
  .msg {
    max-width: 820px;
    width: fit-content;
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
    background: var(--surface);
    box-shadow: 0 4px 14px rgba(72,105,132,.05);
  }
  .msg.user { align-self: flex-end; background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 40%, var(--border)); }
  .msg.assistant { align-self: flex-start; }
  .msg.system { align-self: center; max-width: 680px; background: var(--surface-subtle); font-size: 12px; }
  .msg-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 6px;
    font-size: 11px;
    color: var(--text-muted);
  }
  .msg-role { font-weight: 700; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
  .msg-body { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; line-height: 1.55; }

  .composer {
    background: var(--surface);
    border-top: 1px solid var(--border);
    padding: 12px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .composer-row { display: flex; gap: 10px; align-items: flex-end; }
  .composer textarea {
    flex: 1;
    min-height: 52px;
    max-height: 160px;
    resize: vertical;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    font-size: 13px;
    line-height: 1.45;
  }
  .composer textarea:focus { outline: none; border-color: var(--accent); }
  .composer-meta { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--text-muted); gap: 10px; flex-wrap: wrap; }

  /* Right settings */
  .field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
  .field label { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
  .field input, .field select, .field textarea {
    width: 100%;
    padding: 7px 9px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    font-size: 12px;
  }
  .field input:focus, .field select:focus, .field textarea:focus { outline: none; border-color: var(--accent); }
  .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

  .provider-card {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 9px 10px;
    background: var(--bg);
    display: flex;
    flex-direction: column;
    gap: 4px;
    cursor: pointer;
  }
  .provider-card.active { border-color: var(--accent); background: var(--accent-soft); }
  .provider-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; font-weight: 600; }
  .provider-env { font-size: 10px; color: var(--text-muted); }

  .status-banner {
    font-size: 11px;
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }
  .status-banner.err { color: var(--err); border-color: color-mix(in srgb, var(--err) 40%, var(--border)); }
  .status-banner.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }

  @media (max-width: 1100px) {
    .workspace { grid-template-columns: 230px minmax(0, 1fr); }
    .pane-right { display: none; }
    .pane-right.open { display: flex; position: fixed; right: 0; top: 58px; bottom: 0; width: 320px; z-index: 30; box-shadow: -8px 0 28px rgba(0,0,0,.18); }
  }
  @media (max-width: 720px) {
    .workspace { grid-template-columns: 1fr; }
    .pane-left { display: none; }
    .pane-left.open { display: flex; position: fixed; left: 0; top: 58px; bottom: 0; width: 280px; z-index: 30; box-shadow: 8px 0 28px rgba(0,0,0,.18); }
  }
</style>
</head>
<body>
<div class="app-shell">
  <header class="topbar">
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
      <a class="nav-link active" href="/chat">1. Чат</a>
      <a class="nav-link" href="/studio/">2. OneCore Studio</a>
      <a class="nav-link" href="/ui/">3. Управление системой</a>
      <a class="nav-link" href="/journal">4. Журнал</a>
    </nav>

    <div class="top-actions">
      <button id="toggle-left-btn" class="btn" type="button" title="Сессии и агенты">Сессии</button>
      <button id="toggle-right-btn" class="btn" type="button" title="Модели и провайдеры">Модели</button>
      <button id="theme-toggle" class="btn-icon" type="button" aria-label="Переключить тему" title="Переключить тему">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
      </button>
    </div>
  </header>

  <main class="workspace">
    <aside id="pane-left" class="pane pane-left">
      <div class="pane-head">
        <span class="pane-title">Сессии HUB</span>
        <button id="new-session-btn" class="btn-primary btn-sm" type="button">+ Новый чат</button>
      </div>
      <div class="pane-scroll">
        <div class="section-block">
          <div class="section-label">Диалоги</div>
          <div id="sessions-list" class="section-block"></div>
        </div>
        <div class="section-block" style="margin-top: 8px; padding-top: 10px; border-top: 1px solid var(--border);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span class="section-label">Агенты</span>
            <button id="add-agent-btn" class="btn btn-sm" type="button">+ Агент</button>
          </div>
          <div id="agents-list" class="section-block"></div>
        </div>
      </div>
    </aside>

    <section class="pane chat-pane">
      <div class="chat-header">
        <div>
          <div class="chat-header-title">
            <span id="active-agent-name">Orchestrator</span>
            <span id="provider-badge" class="badge mono">gemini · gemini-2.5-flash</span>
            <span id="provider-key-badge" class="badge warn">Проверка…</span>
          </div>
          <div class="mono" style="font-size:11px;color:var(--text-muted);margin-top:2px;">
            Сессия: <span id="active-session-id">—</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button id="copy-session-btn" class="btn btn-sm" type="button">Копировать диалог</button>
          <button id="checkpoint-btn" class="btn btn-sm" type="button">Чекпоинт</button>
          <button id="delete-session-btn" class="btn-danger btn-sm" type="button">Удалить чат</button>
        </div>
      </div>

      <div id="messages-list" class="messages">
        <div class="empty-chat">
          <h2>Рабочая зона OneCoreAI-M</h2>
          <p>Выберите агента и модель справа, создайте или откройте HUB-сессию и отправьте сообщение. История сохраняется на сервере в HUB.</p>
          <button id="empty-new-session-btn" class="btn-primary" type="button">Начать новый диалог</button>
        </div>
      </div>

      <form id="chat-form" class="composer">
        <div id="chat-status" class="status-banner" hidden></div>
        <div class="composer-row">
          <textarea id="chat-input" placeholder="Напишите сообщение агенту… (Enter — отправить, Shift+Enter — новая строка)"></textarea>
          <button id="send-btn" class="btn-primary" type="submit" style="height:40px;padding:0 16px;">Отправить</button>
        </div>
        <div class="composer-meta">
          <span>Все запросы выполняются на сервере Main; API-ключи не передаются в браузер.</span>
          <a href="/journal" style="color:var(--accent);font-weight:600;">Открыть полный журнал →</a>
        </div>
      </form>
    </section>

    <aside id="pane-right" class="pane pane-right">
      <div class="pane-head">
        <span class="pane-title">Модели и провайдеры</span>
        <button id="save-config-btn" class="btn-primary btn-sm" type="button">Сохранить</button>
      </div>
      <div class="pane-scroll">
        <div id="config-status" class="status-banner" hidden></div>

        <div class="section-block">
          <div class="section-label">Провайдеры (серверные ключи)</div>
          <div id="providers-list" class="section-block"></div>
        </div>

        <div class="section-block" style="padding-top:10px;border-top:1px solid var(--border);">
          <div class="section-label">Параметры модели</div>
          <div class="field">
            <label for="model-select">Модель (пресет)</label>
            <select id="model-select"></select>
          </div>
          <div class="field">
            <label for="model-custom">Или своя модель (ID)</label>
            <input id="model-custom" type="text" class="mono" placeholder="gemini-2.5-flash" />
          </div>
          <div class="field-row">
            <div class="field">
              <label for="temp-input">Temperature</label>
              <input id="temp-input" type="number" min="0" max="2" step="0.1" />
            </div>
            <div class="field">
              <label for="tokens-input">Max Tokens</label>
              <input id="tokens-input" type="number" min="64" max="32768" step="64" />
            </div>
          </div>
          <div class="field">
            <label for="system-prompt">Системный промпт агента</label>
            <textarea id="system-prompt" rows="6"></textarea>
          </div>
        </div>

        <div class="section-block" style="padding-top:10px;border-top:1px solid var(--border);">
          <div class="section-label">Быстрые ссылки</div>
          <a class="btn" href="/studio/">OneCore Studio</a>
          <a class="btn" href="/ui/">Управление системой</a>
          <a class="btn" href="/journal">Полный журнал и логи</a>
        </div>
      </div>
    </aside>
  </main>
</div>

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
  $('toggle-left-btn').addEventListener('click', () => $('pane-left').classList.toggle('open'));
  $('toggle-right-btn').addEventListener('click', () => $('pane-right').classList.toggle('open'));

  let workspaceConfig = null;
  let providers = [];
  let sessions = [];
  let activeSession = null;
  let sending = false;

  async function copyText(text, btn) {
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
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = ok ? 'Скопировано!' : 'Ошибка';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    }
  }

  function showBanner(el, text, kind = '') {
    el.hidden = !text;
    el.textContent = text;
    el.className = 'status-banner' + (kind ? ' ' + kind : '');
  }

  async function api(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(url, { ...opts, headers, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || data.error || ('HTTP ' + res.status));
    return data;
  }

  function activeAgent() {
    if (!workspaceConfig) return null;
    return workspaceConfig.agents.find(a => a.id === workspaceConfig.activeAgentId) || workspaceConfig.agents[0] || null;
  }

  function activeProviderInfo() {
    if (!workspaceConfig) return null;
    return providers.find(p => p.id === workspaceConfig.activeProvider) || providers[0] || null;
  }

  function renderHeader() {
    const agent = activeAgent();
    const prov = activeProviderInfo();
    $('active-agent-name').textContent = agent ? agent.name : 'Агент';
    const provId = workspaceConfig ? workspaceConfig.activeProvider : 'gemini';
    const modelId = workspaceConfig ? workspaceConfig.activeModel : 'gemini-2.5-flash';
    $('provider-badge').textContent = provId + ' · ' + modelId;
    const keyBadge = $('provider-key-badge');
    if (prov && prov.configured) {
      keyBadge.className = 'badge ok';
      keyBadge.textContent = 'Ключ задан (' + prov.envVar + ')';
    } else if (prov) {
      keyBadge.className = 'badge warn';
      keyBadge.textContent = 'Задайте ' + prov.envVar;
    }
    $('active-session-id').textContent = activeSession ? activeSession.sessionId : 'не выбрана';
  }

  function renderProviders() {
    const wrap = $('providers-list');
    wrap.replaceChildren();
    for (const p of providers) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'provider-card' + (workspaceConfig && workspaceConfig.activeProvider === p.id ? ' active' : '');
      const head = document.createElement('div');
      head.className = 'provider-head';
      const name = document.createElement('span');
      name.textContent = p.name;
      const badge = document.createElement('span');
      badge.className = 'badge ' + (p.configured ? 'ok' : 'warn');
      badge.textContent = p.configured ? 'Активен' : 'Нет ключа';
      head.append(name, badge);
      const env = document.createElement('div');
      env.className = 'provider-env mono';
      env.textContent = p.envVar;
      card.append(head, env);
      card.addEventListener('click', () => {
        if (!workspaceConfig) return;
        workspaceConfig.activeProvider = p.id;
        workspaceConfig.activeModel = p.defaultModel;
        renderProviders();
        syncModelControls();
        renderHeader();
      });
      wrap.append(card);
    }
  }

  function syncModelControls() {
    if (!workspaceConfig) return;
    const prov = activeProviderInfo();
    const select = $('model-select');
    select.replaceChildren();
    const models = prov ? [...prov.models] : [];
    if (workspaceConfig.activeModel && !models.includes(workspaceConfig.activeModel)) {
      models.unshift(workspaceConfig.activeModel);
    }
    for (const m of models) select.add(new Option(m, m));
    select.value = workspaceConfig.activeModel;
    $('model-custom').value = workspaceConfig.activeModel;
    $('temp-input').value = String(workspaceConfig.temperature);
    $('tokens-input').value = String(workspaceConfig.maxTokens);
    $('system-prompt').value = workspaceConfig.systemPrompt || '';
  }

  function renderAgents() {
    const wrap = $('agents-list');
    wrap.replaceChildren();
    if (!workspaceConfig) return;
    for (const a of workspaceConfig.agents) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agent-item' + (workspaceConfig.activeAgentId === a.id ? ' active' : '');
      const top = document.createElement('div');
      top.className = 'item-top';
      const title = document.createElement('span');
      title.textContent = a.name;
      const model = document.createElement('span');
      model.className = 'mono';
      model.style.fontSize = '10px';
      model.style.color = 'var(--text-muted)';
      model.textContent = a.provider;
      top.append(title, model);
      const sub = document.createElement('div');
      sub.className = 'item-sub';
      sub.textContent = a.role;
      btn.append(top, sub);
      btn.addEventListener('click', () => {
        workspaceConfig.activeAgentId = a.id;
        workspaceConfig.activeProvider = a.provider;
        workspaceConfig.activeModel = a.model;
        workspaceConfig.systemPrompt = a.systemPrompt;
        workspaceConfig.temperature = a.temperature;
        workspaceConfig.maxTokens = a.maxTokens;
        renderAgents();
        renderProviders();
        syncModelControls();
        renderHeader();
      });
      wrap.append(btn);
    }
  }

  function renderSessions() {
    const wrap = $('sessions-list');
    wrap.replaceChildren();
    if (sessions.length === 0) {
      const empty = document.createElement('div');
      empty.style.fontSize = '12px';
      empty.style.color = 'var(--text-muted)';
      empty.textContent = 'Диалогов пока нет. Нажмите «+ Новый чат».';
      wrap.append(empty);
      return;
    }
    for (const s of sessions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'session-item' + (activeSession && activeSession.sessionId === s.sessionId ? ' active' : '');
      const top = document.createElement('div');
      top.className = 'item-top';
      const title = document.createElement('span');
      title.textContent = s.taskState?.goal || s.agentId;
      const count = document.createElement('span');
      count.className = 'mono';
      count.style.fontSize = '10px';
      count.style.color = 'var(--text-muted)';
      count.textContent = String((s.conversationContext || []).length) + ' сообщ.';
      top.append(title, count);
      const sub = document.createElement('div');
      sub.className = 'item-sub mono';
      sub.textContent = s.modelId + ' · ' + s.sessionId.slice(0, 14);
      btn.append(top, sub);
      btn.addEventListener('click', () => {
        activeSession = s;
        renderSessions();
        renderMessages();
        renderHeader();
      });
      wrap.append(btn);
    }
  }

  function renderMessages() {
    const wrap = $('messages-list');
    wrap.replaceChildren();
    if (!activeSession) {
      const box = document.createElement('div');
      box.className = 'empty-chat';
      const h2 = document.createElement('h2');
      h2.textContent = 'Рабочая зона OneCoreAI-M';
      const p = document.createElement('p');
      p.textContent = 'Создайте новый диалог с выбранным агентом или откройте существующую HUB-сессию слева.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-primary';
      btn.textContent = 'Начать новый диалог';
      btn.addEventListener('click', () => void createSession());
      box.append(h2, p, btn);
      wrap.append(box);
      return;
    }
    const msgs = activeSession.conversationContext || [];
    if (msgs.length === 0) {
      const box = document.createElement('div');
      box.className = 'empty-chat';
      const h2 = document.createElement('h2');
      h2.textContent = activeSession.agentId + ' · ' + activeSession.modelId;
      const p = document.createElement('p');
      p.textContent = 'Сессия готова. Отправьте первое сообщение ниже.';
      box.append(h2, p);
      wrap.append(box);
      return;
    }
    for (const m of msgs) {
      const card = document.createElement('article');
      card.className = 'msg ' + (m.role || 'system');
      const head = document.createElement('div');
      head.className = 'msg-head';
      const left = document.createElement('span');
      const role = document.createElement('span');
      role.className = 'msg-role';
      role.textContent = m.role === 'user' ? 'Вы' : m.role === 'assistant' ? (activeSession.agentId || 'Агент') : 'Система';
      const ts = document.createElement('span');
      ts.className = 'mono';
      ts.textContent = ' · ' + (m.timestamp ? new Date(m.timestamp).toLocaleTimeString() : '');
      left.append(role, ts);
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-sm';
      copyBtn.textContent = 'Копировать';
      copyBtn.addEventListener('click', () => void copyText(m.content || '', copyBtn));
      head.append(left, copyBtn);
      const body = document.createElement('div');
      body.className = 'msg-body';
      body.textContent = m.content || '';
      card.append(head, body);
      wrap.append(card);
    }
    wrap.scrollTop = wrap.scrollHeight;
  }

  async function loadAll() {
    const [cfgRes, sessRes] = await Promise.all([
      api('/api/workspace/config'),
      api('/api/hub/sessions').catch(() => ({ sessions: [] })),
    ]);
    workspaceConfig = cfgRes.config;
    providers = cfgRes.providers || [];
    sessions = (sessRes.sessions || []).slice().reverse();
    if (activeSession) {
      activeSession = sessions.find(s => s.sessionId === activeSession.sessionId) || sessions[0] || null;
    } else {
      activeSession = sessions[0] || null;
    }
    renderProviders();
    renderAgents();
    syncModelControls();
    renderSessions();
    renderMessages();
    renderHeader();
  }

  async function createSession() {
    try {
      const agent = activeAgent();
      const agentId = agent ? agent.id : 'orchestrator';
      const modelId = workspaceConfig ? workspaceConfig.activeModel : 'gemini-2.5-flash';
      const goal = 'Чат: ' + (agent ? agent.name : agentId);
      const res = await api('/api/hub/sessions', {
        method: 'POST',
        body: JSON.stringify({ agentId, modelId, goal }),
      });
      activeSession = res.session;
      sessions = [res.session, ...sessions.filter(s => s.sessionId !== res.session.sessionId)];
      renderSessions();
      renderMessages();
      renderHeader();
      showBanner($('chat-status'), '');
      $('chat-input').focus();
    } catch (error) {
      showBanner($('chat-status'), 'Не удалось создать сессию HUB: ' + error.message, 'err');
    }
  }

  async function sendMessage() {
    if (sending) return;
    const text = $('chat-input').value.trim();
    if (!text) return;
    sending = true;
    $('send-btn').disabled = true;
    showBanner($('chat-status'), '');
    try {
      if (!activeSession) await createSession();
      if (!activeSession) return;
      $('chat-input').value = '';
      const res = await api('/api/workspace/chat', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activeSession.sessionId,
          message: text,
          agentId: workspaceConfig?.activeAgentId,
          provider: workspaceConfig?.activeProvider,
          model: $('model-custom').value.trim() || workspaceConfig?.activeModel,
          temperature: Number($('temp-input').value),
          maxTokens: Number($('tokens-input').value),
          systemPrompt: $('system-prompt').value,
        }),
      });
      activeSession = res.session;
      sessions = [res.session, ...sessions.filter(s => s.sessionId !== res.session.sessionId)];
      renderSessions();
      renderMessages();
      renderHeader();
      if (res.completion && !res.completion.ok) {
        showBanner($('chat-status'), res.completion.error || 'Ошибка провайдера', 'err');
      } else if (res.completion && !res.completion.configured) {
        showBanner($('chat-status'), 'Сообщение сохранено в HUB. Для живого ответа задайте ключ провайдера в переменных окружения сервера.', '');
      }
    } catch (error) {
      showBanner($('chat-status'), 'Ошибка отправки: ' + error.message, 'err');
    } finally {
      sending = false;
      $('send-btn').disabled = false;
    }
  }

  async function saveConfig() {
    if (!workspaceConfig) return;
    try {
      const model = $('model-custom').value.trim() || $('model-select').value;
      const agentIdx = workspaceConfig.agents.findIndex(a => a.id === workspaceConfig.activeAgentId);
      const updatedAgents = workspaceConfig.agents.map((a, i) => i === agentIdx ? {
        ...a,
        provider: workspaceConfig.activeProvider,
        model,
        temperature: Number($('temp-input').value),
        maxTokens: Number($('tokens-input').value),
        systemPrompt: $('system-prompt').value,
      } : a);
      const res = await api('/api/workspace/config', {
        method: 'PUT',
        body: JSON.stringify({
          activeAgentId: workspaceConfig.activeAgentId,
          activeProvider: workspaceConfig.activeProvider,
          activeModel: model,
          temperature: Number($('temp-input').value),
          maxTokens: Number($('tokens-input').value),
          systemPrompt: $('system-prompt').value,
          agents: updatedAgents,
        }),
      });
      workspaceConfig = res.config;
      providers = res.providers || providers;
      renderProviders();
      renderAgents();
      syncModelControls();
      renderHeader();
      showBanner($('config-status'), 'Настройки сохранены на сервере', 'ok');
      setTimeout(() => showBanner($('config-status'), ''), 2000);
    } catch (error) {
      showBanner($('config-status'), 'Ошибка сохранения: ' + error.message, 'err');
    }
  }

  $('model-select').addEventListener('change', () => {
    $('model-custom').value = $('model-select').value;
    if (workspaceConfig) workspaceConfig.activeModel = $('model-select').value;
    renderHeader();
  });
  $('model-custom').addEventListener('input', () => {
    if (workspaceConfig && $('model-custom').value.trim()) workspaceConfig.activeModel = $('model-custom').value.trim();
    renderHeader();
  });
  $('new-session-btn').addEventListener('click', () => void createSession());
  $('empty-new-session-btn').addEventListener('click', () => void createSession());
  $('save-config-btn').addEventListener('click', () => void saveConfig());
  $('add-agent-btn').addEventListener('click', async () => {
    if (!workspaceConfig) return;
    const name = window.prompt('Имя нового агента:', 'Custom Agent');
    if (!name || !name.trim()) return;
    const role = window.prompt('Роль / назначение агента:', 'Специализированный помощник') || 'Агент';
    const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('agent-' + Date.now());
    workspaceConfig.agents.push({
      id,
      name: name.trim(),
      role: role.trim(),
      provider: workspaceConfig.activeProvider,
      model: workspaceConfig.activeModel,
      systemPrompt: 'Ты — агент ' + name.trim() + '. ' + role.trim(),
      temperature: workspaceConfig.temperature,
      maxTokens: workspaceConfig.maxTokens,
    });
    workspaceConfig.activeAgentId = id;
    await saveConfig();
  });
  $('checkpoint-btn').addEventListener('click', async () => {
    if (!activeSession) return;
    try {
      const res = await api('/api/hub/sessions/' + encodeURIComponent(activeSession.sessionId) + '/checkpoint', {
        method: 'POST',
        body: JSON.stringify({ summary: 'Ручной чекпоинт из рабочей зоны' }),
      });
      activeSession = res.session || activeSession;
      showBanner($('chat-status'), 'Чекпоинт сессии сохранён в HUB', 'ok');
      setTimeout(() => showBanner($('chat-status'), ''), 2000);
    } catch (error) {
      showBanner($('chat-status'), 'Ошибка чекпоинта: ' + error.message, 'err');
    }
  });
  $('delete-session-btn').addEventListener('click', async () => {
    if (!activeSession) return;
    if (!window.confirm('Удалить выбранный диалог из HUB?')) return;
    try {
      const delId = activeSession.sessionId;
      await api('/api/hub/sessions/' + encodeURIComponent(delId), { method: 'DELETE' });
      sessions = sessions.filter(s => s.sessionId !== delId);
      activeSession = sessions[0] || null;
      renderSessions();
      renderMessages();
      renderHeader();
    } catch (error) {
      showBanner($('chat-status'), 'Ошибка удаления: ' + error.message, 'err');
    }
  });
  $('copy-session-btn').addEventListener('click', () => {
    if (!activeSession) return;
    const text = (activeSession.conversationContext || [])
      .map(m => '[' + (m.timestamp || '') + '] ' + (m.role || '').toUpperCase() + ':\n' + (m.content || ''))
      .join('\n\n');
    void copyText(text || ('Пустая сессия ' + activeSession.sessionId), $('copy-session-btn'));
  });
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    void sendMessage();
  });
  $('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  });

  void loadAll().catch((error) => {
    showBanner($('chat-status'), 'Не удалось загрузить рабочую зону: ' + error.message, 'err');
  });
})();
</script>
</body>
</html>`;
}
