(() => {
  const DEFAULTS = { leftWidth: 240, rightWidth: 240, topHeight: 80, bottomHeight: 160 };
  const LIMITS = { leftWidth: [160, 640], rightWidth: [160, 640], topHeight: [60, 400], bottomHeight: [60, 400] };
  const mainPort = document.querySelector('meta[name="onecore-main-port"]')?.content || '3101';
  const viaStudioProxy = location.pathname === '/studio' || location.pathname.startsWith('/studio/');
  const mainBaseUrl = viaStudioProxy ? '' : (location.protocol + '//' + location.hostname + ':' + mainPort);
  const MAIN_API = mainBaseUrl + '/api';
  const homeLink = document.getElementById('home-link');
  const openProjectHomeLink = document.getElementById('open-project-home');
  const controlLink = document.getElementById('control-link');
  if (homeLink) homeLink.setAttribute('href', mainBaseUrl + '/');
  if (openProjectHomeLink) openProjectHomeLink.setAttribute('href', mainBaseUrl + '/project/');
  if (controlLink) controlLink.setAttribute('href', mainBaseUrl + '/ui/');
  const state = { ...DEFAULTS };
  let saveTimer = 0, dragging = null, authenticated = false;
  const initialProjectId = new URLSearchParams(location.search).get('projectId') || '';
  let projects = [], entities = [], placements = [], selectedProjectId = initialProjectId, selectedPlacementId = '';
  const workspace = document.getElementById('workspace');
  const centerColumn = document.querySelector('.center-column');
  const statusText = document.getElementById('save-status');
  const statusDot = document.getElementById('save-indicator');
  const usernameInput = document.getElementById('login-username');
  const passwordInput = document.getElementById('login-password');
  const projectSelect = document.getElementById('project-select');

  function status(message, kind = '') {
    statusText.textContent = message;
    statusDot.className = 'status-dot' + (kind ? ' ' + kind : '');
  }
  async function mainApi(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(MAIN_API + path, { ...options, headers, credentials: 'include', cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status);
    return data;
  }
  function applyLayout() {
    workspace.style.setProperty('--left-width', state.leftWidth + 'px');
    workspace.style.setProperty('--right-width', state.rightWidth + 'px');
    centerColumn.style.setProperty('--top-height', state.topHeight + 'px');
    centerColumn.style.setProperty('--bottom-height', state.bottomHeight + 'px');
    for (const [key, id] of Object.entries({ leftWidth: 'left-width', rightWidth: 'right-width', topHeight: 'top-height', bottomHeight: 'bottom-height' })) {
      document.getElementById(id).value = String(state[key]);
    }
  }
  function setValue(key, value, persist = true) {
    const [min, max] = LIMITS[key];
    state[key] = Math.max(min, Math.min(max, Math.round(value)));
    applyLayout();
    if (persist) queueSave();
  }
  function queueSave() {
    if (!authenticated) return;
    status('Есть несохранённые изменения');
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveLayout, 300);
  }
  async function loadLayout() {
    const data = await mainApi('/builder/layout');
    Object.assign(state, data.layout);
    applyLayout();
  }
  async function saveLayout() {
    if (!authenticated) return;
    status('Сохранение раскладки…');
    try {
      await mainApi('/builder/layout', { method: 'PUT', body: JSON.stringify({ layout: state }) });
      status('Раскладка сохранена', 'good');
    } catch (error) { status(error.message || 'Не удалось сохранить раскладку', 'bad'); }
  }
  async function initializeWorkspace() {
    let layoutIssue = '';
    try { await loadLayout(); }
    catch (error) { layoutIssue = error.message || 'Раскладка недоступна'; }
    await loadProjects();
    status(layoutIssue ? 'Проекты доступны; сохранение раскладки недоступно: ' + layoutIssue : 'Main подключён. OneCore Studio готов к работе.', layoutIssue ? 'bad' : 'good');
  }
  async function loadAuth() {
    try {
      const data = await mainApi('/auth/status');
      authenticated = data.session === true;
      const openAccess = data.openAccess === true;
      const authEls = document.querySelectorAll('.auth-only');
      authEls.forEach(el => { el.hidden = openAccess; });
      if (!data.configured) { status('Администратор не настроен. Задайте ONECORE_ADMIN_USERNAME и ONECORE_ADMIN_PASSWORD.', 'bad'); return; }
      if (!authenticated) { status('Войдите в Main, чтобы редактировать проекты.'); return; }
      await initializeWorkspace();
    } catch (error) { authenticated = false; status(error.message || 'Main недоступен', 'bad'); }
  }
  async function login() {
    status('Проверка учётных данных…');
    try {
      await mainApi('/auth/login', { method: 'POST', body: JSON.stringify({ username: usernameInput.value, password: passwordInput.value }) });
      passwordInput.value = '';
      authenticated = true;
      await initializeWorkspace();
    } catch (error) { authenticated = false; status(error.message || 'Ошибка входа', 'bad'); }
  }
  async function logout() {
    try { await mainApi('/auth/logout', { method: 'POST' }); }
    finally {
      authenticated = false; projects = []; entities = []; placements = []; selectedProjectId = ''; selectedPlacementId = '';
      projectSelect.innerHTML = '<option value="">Войдите в Main</option>';
      renderTree(); showEmpty(); status('Сессия завершена');
    }
  }
  async function loadProjects() {
    const data = await mainApi('/projects');
    projects = data.projects || [];
    projectSelect.replaceChildren(new Option('Выберите проект', ''));
    for (const project of projects) projectSelect.add(new Option(project.name, project.id));
    if (selectedProjectId && projects.some(item => item.id === selectedProjectId)) projectSelect.value = selectedProjectId;
    else { selectedProjectId = ''; entities = []; placements = []; }
    updateProjectHomeLink();
    if (selectedProjectId) await loadStructure(selectedProjectId);
    else { renderTree(); showEmpty(); }
  }
  function updateProjectHomeLink() {
    if (!openProjectHomeLink) return;
    openProjectHomeLink.setAttribute(
      'href',
      selectedProjectId ? (mainBaseUrl + '/project/' + encodeURIComponent(selectedProjectId)) : (mainBaseUrl + '/project/'),
    );
    const scaffoldBtn = document.getElementById('scaffold-home');
    if (scaffoldBtn) scaffoldBtn.disabled = !selectedProjectId;
  }
  function projectPath(suffix = '') { return '/projects/' + encodeURIComponent(selectedProjectId) + suffix; }
  async function loadStructure(projectId) {
    if (!projectId) return;
    selectedProjectId = projectId;
    updateProjectHomeLink();
    const [entityData, placementData] = await Promise.all([
      mainApi(projectPath('/entities')), mainApi(projectPath('/placements')),
    ]);
    entities = entityData.entities || [];
    placements = placementData.placements || [];
    selectedPlacementId = placements.some(item => item.id === selectedPlacementId) ? selectedPlacementId : '';
    renderTree();
    if (selectedPlacementId) selectPlacement(selectedPlacementId); else showEmpty();
    const project = projects.find(item => item.id === projectId);
    document.getElementById('workspace-info').textContent = (project?.name || 'Проект') + ' · ' + entities.length + ' сущностей · ' + placements.length + ' размещений · единое хранилище Main';
    document.getElementById('create-element').disabled = false;
  }
  function entityFor(placement) { return entities.find(item => item.id === placement.entityId); }
  function entityTitle(entity) {
    const data = entity?.data && typeof entity.data === 'object' ? entity.data : {};
    return typeof data.title === 'string' && data.title ? data.title : entity?.type || 'Элемент';
  }
  function renderTree() {
    const root = document.getElementById('structure-tree');
    root.replaceChildren();
    if (!selectedProjectId) {
      root.textContent = 'Создайте проект или выберите существующий.';
      document.getElementById('create-element').disabled = true;
      updateProjectHomeLink();
      return;
    }
    const regions = ['left', 'center', 'right', 'top', 'bottom'];
    const labels = { left: 'ЛЕВАЯ ПАНЕЛЬ', center: 'ЦЕНТРАЛЬНАЯ ПАНЕЛЬ', right: 'ПРАВАЯ ПАНЕЛЬ', top: 'ВЕРХНЯЯ ПАНЕЛЬ', bottom: 'НИЖНЯЯ ПАНЕЛЬ' };
    const appendPlacement = (parent, placement, depth = 0) => {
      const entity = entityFor(placement);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tree-item' + (placement.id === selectedPlacementId ? ' selected' : '');
      button.style.paddingLeft = (9 + depth * 14) + 'px';
      button.textContent = entityTitle(entity);
      button.title = entity?.id || placement.id;
      button.addEventListener('click', () => selectPlacement(placement.id));
      parent.append(button);
      placements.filter(item => item.parentId === placement.id).sort((a,b) => a.position-b.position).forEach(child => appendPlacement(parent, child, depth + 1));
    };
    for (const region of regions) {
      const group = document.createElement('div'); group.className = 'tree-region';
      const heading = document.createElement('div'); heading.className = 'tree-region-title'; heading.textContent = labels[region]; group.append(heading);
      const items = placements.filter(item => item.region === region && item.parentId === null).sort((a,b) => a.position-b.position);
      items.forEach(item => appendPlacement(group, item));
      root.append(group);
    }
    const otherRegions = [...new Set(placements.map(item => item.region).filter(region => !regions.includes(region)))];
    for (const region of otherRegions) {
      const group = document.createElement('div'); group.className = 'tree-region';
      const heading = document.createElement('div'); heading.className = 'tree-region-title'; heading.textContent = region.toUpperCase(); group.append(heading);
      placements.filter(item => item.region === region && item.parentId === null).sort((a,b) => a.position-b.position).forEach(item => appendPlacement(group, item));
      root.append(group);
    }
  }
  function showEmpty() {
    selectedPlacementId = '';
    document.getElementById('editor-empty').hidden = false;
    document.getElementById('element-editor').hidden = true;
    document.getElementById('properties-content').textContent = 'Выберите элемент, чтобы увидеть его идентификаторы и параметры.';
    renderTree();
  }
  function selectPlacement(id) {
    const placement = placements.find(item => item.id === id);
    if (!placement) return;
    const entity = entityFor(placement);
    if (!entity) return;
    selectedPlacementId = id;
    renderTree();
    document.getElementById('editor-empty').hidden = true;
    document.getElementById('element-editor').hidden = false;
    document.getElementById('editor-title').textContent = entityTitle(entity);
    document.getElementById('editor-id').textContent = entity.id;
    document.getElementById('entity-title').value = entityTitle(entity);
    document.getElementById('entity-type').value = entity.type;
    document.getElementById('entity-region').value = placement.region;
    const parent = document.getElementById('entity-parent');
    parent.replaceChildren(new Option('Корневой элемент', ''));
    placements.filter(item => item.id !== id).sort((a,b) => a.position-b.position).forEach(item => {
      const candidate = entityFor(item);
      parent.add(new Option(entityTitle(candidate), item.id));
    });
    parent.value = placement.parentId || '';
    document.getElementById('entity-data').value = JSON.stringify(entity.data ?? {}, null, 2);
    document.getElementById('entity-config').value = JSON.stringify(entity.configuration ?? {}, null, 2);
    document.getElementById('placement-overrides').value = JSON.stringify(placement.overrides ?? {}, null, 2);
    const props = document.getElementById('properties-content');
    props.replaceChildren();
    for (const [label, value] of [['Entity ID', entity.id], ['Placement ID', placement.id], ['Родитель', placement.parentId || 'Корневой'], ['Область', placement.region], ['Позиция', String(placement.position)]]) {
      const row = document.createElement('div'); row.className = 'property-row';
      const key = document.createElement('span'); key.textContent = label;
      const val = document.createElement('code'); val.textContent = value;
      row.append(key, val); props.append(row);
    }
  }
  async function createProject() {
    const name = window.prompt('Название проекта');
    if (!name || !name.trim()) return;
    try {
      const result = await mainApi('/projects', { method: 'POST', body: JSON.stringify({ name: name.trim(), scaffoldHome: true }) });
      selectedProjectId = result.project.id;
      await loadProjects(); projectSelect.value = selectedProjectId;
      status('Проект и главная страница созданы в Main', 'good');
    } catch (error) { status(error.message || 'Не удалось создать проект', 'bad'); }
  }
  async function scaffoldHome() {
    if (!selectedProjectId) return;
    const force = placements.length > 0;
    if (force && !window.confirm('В проекте уже есть размещения. Добавить стартовые блоки главной страницы с переходом в Studio?')) return;
    try {
      await mainApi(projectPath('/scaffold-home'), { method: 'POST', body: JSON.stringify({ force }) });
      await loadStructure(selectedProjectId);
      status('Главная страница проекта сформирована', 'good');
    } catch (error) { status(error.message || 'Не удалось сформировать главную страницу', 'bad'); }
  }
  async function createElement() {
    if (!selectedProjectId) return;
    const title = window.prompt('Название элемента');
    if (!title || !title.trim()) return;
    const type = window.prompt('Тип / роль элемента', 'page') || 'page';
    try {
      const entityResult = await mainApi(projectPath('/entities'), { method: 'POST', body: JSON.stringify({ type, data: { title: title.trim(), role: type }, configuration: {} }) });
      const parentId = selectedPlacementId || null;
      await mainApi(projectPath('/placements'), { method: 'POST', body: JSON.stringify({ entityId: entityResult.entity.id, parentId, region: parentId ? (placements.find(item => item.id === parentId)?.region || 'center') : 'center', position: placements.filter(item => item.parentId === parentId).length }) });
      await loadStructure(selectedProjectId);
      const created = placements.find(item => item.entityId === entityResult.entity.id);
      if (created) selectPlacement(created.id);
      status('Элемент создан', 'good');
    } catch (error) { status(error.message || 'Не удалось создать элемент', 'bad'); }
  }
  async function saveEntity() {
    const placement = placements.find(item => item.id === selectedPlacementId);
    const entity = placement && entityFor(placement);
    if (!placement || !entity) return;
    try {
      const data = JSON.parse(document.getElementById('entity-data').value || '{}');
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Данные сущности должны быть JSON-объектом');
      data.title = document.getElementById('entity-title').value;
      const configuration = JSON.parse(document.getElementById('entity-config').value || '{}');
      const overrides = JSON.parse(document.getElementById('placement-overrides').value || '{}');
      if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration) || !overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new Error('Конфигурация и переопределения должны быть JSON-объектами');
      await mainApi(projectPath('/entities/' + entity.id), { method: 'PATCH', body: JSON.stringify({ type: document.getElementById('entity-type').value, data, configuration }) });
      await mainApi(projectPath('/placements/' + placement.id), { method: 'PATCH', body: JSON.stringify({ region: document.getElementById('entity-region').value, parentId: document.getElementById('entity-parent').value || null, overrides }) });
      await loadStructure(selectedProjectId);
      selectPlacement(placement.id);
      document.getElementById('entity-save-status').textContent = 'Сохранено в Main';
      status('Изменения сущности и размещения сохранены', 'good');
    } catch (error) { document.getElementById('entity-save-status').textContent = error.message || 'Ошибка сохранения'; status(error.message || 'Не удалось сохранить элемент', 'bad'); }
  }
  async function deletePlacement() {
    const placement = placements.find(item => item.id === selectedPlacementId);
    if (!placement || !window.confirm('Удалить это размещение? Сама сущность останется, если используется ещё где-либо.')) return;
    try {
      await mainApi(projectPath('/placements/' + placement.id), { method: 'DELETE' });
      const stillUsed = placements.some(item => item.id !== placement.id && item.entityId === placement.entityId);
      if (!stillUsed) await mainApi(projectPath('/entities/' + placement.entityId), { method: 'DELETE' });
      selectedPlacementId = '';
      await loadStructure(selectedProjectId);
      status('Размещение удалено', 'good');
    } catch (error) { status(error.message || 'Не удалось удалить размещение', 'bad'); }
  }

  for (const [key, id] of Object.entries({ leftWidth: 'left-width', rightWidth: 'right-width', topHeight: 'top-height', bottomHeight: 'bottom-height' })) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => { const value = Number(input.value); if (!Number.isFinite(value)) { applyLayout(); return; } setValue(key, value); });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
  }
  document.getElementById('reset-layout').addEventListener('click', () => { Object.assign(state, DEFAULTS); applyLayout(); queueSave(); });
  document.getElementById('login-button').addEventListener('click', login);
  passwordInput.addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  usernameInput.addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  document.getElementById('logout-button').addEventListener('click', logout);
  document.getElementById('create-project').addEventListener('click', createProject);
  document.getElementById('scaffold-home')?.addEventListener('click', scaffoldHome);
  document.getElementById('create-element').addEventListener('click', createElement);
  document.getElementById('save-entity').addEventListener('click', saveEntity);
  document.getElementById('delete-placement').addEventListener('click', deletePlacement);
  projectSelect.addEventListener('change', async () => {
    selectedProjectId = projectSelect.value; selectedPlacementId = '';
    try { await loadStructure(selectedProjectId); status('Структура проекта загружена', 'good'); }
    catch (error) { status(error.message || 'Не удалось загрузить проект', 'bad'); }
  });
  function beginResize(event, key) {
    event.preventDefault(); dragging = { key, x: event.clientX, y: event.clientY, initial: state[key] };
    event.currentTarget.setPointerCapture(event.pointerId); document.body.classList.add('is-resizing');
    if (key === 'topHeight' || key === 'bottomHeight') document.body.classList.add('row-resize');
  }
  document.querySelectorAll('[data-resize]').forEach(handle => {
    handle.addEventListener('pointerdown', event => beginResize(event, ({ left: 'leftWidth', right: 'rightWidth', top: 'topHeight', bottom: 'bottomHeight' })[handle.dataset.resize]));
    handle.addEventListener('pointermove', event => {
      if (!dragging || !handle.hasPointerCapture(event.pointerId)) return;
      const { key, x, y, initial } = dragging; let next = initial;
      if (key === 'leftWidth') next = initial + event.clientX - x;
      if (key === 'rightWidth') next = initial - (event.clientX - x);
      if (key === 'topHeight') next = initial + event.clientY - y;
      if (key === 'bottomHeight') next = initial - (event.clientY - y);
      setValue(key, next, false);
    });
    const finish = () => { if (!dragging) return; dragging = null; document.body.classList.remove('is-resizing', 'row-resize'); queueSave(); };
    handle.addEventListener('pointerup', finish); handle.addEventListener('pointercancel', finish); handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const key = ({ left: 'leftWidth', right: 'rightWidth', top: 'topHeight', bottom: 'bottomHeight' })[handle.dataset.resize];
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -8 : 8;
      const direction = key === 'rightWidth' || key === 'bottomHeight' ? -1 : 1;
      setValue(key, state[key] + delta * direction);
    });
  });
  // ---- Chat Workspace (/chat) Tuner inside OneCore Studio ----
  const chatBc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('onecore-chat-ui') : null;
  const openChatLink = document.getElementById('open-chat-from-studio');
  if (openChatLink) openChatLink.setAttribute('href', mainBaseUrl + '/chat');

  const CHAT_UI_DEFAULTS = {
    leftWidth: 248,
    rightWidth: 320,
    showLeftSidebar: true,
    showRightMonitor: true,
    showSystemResources: true,
    showLiveTrace: true,
    showProjectCard: true,
    showModeBar: true,
    showProfileBar: true,
    showEnvBar: true,
    compactMessages: false,
    activeMode: 'act',
    activeProfile: 'profi',
    activeEnv: 'prod',
    accentColor: 'blue',
    composerPlaceholder: '',
    menuVisibility: {
      context: true, providers: true, models: true, agents: true,
      integrations: true, settings: true, modules: true, system: true, journal: true,
    },
  };
  const ACCENT_HEX = { blue: '#3178f6', indigo: '#5b63e8', teal: '#0f9488', rose: '#d94674' };
  let chatUiDraft = structuredClone(CHAT_UI_DEFAULTS);

  const tabBuilder = document.getElementById('mode-tab-builder');
  const tabChatUi = document.getElementById('mode-tab-chat-ui');
  const viewBuilder = document.getElementById('builder-mode-view');
  const viewChatUi = document.getElementById('chat-ui-mode-view');
  const chatUiStatusEl = document.getElementById('chat-ui-status');

  function setChatUiStatus(text, kind = '') {
    if (!chatUiStatusEl) return;
    if (!text) { chatUiStatusEl.hidden = true; chatUiStatusEl.textContent = ''; chatUiStatusEl.className = 'tuner-status'; return; }
    chatUiStatusEl.hidden = false;
    chatUiStatusEl.textContent = text;
    chatUiStatusEl.className = 'tuner-status' + (kind ? ' ' + kind : '');
  }

  function switchStudioTab(mode) {
    const isChat = mode === 'chat-ui';
    tabBuilder?.classList.toggle('active', !isChat);
    tabChatUi?.classList.toggle('active', isChat);
    if (viewBuilder) viewBuilder.hidden = isChat;
    if (viewChatUi) viewChatUi.hidden = !isChat;
    if (isChat) void loadChatUiConfig();
  }

  function updateChatUiPreview() {
    const lw = chatUiDraft.leftWidth;
    const rw = chatUiDraft.rightWidth;
    const leftVal = document.getElementById('cui-left-val');
    const rightVal = document.getElementById('cui-right-val');
    if (leftVal) leftVal.textContent = lw + ' px';
    if (rightVal) rightVal.textContent = rw + ' px';

    const preview = document.getElementById('chat-ui-preview');
    const pLeft = document.getElementById('prev-left');
    const pRight = document.getElementById('prev-right');
    if (pLeft) pLeft.hidden = !chatUiDraft.showLeftSidebar;
    if (pRight) pRight.hidden = !chatUiDraft.showRightMonitor;
    if (preview) {
      const cols = [];
      if (chatUiDraft.showLeftSidebar) cols.push(Math.round(lw * 0.62) + 'px');
      cols.push('minmax(0, 1fr)');
      if (chatUiDraft.showRightMonitor) cols.push(Math.round(rw * 0.62) + 'px');
      preview.style.gridTemplateColumns = cols.join(' ');
    }
    const modeChip = document.getElementById('prev-mode-bar');
    const projChip = document.getElementById('prev-project');
    const profChip = document.getElementById('prev-profile');
    const envChip = document.getElementById('prev-env');
    const resChip = document.getElementById('prev-resources');
    const liveChip = document.getElementById('prev-live');
    if (modeChip) { modeChip.hidden = !chatUiDraft.showModeBar; modeChip.textContent = 'Режим: ' + chatUiDraft.activeMode.toUpperCase(); }
    if (projChip) projChip.hidden = !chatUiDraft.showProjectCard;
    if (profChip) { profChip.hidden = !chatUiDraft.showProfileBar; profChip.textContent = 'Профиль: ' + chatUiDraft.activeProfile.toUpperCase(); }
    if (envChip) { envChip.hidden = !chatUiDraft.showEnvBar; envChip.textContent = 'Среда: ' + chatUiDraft.activeEnv.toUpperCase(); }
    if (resChip) resChip.hidden = !chatUiDraft.showSystemResources;
    if (liveChip) liveChip.hidden = !chatUiDraft.showLiveTrace;

    const accentLine = document.getElementById('prev-accent-bar');
    if (accentLine) accentLine.style.background = ACCENT_HEX[chatUiDraft.accentColor] || ACCENT_HEX.blue;
    const density = document.getElementById('prev-density');
    if (density) density.textContent = chatUiDraft.compactMessages ? 'Компактная плотность' : 'Стандартная плотность';
    const menuCount = Object.values(chatUiDraft.menuVisibility || {}).filter(Boolean).length;
    const menuEl = document.getElementById('prev-menu-count');
    if (menuEl) menuEl.textContent = menuCount + ' из 9 пунктов меню';
  }

  function writeChatUiControls() {
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = String(val); };
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };
    setVal('cui-left-width', chatUiDraft.leftWidth);
    setVal('cui-right-width', chatUiDraft.rightWidth);
    setVal('cui-accent', chatUiDraft.accentColor);
    setVal('cui-mode', chatUiDraft.activeMode);
    setVal('cui-profile', chatUiDraft.activeProfile);
    setVal('cui-env', chatUiDraft.activeEnv);
    setVal('cui-placeholder', chatUiDraft.composerPlaceholder || '');
    setChk('cui-show-left', chatUiDraft.showLeftSidebar);
    setChk('cui-show-right', chatUiDraft.showRightMonitor);
    setChk('cui-show-resources', chatUiDraft.showSystemResources);
    setChk('cui-show-live', chatUiDraft.showLiveTrace);
    setChk('cui-show-project', chatUiDraft.showProjectCard);
    setChk('cui-show-mode', chatUiDraft.showModeBar);
    setChk('cui-show-profile', chatUiDraft.showProfileBar);
    setChk('cui-show-env', chatUiDraft.showEnvBar);
    setChk('cui-compact', chatUiDraft.compactMessages);
    document.querySelectorAll('[data-cui-menu]').forEach(el => {
      const k = el.dataset.cuiMenu;
      if (k && chatUiDraft.menuVisibility) el.checked = Boolean(chatUiDraft.menuVisibility[k]);
    });
    updateChatUiPreview();
  }

  function readChatUiControls() {
    const val = (id) => document.getElementById(id)?.value;
    const chk = (id) => Boolean(document.getElementById(id)?.checked);
    const menuVisibility = { ...CHAT_UI_DEFAULTS.menuVisibility };
    document.querySelectorAll('[data-cui-menu]').forEach(el => {
      const k = el.dataset.cuiMenu;
      if (k) menuVisibility[k] = Boolean(el.checked);
    });
    chatUiDraft = {
      leftWidth: Number(val('cui-left-width')) || CHAT_UI_DEFAULTS.leftWidth,
      rightWidth: Number(val('cui-right-width')) || CHAT_UI_DEFAULTS.rightWidth,
      accentColor: val('cui-accent') || 'blue',
      activeMode: val('cui-mode') || 'act',
      activeProfile: val('cui-profile') || 'profi',
      activeEnv: val('cui-env') || 'prod',
      composerPlaceholder: val('cui-placeholder') || '',
      showLeftSidebar: chk('cui-show-left'),
      showRightMonitor: chk('cui-show-right'),
      showSystemResources: chk('cui-show-resources'),
      showLiveTrace: chk('cui-show-live'),
      showProjectCard: chk('cui-show-project'),
      showModeBar: chk('cui-show-mode'),
      showProfileBar: chk('cui-show-profile'),
      showEnvBar: chk('cui-show-env'),
      compactMessages: chk('cui-compact'),
      menuVisibility,
    };
    updateChatUiPreview();
  }

  async function loadChatUiConfig() {
    try {
      const data = await mainApi('/workspace/config');
      const incoming = data?.config?.chatUi;
      chatUiDraft = {
        ...structuredClone(CHAT_UI_DEFAULTS),
        ...(incoming || {}),
        menuVisibility: { ...CHAT_UI_DEFAULTS.menuVisibility, ...(incoming?.menuVisibility || {}) },
      };
      writeChatUiControls();
      setChatUiStatus('');
    } catch (error) {
      setChatUiStatus('Не удалось загрузить настройки /chat: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  async function saveChatUiConfig() {
    readChatUiControls();
    setChatUiStatus('Сохранение настроек…');
    try {
      const data = await mainApi('/workspace/config', {
        method: 'PUT',
        body: JSON.stringify({ chatUi: chatUiDraft }),
      });
      if (data?.config?.chatUi) {
        chatUiDraft = data.config.chatUi;
        writeChatUiControls();
      }
      if (chatBc) chatBc.postMessage({ type: 'chat-ui-updated' });
      setChatUiStatus('Сохранено и применено к рабочей области /chat', 'good');
      status('Настройки /chat сохранены в Main', 'good');
    } catch (error) {
      setChatUiStatus('Ошибка сохранения: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  tabBuilder?.addEventListener('click', () => switchStudioTab('builder'));
  tabChatUi?.addEventListener('click', () => switchStudioTab('chat-ui'));
  document.getElementById('chat-ui-save')?.addEventListener('click', () => void saveChatUiConfig());
  document.getElementById('chat-ui-reset')?.addEventListener('click', () => {
    chatUiDraft = structuredClone(CHAT_UI_DEFAULTS);
    writeChatUiControls();
    setChatUiStatus('Значения сброшены — нажмите «Сохранить и применить» для фиксации');
  });
  document.getElementById('cui-sync-studio-widths')?.addEventListener('click', () => {
    chatUiDraft.leftWidth = Math.max(180, Math.min(420, state.leftWidth));
    chatUiDraft.rightWidth = Math.max(240, Math.min(480, state.rightWidth));
    writeChatUiControls();
    setChatUiStatus('Ширина панелей скопирована из OneCore Studio (' + chatUiDraft.leftWidth + ' / ' + chatUiDraft.rightWidth + ' px)');
  });
  viewChatUi?.querySelectorAll('input, select').forEach(el => {
    el.addEventListener('input', readChatUiControls);
    el.addEventListener('change', readChatUiControls);
  });

  if (new URLSearchParams(location.search).get('tab') === 'chat-ui') {
    switchStudioTab('chat-ui');
  }

  applyLayout();
  loadAuth();
})();