(() => {
  const DEFAULTS = { leftWidth: 240, rightWidth: 240, topHeight: 80, bottomHeight: 160 };
  const LIMITS = {
    leftWidth: [160, 640], rightWidth: [160, 640],
    topHeight: [60, 400], bottomHeight: [60, 400],
  };
  const TOKEN_KEY = 'onecore-api-token';
  const state = { ...DEFAULTS };
  let saveTimer = 0;
  let dragging = null;

  const workspace = document.getElementById('workspace');
  const centerColumn = document.querySelector('.center-column');
  const statusText = document.getElementById('save-status');
  const statusDot = document.getElementById('save-indicator');
  const tokenInput = document.getElementById('api-token');
  tokenInput.value = localStorage.getItem(TOKEN_KEY) || '';

  function tokenHeaders(json = false) {
    const headers = {};
    const token = localStorage.getItem(TOKEN_KEY) || '';
    if (token) headers.authorization = 'Bearer ' + token;
    if (json) headers['content-type'] = 'application/json';
    return headers;
  }
  function status(message, kind = '') {
    statusText.textContent = message;
    statusDot.className = 'status-dot' + (kind ? ' ' + kind : '');
  }
  function applyLayout() {
    workspace.style.setProperty('--left-width', state.leftWidth + 'px');
    workspace.style.setProperty('--right-width', state.rightWidth + 'px');
    centerColumn.style.setProperty('--top-height', state.topHeight + 'px');
    centerColumn.style.setProperty('--bottom-height', state.bottomHeight + 'px');
    for (const [key, id] of Object.entries({
      leftWidth: 'left-width', rightWidth: 'right-width',
      topHeight: 'top-height', bottomHeight: 'bottom-height',
    })) document.getElementById(id).value = String(state[key]);
  }
  function setValue(key, value, persist = true) {
    const [min, max] = LIMITS[key];
    state[key] = Math.max(min, Math.min(max, Math.round(value)));
    applyLayout();
    if (persist) queueSave();
  }
  async function loadLayout() {
    status('Загрузка раскладки…');
    try {
      const response = await fetch('/api/layout', { headers: tokenHeaders(), cache: 'no-store' });
      if (response.status === 401) throw new Error('Нужен токен ONECORE_API_TOKEN');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      Object.assign(state, data.layout);
      applyLayout();
      status('Раскладка загружена и готова к работе', 'good');
    } catch (error) {
      applyLayout();
      status((error && error.message) || 'Не удалось загрузить раскладку', 'bad');
    }
  }
  function queueSave() {
    status('Есть несохранённые изменения');
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveLayout, 300);
  }
  async function saveLayout() {
    status('Сохранение раскладки…');
    try {
      const response = await fetch('/api/layout', {
        method: 'PUT',
        headers: tokenHeaders(true),
        body: JSON.stringify({ layout: state }),
      });
      if (response.status === 401) throw new Error('Нужен токен ONECORE_API_TOKEN');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      status('Все изменения сохранены', 'good');
    } catch (error) {
      status((error && error.message) || 'Не удалось сохранить раскладку', 'bad');
    }
  }

  for (const [key, id] of Object.entries({
    leftWidth: 'left-width', rightWidth: 'right-width',
    topHeight: 'top-height', bottomHeight: 'bottom-height',
  })) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => {
      const value = Number(input.value);
      if (!Number.isFinite(value)) { applyLayout(); return; }
      setValue(key, value);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') input.blur();
    });
  }

  document.getElementById('reset-layout').addEventListener('click', () => {
    Object.assign(state, DEFAULTS);
    applyLayout();
    queueSave();
  });
  document.getElementById('save-token').addEventListener('click', () => {
    const value = tokenInput.value.trim();
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
    loadLayout();
  });

  function beginResize(event, key) {
    event.preventDefault();
    dragging = { key, x: event.clientX, y: event.clientY, initial: state[key] };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add('is-resizing');
    if (key === 'topHeight' || key === 'bottomHeight') document.body.classList.add('row-resize');
  }
  document.querySelectorAll('[data-resize]').forEach(handle => {
    handle.addEventListener('pointerdown', event => beginResize(event, ({
      left: 'leftWidth', right: 'rightWidth', top: 'topHeight', bottom: 'bottomHeight',
    })[handle.dataset.resize]));
    handle.addEventListener('pointermove', event => {
      if (!dragging || !handle.hasPointerCapture(event.pointerId)) return;
      const { key, x, y, initial } = dragging;
      let next = initial;
      if (key === 'leftWidth') next = initial + event.clientX - x;
      if (key === 'rightWidth') next = initial - (event.clientX - x);
      if (key === 'topHeight') next = initial + event.clientY - y;
      if (key === 'bottomHeight') next = initial - (event.clientY - y);
      setValue(key, next, false);
    });
    const finish = () => {
      if (!dragging) return;
      dragging = null;
      document.body.classList.remove('is-resizing', 'row-resize');
      queueSave();
    };
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const key = ({ left: 'leftWidth', right: 'rightWidth', top: 'topHeight', bottom: 'bottomHeight' })[handle.dataset.resize];
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -8 : 8;
      const direction = key === 'rightWidth' || key === 'bottomHeight' ? -1 : 1;
      setValue(key, state[key] + delta * direction);
    });
  });

  applyLayout();
  loadLayout();
})();
