export interface HomePageOptions {
  mainPort: number;
  builderPort: number;
  runtimePort: number;
  hubPort?: number;
}

export function homeHtml(options: HomePageOptions): string {
  const mainPort = options.mainPort || 3101;
  const builderPort = options.builderPort || 3102;
  const runtimePort = options.runtimePort || 3103;
  const hubPort = options.hubPort || 3100;

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>OneCoreAI-M — Главная</title>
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

    --accent-teal: #68c9bd;
    --accent-violet: #a78be8;
    --brand-gradient: linear-gradient(118deg, #72cfc2 0%, #8298ed 52%, #ad8de8 100%);
    --brand-gradient-soft: linear-gradient(118deg, rgba(114,207,194,.17), rgba(130,152,237,.14) 52%, rgba(173,141,232,.16));
    --shadow-soft: 0 12px 34px rgba(72, 105, 132, .09);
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

  * {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--text);
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
    line-height: 1.5;
  }

  a {
    color: inherit;
    text-decoration: none;
  }

  .mono {
    font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    font-variant-numeric: tabular-nums;
  }

  /* Top Bar Contract: 3 clean zones */
  .topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  .topbar-inner {
    max-width: 1280px;
    margin: 0 auto;
    height: 60px;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -0.02em;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .brand svg {
    color: var(--accent);
    flex-shrink: 0;
  }

  .top-nav {
    display: flex;
    align-items: center;
    gap: 28px;
    min-width: 0;
  }

  .top-nav a {
    font-size: 13px;
    font-weight: 500;
    color: var(--text-secondary);
    white-space: nowrap;
    transition: color 0.15s ease;
  }

  .top-nav a:hover {
    color: var(--text);
  }

  .top-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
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
    transition: border-color 0.15s ease, color 0.15s ease;
  }

  .btn-icon:hover {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 8px 15px;
    border: 1px solid var(--accent);
    border-radius: 6px;
    background: var(--accent);
    color: #ffffff;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    transition: background-color 0.15s ease, border-color 0.15s ease;
  }

  .btn-primary:hover {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
  }

  .btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 8px 15px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }

  .btn-secondary:hover {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  /* Main Container */
  .container {
    max-width: 1280px;
    margin: 0 auto;
    padding: 40px 24px 56px;
  }

  /* Hero Section */
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.65fr);
    gap: 32px;
    align-items: end;
    padding-bottom: 32px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 32px;
  }

  .hero-eyebrow {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 10px;
  }

  .hero h1 {
    margin: 0;
    font-size: clamp(1.75rem, 3vw, 2.5rem);
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.15;
    color: var(--text);
  }

  .hero-lead {
    margin: 14px 0 0;
    max-width: 66ch;
    font-size: 15px;
    color: var(--text-secondary);
  }

  .hero-actions {
    margin-top: 20px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .hero-cta {
    padding: 11px 20px;
    font-size: 14px;
  }

  .hero-meta {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
  }

  .meta-cell {
    padding: 14px 16px;
  }

  .meta-cell + .meta-cell {
    border-left: 1px solid var(--border);
  }

  .meta-label {
    font-size: 11px;
    color: var(--text-muted);
    margin-bottom: 4px;
  }

  .meta-value {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }

  .status-square {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--text-muted);
    flex-shrink: 0;
  }

  .status-square.ok {
    background: var(--ok);
  }

  .status-square.err {
    background: var(--err);
  }

  /* Primary Workspaces Grid */
  .workspaces {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    margin-bottom: 28px;
  }

  .workspace-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 28px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 24px;
    transition: border-color 0.15s ease;
  }

  .workspace-card:hover {
    border-color: var(--border-strong);
  }

  .card-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }

  .card-index {
    font-size: 12px;
    font-weight: 500;
    color: var(--accent);
    margin-bottom: 8px;
  }

  .card-title {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text);
  }

  .card-desc {
    margin: 10px 0 0;
    font-size: 14px;
    color: var(--text-secondary);
  }

  .card-icon {
    width: 40px;
    height: 40px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
    color: var(--accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .card-list {
    margin: 0;
    padding: 16px 0 0;
    border-top: 1px solid var(--border);
    list-style: none;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 16px;
  }

  .card-list li {
    font-size: 13px;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .card-list li::before {
    content: "";
    width: 4px;
    height: 4px;
    border-radius: 1px;
    background: var(--accent);
    flex-shrink: 0;
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .quick-links {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .quick-links a:hover {
    color: var(--accent);
  }

  /* Architecture & Projects Panels */
  .infra-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
  }

  .projects-panel {
    margin-bottom: 28px;
  }

  .project-row-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .project-card-cell {
    padding: 16px 20px;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
  }

  .project-card-cell:nth-child(3n) {
    border-right: none;
  }

  .project-card-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .project-card-id {
    margin-top: 2px;
    font-size: 11px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .project-card-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .infra-head {
    padding: 18px 24px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .infra-head h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }

  .infra-head p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--text-muted);
  }

  .contour-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .contour-cell {
    padding: 16px 20px;
    border-right: 1px solid var(--border);
  }

  .contour-cell:last-child {
    border-right: none;
  }

  .contour-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }

  .contour-port {
    margin-top: 2px;
    font-size: 12px;
    color: var(--accent);
  }

  .contour-role {
    margin-top: 6px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .footer {
    margin-top: 24px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .footer-links {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .footer-links a:hover {
    color: var(--text);
  }

  @media (max-width: 1024px) {
    .hero {
      grid-template-columns: 1fr;
    }

    .workspaces {
      grid-template-columns: 1fr;
    }

    .contour-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .contour-cell {
      border-bottom: 1px solid var(--border);
    }

    .project-row-grid {
      grid-template-columns: 1fr;
    }

    .project-card-cell {
      border-right: none;
    }
  }

  @media (max-width: 640px) {
    .topbar-inner {
      padding: 0 16px;
      gap: 12px;
    }

    .top-nav {
      display: none;
    }

    .container {
      padding: 24px 16px 40px;
    }

    .card-list {
      grid-template-columns: 1fr;
    }

    .contour-grid {
      grid-template-columns: 1fr;
    }

    .contour-cell {
      border-right: none;
    }

    .quick-links {
      margin-left: 0;
      width: 100%;
    }
  }

  body { background: radial-gradient(ellipse at 8% 0%, rgba(112, 207, 194, .15), transparent 34%), radial-gradient(ellipse at 92% 8%, rgba(167, 139, 232, .13), transparent 32%), var(--bg); }
  .topbar { background: color-mix(in srgb, var(--surface) 78%, transparent); backdrop-filter: blur(18px); }
  .workspace-card, .infra-panel { box-shadow: var(--shadow-soft); border-color: rgba(190, 211, 218, .78); }
  .workspace-card:hover { border-color: rgba(113,135,232,.48); box-shadow: 0 16px 38px rgba(88, 112, 160, .13); }
  .btn-primary { background: var(--brand-gradient); border-color: transparent; box-shadow: 0 7px 18px rgba(117, 143, 218, .2); }
  .btn-primary:hover { filter: saturate(1.08) brightness(.98); }
  .btn-secondary { background: rgba(255,255,255,.82); }
  .card-icon, .status-square.ok { background: var(--brand-gradient-soft); }

</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" />
          <rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55" />
          <rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55" />
          <rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor" />
        </svg>
        <span>OneCoreAI-M</span>
      </a>

      <nav class="top-nav" aria-label="Основные разделы">
        <a href="/chat">1. Чат</a>
        <a href="/studio/">2. OneCore Studio</a>
        <a href="/ui/">3. Управление системой</a>
        <a href="/journal">4. Журнал</a>
        <a href="/agents">5. Агенты</a>
        <a href="/roadmap">6. Дорожная карта</a>
      </nav>

      <div class="top-actions">
        <button id="theme-toggle" class="btn-icon" type="button" title="Переключить тему" aria-label="Переключить тему">
          <svg id="theme-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
        </button>
        <a class="btn-primary" href="/chat">Войти в рабочую зону</a>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="hero">
      <div>
        <div class="hero-eyebrow">Платформа OneCoreAI-M · Портал среды</div>
        <h1>Единая точка входа в рабочую зону, Studio и управление системой</h1>
        <p class="hero-lead">
          Откройте рабочую зону для чата с агентами и настройки моделей, проектируйте структуру в OneCore Studio, контролируйте контуры и изучайте все системные журналы в одном месте.
        </p>
        <div class="hero-actions">
          <a class="btn-primary hero-cta" href="/chat">Войти в рабочую зону (Чат)</a>
          <a class="btn-secondary hero-cta" href="/studio/">Открыть OneCore Studio</a>
          <a class="btn-secondary hero-cta" href="/journal">Открыть журнал</a>
        </div>
      </div>

      <div class="hero-meta" aria-label="Доступность рабочих сред">
        <div class="meta-cell">
          <div class="meta-label">Сервер Main</div>
          <div class="meta-value">
            <span id="main-dot" class="status-square"></span>
            <span id="main-state" class="mono">Проверка…</span>
          </div>
        </div>
        <div class="meta-cell">
          <div class="meta-label">OneCore Studio</div>
          <div class="meta-value">
            <span id="studio-dot" class="status-square"></span>
            <span id="studio-state" class="mono">Проверка…</span>
          </div>
        </div>
      </div>
    </section>

    <section class="workspaces" aria-label="Основные разделы">
      <article class="workspace-card">
        <div>
          <div class="card-header">
            <div>
              <div class="card-index mono">01 · WORKSPACE</div>
              <h2 class="card-title">Чат</h2>
              <p class="card-desc">
                Рабочая зона для диалога с агентами, управления HUB-сессиями и настройки провайдеров, моделей и системных промптов.
              </p>
            </div>
            <div class="card-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
          </div>

          <ul class="card-list">
            <li>Чат с агентами (Orchestrator, Architect, Coder, Reviewer)</li>
            <li>Выбор провайдера: Gemini, OpenAI, Anthropic, Local</li>
            <li>Настройка модели, температуры и maxTokens</li>
            <li>История сессий в HUB с контрольными точками</li>
            <li>Системные промпты и профили агентов</li>
            <li>Копирование сообщений и всего диалога</li>
          </ul>
        </div>

        <div class="card-actions">
          <a class="btn-primary" href="/chat">Войти в рабочую зону</a>
          <div class="quick-links">
            <a href="/chat">Агенты и модели</a>
          </div>
        </div>
      </article>

      <article class="workspace-card">
        <div>
          <div class="card-header">
            <div>
              <div class="card-index mono">02 · BUILDER CONTOUR</div>
              <h2 class="card-title">OneCore Studio</h2>
              <p class="card-desc">
                Визуальный конструктор проектов с пятипанельным рабочим пространством, деревом структуры, редактором сущностей, размещений и сохранением раскладки.
              </p>
            </div>
            <div class="card-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />
              </svg>
            </div>
          </div>

          <ul class="card-list">
            <li>Проекты в едином хранилище Main</li>
            <li>Дерево элементов по 5 областям</li>
            <li>Редактор сущностей и JSON-конфигов</li>
            <li>Вложенность и переопределения размещений</li>
            <li>Настраиваемые размеры панелей</li>
            <li>Вход без обязательной авторизации</li>
          </ul>
        </div>

        <div class="card-actions">
          <a class="btn-primary" href="/studio/">Открыть OneCore Studio</a>
          <a class="btn-secondary" href="/project/">Открыть проект</a>
          <a id="direct-studio-link" class="btn-secondary mono" href="http://127.0.0.1:${builderPort}/" target="_blank" rel="noopener">Прямой порт :${builderPort}</a>
        </div>
      </article>

      <article class="workspace-card">
        <div>
          <div class="card-header">
            <div>
              <div class="card-index mono">03 · CONTROL CENTER</div>
              <h2 class="card-title">Управление системой</h2>
              <p class="card-desc">
                Операционная оболочка наблюдаемости и управления инфраструктурой платформы: процессы, модули, направления, контракты и потоки событий.
              </p>
            </div>
            <div class="card-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="7" height="9" rx="1" />
                <rect x="14" y="3" width="7" height="5" rx="1" />
                <rect x="14" y="12" width="7" height="9" rx="1" />
                <rect x="3" y="16" width="7" height="5" rx="1" />
              </svg>
            </div>
          </div>

          <ul class="card-list">
            <li>5 серверных контуров и процессы</li>
            <li>Модули и 7 направлений платформы</li>
            <li>Реестр и вызов Capabilities</li>
            <li>Карта архитектуры AS-IS / TO-BE</li>
            <li>Поток EventBus / SSE и коммуникации</li>
            <li>HUB-сессии и телеметрия сервисов</li>
          </ul>
        </div>

        <div class="card-actions">
          <a class="btn-primary" href="/ui/">Перейти в управление системой</a>
          <div class="quick-links">
            <a href="/ui/?tab=processes">Процессы</a>
            <a href="/ui/?tab=modules">Модули</a>
            <a href="/ui/?tab=projects">Проекты</a>
          </div>
        </div>
      </article>

      <article class="workspace-card">
        <div>
          <div class="card-header">
            <div>
              <div class="card-index mono">04 · LOGS & JOURNAL</div>
              <h2 class="card-title">Журнал</h2>
              <p class="card-desc">
                Единый центр всех логов платформы: консоль сервера, системные логи, события, ошибки, межпроцессные коммуникации, журнал действий и live SSE.
              </p>
            </div>
            <div class="card-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6" />
                <path d="M8 13h8" />
                <path d="M8 17h8" />
                <path d="M8 9h2" />
              </svg>
            </div>
          </div>

          <ul class="card-list">
            <li>Консоль сервера (stdout/stderr)</li>
            <li>Системные логи и диагностика сбоев</li>
            <li>События EventBus, SSE и коммуникации</li>
            <li>Журнал действий, HUB и процессы</li>
            <li>Circuit breakers, модули и топология</li>
            <li>Копирование строк, вкладок и экспорт JSON/LOG</li>
          </ul>
        </div>

        <div class="card-actions">
          <a class="btn-primary" href="/journal">Открыть журнал</a>
          <div class="quick-links">
            <a href="/diagnostics">Диагностика</a>
          </div>
        </div>
      </article>
    </section>

    <section id="projects-panel" class="infra-panel projects-panel" aria-label="Проекты" hidden>
      <div class="infra-head">
        <div>
          <h2>Проекты</h2>
          <p>Открытие проекта запускает его главную страницу со встроенным переходом в OneCore Studio</p>
        </div>
        <a class="btn-secondary" href="/project/">Выбрать или создать проект</a>
      </div>
      <div id="projects-grid" class="project-row-grid"></div>
    </section>

    <section class="infra-panel" aria-label="Контуры платформы">
      <div class="infra-head">
        <div>
          <h2>Архитектура контуров OneCoreAI-M</h2>
          <p>Независимые сервисы взаимодействия и единая точка технической диагностики</p>
        </div>
        <a class="btn-secondary" href="/diagnostics">Открыть техническую диагностику</a>
      </div>
      <div class="contour-grid">
        <div class="contour-cell">
          <div class="contour-name">HUB</div>
          <div class="contour-port mono">:${hubPort}</div>
          <div class="contour-role">Связь, сессии агентов, recovery и контекст</div>
        </div>
        <div class="contour-cell">
          <div class="contour-name">Main</div>
          <div class="contour-port mono">:${mainPort}</div>
          <div class="contour-role">Ядро, реестры, Control Center и проекты</div>
        </div>
        <div class="contour-cell">
          <div class="contour-name">Builder (Studio)</div>
          <div class="contour-port mono">:${builderPort}</div>
          <div class="contour-role">OneCore Studio и раскладка панелей</div>
        </div>
        <div class="contour-cell">
          <div class="contour-name">Runtime</div>
          <div class="contour-port mono">:${runtimePort}</div>
          <div class="contour-role">Выполнение модулей и целевых сервисов</div>
        </div>
        <div class="contour-cell">
          <div class="contour-name">Preview Proxy</div>
          <div class="contour-port mono">:3130</div>
          <div class="contour-role">Локальный прокси-шлюз UI, Studio и SSE</div>
        </div>
      </div>
    </section>

    <footer class="footer">
      <span>OneCoreAI-M · Unified Infrastructure Portal</span>
      <div class="footer-links">
        <a href="/chat">Чат (/chat)</a>
        <a href="/studio/">OneCore Studio (/studio/)</a>
        <a href="/ui/">Управление системой (/ui/)</a>
        <a href="/journal">Журнал (/journal)</a>
        <a href="/agents">Агенты (/agents)</a>
        <a href="/roadmap">Дорожная карта (/roadmap)</a>
        <a href="/diagnostics">Diagnostics (/diagnostics)</a>
        <a class="mono" href="/health">/health</a>
      </div>
    </footer>
  </main>

  <script>
    (() => {
      const root = document.documentElement;
      const themeToggle = document.getElementById('theme-toggle');
      const themeIcon = document.getElementById('theme-icon');
      const directStudioLink = document.getElementById('direct-studio-link');
      const mainDot = document.getElementById('main-dot');
      const mainState = document.getElementById('main-state');
      const studioDot = document.getElementById('studio-dot');
      const studioState = document.getElementById('studio-state');

      function applyTheme(theme) {
        if (theme === 'dark') {
          root.dataset.theme = 'dark';
          themeIcon.innerHTML = '<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />';
        } else {
          delete root.dataset.theme;
          themeIcon.innerHTML = '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />';
        }
      }

      try {
        const saved = localStorage.getItem('onecore-theme-v2');
        if (saved === 'dark') applyTheme('dark');
      } catch {}

      themeToggle.addEventListener('click', () => {
        const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem('onecore-theme-v2', next); } catch {}
      });

      if (directStudioLink && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        directStudioLink.href = location.protocol + '//' + location.hostname + ':${builderPort}/';
      } else if (directStudioLink && location.protocol === 'https:') {
        directStudioLink.hidden = true;
      }

      async function checkHealth() {
        try {
          const started = performance.now();
          const res = await fetch('/health', { cache: 'no-store' });
          const latency = Math.round(performance.now() - started);
          if (res.ok) {
            mainDot.className = 'status-square ok';
            mainState.textContent = 'Онлайн · ' + latency + ' мс';
          } else {
            mainDot.className = 'status-square err';
            mainState.textContent = 'HTTP ' + res.status;
          }
        } catch {
          mainDot.className = 'status-square err';
          mainState.textContent = 'Недоступен';
        }

        try {
          const res = await fetch('/studio/', { method: 'HEAD', cache: 'no-store' });
          if (res.ok) {
            studioDot.className = 'status-square ok';
            studioState.textContent = 'Готов (:${builderPort})';
          } else {
            studioDot.className = 'status-square err';
            studioState.textContent = 'Контур :${builderPort} отключён';
          }
        } catch {
          studioDot.className = 'status-square err';
          studioState.textContent = 'Недоступен';
        }
      }

      async function loadProjects() {
        try {
          const auth = await fetch('/api/auth/status', { credentials: 'include', cache: 'no-store' });
          if (!auth.ok) return;
          const authData = await auth.json();
          if (!authData.session) return;
          const res = await fetch('/api/projects', { credentials: 'include', cache: 'no-store' });
          if (!res.ok) return;
          const data = await res.json();
          const list = data.projects || [];
          const panel = document.getElementById('projects-panel');
          const grid = document.getElementById('projects-grid');
          if (!panel || !grid || list.length === 0) return;
          grid.replaceChildren();
          for (const project of list) {
            const cell = document.createElement('div');
            cell.className = 'project-card-cell';
            const info = document.createElement('div');
            const title = document.createElement('div');
            title.className = 'project-card-title';
            title.textContent = project.name;
            const idEl = document.createElement('div');
            idEl.className = 'project-card-id mono';
            idEl.textContent = project.id;
            info.append(title, idEl);

            const actions = document.createElement('div');
            actions.className = 'project-card-actions';
            const openHome = document.createElement('a');
            openHome.className = 'btn-primary';
            openHome.href = '/project/' + encodeURIComponent(project.id);
            openHome.textContent = 'Открыть проект';
            const openStudio = document.createElement('a');
            openStudio.className = 'btn-secondary';
            openStudio.href = '/studio/?projectId=' + encodeURIComponent(project.id);
            openStudio.textContent = 'В Studio';
            actions.append(openHome, openStudio);

            cell.append(info, actions);
            grid.append(cell);
          }
          panel.hidden = false;
        } catch {}
      }

      void checkHealth();
      void loadProjects();
    })();
  </script>
</body>
</html>`;
}
