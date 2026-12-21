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
  applyLayout();
  loadAuth();
})();