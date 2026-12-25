export function agentsPageHtml(): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Экосистема AI-агентов — OneCoreAI-M</title>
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
    --accent-soft: rgba(143, 151, 240, 0.16);
    --ok: #65d8bf;
    --warn: #e5bf7c;
    --err: #f18a9a;
    --brand-gradient: linear-gradient(118deg, #287f79 0%, #5368b8 52%, #7858a8 100%);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: var(--bg); color: var(--text);
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; text-decoration: none; }
  button, input, select, textarea { font: inherit; color: inherit; }
  .mono { font-family: "IBM Plex Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }
  .topbar {
    position: sticky; top: 0; z-index: 20;
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    backdrop-filter: blur(16px); border-bottom: 1px solid var(--border);
  }
  .topbar-inner {
    max-width: 1440px; margin: 0 auto; height: 58px; padding: 0 20px;
    display: flex; align-items: center; justify-content: space-between; gap: 14px;
  }
  .brand { display: inline-flex; align-items: center; gap: 9px; font-size: 14px; font-weight: 700; white-space: nowrap; }
  .brand svg { color: var(--accent); }
  .top-nav { display: flex; align-items: center; gap: 6px; overflow-x: auto; }
  .nav-link { padding: 6px 11px; border-radius: 6px; font-size: 13px; font-weight: 500; color: var(--text-secondary); white-space: nowrap; border: 1px solid transparent; }
  .nav-link:hover { background: var(--surface-subtle); color: var(--text); }
  .nav-link.active { background: var(--accent-soft); color: var(--accent); border-color: var(--border-strong); font-weight: 600; }
  .top-actions { display: flex; align-items: center; gap: 8px; }
  .btn, .btn-primary, .btn-danger {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    height: 32px; padding: 0 11px; border-radius: 6px; font-size: 12px; font-weight: 600;
    cursor: pointer; border: 1px solid var(--border); background: var(--surface); color: var(--text); white-space: nowrap;
  }
  .btn:hover { background: var(--surface-subtle); border-color: var(--border-strong); }
  .btn-primary { background: var(--brand-gradient); border-color: transparent; color: #fff; }
  .btn-danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, var(--border)); }
  .btn-sm { height: 26px; padding: 0 9px; font-size: 11px; }
  .container { max-width: 1440px; margin: 0 auto; padding: 20px 20px 48px; display: flex; flex-direction: column; gap: 16px; }
  .hero h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .hero p { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
  .stat { background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 12px 14px; box-shadow: var(--shadow-soft); }
  .stat-k { font-size: 11px; color: var(--text-muted); }
  .stat-v { font-size: 20px; font-weight: 700; margin-top: 2px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 6px; background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 8px; }
  .tab { padding: 6px 10px; border-radius: 6px; border: 1px solid transparent; background: transparent; font-size: 12px; font-weight: 600; color: var(--text-secondary); cursor: pointer; }
  .tab:hover { background: var(--surface-subtle); }
  .tab.active { background: var(--accent); color: #fff; }
  .panel { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 16px; box-shadow: var(--shadow-soft); }
  .panel h2 { margin: 0 0 10px; font-size: 15px; font-weight: 700; }
  .grid-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
  .card { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 7px; }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .card-title { font-size: 13px; font-weight: 700; }
  .badge { font-size: 10px; font-weight: 700; text-transform: uppercase; padding: 2px 6px; border-radius: 4px; border: 1px solid var(--border); color: var(--text-secondary); }
  .badge.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }
  .badge.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 40%, var(--border)); }
  .badge.err { color: var(--err); border-color: color-mix(in srgb, var(--err) 40%, var(--border)); }
  .meta { font-size: 11px; color: var(--text-secondary); line-height: 1.45; }
  .form-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
  input[type="text"], input[type="number"], select, textarea {
    padding: 7px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); font-size: 12px;
  }
  input[type="text"], textarea { min-width: 220px; }
  textarea { width: 100%; min-height: 76px; resize: vertical; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 11px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
  pre { margin: 8px 0 0; padding: 10px; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; font-size: 11px; overflow: auto; max-height: 260px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .toast { position: fixed; right: 20px; bottom: 20px; padding: 9px 14px; border-radius: 8px; background: var(--text); color: var(--surface); font-size: 12px; font-weight: 600; z-index: 50; }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="/">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2"/><rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55"/><rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55"/><rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor"/></svg>
      <span>OneCoreAI-M</span>
    </a>
    <nav class="top-nav">
      <a class="nav-link" href="/chat">1. Чат</a>
      <a class="nav-link" href="/studio/">2. OneCore Studio</a>
      <a class="nav-link" href="/ui/">3. Система</a>
      <a class="nav-link" href="/journal">4. Журнал</a>
      <a class="nav-link active" href="/agents">5. Агенты</a>
      <a class="nav-link" href="/roadmap">6. Дорожная карта</a>
    </nav>
    <div class="top-actions">
      <button id="refresh-btn" class="btn" type="button">Обновить</button>
      <button id="theme-btn" class="btn" type="button">Тема</button>
    </div>
  </div>
</header>

<main class="container">
  <section class="hero">
    <h1>Экосистема AI-агентов</h1>
    <p>Единый контур управления: агенты (включая BuilderProjectInterface), оркестратор, маршрутизатор моделей, инструменты, Approval Tickets, Context Builder, память, знания, навыки, задачи, MCP, планировщик и оценка качества.</p>
  </section>

  <section id="stats" class="stats"></section>
  <section id="tabs" class="tabs"></section>
  <section id="workspace" class="panel">Загрузка модулей экосистемы…</section>
</main>
<div id="toast" class="toast" hidden></div>

<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  try { if (localStorage.getItem('onecore-theme-v2') === 'dark') root.dataset.theme = 'dark'; } catch {}
  $('theme-btn').addEventListener('click', () => {
    const dark = root.dataset.theme !== 'dark';
    if (dark) root.dataset.theme = 'dark'; else delete root.dataset.theme;
    try { localStorage.setItem('onecore-theme-v2', dark ? 'dark' : 'light'); } catch {}
  });

  const TABS = [
    ['agents', 'Агенты'],
    ['orchestrator', 'Оркестратор'],
    ['models', 'Модели и Router'],
    ['tools', 'Инструменты'],
    ['permissions', 'Права & Tickets'],
    ['context', 'Context Builder'],
    ['tasks', 'Задачи'],
    ['memory', 'Память (6 scope)'],
    ['knowledge', 'База знаний'],
    ['skills', 'Навыки (SKILL.md)'],
    ['integrations', 'MCP Интеграции'],
    ['scheduler', 'Планировщик'],
    ['evaluation', 'Оценка & QA'],
    ['interaction', 'Уведомления & Голос'],
  ];

  let activeTab = 'agents';
  let data = null;
  let lastOutput = null;

  const toast = (msg) => {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 2200);
  };

  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = String(v);
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    for (const c of children) if (c) node.append(c);
    return node;
  };

  const post = async (url, body) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error?.message || json.error || ('HTTP ' + res.status));
    return json;
  };

  const load = async () => {
    try {
      const res = await fetch('/api/ecosystem/overview', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      data = await res.json();
      render();
    } catch (err) {
      $('workspace').textContent = 'Ошибка загрузки: ' + err.message;
    }
  };

  const renderStats = () => {
    if (!data) return;
    const pendingTickets = (data.permissions?.tickets || []).filter(t => t.status === 'pending').length;
    const configuredProviders = (data.models?.providers || []).filter(p => p.configured).length;
    const items = [
      ['Агенты', (data.agents || []).length],
      ['Провайдеры (ключ задан)', configuredProviders + ' / ' + (data.models?.providers || []).length],
      ['Инструменты', (data.tools || []).length],
      ['Ожидают Approval Ticket', pendingTickets],
      ['Задачи / Прогоны', (data.tasks || []).length + ' / ' + (data.orchestrator?.runs || []).length],
      ['Память / Знания', (data.memory || []).length + ' / ' + (data.knowledge || []).length],
      ['Навыки / MCP', (data.skills || []).length + ' / ' + (data.integrations || []).length],
      ['Оценка качества', (data.evaluation?.successRate ?? 100) + '% OK'],
    ];
    $('stats').replaceChildren(...items.map(([k, v]) =>
      el('div', { class: 'stat' }, [el('div', { class: 'stat-k', text: k }), el('div', { class: 'stat-v mono', text: v })])
    ));
  };

  const renderTabs = () => {
    $('tabs').replaceChildren(...TABS.map(([id, label]) =>
      el('button', { type: 'button', class: 'tab' + (activeTab === id ? ' active' : ''), text: label, onclick: () => { activeTab = id; lastOutput = null; renderWorkspace(); renderTabs(); } })
    ));
  };

  const renderWorkspace = () => {
    const host = $('workspace');
    if (!data) return;
    const nodes = [];
    const appendOutput = () => { if (lastOutput) nodes.push(el('pre', { class: 'mono', text: typeof lastOutput === 'string' ? lastOutput : JSON.stringify(lastOutput, null, 2) })); };

    if (activeTab === 'agents') {
      nodes.push(el('h2', { text: 'Реестр агентов и запуск' }));
      const nameIn = el('input', { type: 'text', placeholder: 'Имя нового агента' });
      const roleSel = el('select', {}, ['custom','researcher','analyst','architect','developer','reviewer','qa','builder_interface'].map(r => el('option', { value: r, text: r })));
      const promptIn = el('input', { type: 'text', placeholder: 'Краткая инструкция', style: 'flex:1' });
      nodes.push(el('div', { class: 'form-row' }, [
        nameIn, roleSel, promptIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Создать агента', onclick: async () => {
          try {
            await post('/api/ecosystem/agents/create', { name: nameIn.value, role: roleSel.value, systemPrompt: promptIn.value });
            toast('Агент создан'); await load();
          } catch (e) { toast('Ошибка: ' + e.message); }
        }}),
      ]));
      const cards = (data.agents || []).map(a => el('div', { class: 'card' }, [
        el('div', { class: 'card-head' }, [
          el('span', { class: 'card-title', text: a.name }),
          el('span', { class: 'badge ' + (a.state === 'error' ? 'err' : a.state === 'paused' || a.state === 'stopped' ? 'warn' : 'ok'), text: a.state }),
        ]),
        el('div', { class: 'meta mono', text: 'id=' + a.agentId + ' · role=' + a.role + ' · profile=' + a.profile + ' · mode=' + a.mode }),
        el('div', { class: 'meta', text: a.description || a.systemPrompt.slice(0, 110) }),
        el('div', { class: 'meta mono', text: 'tools: ' + (a.capabilities?.allowedTools || []).join(', ') }),
        el('div', { class: 'form-row', style: 'margin:4px 0 0' }, [
          el('button', { class: 'btn btn-sm', type: 'button', text: 'Тест запуска', onclick: async () => {
            try {
              const res = await post('/api/ecosystem/agents/execute', { agentId: a.agentId, message: 'Коротко опиши свою роль и доступные инструменты.' });
              lastOutput = res.result; toast('Запуск выполнен'); await load();
            } catch (e) { toast('Ошибка: ' + e.message); }
          }}),
          el('button', { class: 'btn btn-sm', type: 'button', text: a.state === 'paused' ? 'Возобновить' : 'Пауза', onclick: async () => {
            try {
              await post('/api/ecosystem/agents/lifecycle', { agentId: a.agentId, state: a.state === 'paused' ? 'idle' : 'paused' });
              await load();
            } catch (e) { toast('Ошибка: ' + e.message); }
          }}),
        ]),
      ]));
      nodes.push(el('div', { class: 'grid-cards' }, cards));
      appendOutput();
    } else if (activeTab === 'orchestrator') {
      nodes.push(el('h2', { text: 'Оркестратор (Manager владеет итоговым решением, Dispatcher не финализирует задачу)' }));
      const goalIn = el('input', { type: 'text', placeholder: 'Цель многоагентной задачи…', style: 'flex:1' });
      nodes.push(el('div', { class: 'form-row' }, [
        goalIn,
        el('button', { class: 'btn', type: 'button', text: 'Создать DAG-план', onclick: async () => {
          try { const r = await post('/api/ecosystem/orchestrator/plan', { goal: goalIn.value || 'Проверить архитектуру OneCoreAI-M' }); lastOutput = r.run; toast('План создан'); await load(); } catch (e) { toast(e.message); }
        }}),
        el('button', { class: 'btn-primary', type: 'button', text: 'Спланировать и выполнить', onclick: async () => {
          try { const r = await post('/api/ecosystem/orchestrator/run', { goal: goalIn.value || 'Проверить архитектуру OneCoreAI-M' }); lastOutput = r.run; toast('Прогон завершён'); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      const rows = (data.orchestrator?.runs || []).map(r => el('tr', {}, [
        el('td', { class: 'mono', text: r.runId }),
        el('td', { text: r.goal }),
        el('td', { text: r.status }),
        el('td', { class: 'mono', text: r.finalizedByAgentId || '—' }),
        el('td', {}, [
          el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: 'Отменить', onclick: async () => {
            try { await post('/api/ecosystem/orchestrator/cancel', { runId: r.runId }); await load(); } catch (e) { toast(e.message); }
          }}),
        ]),
      ]));
      nodes.push(el('table', {}, [el('thead', {}, [el('tr', {}, ['Run ID', 'Цель', 'Статус', 'Финализировал', ''].map(t => el('th', { text: t })))]), el('tbody', {}, rows)]));
      appendOutput();
    } else if (activeTab === 'models') {
      nodes.push(el('h2', { text: 'Провайдеры моделей (ключи хранятся только в env на сервере)' }));
      nodes.push(el('div', { class: 'grid-cards' }, (data.models?.providers || []).map(p => el('div', { class: 'card' }, [
        el('div', { class: 'card-head' }, [
          el('span', { class: 'card-title', text: p.name }),
          el('span', { class: 'badge ' + (p.configured ? 'ok' : 'warn'), text: p.configured ? 'настроен' : 'нет ключа' }),
        ]),
        el('div', { class: 'meta mono', text: 'env: ' + p.envVar + ' · default: ' + p.defaultModel }),
        el('div', { class: 'meta', text: p.description }),
      ]))));
      const profSel = el('select', {}, ['lightweight', 'standard', 'strong'].map(x => el('option', { value: x, text: x })));
      const taskSel = el('select', {}, ['chat', 'routing', 'planning', 'coding', 'review', 'qa', 'builder'].map(x => el('option', { value: x, text: x })));
      nodes.push(el('div', { class: 'form-row', style: 'margin-top:14px' }, [
        profSel, taskSel,
        el('button', { class: 'btn-primary', type: 'button', text: 'Проверить маршрут Router', onclick: async () => {
          try { const r = await post('/api/ecosystem/models/route', { profile: profSel.value, taskKind: taskSel.value }); lastOutput = r.decision; renderWorkspace(); } catch (e) { toast(e.message); }
        }}),
      ]));
      appendOutput();
    } else if (activeTab === 'tools') {
      nodes.push(el('h2', { text: 'Инструменты платформы (включая реальные адаптеры Builder)' }));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Имя', 'Категория', 'Риск', 'Режим', 'Источник', 'Описание'].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.tools || []).map(t => el('tr', {}, [
          el('td', { class: 'mono', text: t.name }),
          el('td', { text: t.category }),
          el('td', {}, [el('span', { class: 'badge ' + (t.riskLevel === 'critical' || t.riskLevel === 'high' ? 'err' : t.riskLevel === 'medium' ? 'warn' : 'ok'), text: t.riskLevel })]),
          el('td', { class: 'mono', text: t.requiredMode }),
          el('td', { text: t.source }),
          el('td', { text: t.description }),
        ]))),
      ]));
      const toolSel = el('select', {}, (data.tools || []).map(t => el('option', { value: t.name, text: t.name })));
      const inputIn = el('input', { type: 'text', value: '{}', style: 'flex:1', class: 'mono' });
      const modeSel = el('select', {}, ['chat', 'plan', 'act'].map(m => el('option', { value: m, text: 'mode=' + m })));
      nodes.push(el('div', { class: 'form-row', style: 'margin-top:12px' }, [
        toolSel, modeSel, inputIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Выполнить инструмент', onclick: async () => {
          try { const r = await post('/api/ecosystem/tools/execute', { toolName: toolSel.value, mode: modeSel.value, input: JSON.parse(inputIn.value || '{}') }); lastOutput = r.result; renderWorkspace(); } catch (e) { toast(e.message); }
        }}),
      ]));
      appendOutput();
    } else if (activeTab === 'permissions') {
      nodes.push(el('h2', { text: 'Политика безопасности и одноразовые Approval Tickets' }));
      const modeSel = el('select', {}, ['chat', 'plan', 'act'].map(m => el('option', { value: m, text: m, ...(data.permissions?.policy?.defaultMode === m ? { selected: 'selected' } : {}) })));
      nodes.push(el('div', { class: 'form-row' }, [
        el('span', { class: 'meta', text: 'Режим по умолчанию:' }), modeSel,
        el('button', { class: 'btn', type: 'button', text: 'Сохранить политику', onclick: async () => {
          try { await post('/api/ecosystem/permissions/policy', { defaultMode: modeSel.value }); toast('Политика сохранена'); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('h2', { text: 'Approval Tickets (агент не может подтверждать собственные тикеты)' }));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Ticket', 'Инициатор', 'Действие', 'Риск', 'Статус', ''].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.permissions?.tickets || []).map(t => el('tr', {}, [
          el('td', { class: 'mono', text: t.ticketId }),
          el('td', { class: 'mono', text: t.requesterId }),
          el('td', { class: 'mono', text: t.action + (t.toolName ? ' / ' + t.toolName : '') }),
          el('td', { text: t.riskLevel }),
          el('td', { text: t.status }),
          el('td', {}, t.status === 'pending' ? [
            el('button', { class: 'btn btn-sm', type: 'button', text: 'Одобрить', onclick: async () => { try { await post('/api/ecosystem/permissions/approval/decide', { ticketId: t.ticketId, approve: true }); await load(); } catch (e) { toast(e.message); } } }),
            el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: 'Отклонить', onclick: async () => { try { await post('/api/ecosystem/permissions/approval/decide', { ticketId: t.ticketId, approve: false }); await load(); } catch (e) { toast(e.message); } } }),
          ] : []),
        ]))),
      ]));
    } else if (activeTab === 'context') {
      nodes.push(el('h2', { text: 'Предпросмотр единого Context Builder' }));
      const msgIn = el('input', { type: 'text', value: 'Покажи ограничения архитектуры и инструменты Builder', style: 'flex:1' });
      const agentSel = el('select', {}, (data.agents || []).map(a => el('option', { value: a.agentId, text: a.name })));
      nodes.push(el('div', { class: 'form-row' }, [
        agentSel, msgIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Собрать контекст', onclick: async () => {
          try {
            const ag = (data.agents || []).find(x => x.agentId === agentSel.value) || { agentId: 'manager', role: 'manager' };
            const r = await post('/api/ecosystem/context/build', { agentId: ag.agentId, agentName: ag.name, role: ag.role, userMessage: msgIn.value, mode: ag.mode || 'chat', allowedToolNames: ag.capabilities?.allowedTools || [] });
            lastOutput = r.context; renderWorkspace();
          } catch (e) { toast(e.message); }
        }}),
      ]));
      appendOutput();
    } else if (activeTab === 'tasks') {
      nodes.push(el('h2', { text: 'Задачи и операции (иерархия operationId / parentOperationId)' }));
      const titleIn = el('input', { type: 'text', placeholder: 'Новая задача…', style: 'flex:1' });
      nodes.push(el('div', { class: 'form-row' }, [
        titleIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Создать задачу', onclick: async () => {
          try { await post('/api/ecosystem/tasks/create', { title: titleIn.value || 'Проверить статус модулей' }); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['ID', 'Задача', 'Исполнитель', 'Приоритет', 'Статус', 'Прогресс', ''].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.tasks || []).map(t => el('tr', {}, [
          el('td', { class: 'mono', text: t.operationId }),
          el('td', { text: t.title }),
          el('td', { class: 'mono', text: t.assigneeAgentId || '—' }),
          el('td', { text: t.priority }),
          el('td', { text: t.status }),
          el('td', { class: 'mono', text: t.progress + '%' }),
          el('td', {}, [el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: 'Отмена', onclick: async () => { await post('/api/ecosystem/tasks/cancel', { operationId: t.operationId }); await load(); } })]),
        ]))),
      ]));
    } else if (activeTab === 'memory') {
      nodes.push(el('h2', { text: 'Структурированная память (отдельно от истории чата HUB)' }));
      const scopeSel = el('select', {}, ['global','agent','role','project','session','task'].map(s => el('option', { value: s, text: s })));
      const keyIn = el('input', { type: 'text', placeholder: 'Ключ' });
      const valIn = el('input', { type: 'text', placeholder: 'Значение факта', style: 'flex:1' });
      nodes.push(el('div', { class: 'form-row' }, [
        scopeSel, keyIn, valIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Сохранить', onclick: async () => {
          try { await post('/api/ecosystem/memory/save', { scope: scopeSel.value, key: keyIn.value, content: valIn.value }); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Scope', 'Ключ', 'Содержимое', 'Источник', ''].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.memory || []).map(m => el('tr', {}, [
          el('td', { class: 'mono', text: m.scope }),
          el('td', { class: 'mono', text: m.key }),
          el('td', { text: m.content }),
          el('td', { class: 'mono', text: m.source }),
          el('td', {}, [
            el('button', { class: 'btn btn-sm', type: 'button', text: '→ global', onclick: async () => { await post('/api/ecosystem/memory/promote', { memoryId: m.memoryId, targetScope: 'global' }); await load(); } }),
            el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: 'Удалить', onclick: async () => { await post('/api/ecosystem/memory/delete', { memoryId: m.memoryId }); await load(); } }),
          ]),
        ]))),
      ]));
    } else if (activeTab === 'knowledge') {
      nodes.push(el('h2', { text: 'Утверждённая база знаний (отдельно от памяти)' }));
      const titleIn = el('input', { type: 'text', placeholder: 'Заголовок документа' });
      const slugIn = el('input', { type: 'text', placeholder: 'slug-dokumenta' });
      const contentIn = el('textarea', { placeholder: 'Текст инструкции, политики или регламента…' });
      nodes.push(el('div', { class: 'form-row' }, [titleIn, slugIn]), contentIn, el('div', { class: 'form-row', style: 'margin-top:8px' }, [
        el('button', { class: 'btn-primary', type: 'button', text: 'Добавить черновик', onclick: async () => {
          try { await post('/api/ecosystem/knowledge/upsert', { title: titleIn.value, slug: slugIn.value || titleIn.value.toLowerCase(), category: 'procedure', content: contentIn.value }); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('div', { class: 'grid-cards' }, (data.knowledge || []).map(d => el('div', { class: 'card' }, [
        el('div', { class: 'card-head' }, [el('span', { class: 'card-title', text: d.title }), el('span', { class: 'badge ' + (d.status === 'approved' ? 'ok' : 'warn'), text: d.status + ' v' + d.version })]),
        el('div', { class: 'meta mono', text: d.category + ' · ' + d.provenance }),
        el('div', { class: 'meta', text: d.content }),
        d.status !== 'approved' ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Утвердить', onclick: async () => { await post('/api/ecosystem/knowledge/approve', { docId: d.docId }); await load(); } }) : null,
      ]))));
    } else if (activeTab === 'skills') {
      nodes.push(el('h2', { text: 'Навыки (SKILL.md — только инструкции, никогда не выдают права)' }));
      const mdIn = el('textarea', { class: 'mono', placeholder: '---\\nname: my-skill\\ndescription: ...\\n---\\nИнструкции навыка' });
      nodes.push(mdIn, el('div', { class: 'form-row', style: 'margin-top:8px' }, [
        el('button', { class: 'btn-primary', type: 'button', text: 'Импортировать SKILL.md', onclick: async () => {
          try { await post('/api/ecosystem/skills/import', { markdown: mdIn.value }); toast('Навык импортирован'); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('div', { class: 'grid-cards' }, (data.skills || []).map(s => el('div', { class: 'card' }, [
        el('div', { class: 'card-head' }, [el('span', { class: 'card-title', text: s.name + ' v' + s.version }), el('span', { class: 'badge ' + (s.enabled ? 'ok' : 'warn'), text: s.enabled ? s.trust : 'выкл' })]),
        el('div', { class: 'meta', text: s.description }),
        el('button', { class: 'btn btn-sm', type: 'button', text: s.enabled ? 'Отключить' : 'Включить', onclick: async () => { await post('/api/ecosystem/skills/toggle', { skillId: s.skillId, enabled: !s.enabled }); await load(); } }),
      ]))));
    } else if (activeTab === 'integrations') {
      nodes.push(el('h2', { text: 'Интеграции и MCP-серверы (хранятся только имена env-переменных)' }));
      const nameIn = el('input', { type: 'text', placeholder: 'Имя MCP сервера' });
      const epIn = el('input', { type: 'text', placeholder: 'https://example.com/mcp', style: 'flex:1' });
      const envIn = el('input', { type: 'text', placeholder: 'MCP_API_TOKEN (имя env)' });
      nodes.push(el('div', { class: 'form-row' }, [
        nameIn, epIn, envIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Зарегистрировать MCP', onclick: async () => {
          try { await post('/api/ecosystem/integrations/register', { name: nameIn.value, transport: 'http', endpoint: epIn.value, secretEnvVars: envIn.value ? [envIn.value] : [] }); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Сервер', 'Транспорт', 'Health', 'Env ссылки', ''].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.integrations || []).map(s => el('tr', {}, [
          el('td', { text: s.name }),
          el('td', { class: 'mono', text: s.transport }),
          el('td', { text: s.healthStatus }),
          el('td', { class: 'mono', text: (s.secretEnvVars || []).join(', ') || '—' }),
          el('td', {}, [
            el('button', { class: 'btn btn-sm', type: 'button', text: 'Проверить', onclick: async () => { await post('/api/ecosystem/integrations/inspect', { serverId: s.serverId }); await load(); } }),
            el('button', { class: 'btn btn-sm', type: 'button', text: s.enabled ? 'Выкл' : 'Вкл', onclick: async () => { await post('/api/ecosystem/integrations/toggle', { serverId: s.serverId, enabled: !s.enabled }); await load(); } }),
          ]),
        ]))),
      ]));
    } else if (activeTab === 'scheduler') {
      nodes.push(el('h2', { text: 'Планировщик заданий (диспетчеризует через Tasks и Orchestrator)' }));
      const nameIn = el('input', { type: 'text', placeholder: 'Имя расписания' });
      const goalIn = el('input', { type: 'text', placeholder: 'Цель задачи…', style: 'flex:1' });
      nodes.push(el('div', { class: 'form-row' }, [
        nameIn, goalIn,
        el('button', { class: 'btn-primary', type: 'button', text: 'Создать (interval 60с)', onclick: async () => {
          try { await post('/api/ecosystem/scheduler/create', { name: nameIn.value, kind: 'interval', intervalMs: 60000, goal: goalIn.value }); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Имя', 'Тип', 'Статус', 'Запусков', ''].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.scheduler || []).map(j => el('tr', {}, [
          el('td', { text: j.name }),
          el('td', { class: 'mono', text: j.kind }),
          el('td', { text: j.status }),
          el('td', { class: 'mono', text: String(j.runCount) }),
          el('td', {}, [
            el('button', { class: 'btn btn-sm', type: 'button', text: 'Запустить', onclick: async () => { await post('/api/ecosystem/scheduler/trigger', { jobId: j.jobId }); toast('Задача отправлена'); await load(); } }),
            el('button', { class: 'btn btn-sm', type: 'button', text: j.status === 'paused' ? 'Возобновить' : 'Пауза', onclick: async () => { await post('/api/ecosystem/scheduler/toggle', { jobId: j.jobId, action: j.status === 'paused' ? 'resume' : 'pause' }); await load(); } }),
          ]),
        ]))),
      ]));
    } else if (activeTab === 'evaluation') {
      const ev = data.evaluation || {};
      nodes.push(el('h2', { text: 'Наблюдаемость и оценка качества (Evaluation & QA)' }));
      nodes.push(el('div', { class: 'form-row' }, [
        el('button', { class: 'btn-primary', type: 'button', text: 'Запустить оценку качества', onclick: async () => {
          try { const r = await post('/api/ecosystem/evaluation/run', { subject: 'all-agents' }); lastOutput = r.report; toast('Оценка завершена'); await load(); } catch (e) { toast(e.message); }
        }}),
      ]));
      nodes.push(el('div', { class: 'meta mono', text: 'Трассировок: ' + (ev.totalTraces || 0) + ' · Успешность: ' + (ev.successRate ?? 100) + '% · Средняя задержка: ' + (ev.avgLatencyMs || 0) + ' мс · Заблокировано: ' + (ev.blockedCalls || 0) }));
      nodes.push(el('div', { style: 'margin-top:10px' }, (ev.recommendations || []).map(r => el('div', { class: 'meta', text: '• ' + r }))));
      appendOutput();
    } else if (activeTab === 'interaction') {
      const v = data.interaction?.voice || {};
      nodes.push(el('h2', { text: 'Уведомления и настройки голоса' }));
      nodes.push(el('div', { class: 'card', style: 'margin-bottom:12px' }, [
        el('div', { class: 'card-title', text: 'Голосовые настройки (честный статус без эмуляции оборудования)' }),
        el('div', { class: 'meta', text: v.note || '' }),
        el('div', { class: 'form-row', style: 'margin:8px 0 0' }, [
          el('button', { class: 'btn', type: 'button', text: v.enabled ? 'Выключить голос' : 'Включить голос (Web Speech)', onclick: async () => {
            await post('/api/ecosystem/interaction/voice', { enabled: !v.enabled }); await load();
          }}),
        ]),
      ]));
      nodes.push(el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Уровень', 'Заголовок', 'Сообщение', ''].map(t => el('th', { text: t })))]),
        el('tbody', {}, (data.interaction?.notifications || []).map(n => el('tr', {}, [
          el('td', { text: n.severity }),
          el('td', { text: n.title }),
          el('td', { text: n.message }),
          el('td', {}, !n.acknowledged ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Прочитано', onclick: async () => { await post('/api/ecosystem/interaction/ack', { notificationId: n.notificationId }); await load(); } }) : el('span', { class: 'meta', text: 'ok' })),
        ]))),
      ]));
    }

    host.replaceChildren(...nodes);
  };

  const render = () => { renderStats(); renderTabs(); renderWorkspace(); };
  $('refresh-btn').addEventListener('click', () => void load());
  renderTabs();
  void load();
})();
</script>
</body>
</html>`;
}
