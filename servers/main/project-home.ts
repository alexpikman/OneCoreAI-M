export function projectHomeHtml(initialProjectId = ''): string {
  const safeInitialId = JSON.stringify(initialProjectId);

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Главная проекта — OneCore Studio</title>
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
    --err: #cf6477;

    --accent-teal: #68c9bd;
    --accent-violet: #a78be8;
    --brand-gradient: linear-gradient(118deg, #72cfc2 0%, #8298ed 52%, #ad8de8 100%);
    --brand-gradient-soft: linear-gradient(118deg, rgba(114,207,194,.17), rgba(130,152,237,.14) 52%, rgba(173,141,232,.16));
    --shadow-soft: 0 12px 34px rgba(72, 105, 132, .09);
    --left-width: 240px;
    --right-width: 260px;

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
    --err: #f18a9a;
    --brand-gradient: linear-gradient(118deg, #287f79 0%, #5368b8 52%, #7858a8 100%);
    --brand-gradient-soft: linear-gradient(118deg, rgba(104,201,189,.13), rgba(130,152,237,.13) 52%, rgba(173,141,232,.14));
  }

  * {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }

  a {
    color: inherit;
    text-decoration: none;
  }

  button,
  input,
  select {
    font: inherit;
  }

  .mono {
    font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    font-variant-numeric: tabular-nums;
  }

  .topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  .topbar-inner {
    max-width: 1440px;
    margin: 0 auto;
    min-height: 58px;
    padding: 8px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .top-left {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }

  .brand svg {
    color: var(--accent);
    flex-shrink: 0;
  }

  .sep {
    color: var(--text-muted);
  }

  .project-select {
    min-width: 180px;
    max-width: 300px;
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
  }

  .top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 34px;
    padding: 0 14px;
    border: 1px solid var(--accent);
    border-radius: 6px;
    background: var(--accent);
    color: #ffffff;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.15s ease;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }

  .btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }

  .btn-secondary:hover {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  .btn-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
  }

  .shell {
    max-width: 1440px;
    margin: 0 auto;
    padding: 24px;
  }

  .auth-card,
  .empty-card {
    max-width: 520px;
    margin: 48px auto;
    padding: 28px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
  }

  .auth-card h1,
  .empty-card h1 {
    margin: 0 0 8px;
    font-size: 20px;
    font-weight: 700;
  }

  .auth-card p,
  .empty-card p {
    margin: 0 0 18px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .field {
    display: grid;
    gap: 6px;
    margin-bottom: 14px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field input {
    height: 38px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    color: var(--text);
    font-size: 14px;
  }

  .error-text {
    margin: 12px 0 0;
    font-size: 12px;
    color: var(--err);
  }

  /* 5-region composed layout */
  .page-regions {
    display: grid;
    gap: 16px;
  }

  .region-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 18px 22px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
  }

  .middle-grid {
    display: grid;
    grid-template-columns: var(--left-width) minmax(0, 1fr) var(--right-width);
    gap: 16px;
    align-items: start;
  }

  .middle-grid.no-left {
    grid-template-columns: minmax(0, 1fr) var(--right-width);
  }

  .middle-grid.no-right {
    grid-template-columns: var(--left-width) minmax(0, 1fr);
  }

  .middle-grid.center-only {
    grid-template-columns: minmax(0, 1fr);
  }

  .region-column {
    display: grid;
    gap: 16px;
    min-width: 0;
  }

  .region-bottom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 20px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .block-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 20px 22px;
  }

  .block-card.hero-block {
    padding: 28px;
  }

  .block-card.studio-block {
    background: var(--accent-soft);
    border-color: var(--border-strong);
  }

  .region-top .block-card {
    padding: 0;
    border: none;
    background: transparent;
  }

  .region-bottom .block-card {
    padding: 0;
    border: none;
    background: transparent;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
  }

  .block-type {
    font-size: 11px;
    color: var(--accent);
    margin-bottom: 6px;
  }

  .block-title {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text);
  }

  .hero-block .block-title {
    font-size: clamp(1.5rem, 2.5vw, 2.1rem);
    line-height: 1.15;
  }

  .block-subtitle {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--text-muted);
  }

  .block-desc {
    margin: 10px 0 0;
    font-size: 14px;
    color: var(--text-secondary);
  }

  .block-items {
    margin: 14px 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 8px;
  }

  .block-items li {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .nav-link-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    font-size: 13px;
    font-weight: 500;
    color: var(--text);
    transition: border-color 0.15s ease;
  }

  .nav-link-row:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .block-actions {
    margin-top: 16px;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .children-stack {
    margin-top: 16px;
    padding-left: 14px;
    border-left: 1px solid var(--border-strong);
    display: grid;
    gap: 12px;
  }

  .extra-props {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--border);
    display: grid;
    gap: 6px;
    font-size: 12px;
  }

  .extra-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    color: var(--text-secondary);
  }

  @media (max-width: 1024px) {
    .middle-grid,
    .middle-grid.no-left,
    .middle-grid.no-right {
      grid-template-columns: 1fr;
    }

    .topbar-inner {
      flex-wrap: wrap;
    }
  }

  body { background: radial-gradient(ellipse at 4% 0%, rgba(112,207,194,.15), transparent 32%), radial-gradient(ellipse at 96% 5%, rgba(167,139,232,.14), transparent 34%), var(--bg); }
  .topbar { background: color-mix(in srgb, var(--surface) 82%, transparent); backdrop-filter: blur(18px); }
  .block-card { box-shadow: var(--shadow-soft); border-color: rgba(190,211,218,.8); }
  .block-card.hero-block { background: linear-gradient(125deg, rgba(114,207,194,.16), rgba(130,152,237,.15) 55%, rgba(173,141,232,.17)), var(--surface); }
  .block-card.studio-block { background: linear-gradient(125deg, rgba(130,152,237,.14), rgba(173,141,232,.15)), var(--surface); }
  .btn-primary { background: var(--brand-gradient); border-color: transparent; box-shadow: 0 7px 18px rgba(117,143,218,.2); }
  .btn-primary:hover { filter: saturate(1.08) brightness(.98); }
  .btn-secondary { background: rgba(255,255,255,.82); }

