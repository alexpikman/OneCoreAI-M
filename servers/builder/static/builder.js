(() => {
  const DEFAULTS = { leftWidth: 240, rightWidth: 240, topHeight: 80, bottomHeight: 160 };
  const LIMITS = {
    leftWidth: [160, 640], rightWidth: [160, 640],
    topHeight: [60, 400], bottomHeight: [60, 400],
  };
  const mainPort = document.querySelector('meta[name="onecore-main-port"]')?.content || '3101';
  const MAIN_API = location.protocol + '//' + location.hostname + ':' + mainPort + '/api';
  const state = { ...DEFAULTS };
  let saveTimer = 0;
  let dragging = null;
  let authenticated = false;

  const workspace = document.getElementById('workspace');
  const centerColumn = document.querySelector('.center-column');
  const statusText = document.getElementById('save-status');
  const statusDot = document.getElementById('save-indicator');
  const usernameInput = document.getElementById('login-username');
  const passwordInput = document.getElementById('login-password');

  function status(message, kind = '') {
    statusText.textContent = message;
    statusDot.className = 'status-dot' + (kind ? ' ' + kind : '');
  }
  async function mainApi(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    return fetch(MAIN_API + path, {
      ...options,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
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
  async function loadAuth() {
    try {
      const response = await mainApi('/auth/status');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      authenticated = data.session === true;
      if (!data.configured) {
        status('Администратор ещё не настроен. Задайте ONECORE_ADMIN_USERNAME и ONECORE_ADMIN_PASSWORD.', 'bad');
        return;
      }
      if (!authenticated) {
        status('Войдите в Main, чтобы работать с Builder.');
        return;
      }
      status('Сессия Main активна', 'good');
      await loadLayout();
    } catch (error) {
      authenticated = false;
      status((error && error.message) || 'Main недоступен', 'bad');
    }
  }
  async function login() {
    status('Проверка учётных данных…');
    try {
      const response = await mainApi('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: usernameInput.value, password: passwordInput.value }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Не удалось войти');
      passwordInput.value = '';
      authenticated = true;
      status('Вход выполнен', 'good');
      await loadLayout();
    } catch (error) {
      authenticated = false;
      status((error && error.message) || 'Ошибка входа', 'bad');
    }
  }
  async function logout() {
    try {
      await mainApi('/auth/logout', { method: 'POST' });
    } finally {
      authenticated = false;
      status('Сессия завершена');
    }
  }
  async function loadLayout() {
    if (!authenticated) return;
    status('Загрузка раскладки…');
    try {
      const response = await mainApi('/builder/layout');
      if (response.status === 401) throw new Error('Сессия завершена. Войдите снова.');
      if (!response.ok) throw new Error('Builder недоступен: HTTP ' + response.status);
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
    if (!authenticated) return;
    status('Есть несохранённые изменения');
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveLayout, 300);
  }
  async function saveLayout() {
    if (!authenticated) return;
    status('Сохранение раскладки…');
    try {
      const response = await mainApi('/builder/layout', {
        method: 'PUT',
        body: JSON.stringify({ layout: state }),
      });
      if (response.status === 401) throw new Error('Сессия завершена. Войдите снова.');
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
  document.getElementById('login-button').addEventListener('click', login);
  passwordInput.addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  usernameInput.addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  document.getElementById('logout-button').addEventListener('click', logout);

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
  loadAuth();
})();