export function chatPageHtml(): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ONE CORE AI — Рабочая область чата</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  :root {
    color-scheme: light;
    --canvas: #f2f6fb;
    --surface: #ffffff;
    --surface-subtle: #f5f9ff;
    --surface-muted: #edf2f8;
    --border: #dce6f1;
    --border-strong: #c2d4e8;
    --text: #182738;
    --text-secondary: #496075;
    --text-muted: #768b9f;
    --accent: #3178f6;
    --accent-hover: #2164dc;
    --accent-soft: #eef5ff;
    --accent-border: #8cb7ff;
    --accent-grad: linear-gradient(135deg, #2b75f6 0%, #689efc 100%);
    --ok: #13966e;
    --ok-soft: #eaf9f3;
    --warn: #b86e14;
    --warn-soft: #fff6e8;
    --err: #d13d56;
    --err-soft: #fff1f3;
    --profi: #e11d62;
    --profi-soft: #ffeef4;
    --prod: #0f9d6b;
    --prod-soft: #e9f9f2;
    --shadow-card: 0 2px 10px rgba(24, 52, 94, 0.05);
    --chat-left-width: 248px;
    --chat-right-width: 320px;
  }

  :root[data-accent="indigo"] {
    --accent: #5b63e8;
    --accent-hover: #474fd4;
    --accent-soft: #f0f1ff;
    --accent-border: #a5aaf5;
    --accent-grad: linear-gradient(135deg, #525ae6 0%, #868df7 100%);
  }
  :root[data-accent="teal"] {
    --accent: #0f9488;
    --accent-hover: #0a7a70;
    --accent-soft: #e8f8f6;
    --accent-border: #7fd2c8;
    --accent-grad: linear-gradient(135deg, #0d8d81 0%, #3cbcae 100%);
  }
  :root[data-accent="rose"] {
    --accent: #d94674;
    --accent-hover: #be315e;
    --accent-soft: #fff0f5;
    --accent-border: #f4a4be;
    --accent-grad: linear-gradient(135deg, #d13c6b 0%, #ef7ea1 100%);
  }

  :root[data-theme="dark"] {
    color-scheme: dark;
    --canvas: #0d1420;
    --surface: #141e2e;
    --surface-subtle: #19263a;
    --surface-muted: #1e2d44;
    --border: #26354b;
    --border-strong: #364b68;
    --text: #e9f0f8;
    --text-secondary: #bccbe0;
    --text-muted: #8498b3;
    --accent: #5c98ff;
    --accent-hover: #7aabff;
    --accent-soft: rgba(74, 134, 255, 0.14);
    --accent-border: #3d6cb8;
    --accent-grad: linear-gradient(135deg, #3174ed 0%, #6ba1ff 100%);
    --ok: #3bd3a3;
    --ok-soft: rgba(59, 211, 163, 0.14);
    --warn: #f0b45a;
    --warn-soft: rgba(240, 180, 90, 0.14);
    --err: #fb7185;
    --err-soft: rgba(251, 113, 133, 0.14);
    --profi: #f43f7d;
    --profi-soft: rgba(244, 63, 125, 0.16);
    --prod: #2cc78f;
    --prod-soft: rgba(44, 199, 143, 0.15);
    --shadow-card: 0 4px 16px rgba(0, 0, 0, 0.28);
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    overflow: hidden;
    background: var(--canvas);
    color: var(--text);
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
    font-size: 13px;
  }
  a { color: inherit; text-decoration: none; }
  button, input, select, textarea { font: inherit; color: inherit; }
  button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .mono {
    font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    font-variant-numeric: tabular-nums;
  }
  .tabular { font-variant-numeric: tabular-nums; }

  /* Floating 3-column shell matching concept */
  .shell {
    display: grid;
    grid-template-columns: var(--chat-left-width) minmax(0, 1fr) var(--chat-right-width);
    gap: 10px;
    padding: 10px;
    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }
  .shell.no-left { grid-template-columns: minmax(0, 1fr) var(--chat-right-width); }
  .shell.no-right { grid-template-columns: var(--chat-left-width) minmax(0, 1fr); }
  .shell.no-left.no-right { grid-template-columns: minmax(0, 1fr); }
  .shell.no-left .rail-left { display: none; }
  .shell.no-right .rail-right { display: none; }

  .card-shell {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    box-shadow: var(--shadow-card);
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Left Rail */
  .rail-left {
    padding: 12px 10px 10px;
    gap: 10px;
  }
  .brand-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px 4px;
  }
  .brand-mark {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.04em;
    white-space: nowrap;
    color: var(--text);
  }
  .brand-mark svg { flex-shrink: 0; }
  .brand-mark .accent-txt { color: var(--accent); }

  .agent-mini {
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 8px;
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .agent-mini-top {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .bot-avatar {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    background: var(--accent-soft);
    border: 1px solid var(--border-strong);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .agent-meta { flex: 1; min-width: 0; }
  .agent-meta-name {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .agent-meta-sub {
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .play-btn {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: 1px solid var(--accent-border);
    background: var(--accent-soft);
    color: var(--accent);
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 140ms ease, transform 140ms ease;
  }
  .play-btn:hover { background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .play-btn:active { transform: scale(0.96); }

  .segmented {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    background: var(--surface-muted);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 2px;
    gap: 2px;
  }
  .seg-btn {
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--text-secondary);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 4px 6px;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .seg-btn:hover { color: var(--text); }
  .seg-btn.active { background: var(--accent); color: #ffffff; }
  .seg-btn.active-profi { background: var(--profi); color: #ffffff; }
  .seg-btn.active-prod { background: var(--prod); color: #ffffff; }
  .seg-btn.active-debug { background: var(--warn); color: #ffffff; }

  .primary-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 34px 34px;
    gap: 6px;
    align-items: center;
  }
  .chat-nav-btn {
    height: 36px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--accent);
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    cursor: pointer;
    white-space: nowrap;
    transition: border-color 140ms ease, background-color 140ms ease;
  }
  .chat-nav-btn:hover { border-color: var(--accent-border); background: var(--accent-soft); }
  .icon-sq {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
  }
  .icon-sq:hover { border-color: var(--border-strong); color: var(--text); background: var(--surface-subtle); }
  .icon-sq.active { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }

  .left-menu {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 6px;
    background: var(--surface);
  }
  .menu-item {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text-secondary);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    width: 100%;
    text-align: left;
    white-space: nowrap;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .menu-item:hover { background: var(--surface-subtle); color: var(--text); }
  .menu-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
  .menu-item .chev { margin-left: auto; color: var(--text-muted); flex-shrink: 0; }
  .menu-item svg { flex-shrink: 0; opacity: 0.85; }
  .menu-sep { height: 1px; background: var(--border); margin: 4px 8px; }
  .menu-group-toggle { font-weight: 600; color: var(--text); }
  .menu-group-toggle .chev { transition: transform 140ms ease; }
  .menu-group-toggle.collapsed .chev { transform: rotate(-90deg); }
  .menu-children { display: flex; flex-direction: column; gap: 2px; }
  .menu-children[hidden] { display: none; }
  .menu-badge { margin-left: auto; font-size: 9.5px; color: var(--text-muted); border: 1px solid var(--border); border-radius: 5px; padding: 0 5px; }

  /* Constructed Page Renderer inside /chat */
  .page-view-panel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 24px 32px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .page-view-panel[hidden] { display: none; }
  .cp-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border);
  }
  .cp-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .cp-title { margin: 0; font-size: 20px; font-weight: 700; color: var(--text); }
  .cp-sub { font-size: 12px; color: var(--text-secondary); }
  .cp-id-pill { font: 10.5px var(--font-mono, ui-monospace, monospace); color: var(--accent); background: var(--accent-soft); padding: 2px 7px; border-radius: 6px; border: 1px solid var(--accent-border); }
  .cp-section {
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .cp-section.hero {
    background: linear-gradient(135deg, var(--accent-soft) 0%, var(--surface) 70%);
    border-color: var(--accent-border);
    padding: 26px 24px;
  }
  .cp-sec-grid { display: flex; flex-direction: column; gap: 12px; }
  .cp-section.columns-2 .cp-sec-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .cp-section.columns-3 .cp-sec-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
  .cp-sec-head { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); }
  .cp-block-heading { margin: 0; font-size: 22px; font-weight: 700; color: var(--text); line-height: 1.25; }
  .cp-block-text { margin: 0; font-size: 13.5px; line-height: 1.6; color: var(--text-secondary); white-space: pre-wrap; }
  .cp-block-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    padding: 9px 15px;
    border-radius: 9px;
    background: var(--accent);
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    border: 0;
  }
  .cp-block-btn:hover { opacity: 0.92; }
  .cp-block-card {
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .cp-block-card strong { font-size: 14px; color: var(--text); }
  .cp-block-img { max-width: 100%; border-radius: 10px; border: 1px solid var(--border); display: block; }
  .cp-block-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
  .cp-block-list { margin: 0; padding-left: 20px; color: var(--text-secondary); font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
  .cp-block-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .cp-block-table td, .cp-block-table th { border: 1px solid var(--border); padding: 7px 10px; text-align: left; }
  .cp-block-table tr:first-child td { font-weight: 700; background: var(--surface-subtle); color: var(--text); }
  .cp-block-form { display: flex; flex-direction: column; gap: 8px; max-width: 440px; }
  .cp-block-form input { height: 34px; border: 1px solid var(--border); border-radius: 8px; padding: 0 10px; background: var(--surface); color: var(--text); }
  .cp-meta-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
  .cp-mode-chip { font: 10px var(--font-mono, ui-monospace, monospace); padding: 1px 6px; border-radius: 5px; border: 1px solid var(--border); background: var(--surface); color: var(--text-muted); }
  .cp-mode-chip.live { border-color: color-mix(in srgb, var(--success, #16a34a) 45%, var(--border)); color: var(--success, #15803d); background: color-mix(in srgb, var(--success, #16a34a) 10%, var(--surface)); }
  .cp-ind-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .cp-ind-tile { border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; background: var(--surface); font-size: 12px; color: var(--text); font-weight: 600; }
  @media (max-width: 820px) {
    .cp-section.columns-2 .cp-sec-grid, .cp-section.columns-3 .cp-sec-grid { grid-template-columns: 1fr; }
  }

  .project-card {
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 9px 10px;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .project-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .project-kicker { font-size: 9.5px; font-weight: 700; letter-spacing: 0.06em; color: var(--text-muted); }
  .project-name { font-size: 12.5px; font-weight: 700; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .project-stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
  }
  .pstat {
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 4px 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
    background: var(--surface-subtle);
  }
  .bottom-bars {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .profile-seg { background: var(--profi-soft); border-color: color-mix(in srgb, var(--profi) 25%, var(--border)); }
  .env-seg { background: var(--prod-soft); border-color: color-mix(in srgb, var(--prod) 25%, var(--border)); }

  /* Center Workspace */
  .center-shell {
    position: relative;
  }
  .center-header {
    height: 48px;
    padding: 0 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
  }
  .center-head-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .project-title-bar {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .project-title-bar strong { color: var(--text); font-weight: 700; }
  .studio-btn {
    position: relative;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
  }
  .studio-btn:hover { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }

  .center-head-right {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .center-meta-sep { color: var(--border-strong); }
  .compact-btn {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    border-radius: 7px;
    height: 28px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .compact-btn:hover { border-color: var(--border-strong); color: var(--text); }

  .stream-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .zoom-controls {
    position: absolute;
    left: 12px;
    top: 14px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    z-index: 5;
  }
  .zoom-btn {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 700;
    display: grid;
    place-items: center;
    cursor: pointer;
    line-height: 1;
  }
  .zoom-btn:hover { border-color: var(--accent-border); color: var(--accent); }

  .messages {
    flex: 1;
    overflow-y: auto;
    padding: 18px 28px 18px 46px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .messages.compact { padding: 12px 20px 12px 42px; gap: 9px; }

  .empty-state {
    margin: auto;
    max-width: 520px;
    text-align: center;
    padding: 28px 24px;
  }
  .empty-state h2 { margin: 12px 0 8px; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
  .empty-state p { margin: 0 0 18px; color: var(--text-secondary); line-height: 1.55; }

  /* User message bubble: right-aligned white card with crisp blue outline */
  .msg-user {
    align-self: flex-end;
    max-width: 72%;
    min-width: 200px;
    background: var(--surface);
    border: 1px solid var(--accent-border);
    border-radius: 12px;
    padding: 11px 15px;
    box-shadow: 0 2px 8px rgba(49, 120, 246, 0.06);
  }
  /* Assistant message card: wide crisp card with subtle hairline border */
  .msg-assistant {
    align-self: stretch;
    background: var(--surface);
    border: 1px solid var(--accent-border);
    border-radius: 12px;
    padding: 14px 18px;
    box-shadow: 0 2px 10px rgba(49, 120, 246, 0.05);
  }
  .msg-system {
    align-self: center;
    max-width: 85%;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 9px 14px;
    color: var(--text-secondary);
    font-size: 12px;
  }
  .messages.compact .msg-user { padding: 8px 12px; }
  .messages.compact .msg-assistant { padding: 10px 14px; }

  .msg-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
    font-size: 11.5px;
    color: var(--text-muted);
  }
  .msg-head-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
  }
  .msg-author { font-weight: 700; color: var(--accent); }
  .msg-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .mini-icon-btn {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .mini-icon-btn:hover { background: var(--surface-muted); color: var(--text); }

  .msg-trace-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    margin-bottom: 10px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    cursor: pointer;
    font-size: 11.5px;
    color: var(--text-secondary);
    width: 100%;
    text-align: left;
  }
  .msg-trace-bar:hover { border-color: var(--border-strong); }
  .msg-trace-steps {
    margin: -4px 0 10px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--canvas);
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 11.5px;
  }
  .trace-step-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .trace-status-ok { color: var(--ok); font-weight: 600; }
  .trace-status-warn { color: var(--warn); font-weight: 600; }
  .trace-status-err { color: var(--err); font-weight: 600; }

  .msg-body {
    font-size: 13.5px;
    line-height: 1.62;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .msg-body p { margin: 0 0 8px; }
  .msg-body p:last-child { margin-bottom: 0; }
  .inline-code {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 12px;
    background: var(--accent-soft);
    color: var(--accent-hover);
    padding: 1px 6px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .code-block {
    margin: 8px 0;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--canvas);
    overflow: hidden;
  }
  .code-block-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 10px;
    background: var(--surface-muted);
    border-bottom: 1px solid var(--border);
    font-size: 11px;
    color: var(--text-muted);
  }
  .code-block pre {
    margin: 0;
    padding: 10px 12px;
    overflow-x: auto;
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 12px;
    line-height: 1.5;
  }

  /* Composer */
  .composer-outer {
    padding: 8px 28px 14px 28px;
    flex-shrink: 0;
  }
  .composer-banner {
    margin-bottom: 8px;
    padding: 7px 11px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    font-size: 11.5px;
    color: var(--text-secondary);
  }
  .composer-banner.err { background: var(--err-soft); color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, var(--border)); }
  .composer-banner.ok { background: var(--ok-soft); color: var(--ok); border-color: color-mix(in srgb, var(--ok) 35%, var(--border)); }

  .composer-box {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    border: 1px solid var(--border-strong);
    border-radius: 16px;
    padding: 8px 8px 8px 10px;
    background: var(--surface);
    box-shadow: 0 4px 16px rgba(24, 52, 94, 0.05);
    transition: border-color 140ms ease;
  }
  .composer-box:focus-within { border-color: var(--accent); }
  .composer-tools {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-bottom: 2px;
  }
  .composer-box textarea {
    flex: 1;
    border: 0;
    background: transparent;
    resize: none;
    min-height: 36px;
    max-height: 140px;
    padding: 7px 6px;
    font-size: 13px;
    line-height: 1.45;
  }
  .composer-box textarea:focus { outline: none; }
  .composer-box textarea::placeholder { color: var(--text-muted); }

  .send-btn {
    height: 36px;
    padding: 0 16px;
    border: 0;
    border-radius: 10px;
    background: var(--accent-grad);
    color: #ffffff;
    font-size: 12.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: filter 140ms ease, transform 140ms ease;
  }
  .send-btn:hover { filter: brightness(0.96); }
  .send-btn:active { transform: scale(0.98); }
  .send-btn:disabled { opacity: 0.55; cursor: not-allowed; }

  /* Right Rail */
  .rail-right {
    padding: 10px;
    gap: 10px;
  }
  .right-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    background: var(--surface-muted);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 3px;
    gap: 3px;
    flex-shrink: 0;
  }
  .rtab {
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 600;
    padding: 6px 8px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
  }
  .rtab.active {
    background: var(--surface);
    color: var(--accent);
    box-shadow: 0 1px 4px rgba(24, 52, 94, 0.08);
  }
  .right-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .monitor-subhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 4px;
    font-size: 11.5px;
    color: var(--text-muted);
  }
  .live-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--ok);
    background: var(--ok-soft);
    padding: 2px 8px;
    border-radius: 999px;
  }
  .live-tag.off { color: var(--text-muted); background: var(--surface-muted); }

  .widget-card {
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 11px 12px;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .widget-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
    color: var(--text);
  }
  .status-word {
    font-size: 10.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--ok-soft);
    color: var(--ok);
  }
  .status-word.warn { background: var(--warn-soft); color: var(--warn); }
  .status-word.err { background: var(--err-soft); color: var(--err); }

  .model-summary-box {
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 7px 9px;
    background: var(--surface-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .model-summary-name { font-size: 12px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .model-summary-prov { font-size: 10.5px; color: var(--text-muted); }

  .meter-row { display: flex; flex-direction: column; gap: 3px; }
  .meter-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: var(--text-secondary);
  }
  .meter-track {
    height: 5px;
    border-radius: 999px;
    background: var(--surface-muted);
    overflow: hidden;
  }
  .meter-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transition: width 220ms ease;
  }
  .meter-fill.ok { background: var(--ok); }
  .meter-fill.warn { background: var(--warn); }

  .live-group {
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    background: var(--surface-subtle);
  }
  .live-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 10px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    font-size: 11.5px;
    font-weight: 600;
  }
  .live-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 7px;
  }
  .live-step {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 11px;
  }
  .live-step.ok { background: var(--ok-soft); border-color: color-mix(in srgb, var(--ok) 25%, var(--border)); }
  .live-step.err { background: var(--err-soft); border-color: color-mix(in srgb, var(--err) 30%, var(--border)); }
  .live-step-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; color: var(--text); }
  .live-step-detail { font-size: 10.5px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Drawer forms inside Right Rail */
  .drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border);
  }
  .drawer-title { font-size: 13px; font-weight: 700; color: var(--text); }
  .btn-soft {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    border-radius: 8px;
    height: 28px;
    padding: 0 10px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
  }
  .btn-soft:hover { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }
  .btn-soft.primary { background: var(--accent); border-color: var(--accent); color: #ffffff; }
  .btn-soft.primary:hover { background: var(--accent-hover); color: #ffffff; }
  .btn-soft.danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, var(--border)); }
  .btn-soft.danger:hover { background: var(--err-soft); }

  .field { display: flex; flex-direction: column; gap: 4px; }
  .field label { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
  .field input, .field select, .field textarea {
    width: 100%;
    border: 1px solid var(--border);
    background: var(--canvas);
    border-radius: 8px;
    padding: 7px 9px;
    font-size: 12px;
  }
  .field input:focus, .field select:focus, .field textarea:focus { border-color: var(--accent); outline: none; }
  .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

  .select-card {
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 9px 10px;
    background: var(--canvas);
    display: flex;
    flex-direction: column;
    gap: 3px;
    cursor: pointer;
    text-align: left;
    width: 100%;
  }
  .select-card:hover { border-color: var(--border-strong); }
  .select-card.active { border-color: var(--accent); background: var(--accent-soft); }
  .select-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; font-weight: 600; }
  .select-card-sub { font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--text-secondary);
    padding: 4px 0;
  }
  .mobile-toggles { display: none; gap: 6px; }

  @media (max-width: 1100px) {
    .shell { grid-template-columns: 224px minmax(0, 1fr); }
    .rail-right { display: none; }
    .rail-right.mobile-open {
      display: flex;
      position: fixed;
      right: 10px;
      top: 10px;
      bottom: 10px;
      width: min(340px, calc(100vw - 20px));
      z-index: 40;
    }
    .mobile-toggles { display: inline-flex; }
  }
  @media (max-width: 760px) {
    .shell { grid-template-columns: 1fr; padding: 6px; gap: 6px; }
    .rail-left { display: none; }
    .rail-left.mobile-open {
      display: flex;
      position: fixed;
      left: 6px;
      top: 6px;
      bottom: 6px;
      width: min(270px, calc(100vw - 12px));
      z-index: 40;
    }
    .messages { padding: 14px 12px 14px 12px; }
    .zoom-controls { display: none; }
    .composer-outer { padding: 8px 10px 10px; }
    .msg-user { max-width: 90%; }
  }
  /* §19–§25 Contract List Block */
  .clb-root { display: flex; flex-direction: column; gap: 10px; }
  .clb-header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--canvas); }
  .clb-search { flex: 1; min-width: 150px; height: 30px; border: 1px solid var(--border); border-radius: 7px; padding: 0 9px; font-size: 12px; background: var(--surface); color: var(--text); }
  .clb-filter { height: 30px; border: 1px solid var(--border); border-radius: 7px; padding: 0 8px; font-size: 11.5px; background: var(--surface); color: var(--text); }
  .clb-cards { display: flex; flex-direction: column; gap: 8px; }
  .clb-card { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); }
  .clb-card-main { display: flex; align-items: flex-start; gap: 10px; flex: 1; min-width: 210px; }
  .clb-icon { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--border); background: var(--canvas); display: grid; place-items: center; font-size: 16px; flex-shrink: 0; }
  .clb-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
  .clb-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .clb-title { font-size: 13px; font-weight: 700; color: var(--text); }
  .clb-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.4; }
  .clb-meta { font-size: 11px; color: var(--text-muted); }
  .clb-chips { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 2px; }
  .clb-chip { font-size: 10.5px; font-weight: 600; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--border); background: var(--canvas); color: var(--text-secondary); }
  .clb-chip.ok { background: #ecfdf5; border-color: #a7f3d0; color: #047857; }
  .clb-chip.warn { background: #fffbeb; border-color: #fde68a; color: #b45309; }
  .clb-chip.err { background: #fef2f2; border-color: #fecaca; color: #b91c1c; }
  .clb-progress { width: 100%; max-width: 220px; height: 6px; border-radius: 999px; background: var(--border); overflow: hidden; margin-top: 4px; }
  .clb-progress-bar { height: 100%; background: var(--accent); border-radius: 999px; }
  .clb-side { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .clb-toggle { border: 1px solid var(--border); background: var(--canvas); color: var(--text-secondary); border-radius: 999px; padding: 3px 9px; font-size: 10.5px; font-weight: 700; cursor: pointer; }
  .clb-toggle.on { background: #dcfce7; border-color: #86efac; color: #166534; }
  .clb-modal-bg { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.4); display: grid; place-items: center; z-index: 95; padding: 16px; }
  .clb-modal { width: min(520px, 100%); max-height: 90vh; overflow-y: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .clb-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .clb-form { display: flex; flex-direction: column; gap: 8px; }
</style>
</head>
<body>
<div id="app-shell" class="shell">
  <!-- LEFT RAIL -->
  <aside id="rail-left" class="card-shell rail-left" aria-label="Навигация рабочей области">
    <div class="brand-row">
      <a class="brand-mark" href="/" title="На главную OneCoreAI-M">
        <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <circle cx="14" cy="14" r="10.5" stroke="#182738" stroke-width="3.6" stroke-dasharray="50 18" stroke-linecap="round" transform="rotate(-35 14 14)" />
          <path d="M18.8 10.2a6.2 6.2 0 1 0 0 7.6" stroke="#3178f6" stroke-width="2.6" stroke-linecap="round" />
        </svg>
        <span>ONE <span class="accent-txt">CORE</span> AI</span>
      </a>
      <button id="close-left-mobile" class="mini-icon-btn" type="button" hidden aria-label="Закрыть панель">✕</button>
    </div>

    <div class="agent-mini">
      <div class="agent-mini-top">
        <div class="bot-avatar" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <rect x="4" y="7" width="16" height="12" rx="3" />
            <circle cx="9.5" cy="13" r="1.4" fill="var(--accent)" />
            <circle cx="14.5" cy="13" r="1.4" fill="var(--accent)" />
            <path d="M12 7V4M10 4h4" />
          </svg>
        </div>
        <div class="agent-meta">
          <div id="left-agent-name" class="agent-meta-name">Основной агент</div>
          <div id="left-agent-role" class="agent-meta-sub">Наблюдает за контекстом</div>
        </div>
        <button id="left-run-btn" class="play-btn" type="button" title="Открыть чат / новый диалог">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20" /></svg>
        </button>
      </div>
      <div id="mode-bar" class="segmented" role="group" aria-label="Режим работы">
        <button class="seg-btn" data-mode="chat" type="button">CHAT</button>
        <button class="seg-btn" data-mode="plan" type="button">PLAN</button>
        <button class="seg-btn active" data-mode="act" type="button">ACT</button>
      </div>
    </div>

    <div class="primary-row">
      <button id="btn-focus-chat" class="chat-nav-btn" type="button">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <span>Чат</span>
      </button>
      <button id="btn-open-history" class="icon-sq" type="button" title="История чатов (HUB)" aria-label="История чатов">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>
      </button>
      <button id="btn-new-chat" class="icon-sq" type="button" title="Новый чат" aria-label="Новый чат">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h10"/><path d="M18 3v6M15 6h6"/></svg>
      </button>
    </div>

    <nav id="left-menu-nav" class="left-menu" aria-label="Разделы рабочей области"></nav>

    <div id="project-card" class="project-card">
      <div class="project-card-head">
        <div style="min-width:0;">
          <div class="project-kicker">ПРОЕКТ</div>
          <div id="left-project-name" class="project-name">OneCoreAI-M</div>
        </div>
        <a class="mini-icon-btn" href="/project/" title="Открыть проекты">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
        </a>
      </div>
      <div class="project-stats tabular">
        <div class="pstat" title="Модули"><span id="stat-modules">0</span></div>
        <div class="pstat" title="Контуры онлайн"><span id="stat-contours">0</span></div>
        <div class="pstat" title="События в трассе"><span id="stat-events">0</span></div>
      </div>
    </div>

    <div class="bottom-bars">
      <div id="profile-bar" class="segmented profile-seg" role="group" aria-label="Профиль">
        <button class="seg-btn" data-profile="lite" type="button">LITE</button>
        <button class="seg-btn" data-profile="standard" type="button">STANDARD</button>
        <button class="seg-btn active-profi" data-profile="profi" type="button">PROFI</button>
      </div>
      <div id="env-bar" class="segmented env-seg" role="group" aria-label="Среда">
        <button class="seg-btn active-prod" data-env="prod" type="button">PROD</button>
        <button class="seg-btn" data-env="debug" type="button">DEBUG</button>
      </div>
    </div>
  </aside>

  <!-- CENTER WORKSPACE -->
  <section class="card-shell center-shell" aria-label="Рабочая область чата">
    <header class="center-header">
      <div class="center-head-left">
        <div class="mobile-toggles">
          <button id="toggle-left-mobile" class="compact-btn" type="button">Меню</button>
          <button id="toggle-right-mobile" class="compact-btn" type="button">Монитор</button>
        </div>
        <div class="project-title-bar">Проект: <strong id="top-project-name">OneCoreAI-M</strong></div>
        <a class="studio-btn" href="/studio/?tab=chat-ui" title="Регулировать рабочую область в OneCore Studio">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>
        </a>
      </div>
      <div class="center-head-right">
        <span id="top-model-label" class="mono">gemini/gemini-2.5-flash</span>
        <span class="center-meta-sep" aria-hidden="true">·</span>
        <span id="top-tokens-label" class="mono">0 / 2048</span>
        <a class="compact-btn" href="/studio/?tab=chat-ui" title="Открыть настройщик в OneCore Studio">Studio</a>
        <button id="theme-toggle" class="icon-sq" style="width:28px;height:28px;" type="button" title="Переключить тему" aria-label="Переключить тему">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        </button>
      </div>
    </header>

    <div class="stream-wrap">
      <div class="zoom-controls" aria-label="Плотность сообщений">
        <button id="btn-compact-on" class="zoom-btn" type="button" title="Компактный вид">−</button>
        <button id="btn-compact-off" class="zoom-btn" type="button" title="Обычный вид">+</button>
      </div>

      <div id="messages-list" class="messages">
        <div class="empty-state">
          <svg width="36" height="36" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx="14" cy="14" r="10.5" stroke="var(--text)" stroke-width="3.2" stroke-dasharray="50 18" stroke-linecap="round" transform="rotate(-35 14 14)" />
            <path d="M18.8 10.2a6.2 6.2 0 1 0 0 7.6" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" />
          </svg>
          <h2>Рабочая область OneCore AI</h2>
          <p>Выберите агента и модель в левом меню, настройте расположение панелей через OneCore Studio и начните диалог. История сохраняется в HUB.</p>
          <button id="empty-new-btn" class="send-btn" type="button">Начать диалог</button>
        </div>
      </div>
      <div id="page-view-panel" class="page-view-panel" hidden></div>
    </div>

    <div id="composer-outer" class="composer-outer">
      <div id="chat-banner" class="composer-banner" hidden></div>
      <form id="chat-form" class="composer-box">
        <div class="composer-tools">
          <input id="file-attach-input" type="file" accept=".txt,.md,.json,.ts,.tsx,.js,.mjs,.css,.html,.log,.yaml,.yml" hidden />
          <button id="attach-btn" class="mini-icon-btn" type="button" title="Прикрепить текстовый файл">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
          </button>
          <button id="open-settings-quick" class="mini-icon-btn" type="button" title="Параметры модели и интерфейса">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
          </button>
        </div>
        <textarea id="chat-input" rows="1" placeholder="Режим ACT: спросите что угодно или поручите задачу проекту…"></textarea>
        <button id="send-btn" class="send-btn" type="submit">
          <span>Отправить</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
        </button>
      </form>
    </div>
  </section>

  <!-- RIGHT RAIL -->
  <aside id="rail-right" class="card-shell rail-right" aria-label="Монитор агента и настройки">
    <div class="right-tabs" role="tablist">
      <button id="rtab-monitor" class="rtab active" type="button" role="tab">Монитор агента</button>
      <button id="rtab-history" class="rtab" type="button" role="tab">Чат и история</button>
    </div>

    <div id="right-body" class="right-scroll"></div>
  </aside>
</div>

<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const shell = $('app-shell');

  let workspaceConfig = null;
  let providers = [];
  let sessions = [];
  let activeSession = null;
  let projects = [];
  let telemetry = null;
  let comms = [];
  let eventsLog = [];
  let modulesCount = 0;
  let contoursOnline = 0;
  let contoursTotal = 0;
  let sseLive = false;
  let liveFilter = 'chat';
  let rightView = 'monitor'; // monitor | history | context | providers | models | agents | settings
  let sending = false;
  let pendingDeleteSessionId = '';
  let configSaveTimer = 0;
  const expandedTraces = new Set();

  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('onecore-chat-ui') : null;

  function applyTheme(theme) {
    if (theme === 'dark') root.dataset.theme = 'dark';
    else delete root.dataset.theme;
  }
  try {
    if (localStorage.getItem('onecore-theme-v2') === 'dark') applyTheme('dark');
  } catch {}
  $('theme-toggle').addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem('onecore-theme-v2', next); } catch {}
  });

  async function api(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(url, { ...opts, headers, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || data?.error || ('HTTP ' + res.status));
    return data;
  }

  function showBanner(msg, kind = '') {
    const el = $('chat-banner');
    if (!msg) { el.hidden = true; el.textContent = ''; el.className = 'composer-banner'; return; }
    el.hidden = false;
    el.textContent = msg;
    el.className = 'composer-banner' + (kind ? ' ' + kind : '');
  }

  async function copyText(text, btn) {
    const value = String(text ?? '');
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      }
    } catch {}
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (btn) {
      const old = btn.title;
      btn.title = ok ? 'Скопировано!' : 'Не удалось скопировать';
      setTimeout(() => { btn.title = old; }, 1200);
    }
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else if (k === 'hidden') node.hidden = Boolean(v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, String(v));
    }
    for (const c of children) {
      if (c !== null && c !== undefined) node.append(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function activeAgent() {
    if (!workspaceConfig) return null;
    return workspaceConfig.agents.find(a => a.id === workspaceConfig.activeAgentId) || workspaceConfig.agents[0] || null;
  }

  function getChatUi() {
    return workspaceConfig?.chatUi || {
      leftWidth: 248, rightWidth: 320,
      showLeftSidebar: true, showRightMonitor: true,
      showSystemResources: true, showLiveTrace: true,
      showProjectCard: true, showModeBar: true,
      showProfileBar: true, showEnvBar: true,
      compactMessages: false, activeMode: 'act',
      activeProfile: 'profi', activeEnv: 'prod',
      accentColor: 'blue', composerPlaceholder: '',
      menuVisibility: { context: true, providers: true, models: true, agents: true, integrations: true, settings: true, modules: true, system: true, journal: true },
    };
  }

  function applyChatUi() {
    const ui = getChatUi();
    root.style.setProperty('--chat-left-width', ui.leftWidth + 'px');
    root.style.setProperty('--chat-right-width', ui.rightWidth + 'px');
    if (ui.accentColor && ui.accentColor !== 'blue') root.dataset.accent = ui.accentColor;
    else delete root.dataset.accent;

    shell.classList.toggle('no-left', !ui.showLeftSidebar);
    shell.classList.toggle('no-right', !ui.showRightMonitor);
    $('mode-bar').hidden = !ui.showModeBar;
    $('project-card').hidden = !ui.showProjectCard;
    $('profile-bar').hidden = !ui.showProfileBar;
    $('env-bar').hidden = !ui.showEnvBar;
    $('messages-list').classList.toggle('compact', Boolean(ui.compactMessages));

    document.querySelectorAll('[data-menu]').forEach(item => {
      const key = item.dataset.menu;
      if (key && ui.menuVisibility && key in ui.menuVisibility) {
        item.hidden = !ui.menuVisibility[key];
      }
    });

    document.querySelectorAll('#mode-bar .seg-btn').forEach(b => {
      b.className = 'seg-btn' + (b.dataset.mode === ui.activeMode ? ' active' : '');
    });
    document.querySelectorAll('#profile-bar .seg-btn').forEach(b => {
      b.className = 'seg-btn' + (b.dataset.profile === ui.activeProfile ? ' active-profi' : '');
    });
    document.querySelectorAll('#env-bar .seg-btn').forEach(b => {
      const isActive = b.dataset.env === ui.activeEnv;
      b.className = 'seg-btn' + (isActive ? (ui.activeEnv === 'debug' ? ' active-debug' : ' active-prod') : '');
    });

    const modeLabel = (ui.activeMode || 'act').toUpperCase();
    $('chat-input').placeholder = ui.composerPlaceholder || ('Режим ' + modeLabel + ': спросите что угодно или поручите задачу проекту…');

    const agent = activeAgent();
    $('left-agent-name').textContent = agent ? agent.name : 'Основной агент';
    $('left-agent-role').textContent = agent ? agent.role : 'Наблюдает за контекстом';

    const p = projects[0];
    const pname = p?.name || 'OneCoreAI-M';
    $('left-project-name').textContent = pname;
    $('top-project-name').textContent = pname;
    $('stat-modules').textContent = String(modulesCount);
    $('stat-contours').textContent = String(contoursOnline);
    $('stat-events').textContent = String(comms.length + eventsLog.length);

    const modelText = (workspaceConfig?.activeProvider || 'gemini') + '/' + (workspaceConfig?.activeModel || 'gemini-2.5-flash');
    $('top-model-label').textContent = modelText;
    const msgs = activeSession?.conversationContext || [];
    const charSum = msgs.reduce((acc, m) => acc + (m.content ? m.content.length : 0), 0);
    const estTokens = Math.round(charSum / 3.8);
    const maxTok = workspaceConfig?.maxTokens || 2048;
    const pct = maxTok > 0 ? Math.min(100, Math.round((estTokens / maxTok) * 100)) : 0;
    $('top-tokens-label').textContent = estTokens + ' / ' + maxTok + ' (' + pct + '%)';

    document.querySelectorAll('.left-menu .menu-item[data-drawer]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.drawer === rightView);
    });
    $('rtab-monitor').classList.toggle('active', rightView === 'monitor');
    $('rtab-history').classList.toggle('active', rightView === 'history');
  }

  function queuePersistChatUi(patch) {
    if (!workspaceConfig) return;
    workspaceConfig.chatUi = { ...getChatUi(), ...patch };
    applyChatUi();
    window.clearTimeout(configSaveTimer);
    configSaveTimer = window.setTimeout(async () => {
      try {
        const res = await api('/api/workspace/config', {
          method: 'PUT',
          body: JSON.stringify({ chatUi: workspaceConfig.chatUi }),
        });
        workspaceConfig = res.config;
        providers = res.providers || providers;
        if (bc) bc.postMessage({ type: 'chat-ui-updated' });
      } catch {}
    }, 250);
  }

  function renderInlineFormatted(container, text) {
    const parts = String(text || '').split(/(\`[^\`]+\`)/g);
    for (const part of parts) {
      if (part.startsWith('\`') && part.endsWith('\`') && part.length >= 2) {
        container.append(el('code', { className: 'inline-code', textContent: part.slice(1, -1) }));
      } else if (part) {
        container.append(document.createTextNode(part));
      }
    }
  }

  function renderFormattedBody(text) {
    const wrap = el('div', { className: 'msg-body' });
    const raw = String(text || '');
    const blocks = raw.split(/(\`\`\`[\\s\\S]*?\`\`\`)/g);
    for (const block of blocks) {
      if (block.startsWith('\`\`\`') && block.endsWith('\`\`\`') && block.length >= 6) {
        const inner = block.slice(3, -3);
        const nl = inner.indexOf('\\n');
        const lang = nl > -1 ? inner.slice(0, nl).trim() : 'code';
        const codeText = nl > -1 ? inner.slice(nl + 1) : inner;
        const copyBtn = el('button', {
          type: 'button',
          className: 'compact-btn',
          style: 'height:22px;font-size:10px;',
          textContent: 'Копировать',
          onclick: (e) => void copyText(codeText, e.currentTarget),
        });
        wrap.append(el('div', { className: 'code-block' }, [
          el('div', { className: 'code-block-head' }, [el('span', { className: 'mono', textContent: lang || 'code' }), copyBtn]),
          el('pre', {}, [el('code', { textContent: codeText })]),
        ]));
      } else if (block.trim()) {
        for (const para of block.split(/\\n{2,}/)) {
          const p = el('p');
          const lines = para.split('\\n');
          lines.forEach((line, idx) => {
            if (idx > 0) p.append(document.createElement('br'));
            renderInlineFormatted(p, line);
          });
          wrap.append(p);
        }
      }
    }
    return wrap;
  }

  function renderMessages() {
    const list = $('messages-list');
    const msgs = activeSession?.conversationContext || [];
    if (!activeSession || msgs.length === 0) {
      list.replaceChildren(
        el('div', { className: 'empty-state' }, [
          el('h2', { textContent: activeSession ? 'Диалог готов к запуску' : 'Рабочая область OneCore AI' }),
          el('p', { textContent: 'Выберите агента, режим работы и отправьте сообщение. Структуру панелей можно регулировать прямо в OneCore Studio.' }),
          ...(activeSession ? [] : [el('button', { type: 'button', className: 'send-btn', textContent: 'Создать диалог', onclick: () => void createSession() })]),
        ]),
      );
      return;
    }

    const ui = getChatUi();
    list.replaceChildren();
    for (let i = 0; i < msgs.length; i += 1) {
      const m = msgs[i];
      const meta = m.metadata || {};
      const ts = m.timestamp ? new Date(m.timestamp).toLocaleTimeString() : '';

      if (m.role === 'user') {
        const copyBtn = el('button', {
          type: 'button', className: 'mini-icon-btn', title: 'Копировать',
          onclick: (e) => void copyText(m.content || '', e.currentTarget),
        }, [el('span', { textContent: '⧉' })]);
        const retryBtn = el('button', {
          type: 'button', className: 'mini-icon-btn', title: 'Повторить запрос',
          onclick: () => { $('chat-input').value = m.content || ''; $('chat-input').focus(); },
        }, [el('span', { textContent: '↻' })]);
        list.append(el('article', { className: 'msg-user' }, [
          el('div', { className: 'msg-head' }, [
            el('div', { className: 'msg-head-left' }, [
              el('span', { className: 'msg-author', textContent: 'Вы' }),
              el('span', { className: 'mono', textContent: ts }),
              ...(meta.mode && ui.activeEnv === 'debug' ? [el('span', { className: 'mono', textContent: '· ' + meta.mode })] : []),
            ]),
            el('div', { className: 'msg-actions' }, [copyBtn, retryBtn]),
          ]),
          renderFormattedBody(m.content || ''),
        ]));
        continue;
      }

      if (m.role === 'assistant' || m.role === 'system') {
        const author = typeof meta.author === 'string' ? meta.author : (m.role === 'assistant' ? (activeSession.agentId || 'Агент') : 'Система');
        const profileLabel = typeof meta.profile === 'string' ? meta.profile : ui.activeProfile.toUpperCase();
        const modelId = typeof meta.model === 'string' ? ((meta.provider ? meta.provider + '/' : '') + meta.model) : '';
        const copyBtn = el('button', {
          type: 'button', className: 'mini-icon-btn', title: 'Копировать ответ',
          onclick: (e) => void copyText(m.content || '', e.currentTarget),
        }, [el('span', { textContent: '⧉' })]);

        const card = el('article', { className: m.role === 'assistant' ? 'msg-assistant' : 'msg-system' });
        card.append(el('div', { className: 'msg-head' }, [
          el('div', { className: 'msg-head-left' }, [
            el('span', { className: 'msg-author', textContent: 'ONE CORE AI · ' + author + ' (' + profileLabel + ')' }),
            ...(modelId ? [el('span', { className: 'mono', textContent: '— ' + modelId })] : []),
            el('span', { className: 'mono', textContent: ts }),
          ]),
          el('div', { className: 'msg-actions' }, [copyBtn]),
        ]));

        const steps = Array.isArray(meta.steps) ? meta.steps : [];
        if (steps.length > 0) {
          const traceKey = m.id || String(i);
          const isOpen = expandedTraces.has(traceKey) || ui.activeEnv === 'debug';
          const statusOk = meta.ok !== false;
          const durText = typeof meta.durationMs === 'number' ? (meta.durationMs + ' мс') : '';
          const traceBar = el('button', {
            type: 'button',
            className: 'msg-trace-bar',
            onclick: () => {
              if (expandedTraces.has(traceKey)) expandedTraces.delete(traceKey);
              else expandedTraces.add(traceKey);
              renderMessages();
            },
          }, [
            el('span', { textContent: 'Действия агента · ' + steps.length }),
            el('span', { className: statusOk ? 'trace-status-ok mono' : 'trace-status-err mono', textContent: (durText ? durText + ' · ' : '') + (statusOk ? 'Готово' : 'Есть ошибка') }),
          ]);
          card.append(traceBar);
          if (isOpen) {
            const stepsBox = el('div', { className: 'msg-trace-steps' });
            for (const st of steps) {
              const cls = st.status === 'error' ? 'trace-status-err' : st.status === 'warn' ? 'trace-status-warn' : 'trace-status-ok';
              stepsBox.append(el('div', { className: 'trace-step-line' }, [
                el('span', {}, [
                  el('strong', { textContent: st.label || 'Шаг' }),
                  el('span', { className: 'mono', style: 'color:var(--text-muted);margin-left:6px;', textContent: '→ ' + (st.target || '') }),
                ]),
                el('span', { className: cls + ' mono', textContent: (st.durationMs ?? 0) + ' мс' }),
              ]));
              if (st.detail) {
                stepsBox.append(el('div', { style: 'font-size:10.5px;color:var(--text-secondary);margin-top:-3px;', textContent: st.detail }));
              }
            }
            card.append(stepsBox);
          }
        }

        card.append(renderFormattedBody(m.content || ''));
        list.append(card);
      }
    }
    list.scrollTop = list.scrollHeight;
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—';
    return (bytes / (1024 * 1024)).toFixed(0) + ' MB';
  }
  function formatUptime(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
    const sec = Math.floor(ms / 1000);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return (h > 0 ? h + ' ч ' : '') + m + ' мин ' + s + ' с';
  }

  function renderMonitorView(container) {
    const ui = getChatUi();
    container.append(el('div', { className: 'monitor-subhead' }, [
      el('span', { textContent: 'Ресурсы и поток событий' }),
      el('span', { className: 'live-tag' + (sseLive ? '' : ' off'), textContent: sseLive ? 'LIVE' : 'ОФФЛАЙН' }),
    ]));

    if (ui.showSystemResources) {
      const mainProc = telemetry?.processes?.find(p => p.service === 'main') || null;
      const heapUsed = mainProc?.heapUsedBytes || 0;
      const rss = mainProc?.memoryRssBytes || 0;
      const rssPct = rss > 0 ? Math.min(100, Math.round((heapUsed / rss) * 100)) : 0;
      const contourPct = contoursTotal > 0 ? Math.round((contoursOnline / contoursTotal) * 100) : 0;
      const memPct = rss > 0 ? Math.min(100, Math.round((rss / (512 * 1024 * 1024)) * 100)) : 0;
      const statusOk = contoursTotal === 0 || contoursOnline === contoursTotal;

      container.append(el('div', { className: 'widget-card' }, [
        el('div', { className: 'widget-head' }, [
          el('span', { textContent: 'Ресурсы системы' }),
          el('span', { className: 'status-word' + (statusOk ? '' : ' warn'), textContent: statusOk ? 'Готов' : 'Частично' }),
        ]),
        el('div', { className: 'model-summary-box' }, [
          el('div', { style: 'min-width:0;' }, [
            el('div', { className: 'model-summary-name mono', textContent: workspaceConfig?.activeModel || 'gemini-2.5-flash' }),
            el('div', { className: 'model-summary-prov', textContent: 'Провайдер: ' + (workspaceConfig?.activeProvider || 'gemini') }),
          ]),
          el('span', { className: 'mono', style: 'font-size:11px;color:var(--accent);font-weight:700;', textContent: formatUptime(mainProc?.uptimeMs) }),
        ]),
        el('div', { className: 'meter-row' }, [
          el('div', { className: 'meter-label tabular' }, [
            el('span', { textContent: 'Heap (Main)' }),
            el('span', { className: 'mono', textContent: formatBytes(heapUsed) + ' / ' + formatBytes(rss) + ' (' + rssPct + '%)' }),
          ]),
          el('div', { className: 'meter-track' }, [el('div', { className: 'meter-fill', style: 'width:' + rssPct + '%' })]),
        ]),
        el('div', { className: 'meter-row' }, [
          el('div', { className: 'meter-label tabular' }, [
            el('span', { textContent: 'RSS процесса' }),
            el('span', { className: 'mono', textContent: formatBytes(rss) + ' · req ' + (mainProc?.incomingRequests ?? 0) }),
          ]),
          el('div', { className: 'meter-track' }, [el('div', { className: 'meter-fill ok', style: 'width:' + memPct + '%' })]),
        ]),
        el('div', { className: 'meter-row' }, [
          el('div', { className: 'meter-label tabular' }, [
            el('span', { textContent: 'Контуры онлайн' }),
            el('span', { className: 'mono', textContent: contoursOnline + ' / ' + contoursTotal + ' (' + contourPct + '%)' }),
          ]),
          el('div', { className: 'meter-track' }, [el('div', { className: 'meter-fill ' + (statusOk ? 'ok' : 'warn'), style: 'width:' + contourPct + '%' })]),
        ]),
      ]));
    }

    if (ui.showLiveTrace) {
      const chatBtn = el('button', {
        type: 'button',
        className: 'seg-btn' + (liveFilter === 'chat' ? ' active' : ''),
        textContent: 'Чат',
        onclick: () => { liveFilter = 'chat'; renderRightRail(); },
      });
      const allBtn = el('button', {
        type: 'button',
        className: 'seg-btn' + (liveFilter === 'all' ? ' active' : ''),
        textContent: 'Все',
        onclick: () => { liveFilter = 'all'; renderRightRail(); },
      });
      const clearBtn = el('button', {
        type: 'button',
        className: 'mini-icon-btn',
        title: 'Очистить локальный список',
        textContent: '✕',
        onclick: () => { comms = []; eventsLog = []; renderRightRail(); },
      });

      const items = [
        ...comms.map(c => ({
          source: c.source || 'main',
          target: c.operation || c.target || 'op',
          status: c.status === 'error' || c.status === 'timeout' ? 'err' : 'ok',
          durationMs: c.durationMs,
          detail: c.error || (c.mechanism + ' → ' + (c.target || '')),
          ts: c.startedAt || '',
          isChat: String(c.operation || '').includes('chat') || String(c.operation || '').includes('hub') || String(c.mechanism || '') === 'hub_proxy',
        })),
        ...eventsLog.map(ev => ({
          source: ev.type === 'error' ? 'error' : 'event',
          target: ev.name || 'event',
          status: ev.type === 'error' ? 'err' : 'ok',
          durationMs: null,
          detail: ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : '',
          ts: ev.timestamp || '',
          isChat: String(ev.name || '').includes('chat') || String(ev.name || '').includes('journal'),
        })),
      ];
      const filtered = (liveFilter === 'chat' ? items.filter(it => it.isChat) : items).slice(0, 12);

      const listEl = el('div', { className: 'live-list' });
      if (filtered.length === 0) {
        listEl.append(el('div', { style: 'font-size:11px;color:var(--text-muted);padding:8px;text-align:center;', textContent: liveFilter === 'chat' ? 'Пока нет событий чата. Отправьте сообщение или переключите на «Все».' : 'События ещё не поступили.' }));
      } else {
        for (const it of filtered) {
          listEl.append(el('div', { className: 'live-step ' + (it.status === 'err' ? 'err' : 'ok') }, [
            el('div', { className: 'live-step-top' }, [
              el('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', textContent: it.source + ' → ' + it.target }),
              el('span', { className: 'mono', style: 'color:var(--text-muted);flex-shrink:0;', textContent: typeof it.durationMs === 'number' ? Math.round(it.durationMs) + ' мс' : '' }),
            ]),
            el('div', { className: 'live-step-detail mono', textContent: it.detail }),
          ]));
        }
      }

      container.append(el('div', { className: 'widget-card' }, [
        el('div', { className: 'widget-head' }, [
          el('span', { textContent: 'Агент и система (Live)' }),
          el('div', { style: 'display:flex;align-items:center;gap:4px;' }, [
            el('div', { className: 'segmented', style: 'width:94px;' }, [chatBtn, allBtn]),
            clearBtn,
          ]),
        ]),
        el('div', { className: 'live-group' }, [
          el('div', { className: 'live-group-head' }, [
            el('span', { textContent: liveFilter === 'chat' ? 'События диалога и HUB' : 'Поток платформы' }),
            el('span', { className: 'mono', style: 'color:var(--text-muted);', textContent: filtered.length + ' шт.' }),
          ]),
          listEl,
        ]),
        el('a', { href: '/journal', className: 'btn-soft', style: 'width:100%;', textContent: 'Открыть полный журнал логов →' }),
      ]));
    }
  }

  function renderHistoryView(container) {
    container.append(el('div', { className: 'drawer-head' }, [
      el('span', { className: 'drawer-title', textContent: 'Диалоги (HUB)' }),
      el('button', { type: 'button', className: 'btn-soft primary', textContent: '+ Новый', onclick: () => void createSession() }),
    ]));

    if (sessions.length === 0) {
      container.append(el('div', { style: 'font-size:12px;color:var(--text-muted);padding:12px 4px;', textContent: 'Сессий пока нет. Создайте новый диалог.' }));
      return;
    }

    for (const s of sessions) {
      const count = (s.conversationContext || []).length;
      const isAct = activeSession && activeSession.sessionId === s.sessionId;
      const isConfirm = pendingDeleteSessionId === s.sessionId;
      const card = el('div', { className: 'select-card' + (isAct ? ' active' : '') });
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        activeSession = s;
        pendingDeleteSessionId = '';
        renderMessages();
        applyChatUi();
        renderRightRail();
      });
      card.append(el('div', { className: 'select-card-top' }, [
        el('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', textContent: s.taskState?.goal || s.sessionId }),
        el('span', { className: 'mono', style: 'font-size:10px;color:var(--text-muted);', textContent: count + ' сообщ.' }),
      ]));
      card.append(el('div', { className: 'select-card-sub mono', textContent: (s.agentId || 'agent') + ' · ' + (s.modelId || '') }));
      if (isAct) {
        const actions = el('div', { style: 'display:flex;gap:5px;margin-top:6px;flex-wrap:wrap;' }, [
          el('button', {
            type: 'button', className: 'btn-soft', style: 'height:24px;font-size:10.5px;',
            textContent: 'Копия',
            onclick: (e) => {
              const txt = (s.conversationContext || []).map(m => '[' + (m.role || '') + '] ' + (m.content || '')).join('\\n\\n');
              void copyText(txt, e.currentTarget);
            },
          }),
          el('button', {
            type: 'button', className: 'btn-soft', style: 'height:24px;font-size:10.5px;',
            textContent: 'Чекпоинт',
            onclick: async () => {
              try {
                const res = await api('/api/hub/sessions/' + encodeURIComponent(s.sessionId) + '/checkpoint', {
                  method: 'POST', body: JSON.stringify({ summary: 'Чекпоинт из чата' }),
                });
                activeSession = res.session || activeSession;
                showBanner('Чекпоинт сохранён в HUB', 'ok');
                setTimeout(() => showBanner(''), 2000);
              } catch (err) { showBanner('Ошибка чекпоинта: ' + err.message, 'err'); }
            },
          }),
          el('button', {
            type: 'button', className: 'btn-soft danger', style: 'height:24px;font-size:10.5px;',
            textContent: isConfirm ? 'Точно удалить?' : 'Удалить',
            onclick: async () => {
              if (!isConfirm) { pendingDeleteSessionId = s.sessionId; renderRightRail(); return; }
              try {
                await api('/api/hub/sessions/' + encodeURIComponent(s.sessionId), { method: 'DELETE' });
                sessions = sessions.filter(x => x.sessionId !== s.sessionId);
                activeSession = sessions[0] || null;
                pendingDeleteSessionId = '';
                renderMessages();
                applyChatUi();
                renderRightRail();
              } catch (err) { showBanner('Ошибка удаления: ' + err.message, 'err'); }
            },
          }),
        ]);
        card.append(actions);
      }
      container.append(card);
    }
  }

  function backToMonitorBtn() {
    return el('button', {
      type: 'button', className: 'btn-soft', style: 'height:24px;font-size:11px;',
      textContent: '← Монитор',
      onclick: () => { rightView = 'monitor'; applyChatUi(); renderRightRail(); },
    });
  }

  function renderProvidersView(container) {
    container.append(el('div', { className: 'drawer-head' }, [
      el('span', { className: 'drawer-title', textContent: 'Провайдеры' }),
      backToMonitorBtn(),
    ]));
    for (const p of providers) {
      const active = workspaceConfig?.activeProvider === p.id;
      const card = el('button', {
        type: 'button',
        className: 'select-card' + (active ? ' active' : ''),
        onclick: async () => {
          if (!workspaceConfig) return;
          workspaceConfig.activeProvider = p.id;
          workspaceConfig.activeModel = p.defaultModel;
          await saveFullConfig({ activeProvider: p.id, activeModel: p.defaultModel });
        },
      }, [
        el('div', { className: 'select-card-top' }, [
          el('span', { textContent: p.name }),
          el('span', { className: p.configured ? 'trace-status-ok' : 'trace-status-warn', style: 'font-size:10px;', textContent: p.configured ? 'Готов' : 'Нужен ключ' }),
        ]),
        el('div', { className: 'select-card-sub mono', textContent: 'ENV: ' + p.envVar }),
        el('div', { style: 'font-size:11px;color:var(--text-secondary);', textContent: p.description }),
      ]);
      container.append(card);
    }
  }

  function renderModelsView(container) {
    container.append(el('div', { className: 'drawer-head' }, [
      el('span', { className: 'drawer-title', textContent: 'Модели и параметры' }),
      backToMonitorBtn(),
    ]));
    const prov = providers.find(p => p.id === workspaceConfig?.activeProvider) || providers[0];
    const presetSelect = el('select');
    for (const m of (prov?.models || ['gemini-2.5-flash'])) {
      const opt = el('option', { value: m, textContent: m });
      if (m === workspaceConfig?.activeModel) opt.selected = true;
      presetSelect.append(opt);
    }
    const customInput = el('input', { type: 'text', value: workspaceConfig?.activeModel || '' });
    presetSelect.addEventListener('change', () => { customInput.value = presetSelect.value; });
    const tempInput = el('input', { type: 'number', min: '0', max: '2', step: '0.1', value: String(workspaceConfig?.temperature ?? 0.5) });
    const tokInput = el('input', { type: 'number', min: '64', max: '32768', step: '64', value: String(workspaceConfig?.maxTokens ?? 2048) });

    container.append(el('div', { className: 'widget-card' }, [
      el('div', { className: 'field' }, [el('label', { textContent: 'Пресет модели (' + (prov?.name || '') + ')' }), presetSelect]),
      el('div', { className: 'field' }, [el('label', { textContent: 'ID модели (можно свой)' }), customInput]),
      el('div', { className: 'field-row' }, [
        el('div', { className: 'field' }, [el('label', { textContent: 'Temperature' }), tempInput]),
        el('div', { className: 'field' }, [el('label', { textContent: 'Max tokens' }), tokInput]),
      ]),
      el('button', {
        type: 'button', className: 'btn-soft primary', textContent: 'Сохранить модель',
        onclick: async () => {
          const model = customInput.value.trim() || presetSelect.value;
          await saveFullConfig({
            activeModel: model,
            temperature: Number(tempInput.value),
            maxTokens: Number(tokInput.value),
          });
        },
      }),
    ]));
  }

  function renderContextView(container) {
    container.append(el('div', { className: 'drawer-head' }, [
      el('span', { className: 'drawer-title', textContent: 'Контекст и промпт' }),
      backToMonitorBtn(),
    ]));
    const ta = el('textarea', { rows: '9', value: workspaceConfig?.systemPrompt || '' });
    ta.value = workspaceConfig?.systemPrompt || '';
    container.append(el('div', { className: 'widget-card' }, [
      el('div', { className: 'field' }, [el('label', { textContent: 'Системный промпт' }), ta]),
      el('button', {
        type: 'button', className: 'btn-soft primary', textContent: 'Сохранить контекст',
        onclick: () => void saveFullConfig({ systemPrompt: ta.value }),
      }),
    ]));
  }

  function renderAgentsView(container) {
    container.append(el('div', { className: 'drawer-head' }, [
      el('span', { className: 'drawer-title', textContent: 'Агенты' }),
      backToMonitorBtn(),
    ]));
    for (const a of (workspaceConfig?.agents || [])) {
      const act = workspaceConfig.activeAgentId === a.id;
      container.append(el('button', {
        type: 'button',
        className: 'select-card' + (act ? ' active' : ''),
        onclick: () => void saveFullConfig({
          activeAgentId: a.id,
          activeProvider: a.provider,
          activeModel: a.model,
          temperature: a.temperature,
          maxTokens: a.maxTokens,
          systemPrompt: a.systemPrompt,
        }),
      }, [
        el('div', { className: 'select-card-top' }, [
          el('span', { textContent: a.name }),
          el('span', { className: 'mono', style: 'font-size:10px;color:var(--text-muted);', textContent: a.provider }),
        ]),
        el('div', { className: 'select-card-sub', textContent: a.role }),
      ]));
    }
    const nameIn = el('input', { type: 'text', placeholder: 'Имя нового агента' });
    const roleIn = el('input', { type: 'text', placeholder: 'Роль / специализация' });
    container.append(el('div', { className: 'widget-card' }, [
      el('div', { className: 'widget-head' }, [el('span', { textContent: 'Добавить агента' })]),
      el('div', { className: 'field' }, [nameIn]),
      el('div', { className: 'field' }, [roleIn]),
      el('button', {
        type: 'button', className: 'btn-soft primary', textContent: '+ Создать агента',
        onclick: async () => {
          const name = nameIn.value.trim();
          if (!name || !workspaceConfig) return;
          const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('agent-' + Date.now());
          const next = [...workspaceConfig.agents, {
            id, name, role: roleIn.value.trim() || 'Агент рабочей зоны',
            provider: workspaceConfig.activeProvider, model: workspaceConfig.activeModel,
            systemPrompt: 'Ты — агент ' + name + '. ' + (roleIn.value.trim() || ''),
            temperature: workspaceConfig.temperature, maxTokens: workspaceConfig.maxTokens,
          }];
          await saveFullConfig({ agents: next, activeAgentId: id });
        },
      }),
    ]));
  }

  function renderSettingsView(container) {
    const ui = getChatUi();
    container.append(el('div', { className: 'drawer-head' }, [
      el('span', { className: 'drawer-title', textContent: 'Настройки интерфейса' }),
      backToMonitorBtn(),
    ]));

    container.append(el('div', { className: 'widget-card' }, [
      el('div', { style: 'font-size:12px;color:var(--text-secondary);line-height:1.45;', textContent: 'Полная регулировка размеров панелей, видимости пунктов меню, акцента и блоков доступна в OneCore Studio.' }),
      el('a', { href: '/studio/?tab=chat-ui', className: 'btn-soft primary', style: 'width:100%;', textContent: 'Открыть настройщик в OneCore Studio →' }),
    ]));

    const mkCheck = (label, key) => {
      const input = el('input', { type: 'checkbox' });
      input.checked = Boolean(ui[key]);
      input.addEventListener('change', () => queuePersistChatUi({ [key]: input.checked }));
      return el('label', { className: 'toggle-row' }, [el('span', { textContent: label }), input]);
    };

    const lw = el('input', { type: 'number', min: '180', max: '420', value: String(ui.leftWidth) });
    const rw = el('input', { type: 'number', min: '240', max: '480', value: String(ui.rightWidth) });
    lw.addEventListener('change', () => queuePersistChatUi({ leftWidth: Number(lw.value) }));
    rw.addEventListener('change', () => queuePersistChatUi({ rightWidth: Number(rw.value) }));

    container.append(el('div', { className: 'widget-card' }, [
      el('div', { className: 'widget-head' }, [el('span', { textContent: 'Быстрые параметры' })]),
      el('div', { className: 'field-row' }, [
        el('div', { className: 'field' }, [el('label', { textContent: 'Левая (px)' }), lw]),
        el('div', { className: 'field' }, [el('label', { textContent: 'Правая (px)' }), rw]),
      ]),
      mkCheck('Показывать ресурсы системы', 'showSystemResources'),
      mkCheck('Показывать Live-поток', 'showLiveTrace'),
      mkCheck('Карточка проекта', 'showProjectCard'),
      mkCheck('Компактные сообщения', 'compactMessages'),
    ]));
  }

  function renderRightRail() {
    const body = $('right-body');
    body.replaceChildren();
    if (rightView === 'history') renderHistoryView(body);
    else if (rightView === 'context') renderContextView(body);
    else if (rightView === 'providers') renderProvidersView(body);
    else if (rightView === 'models') renderModelsView(body);
    else if (rightView === 'agents') renderAgentsView(body);
    else if (rightView === 'settings') renderSettingsView(body);
    else renderMonitorView(body);
  }

  async function saveFullConfig(patch) {
    try {
      const res = await api('/api/workspace/config', { method: 'PUT', body: JSON.stringify(patch) });
      workspaceConfig = res.config;
      providers = res.providers || providers;
      applyChatUi();
      renderRightRail();
      showBanner('Настройки сохранены', 'ok');
      setTimeout(() => showBanner(''), 1800);
      if (bc) bc.postMessage({ type: 'chat-ui-updated' });
    } catch (err) {
      showBanner('Ошибка сохранения: ' + err.message, 'err');
    }
  }

  async function createSession() {
    try {
      const agent = activeAgent();
      const agentId = agent ? agent.id : 'orchestrator';
      const modelId = workspaceConfig ? workspaceConfig.activeModel : 'gemini-2.5-flash';
      const goal = 'Чат: ' + (agent ? agent.name : agentId);
      const res = await api('/api/hub/sessions', { method: 'POST', body: JSON.stringify({ agentId, modelId, goal }) });
      activeSession = res.session;
      sessions = [res.session, ...sessions.filter(s => s.sessionId !== res.session.sessionId)];
      applyChatUi();
      renderMessages();
      renderRightRail();
      showBanner('');
      $('chat-input').focus();
    } catch (err) {
      showBanner('Не удалось создать сессию HUB: ' + err.message, 'err');
    }
  }

  async function sendMessage() {
    if (sending) return;
    const text = $('chat-input').value.trim();
    if (!text) return;
    sending = true;
    $('send-btn').disabled = true;
    showBanner('');
    try {
      if (!activeSession) await createSession();
      if (!activeSession) return;
      $('chat-input').value = '';
      $('chat-input').style.height = 'auto';
      const ui = getChatUi();
      const res = await api('/api/workspace/chat', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activeSession.sessionId,
          message: text,
          agentId: workspaceConfig?.activeAgentId,
          provider: workspaceConfig?.activeProvider,
          model: workspaceConfig?.activeModel,
          temperature: workspaceConfig?.temperature,
          maxTokens: workspaceConfig?.maxTokens,
          systemPrompt: workspaceConfig?.systemPrompt,
          mode: ui.activeMode,
          profile: ui.activeProfile,
        }),
      });
      activeSession = res.session;
      sessions = [res.session, ...sessions.filter(s => s.sessionId !== res.session.sessionId)];
      renderMessages();
      applyChatUi();
      void refreshTelemetry();
      if (res.completion && !res.completion.ok) {
        showBanner(res.completion.error || 'Ошибка провайдера', 'err');
      } else if (res.completion && !res.completion.configured) {
        showBanner('Сообщение сохранено в HUB. Задайте ключ провайдера в переменных окружения сервера.', '');
      }
    } catch (err) {
      showBanner('Ошибка отправки: ' + err.message, 'err');
    } finally {
      sending = false;
      $('send-btn').disabled = false;
    }
  }

  let structureEntities = [];
  let structureRelations = [];
  let activePageId = null;
  const collapsedNodes = new Set();

  function isSafeHref(raw) {
    if (!raw || typeof raw !== 'string') return false;
    const t = raw.trim();
    return t.startsWith('/') || /^https?:\\/\\//i.test(t);
  }

  function resolvePageIdFor(entity) {
    if (!entity) return null;
    if (entity.type === 'page') return entity.id;
    const childPage = structureEntities.find(e => e.parentId === entity.id && e.type === 'page' && e.visible !== false);
    if (childPage) return childPage.id;
    if (entity.targetId) {
      const target = structureEntities.find(e => e.id === entity.targetId);
      if (target) return resolvePageIdFor(target);
    }
    return null;
  }

  function openCustomPage(pageId) {
    const page = structureEntities.find(e => e.id === pageId && e.type === 'page');
    if (!page) return;
    activePageId = pageId;
    $('messages-list').hidden = true;
    $('composer-outer').hidden = true;
    const panel = $('page-view-panel');
    panel.hidden = false;
    renderCustomPage(page);
    renderDynamicMenu();
    $('rail-left').classList.remove('mobile-open');
    try {
      const u = new URL(location.href);
      u.searchParams.set('pageId', pageId);
      history.replaceState(null, '', u.toString());
    } catch {}
  }

  function closeCustomPage() {
    activePageId = null;
    $('page-view-panel').hidden = true;
    $('messages-list').hidden = false;
    $('composer-outer').hidden = false;
    renderDynamicMenu();
    try {
      const u = new URL(location.href);
      u.searchParams.delete('pageId');
      history.replaceState(null, '', u.toString());
    } catch {}
  }

  function appendBlockMeta(container, blk) {
    const row = el('div', { className: 'cp-meta-row' });
    row.append(el('span', { className: 'cp-mode-chip', textContent: blk.id }));
    if (blk.blockKind) row.append(el('span', { className: 'cp-mode-chip', textContent: blk.blockKind }));
    if (blk.displayMode) row.append(el('span', { className: 'cp-mode-chip', textContent: 'display:' + blk.displayMode }));
    if (blk.updateMode) row.append(el('span', { className: 'cp-mode-chip' + (blk.updateMode === 'live' ? ' live' : ''), textContent: 'update:' + blk.updateMode }));
    if (blk.blockRole && blk.blockRole !== 'standalone') row.append(el('span', { className: 'cp-mode-chip', textContent: blk.blockRole }));
    container.append(row);
  }

  function renderBlock(blk) {
    const kind = blk.blockKind || 'text';
    const text = blk.content || '';
    const desc = blk.description || '';
    if (kind === 'heading') {
      return el('h2', { className: 'cp-block-heading', textContent: text || blk.name });
    }
    if (kind === 'button') {
      const label = blk.buttonLabel || blk.name || 'Открыть';
      const href = isSafeHref(blk.url) ? blk.url.trim() : '#';
      const a = el('a', { className: 'cp-block-btn', textContent: label });
      a.setAttribute('href', href);
      return a;
    }
    if (kind === 'image') {
      const wrap = el('figure', { style: 'margin:0;display:flex;flex-direction:column;gap:6px;' });
      if (isSafeHref(blk.url)) {
        const img = el('img', { className: 'cp-block-img' });
        img.setAttribute('src', blk.url.trim());
        img.setAttribute('alt', blk.name || '');
        wrap.append(img);
      }
      if (desc || text) wrap.append(el('figcaption', { className: 'cp-sub', textContent: desc || text }));
      return wrap;
    }
    if (kind === 'video') {
      const wrap = el('div', { className: 'cp-block-card' });
      wrap.append(el('strong', { textContent: blk.name || 'Видео' }));
      if (isSafeHref(blk.url)) {
        const link = el('a', { className: 'cp-block-btn', textContent: 'Открыть видео' });
        link.setAttribute('href', blk.url.trim());
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener');
        wrap.append(link);
      }
      if (text) wrap.append(el('p', { className: 'cp-block-text', textContent: text }));
      return wrap;
    }
    if (kind === 'card' || kind === 'info' || kind === 'auxiliary' || kind === 'list-header' || kind === 'control' || kind === 'chart') {
      const card = el('div', { className: 'cp-block-card' });
      card.append(el('strong', { textContent: blk.name }));
      appendBlockMeta(card, blk);
      if (desc) card.append(el('div', { className: 'cp-sub', textContent: desc }));
      if (text) card.append(el('p', { className: 'cp-block-text', textContent: text }));
      if (blk.buttonLabel && isSafeHref(blk.url)) {
        const a = el('a', { className: 'cp-block-btn', textContent: blk.buttonLabel });
        a.setAttribute('href', blk.url.trim());
        card.append(a);
      }
      return card;
    }
    if (kind === 'indicator') {
      const card = el('div', { className: 'cp-block-card' });
      card.append(el('strong', { textContent: blk.name }));
      appendBlockMeta(card, blk);
      const grid = el('div', { className: 'cp-ind-grid' });
      const items = Array.isArray(blk.items) && blk.items.length > 0 ? blk.items : [text || 'Онлайн'];
      for (const it of items) grid.append(el('div', { className: 'cp-ind-tile', textContent: it }));
      card.append(grid);
      return card;
    }
    if (kind === 'event-log') {
      const card = el('div', { className: 'cp-block-card' });
      card.append(el('strong', { textContent: blk.name }));
      appendBlockMeta(card, blk);
      const ul = el('ul', { className: 'cp-block-list' });
      const recent = eventsLog.slice(0, 5);
      if (recent.length > 0) {
        for (const ev of recent) ul.append(el('li', { textContent: (ev.name || ev.type || 'event') + ' · ' + (ev.timestamp || '') }));
      } else {
        ul.append(el('li', { textContent: text || 'Ожидание событий в реальном времени…' }));
      }
      card.append(ul);
      return card;
    }
    if (kind === 'relation-tree') {
      const card = el('div', { className: 'cp-block-card' });
      card.append(el('strong', { textContent: blk.name }));
      appendBlockMeta(card, blk);
      if (desc) card.append(el('div', { className: 'cp-sub', textContent: desc }));
      const outRels = structureRelations.filter(r => r.sourceId === blk.id);
      const targetIds = new Set([blk.id, ...outRels.map(r => r.targetId)]);
      const groupRels = structureRelations.filter(r => targetIds.has(r.targetId) || targetIds.has(r.sourceId));
      const ul = el('ul', { className: 'cp-block-list' });
      if (groupRels.length === 0) {
        ul.append(el('li', { textContent: 'Явные связи не добавлены.' }));
      } else {
        for (const r of groupRels) ul.append(el('li', { textContent: r.sourceId + ' —[' + r.kind + ']→ ' + r.targetId + (r.label ? ' (' + r.label + ')' : '') }));
      }
      card.append(ul);
      return card;
    }
    if (kind === 'gallery') {
      const grid = el('div', { className: 'cp-block-gallery' });
      const items = Array.isArray(blk.items) ? blk.items : [];
      for (const item of items) {
        if (isSafeHref(item)) {
          const img = el('img', { className: 'cp-block-img' });
          img.setAttribute('src', item.trim());
          img.setAttribute('alt', blk.name || '');
          grid.append(img);
        } else {
          grid.append(el('div', { className: 'cp-block-card', textContent: item }));
        }
      }
      return grid;
    }
    if (kind === 'list') {
      const card = el('div', { className: 'cp-block-card' });
      const headRow = el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;' });
      headRow.append(el('strong', { textContent: blk.name }));
      const studioLink = el('a', { className: 'compact-btn', textContent: 'Контракт списка ↗' });
      studioLink.setAttribute('href', '/studio/?tab=chat-ui&subtab=lists');
      headRow.append(studioLink);
      card.append(headRow);
      appendBlockMeta(card, blk);
      if (desc) card.append(el('div', { className: 'cp-sub', textContent: desc }));
      const host = el('div', { className: 'clb-root' });
      card.append(host);

      const fallbackList = () => {
        host.replaceChildren();
        const ul = el('ul', { className: 'cp-block-list' });
        const items = Array.isArray(blk.items) && blk.items.length > 0 ? blk.items : (text ? text.split('\\n') : []);
        for (const item of items) {
          if (item.trim()) ul.append(el('li', { textContent: item.trim() }));
        }
        host.append(ul);
      };

      const filterState = { search: '', filter1: '', filter2: '' };
      let armedDeleteId = null;

      const toneClass = (v) => {
        const s = String(v || '').toLowerCase();
        if (s.includes('ошиб') || s.includes('error')) return ' err';
        if (s.includes('отключ') || s.includes('вниман') || s.includes('warn')) return ' warn';
        if (s.includes('актив') || s.includes('норм') || s.includes('работ')) return ' ok';
        return '';
      };

      const openModal = (bundle, item) => {
        const cfg = bundle.config;
        const bg = el('div', { className: 'clb-modal-bg' });
        const modal = el('div', { className: 'clb-modal' });
        const closeBtn = el('button', { type: 'button', className: 'btn-soft', textContent: '✕' });
        closeBtn.addEventListener('click', () => bg.remove());
        modal.append(el('div', { className: 'clb-modal-head' }, [
          el('strong', { textContent: item ? (cfg.form?.editTitle || 'Редактирование записи') : (cfg.form?.createTitle || 'Новая запись') }),
          closeBtn,
        ]));
        const form = el('form', { className: 'clb-form' });
        const field = (label, input) => el('div', { className: 'field' }, [el('label', { textContent: label }), input]);
        const fTitle = el('input', { type: 'text', value: item?.title || '' });
        fTitle.required = true;
        const fIcon = el('input', { type: 'text', value: item?.icon || '•' });
        const fDesc = el('textarea', { rows: '2' }); fDesc.value = item?.description || '';
        const fCat = el('input', { type: 'text', value: item?.category || '' });
        const fStatus = el('input', { type: 'text', value: item?.status || 'Активен' });
        const fMeta = el('input', { type: 'text', value: item?.metadata || '' });
        const fBadge = el('input', { type: 'text', value: item?.badge || '' });
        const fToggle = el('input', { type: 'checkbox' }); fToggle.checked = item ? Boolean(item.toggle) : true;
        const errNote = el('div', { className: 'cp-sub', style: 'color:var(--err);' });
        const submitBtn = el('button', { type: 'submit', className: 'btn-soft primary', textContent: 'Сохранить' });
        const cancelBtn = el('button', { type: 'button', className: 'btn-soft', textContent: 'Отмена' });
        cancelBtn.addEventListener('click', () => bg.remove());
        form.append(
          el('div', { className: 'field-row' }, [field('Наименование *', fTitle), field('Иконка', fIcon)]),
          field('Описание', fDesc),
          el('div', { className: 'field-row' }, [field('Категория / тип', fCat), field('Статус', fStatus)]),
          el('div', { className: 'field-row' }, [field('Доп. сведения', fMeta), field('Метка', fBadge)]),
          el('label', { className: 'toggle-row' }, [el('span', { textContent: 'Включено (ON/OFF)' }), fToggle]),
          errNote,
          el('div', { style: 'display:flex;justify-content:flex-end;gap:8px;' }, [cancelBtn, submitBtn]),
        );
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          errNote.textContent = '';
          const payload = {
            title: fTitle.value,
            icon: fIcon.value,
            description: fDesc.value,
            category: fCat.value,
            status: fStatus.value,
            metadata: fMeta.value,
            badge: fBadge.value,
            toggle: fToggle.checked,
          };
          const endpoint = item
            ? '/api/lists/' + encodeURIComponent(cfg.id) + '/items/' + encodeURIComponent(item.id)
            : '/api/lists/' + encodeURIComponent(cfg.id) + '/items';
          const res = await fetch(endpoint, {
            method: item ? 'PATCH' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (!res.ok) {
            errNote.textContent = 'Не удалось сохранить запись.';
            return;
          }
          bg.remove();
          void hydrateList();
        });
        modal.append(form);
        bg.append(modal);
        document.body.append(bg);
        fTitle.focus();
      };

      const renderContract = (bundle) => {
        host.replaceChildren();
        const cfg = bundle.config;
        const isEditable = cfg.mode === 'editable';
        const globalOn = new Set((bundle.availableComponents || []).filter(c => c.enabled).map(c => c.id));
        const hasComp = (id) => Boolean(cfg.card?.components?.[id]) && globalOn.has(id);

        const hdr = el('div', { className: 'clb-header' });
        if (cfg.header?.search) {
          const inp = el('input', { type: 'search', className: 'clb-search', placeholder: 'Поиск по списку…', value: filterState.search });
          inp.addEventListener('input', () => { filterState.search = inp.value; void hydrateList(); });
          hdr.append(inp);
        }
        (bundle.discoveredFilters || []).forEach((flt, idx) => {
          const key = idx === 0 ? 'filter1' : 'filter2';
          const sel = el('select', { className: 'clb-filter' });
          sel.append(el('option', { value: '', textContent: flt.label + ': все' }));
          for (const opt of flt.options || []) {
            sel.append(el('option', { value: opt.value, textContent: opt.value + ' (' + opt.count + ')' }));
          }
          sel.value = filterState[key] || '';
          sel.addEventListener('change', () => { filterState[key] = sel.value; void hydrateList(); });
          hdr.append(sel);
        });
        if (isEditable || cfg.header?.addButton) {
          const addBtn = el('button', { type: 'button', className: 'btn-soft primary', textContent: '＋ ' + (cfg.header?.addButtonLabel || 'Добавить') });
          addBtn.addEventListener('click', () => openModal(bundle, null));
          hdr.append(addBtn);
        }
        host.append(hdr);

        const listWrap = el('div', { className: 'clb-cards' });
        const rows = Array.isArray(bundle.items) ? bundle.items : [];
        if (rows.length === 0) {
          listWrap.append(el('div', { className: 'cp-sub', textContent: 'Нет подходящих записей.' }));
        }
        for (const item of rows) {
          const body = el('div', { className: 'clb-body' });
          const tRow = el('div', { className: 'clb-title-row' });
          if (hasComp('title')) tRow.append(el('span', { className: 'clb-title', textContent: item.title }));
          if (hasComp('badge') && item.badge) tRow.append(el('span', { className: 'clb-chip', textContent: item.badge }));
          if (hasComp('counter') && typeof item.counter === 'number') tRow.append(el('span', { className: 'clb-chip', textContent: '×' + item.counter }));
          body.append(tRow);
          if (hasComp('description') && item.description) body.append(el('div', { className: 'clb-desc', textContent: item.description }));
          if (hasComp('metadata') && (item.metadata || item.category)) body.append(el('div', { className: 'clb-meta', textContent: [item.category, item.metadata].filter(Boolean).join(' · ') }));
          const chips = el('div', { className: 'clb-chips' });
          if (hasComp('status') && item.status) chips.append(el('span', { className: 'clb-chip' + toneClass(item.status), textContent: item.status }));
          if (hasComp('indicator') && item.indicator) chips.append(el('span', { className: 'clb-chip' + toneClass(item.indicator), textContent: '● ' + item.indicator }));
          if (hasComp('date') && item.date) chips.append(el('span', { className: 'clb-chip', textContent: item.date }));
          if (hasComp('relation') && item.relation) chips.append(el('span', { className: 'clb-chip', textContent: '→ ' + item.relation }));
          if (chips.childElementCount > 0) body.append(chips);
          if (hasComp('progress') && typeof item.progress === 'number') {
            const bar = el('div', { className: 'clb-progress-bar' });
            bar.style.width = Math.max(0, Math.min(100, item.progress)) + '%';
            body.append(el('div', { className: 'clb-progress' }, [bar]));
          }

          const main = el('div', { className: 'clb-card-main' });
          if (hasComp('icon')) main.append(el('div', { className: 'clb-icon', textContent: item.icon || '•' }));
          main.append(body);

          const side = el('div', { className: 'clb-side' });
          if (isEditable && hasComp('toggle')) {
            const isOn = Boolean(item.toggle);
            const tBtn = el('button', { type: 'button', className: 'clb-toggle' + (isOn ? ' on' : ''), textContent: isOn ? 'ON' : 'OFF' });
            tBtn.addEventListener('click', async () => {
              await fetch('/api/lists/' + encodeURIComponent(cfg.id) + '/items/' + encodeURIComponent(item.id), {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ toggle: !isOn, status: !isOn ? 'Активен' : 'Отключён' }),
              });
              void hydrateList();
            });
            side.append(tBtn);
          }
          if (isEditable && hasComp('action-edit')) {
            const eBtn = el('button', { type: 'button', className: 'btn-soft', textContent: 'Изменить' });
            eBtn.addEventListener('click', () => openModal(bundle, item));
            side.append(eBtn);
          }
          if (isEditable && hasComp('action-delete')) {
            const armed = armedDeleteId === item.id;
            const dBtn = el('button', { type: 'button', className: 'btn-soft danger', textContent: armed ? 'Подтвердить?' : 'Удалить' });
            dBtn.addEventListener('click', async () => {
              if (armedDeleteId !== item.id) {
                armedDeleteId = item.id;
                renderContract(bundle);
                return;
              }
              armedDeleteId = null;
              await fetch('/api/lists/' + encodeURIComponent(cfg.id) + '/items/' + encodeURIComponent(item.id), { method: 'DELETE' });
              void hydrateList();
            });
            side.append(dBtn);
          }
          listWrap.append(el('div', { className: 'clb-card' }, [main, side.childElementCount > 0 ? side : null]));
        }
        host.append(listWrap);
      };

      const hydrateList = async () => {
        try {
          const qs = new URLSearchParams();
          if (filterState.search) qs.set('search', filterState.search);
          if (filterState.filter1) qs.set('filter1', filterState.filter1);
          if (filterState.filter2) qs.set('filter2', filterState.filter2);
          const q = qs.toString();
          const res = await fetch('/api/lists/' + encodeURIComponent(blk.id) + (q ? '?' + q : ''));
          if (!res.ok) { fallbackList(); return; }
          const bundle = await res.json();
          renderContract(bundle);
        } catch {
          fallbackList();
        }
      };
      void hydrateList();
      return card;
    }
    if (kind === 'table') {
      const table = el('table', { className: 'cp-block-table' });
      const rows = Array.isArray(blk.items) && blk.items.length > 0 ? blk.items : (text ? text.split('\\n') : []);
      for (const rowText of rows) {
        const tr = el('tr');
        for (const cell of rowText.split('|')) {
          tr.append(el('td', { textContent: cell.trim() }));
        }
        table.append(tr);
      }
      return table;
    }
    if (kind === 'form') {
      const form = el('form', { className: 'cp-block-form cp-block-card' });
      form.append(el('strong', { textContent: blk.name }));
      appendBlockMeta(form, blk);
      if (desc) form.append(el('div', { className: 'cp-sub', textContent: desc }));
      const fields = Array.isArray(blk.items) && blk.items.length > 0 ? blk.items : ['Сообщение'];
      for (const f of fields) {
        const input = el('input', { type: 'text' });
        input.setAttribute('placeholder', f);
        form.append(input);
      }
      const btn = el('button', { type: 'submit', className: 'cp-block-btn', textContent: blk.buttonLabel || 'Отправить' });
      const note = el('span', { className: 'cp-sub' });
      form.append(btn, note);
      form.addEventListener('submit', (e) => { e.preventDefault(); note.textContent = 'Форма обработана локально (демо-блок).'; });
      return form;
    }
    return el('p', { className: 'cp-block-text', textContent: text || desc || blk.name });
  }

  function renderCustomPage(page) {
    const panel = $('page-view-panel');
    panel.replaceChildren();
    const top = el('div', { className: 'cp-topbar' });
    const meta = el('div', { className: 'cp-meta' }, [
      el('h1', { className: 'cp-title', textContent: page.name }),
      page.description ? el('div', { className: 'cp-sub', textContent: page.description }) : null,
    ]);
    const controls = el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' });
    controls.append(el('span', { className: 'cp-id-pill', textContent: page.id + ' · v' + (page.version || 1) }));
    const editLink = el('a', { className: 'compact-btn', textContent: 'Править в Studio' });
    editLink.setAttribute('href', '/studio/?tab=chat-ui');
    const backBtn = el('button', { type: 'button', className: 'send-btn', style: 'height:32px;padding:0 12px;', textContent: '← Вернуться к чату' });
    backBtn.addEventListener('click', closeCustomPage);
    controls.append(editLink, backBtn);
    top.append(meta, controls);
    panel.append(top);

    const sections = structureEntities
      .filter(e => e.parentId === page.id && e.type === 'page_section' && e.visible !== false)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

    const directBlocks = structureEntities
      .filter(e => e.parentId === page.id && e.type === 'block' && e.visible !== false)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

    if (sections.length === 0 && directBlocks.length === 0) {
      panel.append(el('div', { className: 'cp-section' }, [
        el('p', { className: 'cp-block-text', textContent: page.content || 'На этой странице пока нет секций и блоков. Добавьте их в OneCore Studio → Меню и страницы.' }),
      ]));
      return;
    }

    for (const sec of sections) {
      const layout = sec.layout || 'stack';
      const secEl = el('section', { className: 'cp-section ' + layout });
      if (sec.name) secEl.append(el('div', { className: 'cp-sec-head', textContent: sec.name }));
      if (sec.description) secEl.append(el('div', { className: 'cp-sub', textContent: sec.description }));
      const grid = el('div', { className: 'cp-sec-grid' });
      const blocks = structureEntities
        .filter(e => e.parentId === sec.id && e.type === 'block' && e.visible !== false)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      for (const blk of blocks) grid.append(renderBlock(blk));
      secEl.append(grid);
      panel.append(secEl);
    }

    if (directBlocks.length > 0) {
      const wrap = el('section', { className: 'cp-section stack' });
      const grid = el('div', { className: 'cp-sec-grid' });
      for (const blk of directBlocks) grid.append(renderBlock(blk));
      wrap.append(grid);
      panel.append(wrap);
    }
  }

  function renderDynamicMenu() {
    const nav = $('left-menu-nav');
    if (!nav) return;
    nav.replaceChildren();
    const ui = getChatUi();
    const menuVis = ui.menuVisibility || {};

    const roots = structureEntities
      .filter(e => e.type === 'menu' && e.visible !== false)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const entryParents = roots.length > 0 ? roots : [{ id: null, type: 'menu', name: 'Меню' }];

    const renderChildren = (parentId, depth, container) => {
      const children = structureEntities
        .filter(e => e.parentId === parentId && e.visible !== false && e.type !== 'page_section' && e.type !== 'block')
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

      for (const item of children) {
        if (item.icon && item.icon in menuVis && !menuVis[item.icon]) continue;

        if (item.type === 'section' || item.type === 'subsection') {
          const subKids = structureEntities.filter(c => c.parentId === item.id && c.visible !== false && c.type !== 'page_section' && c.type !== 'block');
          const hasStructuralKids = subKids.some(c => c.type === 'section' || c.type === 'subsection' || c.type === 'menu_item');
          const ownPageId = resolvePageIdFor(item);

          if (!hasStructuralKids && ownPageId) {
            const btn = el('button', {
              type: 'button',
              className: 'menu-item' + (activePageId === ownPageId ? ' active' : ''),
              style: 'padding-left:' + (10 + depth * 12) + 'px',
            }, [
              el('span', { textContent: item.name }),
              el('span', { className: 'chev', textContent: '›' }),
            ]);
            btn.addEventListener('click', () => openCustomPage(ownPageId));
            container.append(btn);
            continue;
          }

          const collapsed = collapsedNodes.has(item.id);
          const groupBtn = el('button', {
            type: 'button',
            className: 'menu-item menu-group-toggle' + (collapsed ? ' collapsed' : ''),
            style: 'padding-left:' + (10 + depth * 12) + 'px',
          }, [
            el('span', { textContent: item.name }),
            el('span', { className: 'chev', textContent: '▾' }),
          ]);
          const childWrap = el('div', { className: 'menu-children', hidden: collapsed });
          groupBtn.addEventListener('click', () => {
            if (collapsedNodes.has(item.id)) collapsedNodes.delete(item.id);
            else collapsedNodes.add(item.id);
            const nowCollapsed = collapsedNodes.has(item.id);
            groupBtn.classList.toggle('collapsed', nowCollapsed);
            childWrap.hidden = nowCollapsed;
          });
          container.append(groupBtn, childWrap);
          renderChildren(item.id, depth + 1, childWrap);
          continue;
        }

        if (item.type === 'page') {
          const btn = el('button', {
            type: 'button',
            className: 'menu-item' + (activePageId === item.id ? ' active' : ''),
            style: 'padding-left:' + (10 + depth * 12) + 'px',
          }, [
            el('span', { textContent: item.name }),
            el('span', { className: 'menu-badge', textContent: 'стр' }),
          ]);
          btn.addEventListener('click', () => openCustomPage(item.id));
          container.append(btn);
          continue;
        }

        if (item.type === 'menu_item') {
          const targetPage = item.targetId ? resolvePageIdFor(structureEntities.find(e => e.id === item.targetId)) : null;
          if (targetPage) {
            const btn = el('button', {
              type: 'button',
              className: 'menu-item' + (activePageId === targetPage ? ' active' : ''),
              style: 'padding-left:' + (10 + depth * 12) + 'px',
            }, [
              el('span', { textContent: item.name }),
              el('span', { className: 'chev', textContent: '›' }),
            ]);
            btn.addEventListener('click', () => openCustomPage(targetPage));
            container.append(btn);
          } else if (item.action && item.action.startsWith('drawer:')) {
            const drawer = item.action.slice(7);
            const btn = el('button', {
              type: 'button',
              className: 'menu-item' + (rightView === drawer ? ' active' : ''),
              style: 'padding-left:' + (10 + depth * 12) + 'px',
            }, [
              el('span', { textContent: item.name }),
              el('span', { className: 'chev', textContent: '›' }),
            ]);
            btn.addEventListener('click', () => {
              rightView = drawer;
              applyChatUi();
              renderRightRail();
              renderDynamicMenu();
              $('rail-left').classList.remove('mobile-open');
              if (window.innerWidth <= 1100) $('rail-right').classList.add('mobile-open');
            });
            container.append(btn);
          } else if (item.action && item.action.startsWith('href:') && isSafeHref(item.action.slice(5))) {
            const a = el('a', {
              className: 'menu-item',
              style: 'padding-left:' + (10 + depth * 12) + 'px',
            }, [
              el('span', { textContent: item.name }),
              el('span', { className: 'chev', textContent: '›' }),
            ]);
            a.setAttribute('href', item.action.slice(5).trim());
            container.append(a);
          } else {
            const btn = el('button', {
              type: 'button',
              className: 'menu-item',
              style: 'padding-left:' + (10 + depth * 12) + 'px',
            }, [el('span', { textContent: item.name })]);
            container.append(btn);
          }
        }
      }
    };

    entryParents.forEach((rootNode, idx) => {
      if (idx > 0) nav.append(el('div', { className: 'menu-sep' }));
      renderChildren(rootNode.id, 0, nav);
    });
  }

  async function refreshStructure() {
    try {
      const sRes = await api('/api/workspace/structure');
      structureEntities = sRes?.structure?.entities || [];
      structureRelations = sRes?.structure?.relations || [];
      renderDynamicMenu();
      if (activePageId) {
        const page = structureEntities.find(e => e.id === activePageId && e.type === 'page');
        if (page) renderCustomPage(page);
        else closeCustomPage();
      }
    } catch {}
  }

  async function refreshConfigOnly() {
    try {
      const [cfgRes] = await Promise.all([
        api('/api/workspace/config'),
        refreshStructure(),
      ]);
      workspaceConfig = cfgRes.config;
      providers = cfgRes.providers || [];
      applyChatUi();
      renderDynamicMenu();
      renderMessages();
      if (rightView === 'monitor' || rightView === 'settings') renderRightRail();
    } catch {}
  }

  async function refreshTelemetry() {
    const [procRes, commRes, evRes, statusRes] = await Promise.all([
      api('/api/diagnostics/processes').catch(() => null),
      api('/api/diagnostics/communications?limit=40').catch(() => null),
      api('/api/diagnostics/events?type=all&limit=40').catch(() => null),
      api('/status').catch(() => null),
    ]);
    if (procRes) telemetry = procRes;
    if (commRes && Array.isArray(commRes.entries)) comms = commRes.entries;
    if (evRes && Array.isArray(evRes.entries)) eventsLog = evRes.entries;
    if (statusRes) {
      modulesCount = Array.isArray(statusRes.modules) ? statusRes.modules.length : modulesCount;
      const cs = statusRes.contours ? Object.values(statusRes.contours) : [];
      contoursTotal = cs.length + 1;
      contoursOnline = 1 + cs.filter(c => c && c.status === 'online').length;
    }
    applyChatUi();
    if (rightView === 'monitor') renderRightRail();
  }

  async function loadAll() {
    const [cfgRes, sessRes, projRes, structRes] = await Promise.all([
      api('/api/workspace/config'),
      api('/api/hub/sessions').catch(() => ({ sessions: [] })),
      api('/api/projects').catch(() => ({ projects: [] })),
      api('/api/workspace/structure').catch(() => ({ structure: { entities: [] } })),
    ]);
    workspaceConfig = cfgRes.config;
    providers = cfgRes.providers || [];
    sessions = (sessRes.sessions || []).slice().reverse();
    projects = projRes.projects || [];
    structureEntities = structRes?.structure?.entities || [];
    structureRelations = structRes?.structure?.relations || [];
    activeSession = sessions[0] || null;
    applyChatUi();
    renderDynamicMenu();
    renderMessages();
    renderRightRail();
    const initialPageId = new URLSearchParams(location.search).get('pageId');
    if (initialPageId && structureEntities.some(e => e.id === initialPageId && e.type === 'page')) {
      openCustomPage(initialPageId);
    }
    void refreshTelemetry();
  }

  // Event wiring
  $('rtab-monitor').addEventListener('click', () => { rightView = 'monitor'; applyChatUi(); renderRightRail(); renderDynamicMenu(); });
  $('rtab-history').addEventListener('click', () => { rightView = 'history'; applyChatUi(); renderRightRail(); renderDynamicMenu(); });
  $('btn-open-history').addEventListener('click', () => { rightView = 'history'; applyChatUi(); renderRightRail(); renderDynamicMenu(); if (window.innerWidth <= 1100) $('rail-right').classList.add('mobile-open'); });
  $('btn-focus-chat').addEventListener('click', () => { if (activePageId) closeCustomPage(); $('chat-input').focus(); $('rail-left').classList.remove('mobile-open'); });
  $('btn-new-chat').addEventListener('click', () => { if (activePageId) closeCustomPage(); void createSession(); });
  $('empty-new-btn').addEventListener('click', () => void createSession());
  $('left-run-btn').addEventListener('click', () => { if (activePageId) closeCustomPage(); if (!activeSession) void createSession(); else $('chat-input').focus(); });
  $('open-settings-quick').addEventListener('click', () => { rightView = 'models'; applyChatUi(); renderRightRail(); if (window.innerWidth <= 1100) $('rail-right').classList.add('mobile-open'); });

  document.querySelectorAll('#mode-bar .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => queuePersistChatUi({ activeMode: btn.dataset.mode }));
  });
  document.querySelectorAll('#profile-bar .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => queuePersistChatUi({ activeProfile: btn.dataset.profile }));
  });
  document.querySelectorAll('#env-bar .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => { queuePersistChatUi({ activeEnv: btn.dataset.env }); renderMessages(); });
  });
  $('btn-compact-on').addEventListener('click', () => queuePersistChatUi({ compactMessages: true }));
  $('btn-compact-off').addEventListener('click', () => queuePersistChatUi({ compactMessages: false }));

  $('attach-btn').addEventListener('click', () => $('file-attach-input').click());
  $('file-attach-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = (await file.text()).slice(0, 6000);
    const cur = $('chat-input').value;
    $('chat-input').value = (cur ? cur + '\\n\\n' : '') + 'Файл \x60' + file.name + '\x60:\\n\x60\x60\x60\\n' + content + '\\n\x60\x60\x60\\n';
    $('chat-input').focus();
    e.target.value = '';
  });

  $('chat-input').addEventListener('input', () => {
    const ta = $('chat-input');
    ta.style.height = 'auto';
    ta.style.height = Math.min(140, ta.scrollHeight) + 'px';
  });
  $('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); }
  });
  $('chat-form').addEventListener('submit', (e) => { e.preventDefault(); void sendMessage(); });

  $('toggle-left-mobile').addEventListener('click', () => $('rail-left').classList.toggle('mobile-open'));
  $('toggle-right-mobile').addEventListener('click', () => $('rail-right').classList.toggle('mobile-open'));
  $('close-left-mobile').addEventListener('click', () => $('rail-left').classList.remove('mobile-open'));

  if (bc) {
    bc.addEventListener('message', (ev) => {
      if (ev.data?.type === 'chat-ui-updated') void refreshConfigOnly();
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshConfigOnly();
  });

  // Live SSE feed for monitor
  try {
    const es = new EventSource('/api/events/stream');
    es.onopen = () => { sseLive = true; if (rightView === 'monitor') renderRightRail(); };
    es.onerror = () => { sseLive = false; if (rightView === 'monitor') renderRightRail(); };
    es.onmessage = (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        eventsLog.unshift({
          type: String(payload.eventName || '').includes('failed') ? 'error' : 'event',
          name: payload.eventName || 'event',
          timestamp: payload.timestamp || new Date().toISOString(),
        });
        if (eventsLog.length > 60) eventsLog.length = 60;
        if (rightView === 'monitor') renderRightRail();
      } catch {}
    };
  } catch {}

  setInterval(() => { if (!document.hidden) void refreshTelemetry(); }, 6000);
  void loadAll().catch(err => showBanner('Не удалось загрузить рабочую область: ' + err.message, 'err'));
})();
</script>
</body>
</html>`;
}