</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="top-left">
        <a class="brand" href="/">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" />
            <rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55" />
            <rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55" />
            <rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor" />
          </svg>
          <span>OneCoreAI-M</span>
        </a>
        <span class="sep">/</span>
        <select id="project-switcher" class="project-select" aria-label="Выбор проекта">
          <option value="">Загрузка проектов…</option>
        </select>
      </div>

      <div class="top-actions">
        <button id="scaffold-home-btn" class="btn-secondary" type="button" hidden>Сформировать главную</button>
        <a class="btn-secondary" href="/chat">Чат</a>
        <a id="open-studio-btn" class="btn-primary" href="/studio/">Перейти в OneCore Studio</a>
        <a class="btn-secondary" href="/ui/?tab=projects">Управление системой</a>
        <a class="btn-secondary" href="/journal">Журнал</a>
        <button id="theme-toggle" class="btn-icon" type="button" title="Переключить тему" aria-label="Переключить тему">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
        </button>
      </div>
    </div>
  </header>

  <main class="shell" id="app-root">
    <div class="empty-card">
      <h1>Загрузка проекта…</h1>
      <p>Проверяем сессию Main и загружаем структуру главной страницы.</p>
    </div>
  </main>

  <script>
    (() => {
      const initialProjectId = ${safeInitialId};
      const root = document.documentElement;
      const appRoot = document.getElementById('app-root');
      const switcher = document.getElementById('project-switcher');
      const openStudioBtn = document.getElementById('open-studio-btn');
      const scaffoldBtn = document.getElementById('scaffold-home-btn');
      const themeToggle = document.getElementById('theme-toggle');

      try {
        if (localStorage.getItem('onecore-theme-v2') === 'dark') root.dataset.theme = 'dark';
      } catch {}

      themeToggle.addEventListener('click', () => {
        const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
        if (next === 'dark') root.dataset.theme = 'dark';
        else delete root.dataset.theme;
        try { localStorage.setItem('onecore-theme-v2', next); } catch {}
      });

      let projects = [];
      let activeProjectId = initialProjectId;

      async function api(path, options = {}) {
        const headers = { ...(options.headers || {}) };
        if (options.body !== undefined) headers['content-type'] = 'application/json';
        const response = await fetch(path, { ...options, headers, credentials: 'include', cache: 'no-store' });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const err = new Error(data.error || ('HTTP ' + response.status));
          err.status = response.status;
          throw err;
        }
        return data;
      }

      function updateStudioHref(projectId) {
        openStudioBtn.href = projectId ? ('/studio/?projectId=' + encodeURIComponent(projectId)) : '/studio/';
      }

      function renderLogin(configured, message = '') {
        scaffoldBtn.hidden = true;
        updateStudioHref('');
        const card = document.createElement('section');
        card.className = 'auth-card';

        const h1 = document.createElement('h1');
        h1.textContent = 'Вход для открытия проекта';
        const p = document.createElement('p');
        p.textContent = configured
          ? 'Войдите через Main, чтобы открыть главную страницу проекта и перейти в OneCore Studio.'
          : 'Администратор не настроен. Задайте ONECORE_ADMIN_USERNAME и ONECORE_ADMIN_PASSWORD на сервере Main.';
        card.append(h1, p);

        if (configured) {
          const form = document.createElement('form');
          const uLabel = document.createElement('label');
          uLabel.className = 'field';
          uLabel.textContent = 'Пользователь';
          const uInput = document.createElement('input');
          uInput.type = 'text';
          uInput.autocomplete = 'username';
          uLabel.append(uInput);

          const pLabel = document.createElement('label');
          pLabel.className = 'field';
          pLabel.textContent = 'Пароль';
          const pInput = document.createElement('input');
          pInput.type = 'password';
          pInput.autocomplete = 'current-password';
          pLabel.append(pInput);

          const actions = document.createElement('div');
          actions.className = 'block-actions';
          const submit = document.createElement('button');
          submit.type = 'submit';
          submit.className = 'btn-primary';
          submit.textContent = 'Войти и открыть';

          const studioFallback = document.createElement('a');
          studioFallback.className = 'btn-secondary';
          studioFallback.href = '/studio/';
          studioFallback.textContent = 'Открыть OneCore Studio';
          actions.append(submit, studioFallback);

          const errEl = document.createElement('p');
          errEl.className = 'error-text';
          errEl.hidden = !message;
          errEl.textContent = message;

          form.append(uLabel, pLabel, actions, errEl);
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            errEl.hidden = true;
            try {
              await api('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ username: uInput.value, password: pInput.value }),
              });
              await loadProjectsAndOpen();
            } catch (error) {
              errEl.textContent = error.message || 'Ошибка входа';
              errEl.hidden = false;
            }
          });
          card.append(form);
        }
        appRoot.replaceChildren(card);
      }

      function renderNoProjects() {
        scaffoldBtn.hidden = true;
        updateStudioHref('');
        const card = document.createElement('section');
        card.className = 'empty-card';
        const h1 = document.createElement('h1');
        h1.textContent = 'Проекты ещё не созданы';
        const p = document.createElement('p');
        p.textContent = 'Создайте первый проект прямо сейчас — для него автоматически сформируется главная страница со встроенным переходом в OneCore Studio.';

        const form = document.createElement('form');
        const label = document.createElement('label');
        label.className = 'field';
        label.textContent = 'Название проекта';
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Например: Рабочий портал';
        label.append(input);

        const actions = document.createElement('div');
        actions.className = 'block-actions';
        const createBtn = document.createElement('button');
        createBtn.type = 'submit';
        createBtn.className = 'btn-primary';
        createBtn.textContent = 'Создать проект и открыть главную';
        const studioLink = document.createElement('a');
        studioLink.className = 'btn-secondary';
        studioLink.href = '/studio/';
        studioLink.textContent = 'Перейти в OneCore Studio';
        actions.append(createBtn, studioLink);

        const errEl = document.createElement('p');
        errEl.className = 'error-text';
        errEl.hidden = true;

        form.append(label, actions, errEl);
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const name = input.value.trim();
          if (!name) return;
          try {
            const res = await api('/api/projects', {
              method: 'POST',
              body: JSON.stringify({ name, scaffoldHome: true }),
            });
            activeProjectId = res.project.id;
            history.replaceState(null, '', '/project/' + encodeURIComponent(activeProjectId));
            await loadProjectsAndOpen();
          } catch (error) {
            errEl.textContent = error.message || 'Не удалось создать проект';
            errEl.hidden = false;
          }
        });

        card.append(h1, p, form);
        appRoot.replaceChildren(card);
      }

      function renderBlock(placement, entities, allPlacements, project) {
        const entity = entities.find(item => item.id === placement.entityId);
        if (!entity) return null;
        const data = entity.data && typeof entity.data === 'object' && !Array.isArray(entity.data) ? entity.data : {};
        const card = document.createElement('article');
        const isHero = entity.type === 'hero';
        const isStudio = entity.type === 'studio.entry';
        card.className = 'block-card' + (isHero ? ' hero-block' : '') + (isStudio ? ' studio-block' : '');

        if (placement.region !== 'top' && placement.region !== 'bottom') {
          const typeLabel = document.createElement('div');
          typeLabel.className = 'block-type mono';
          typeLabel.textContent = entity.type;
          card.append(typeLabel);
        }

        const headerWrap = document.createElement('div');
        const titleText = typeof data.title === 'string' && data.title ? data.title : entity.type;
        const title = document.createElement(isHero ? 'h1' : 'h2');
        title.className = 'block-title';
        title.textContent = titleText;
        headerWrap.append(title);

        if (typeof data.subtitle === 'string' && data.subtitle) {
          const sub = document.createElement('p');
          sub.className = 'block-subtitle';
          sub.textContent = data.subtitle;
          headerWrap.append(sub);
        }
        if (typeof data.description === 'string' && data.description) {
          const desc = document.createElement('p');
          desc.className = 'block-desc';
          desc.textContent = data.description;
          headerWrap.append(desc);
        }
        card.append(headerWrap);

        if (Array.isArray(data.items) && data.items.length > 0) {
          const list = document.createElement('ul');
          list.className = 'block-items';
          for (const entry of data.items) {
            const li = document.createElement('li');
            if (entry && typeof entry === 'object' && typeof entry.href === 'string') {
              const link = document.createElement('a');
              link.className = 'nav-link-row';
              link.href = entry.href;
              link.textContent = typeof entry.label === 'string' ? entry.label : entry.href;
              const arrow = document.createElement('span');
              arrow.textContent = '→';
              link.append(arrow);
              li.append(link);
            } else {
              li.textContent = '• ' + String(entry);
            }
            list.append(li);
          }
          card.append(list);
        }

        const href = typeof data.href === 'string' ? data.href : (isStudio ? '/studio/?projectId=' + encodeURIComponent(project.id) : '');
        const actionLabel = typeof data.actionLabel === 'string' ? data.actionLabel : (isStudio ? 'Перейти в Studio' : (href ? 'Открыть' : ''));
        if (href && actionLabel) {
          const actions = document.createElement('div');
          actions.className = 'block-actions';
          const btn = document.createElement('a');
          btn.className = isStudio || isHero ? 'btn-primary' : 'btn-secondary';
          btn.href = href;
          btn.textContent = actionLabel;
          actions.append(btn);
          card.append(actions);
        }

        const knownKeys = new Set(['title', 'subtitle', 'description', 'items', 'href', 'actionLabel', 'role']);
        const extraKeys = Object.keys(data).filter(k => !knownKeys.has(k));
        if (extraKeys.length > 0) {
          const extras = document.createElement('div');
          extras.className = 'extra-props';
          for (const key of extraKeys) {
            const row = document.createElement('div');
            row.className = 'extra-row';
            const k = document.createElement('span');
            k.className = 'mono';
            k.textContent = key;
            const v = document.createElement('span');
            const raw = data[key];
            v.textContent = typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
            row.append(k, v);
            extras.append(row);
          }
          card.append(extras);
        }

        const children = allPlacements
          .filter(item => item.parentId === placement.id)
          .sort((a, b) => a.position - b.position);
        if (children.length > 0) {
          const stack = document.createElement('div');
          stack.className = 'children-stack';
          for (const child of children) {
            const childNode = renderBlock(child, entities, allPlacements, project);
            if (childNode) stack.append(childNode);
          }
          card.append(stack);
        }

        return card;
      }

      function renderProjectPage(project, entities, placements, layout) {
        document.title = project.name + ' — Главная проекта';
        updateStudioHref(project.id);
        scaffoldBtn.hidden = false;
        scaffoldBtn.textContent = placements.length === 0 ? 'Сформировать главную' : 'Добавить стартовые блоки';

        if (layout) {
          if (Number.isFinite(layout.leftWidth)) document.documentElement.style.setProperty('--left-width', layout.leftWidth + 'px');
          if (Number.isFinite(layout.rightWidth)) document.documentElement.style.setProperty('--right-width', layout.rightWidth + 'px');
        }

        if (placements.length === 0) {
          const empty = document.createElement('section');
          empty.className = 'empty-card';
          const h1 = document.createElement('h1');
          h1.textContent = project.name;
          const p = document.createElement('p');
          p.textContent = 'В этом проекте ещё нет размещённых блоков главной страницы. Вы можете сформировать стартовую главную страницу автоматически или сразу открыть конструктор OneCore Studio.';
          const actions = document.createElement('div');
          actions.className = 'block-actions';

          const buildBtn = document.createElement('button');
          buildBtn.type = 'button';
          buildBtn.className = 'btn-primary';
          buildBtn.textContent = 'Сформировать главную страницу';
          buildBtn.addEventListener('click', async () => {
            await api('/api/projects/' + encodeURIComponent(project.id) + '/scaffold-home', { method: 'POST', body: JSON.stringify({ force: false }) });
            await openProject(project.id);
          });

          const studioLink = document.createElement('a');
          studioLink.className = 'btn-secondary';
          studioLink.href = '/studio/?projectId=' + encodeURIComponent(project.id);
          studioLink.textContent = 'Перейти в OneCore Studio';

          actions.append(buildBtn, studioLink);
          empty.append(h1, p, actions);
          appRoot.replaceChildren(empty);
          return;
        }

        const regionsWrap = document.createElement('div');
        regionsWrap.className = 'page-regions';

        const byRegion = (region) => placements
          .filter(item => item.region === region && item.parentId === null)
          .sort((a, b) => a.position - b.position);

        const topItems = byRegion('top');
        const leftItems = byRegion('left');
        const centerItems = byRegion('center');
        const rightItems = byRegion('right');
        const bottomItems = byRegion('bottom');
        const extraRegions = [...new Set(placements.map(p => p.region).filter(r => !['top', 'left', 'center', 'right', 'bottom'].includes(r)))];

        if (topItems.length > 0) {
          const topEl = document.createElement('header');
          topEl.className = 'region-top';
          for (const item of topItems) {
            const node = renderBlock(item, entities, placements, project);
            if (node) topEl.append(node);
          }
          regionsWrap.append(topEl);
        }

        const mid = document.createElement('div');
        const hasLeft = leftItems.length > 0;
        const hasRight = rightItems.length > 0;
        mid.className = 'middle-grid' + (!hasLeft && !hasRight ? ' center-only' : !hasLeft ? ' no-left' : !hasRight ? ' no-right' : '');

        if (hasLeft) {
          const leftCol = document.createElement('aside');
          leftCol.className = 'region-column';
          for (const item of leftItems) {
            const node = renderBlock(item, entities, placements, project);
            if (node) leftCol.append(node);
          }
          mid.append(leftCol);
        }

        const centerCol = document.createElement('section');
        centerCol.className = 'region-column';
        for (const item of centerItems) {
          const node = renderBlock(item, entities, placements, project);
          if (node) centerCol.append(node);
        }
        for (const region of extraRegions) {
          for (const item of byRegion(region)) {
            const node = renderBlock(item, entities, placements, project);
            if (node) centerCol.append(node);
          }
        }
        mid.append(centerCol);

        if (hasRight) {
          const rightCol = document.createElement('aside');
          rightCol.className = 'region-column';
          for (const item of rightItems) {
            const node = renderBlock(item, entities, placements, project);
            if (node) rightCol.append(node);
          }
          mid.append(rightCol);
        }

        regionsWrap.append(mid);

        if (bottomItems.length > 0) {
          const bottomEl = document.createElement('footer');
          bottomEl.className = 'region-bottom';
          for (const item of bottomItems) {
            const node = renderBlock(item, entities, placements, project);
            if (node) bottomEl.append(node);
          }
          regionsWrap.append(bottomEl);
        }

        appRoot.replaceChildren(regionsWrap);
      }

      async function openProject(projectId) {
        activeProjectId = projectId;
        switcher.value = projectId;
        updateStudioHref(projectId);
        const targetPath = '/project/' + encodeURIComponent(projectId);
        if (location.pathname !== targetPath) {
          history.replaceState(null, '', targetPath);
        }
        const [projRes, entRes, placRes, layoutRes] = await Promise.all([
          api('/api/projects/' + encodeURIComponent(projectId)),
          api('/api/projects/' + encodeURIComponent(projectId) + '/entities'),
          api('/api/projects/' + encodeURIComponent(projectId) + '/placements'),
          api('/api/builder/layout').catch(() => ({ layout: null })),
        ]);
        renderProjectPage(projRes.project, entRes.entities || [], placRes.placements || [], layoutRes.layout);
      }

      async function loadProjectsAndOpen() {
        const status = await api('/api/auth/status');
        if (!status.configured || !status.session) {
          switcher.replaceChildren(new Option('Войдите в Main', ''));
          renderLogin(Boolean(status.configured));
          return;
        }
        const data = await api('/api/projects');
        projects = data.projects || [];
        if (projects.length === 0) {
          switcher.replaceChildren(new Option('Нет проектов', ''));
          renderNoProjects();
          return;
        }
        switcher.replaceChildren();
        for (const project of projects) {
          switcher.add(new Option(project.name, project.id));
        }
        const targetId = activeProjectId && projects.some(p => p.id === activeProjectId)
          ? activeProjectId
          : projects[0].id;
        await openProject(targetId);
      }

      switcher.addEventListener('change', async () => {
        if (!switcher.value) return;
        try {
          await openProject(switcher.value);
        } catch (error) {
          appRoot.textContent = error.message || 'Не удалось открыть проект';
        }
      });

      scaffoldBtn.addEventListener('click', async () => {
        if (!activeProjectId) return;
        try {
          await api('/api/projects/' + encodeURIComponent(activeProjectId) + '/scaffold-home', {
            method: 'POST',
            body: JSON.stringify({ force: true }),
          });
          await openProject(activeProjectId);
        } catch (error) {
          const banner = document.createElement('p');
          banner.className = 'error-text';
          banner.textContent = error instanceof Error ? error.message : 'Не удалось сформировать главную страницу';
          appRoot.prepend(banner);
        }
      });

      void loadProjectsAndOpen().catch((error) => {
        renderLogin(true, error.message || '');
      });
    })();
  </script>
</body>
</html>`;
}
