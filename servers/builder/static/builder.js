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
    if (workspace) {
      workspace.style.setProperty('--left-width', state.leftWidth + 'px');
      workspace.style.setProperty('--right-width', state.rightWidth + 'px');
    }
    if (centerColumn) {
      centerColumn.style.setProperty('--top-height', state.topHeight + 'px');
      centerColumn.style.setProperty('--bottom-height', state.bottomHeight + 'px');
    }
    for (const [key, id] of Object.entries({ leftWidth: 'left-width', rightWidth: 'right-width', topHeight: 'top-height', bottomHeight: 'bottom-height' })) {
      const inp = document.getElementById(id);
      if (inp) inp.value = String(state[key]);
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
  function setProjHubStatus(text, kind = '') {
    const el = document.getElementById('proj-hub-status');
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ''; el.className = 'inline-toast'; return; }
    el.hidden = false;
    el.textContent = text;
    el.className = 'inline-toast' + (kind ? ' ' + kind : '');
  }
  function syncProjectView() {
    const hub = document.getElementById('proj-hub-container');
    const editor = document.getElementById('proj-editor-shell');
    const disconnectBtn = document.getElementById('proj-disconnect-btn');
    const hasProject = Boolean(selectedProjectId);
    if (hub) hub.hidden = hasProject;
    if (editor) editor.hidden = !hasProject;
    if (disconnectBtn) disconnectBtn.hidden = !hasProject;
  }
  function renderProjectHub() {
    const list = document.getElementById('proj-hub-list');
    const count = document.getElementById('proj-hub-count');
    syncProjectView();
    if (count) count.textContent = projects.length + ' проектов';
    if (!list) return;
    list.replaceChildren();
    if (projects.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'rel-empty';
      empty.textContent = 'Проектов пока нет. Создайте новый проект выше или подключите существующий по ID.';
      list.append(empty);
      return;
    }
    for (const project of projects) {
      const row = document.createElement('div');
      row.className = 'proj-hub-item' + (project.id === selectedProjectId ? ' active' : '');
      const meta = document.createElement('div');
      meta.className = 'proj-hub-meta';
      const title = document.createElement('span');
      title.className = 'proj-hub-name';
      title.textContent = project.name || project.id;
      const idCode = document.createElement('code');
      idCode.className = 'id-mono';
      idCode.textContent = project.id;
      meta.append(title, idCode);

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '8px';
      actions.style.alignItems = 'center';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-secondary btn-sm';
      copyBtn.textContent = 'Копировать ID';
      copyBtn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(project.id); } catch {
          const ta = document.createElement('textarea');
          ta.value = project.id;
          document.body.append(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setProjHubStatus('ID проекта скопирован: ' + project.id, 'good');
      });
      const home = document.createElement('a');
      home.className = 'btn-secondary btn-sm';
      home.setAttribute('href', mainBaseUrl + '/project/' + encodeURIComponent(project.id));
      home.setAttribute('target', '_blank');
      home.setAttribute('rel', 'noopener');
      home.textContent = 'Главная ↗';
      const connectBtn = document.createElement('button');
      connectBtn.type = 'button';
      connectBtn.className = project.id === selectedProjectId ? 'btn-secondary btn-sm' : 'btn-primary btn-sm';
      connectBtn.textContent = project.id === selectedProjectId ? 'Подключён' : 'Подключить';
      connectBtn.addEventListener('click', () => void connectToProject(project.id));
      actions.append(copyBtn, home, connectBtn);
      row.append(meta, actions);
      list.append(row);
    }
  }
  async function connectToProject(projectId) {
    const clean = (projectId || '').trim();
    if (!clean) {
      setProjHubStatus('Укажите ID проекта для подключения', 'bad');
      return;
    }
    setProjHubStatus('Подключение к проекту ' + clean + '…');
    try {
      const data = await mainApi('/projects');
      projects = data.projects || [];
      const found = projects.find(p => p.id === clean);
      if (!found) {
        setProjHubStatus('Проект с ID "' + clean + '" не найден в хранилище Studio', 'bad');
        return;
      }
      selectedProjectId = found.id;
      selectedPlacementId = '';
      projectSelect.value = selectedProjectId;
      await loadProjectStructure(selectedProjectId);
      renderProjectHub();
      setProjHubStatus('Подключён проект: ' + (found.name || found.id), 'good');
      status('Подключён проект Studio: ' + (found.name || found.id), 'good');
    } catch (error) {
      setProjHubStatus('Ошибка подключения: ' + (error.message || 'неизвестно'), 'bad');
    }
  }
  function disconnectProject() {
    selectedProjectId = '';
    selectedPlacementId = '';
    entities = [];
    placements = [];
    projectSelect.value = '';
    const addBox = document.getElementById('proj-inline-add-box');
    if (addBox) addBox.hidden = true;
    updateProjectHomeLink();
    renderTree();
    showEmpty();
    renderProjectHub();
    setProjHubStatus('Проект отключён. Выберите другой проект или создайте новый.');
  }
  async function loadProjects() {
    const data = await mainApi('/projects');
    projects = data.projects || [];
    projectSelect.replaceChildren(new Option('Выберите проект', ''));
    for (const project of projects) projectSelect.add(new Option(project.name, project.id));
    if (selectedProjectId && projects.some(item => item.id === selectedProjectId)) projectSelect.value = selectedProjectId;
    else { selectedProjectId = ''; entities = []; placements = []; }
    updateProjectHomeLink();
    renderProjectHub();
    if (selectedProjectId) await loadProjectStructure(selectedProjectId);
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
  async function loadProjectStructure(projectId) {
    if (!projectId) return;
    selectedProjectId = projectId;
    syncProjectView();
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
    const labels = { left: 'Левая панель', center: 'Центральная панель', right: 'Правая панель', top: 'Верхняя панель', bottom: 'Нижняя панель' };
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
      const heading = document.createElement('div'); heading.className = 'tree-region-title'; heading.textContent = region; group.append(heading);
      placements.filter(item => item.region === region && item.parentId === null).sort((a,b) => a.position-b.position).forEach(item => appendPlacement(group, item));
      root.append(group);
    }
  }
  function showEmpty() {
    selectedPlacementId = '';
    document.getElementById('editor-empty').hidden = !selectedProjectId;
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
  let pendingDeletePlacement = false;
  let pendingDeletePlacementTimer = null;
  let pendingScaffoldForce = false;
  let pendingScaffoldTimer = null;

  async function createProjectFromHub() {
    const nameInput = document.getElementById('proj-new-name');
    const scaffoldChk = document.getElementById('proj-new-scaffold');
    const name = (nameInput?.value || '').trim();
    if (!name) {
      switchStudioTab('builder');
      nameInput?.focus();
      setProjHubStatus('Введите название нового проекта', 'bad');
      return;
    }
    const scaffoldHomeFlag = scaffoldChk ? Boolean(scaffoldChk.checked) : true;
    setProjHubStatus('Создание проекта…');
    try {
      const result = await mainApi('/projects', { method: 'POST', body: JSON.stringify({ name, scaffoldHome: scaffoldHomeFlag }) });
      if (nameInput) nameInput.value = '';
      selectedProjectId = result.project.id;
      await loadProjects();
      projectSelect.value = selectedProjectId;
      setProjHubStatus('Проект "' + result.project.name + '" создан и подключён (' + result.project.id + ')', 'good');
      status('Проект создан и открыт в Studio', 'good');
    } catch (error) {
      setProjHubStatus('Ошибка создания: ' + (error.message || 'неизвестно'), 'bad');
      status(error.message || 'Не удалось создать проект', 'bad');
    }
  }
  async function createProject() {
    switchStudioTab('builder');
    const nameInput = document.getElementById('proj-new-name');
    if (nameInput) { nameInput.focus(); setProjHubStatus('Введите название проекта и нажмите «Создать и открыть в редакторе».'); }
  }
  async function scaffoldHome() {
    if (!selectedProjectId) return;
    const btn = document.getElementById('scaffold-home');
    const force = placements.length > 0;
    if (force && !pendingScaffoldForce) {
      pendingScaffoldForce = true;
      if (btn) btn.textContent = 'Подтвердить добавление?';
      clearTimeout(pendingScaffoldTimer);
      pendingScaffoldTimer = setTimeout(() => {
        pendingScaffoldForce = false;
        if (btn) btn.textContent = 'Сформировать главную';
      }, 4500);
      return;
    }
    pendingScaffoldForce = false;
    clearTimeout(pendingScaffoldTimer);
    if (btn) btn.textContent = 'Сформировать главную';
    try {
      await mainApi(projectPath('/scaffold-home'), { method: 'POST', body: JSON.stringify({ force }) });
      await loadProjectStructure(selectedProjectId);
      setProjHubStatus('Главная страница проекта сформирована', 'good');
      status('Главная страница проекта сформирована', 'good');
    } catch (error) { status(error.message || 'Не удалось сформировать главную страницу', 'bad'); }
  }
  function createElement() {
    if (!selectedProjectId) return;
    switchStudioTab('builder');
    const box = document.getElementById('proj-inline-add-box');
    if (box) { box.hidden = false; document.getElementById('proj-add-title')?.focus(); }
  }
  async function confirmCreateElement() {
    if (!selectedProjectId) return;
    const titleEl = document.getElementById('proj-add-title');
    const typeEl = document.getElementById('proj-add-type');
    const title = (titleEl?.value || '').trim();
    const type = (typeEl?.value || 'page').trim() || 'page';
    if (!title) { setProjHubStatus('Введите название элемента', 'bad'); return; }
    try {
      const entityResult = await mainApi(projectPath('/entities'), { method: 'POST', body: JSON.stringify({ type, data: { title, role: type }, configuration: {} }) });
      const parentId = selectedPlacementId || null;
      await mainApi(projectPath('/placements'), { method: 'POST', body: JSON.stringify({ entityId: entityResult.entity.id, parentId, region: parentId ? (placements.find(item => item.id === parentId)?.region || 'center') : 'center', position: placements.filter(item => item.parentId === parentId).length }) });
      if (titleEl) titleEl.value = '';
      const box = document.getElementById('proj-inline-add-box');
      if (box) box.hidden = true;
      await loadProjectStructure(selectedProjectId);
      const created = placements.find(item => item.entityId === entityResult.entity.id);
      if (created) selectPlacement(created.id);
      setProjHubStatus('Элемент "' + title + '" создан', 'good');
      status('Элемент создан', 'good');
    } catch (error) { setProjHubStatus('Ошибка создания элемента: ' + (error.message || 'неизвестно'), 'bad'); }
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
      await loadProjectStructure(selectedProjectId);
      selectPlacement(placement.id);
      document.getElementById('entity-save-status').textContent = 'Сохранено';
      status('Изменения сущности и размещения сохранены', 'good');
    } catch (error) { document.getElementById('entity-save-status').textContent = error.message || 'Ошибка сохранения'; status(error.message || 'Не удалось сохранить элемент', 'bad'); }
  }
  async function deletePlacement() {
    const placement = placements.find(item => item.id === selectedPlacementId);
    if (!placement) return;
    const btn = document.getElementById('delete-placement');
    if (!pendingDeletePlacement) {
      pendingDeletePlacement = true;
      if (btn) btn.textContent = 'Точно удалить?';
      clearTimeout(pendingDeletePlacementTimer);
      pendingDeletePlacementTimer = setTimeout(() => {
        pendingDeletePlacement = false;
        if (btn) btn.textContent = 'Удалить';
      }, 4500);
      return;
    }
    pendingDeletePlacement = false;
    clearTimeout(pendingDeletePlacementTimer);
    if (btn) btn.textContent = 'Удалить';
    try {
      await mainApi(projectPath('/placements/' + placement.id), { method: 'DELETE' });
      const stillUsed = placements.some(item => item.id !== placement.id && item.entityId === placement.entityId);
      if (!stillUsed) await mainApi(projectPath('/entities/' + placement.entityId), { method: 'DELETE' });
      selectedPlacementId = '';
      await loadProjectStructure(selectedProjectId);
      status('Размещение удалено', 'good');
    } catch (error) { status(error.message || 'Не удалось удалить размещение', 'bad'); }
  }

  for (const [key, id] of Object.entries({ leftWidth: 'left-width', rightWidth: 'right-width', topHeight: 'top-height', bottomHeight: 'bottom-height' })) {
    const input = document.getElementById(id);
    if (!input) continue;
    input.addEventListener('change', () => { const value = Number(input.value); if (!Number.isFinite(value)) { applyLayout(); return; } setValue(key, value); });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
  }
  document.getElementById('reset-layout')?.addEventListener('click', () => { Object.assign(state, DEFAULTS); applyLayout(); queueSave(); });
  document.getElementById('login-button')?.addEventListener('click', login);
  passwordInput?.addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  usernameInput?.addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  document.getElementById('logout-button')?.addEventListener('click', logout);
  document.getElementById('create-project')?.addEventListener('click', createProject);
  document.getElementById('scaffold-home')?.addEventListener('click', scaffoldHome);
  document.getElementById('create-element')?.addEventListener('click', createElement);
  document.getElementById('save-entity')?.addEventListener('click', saveEntity);
  document.getElementById('delete-placement')?.addEventListener('click', deletePlacement);
  document.getElementById('proj-editor-back')?.addEventListener('click', disconnectProject);
  projectSelect?.addEventListener('change', async () => {
    selectedProjectId = projectSelect.value; selectedPlacementId = '';
    if (!selectedProjectId) { disconnectProject(); return; }
    try { await loadProjectStructure(selectedProjectId); status('Структура проекта загружена', 'good'); }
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
    if (!text) { chatUiStatusEl.hidden = true; chatUiStatusEl.textContent = ''; chatUiStatusEl.className = 'inline-toast'; return; }
    chatUiStatusEl.hidden = false;
    chatUiStatusEl.textContent = text;
    chatUiStatusEl.className = 'inline-toast' + (kind ? ' ' + kind : '');
  }

  function switchStudioTab(mode) {
    const isChat = mode === 'chat-ui';
    tabBuilder?.classList.toggle('active', !isChat);
    tabChatUi?.classList.toggle('active', isChat);
    if (viewBuilder) viewBuilder.hidden = isChat;
    if (viewChatUi) viewChatUi.hidden = !isChat;
    if (isChat) {
      void loadChatUiConfig();
      void loadStructure();
      void loadRegistry();
    } else {
      syncProjectView();
    }
  }

  // ---- Sub-tabs inside /chat constructor ----
  const subtabStructure = document.getElementById('chat-subtab-structure');
  const subtabLists = document.getElementById('chat-subtab-lists');
  const subtabRegistry = document.getElementById('chat-subtab-registry');
  const subtabAppearance = document.getElementById('chat-subtab-appearance');
  const paneStructure = document.getElementById('cui-structure-pane');
  const paneLists = document.getElementById('cui-lists-pane');
  const paneRegistry = document.getElementById('cui-registry-pane');
  const paneAppearance = document.getElementById('cui-appearance-pane');

  function switchChatSubtab(which) {
    subtabStructure?.classList.toggle('active', which === 'structure');
    subtabLists?.classList.toggle('active', which === 'lists');
    subtabRegistry?.classList.toggle('active', which === 'registry');
    subtabAppearance?.classList.toggle('active', which === 'appearance');
    if (paneStructure) paneStructure.hidden = which !== 'structure';
    if (paneLists) paneLists.hidden = which !== 'lists';
    if (paneRegistry) paneRegistry.hidden = which !== 'registry';
    if (paneAppearance) paneAppearance.hidden = which !== 'appearance';
    if (which === 'structure') void loadStructure();
    if (which === 'lists') void loadListRegistry();
    if (which === 'registry') void loadRegistry();
    if (which === 'appearance') void loadChatUiConfig();
  }

  subtabStructure?.addEventListener('click', () => switchChatSubtab('structure'));
  subtabLists?.addEventListener('click', () => switchChatSubtab('lists'));
  subtabRegistry?.addEventListener('click', () => switchChatSubtab('registry'));
  subtabAppearance?.addEventListener('click', () => switchChatSubtab('appearance'));

  // ---- Modular-block Structure Constructor ----
  const TYPE_LABELS = {
    menu: 'Меню',
    menu_item: 'Пункт меню',
    section: 'Раздел',
    subsection: 'Подраздел',
    page: 'Страница',
    page_section: 'Секция',
    block: 'Блок',
  };
  const STATUS_LABELS = { active: 'Активен', hidden: 'Скрыт', archived: 'Архив' };

  let structEntities = [];
  let structRelations = [];
  let structValidation = null;
  let selectedStructId = null;
  let pendingStructDelete = null; // { id, mode, timer }
  let pendingStructReset = false;
  let pendingStructResetTimer = null;

  function makeEl(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === 'className') node.className = v;
        else if (k === 'textContent') node.textContent = v;
        else if (k === 'style') node.setAttribute('style', v);
        else if (k === 'hidden') node.hidden = Boolean(v);
        else if (k === 'title') node.title = String(v);
        else if (k === 'href') node.setAttribute('href', String(v));
        else if (k === 'target') node.setAttribute('target', String(v));
        else if (k === 'rel') node.setAttribute('rel', String(v));
        else if (k === 'type') node.setAttribute('type', String(v));
        else if (k === 'value') node.value = String(v);
        else if (k.startsWith('data-')) node.setAttribute(k, String(v));
      }
    }
    if (children) {
      for (const ch of children) {
        if (ch !== null && ch !== undefined) node.append(ch);
      }
    }
    return node;
  }

  function broadcastChatUpdate() {
    if (chatBc) chatBc.postMessage({ type: 'chat-ui-updated' });
  }

  function getDescendantIds(rootId) {
    const result = new Set([rootId]);
    const queue = [rootId];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const e of structEntities) {
        if (e.parentId === cur && !result.has(e.id)) {
          result.add(e.id);
          queue.push(e.id);
        }
      }
    }
    return result;
  }

  function getLinkedPageId(entity) {
    if (!entity) return null;
    if (entity.type === 'page') return entity.id;
    const childPage = structEntities.find(e => e.parentId === entity.id && e.type === 'page');
    if (childPage) return childPage.id;
    if (entity.targetId) {
      const target = structEntities.find(e => e.id === entity.targetId);
      if (target && target.type === 'page') return target.id;
    }
    return null;
  }

  function renderStructValidation() {
    const bar = document.getElementById('struct-validation-bar');
    if (!bar) return;
    bar.replaceChildren();
    if (!structValidation) { bar.hidden = true; return; }
    bar.hidden = false;
    const issues = structValidation.issues || [];
    if (issues.length === 0) {
      bar.className = 'struct-validation ok';
      bar.append(makeEl('div', { className: 'struct-val-row', textContent: 'Структура корректна: постоянные ID уникальны, все конечные разделы и подразделы имеют собственные страницы.' }));
      return;
    }
    bar.className = 'validation-strip';
    for (const issue of issues) {
      const row = makeEl('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;' });
      const msg = makeEl('span', { textContent: (issue.severity === 'error' ? '⚠ ' : 'ℹ ') + issue.message });
      row.append(msg);
      if (issue.code === 'LEAF_REQUIRES_PAGE') {
        const fixBtn = makeEl('button', { type: 'button', className: 'btn-primary btn-sm', textContent: 'Создать страницу' });
        fixBtn.addEventListener('click', () => void ensurePageFor(issue.entityId));
        row.append(fixBtn);
      } else {
        const jumpBtn = makeEl('button', { type: 'button', className: 'btn-secondary btn-sm', textContent: 'Выбрать' });
        jumpBtn.addEventListener('click', () => { selectedStructId = issue.entityId; renderStructTree(); renderStructInspector(); });
        row.append(jumpBtn);
      }
      bar.append(row);
    }
  }

  function renderStructTree() {
    const list = document.getElementById('struct-tree-list');
    const statsLabel = document.getElementById('struct-stats-label');
    if (!list) return;
    list.replaceChildren();
    if (statsLabel) {
      const s = structValidation?.stats;
      statsLabel.textContent = s
        ? `${s.total} узлов · ${s.pages} стр. · ${s.blocks} блоков`
        : `${structEntities.length} узлов`;
    }
    const issueMap = new Map();
    for (const iss of structValidation?.issues || []) {
      if (iss.severity === 'error') issueMap.set(iss.entityId, iss.message);
    }
    const childrenByParent = new Map();
    const idSet = new Set(structEntities.map(e => e.id));
    for (const e of structEntities) {
      const key = (e.parentId !== null && idSet.has(e.parentId)) ? e.parentId : '__root__';
      const arr = childrenByParent.get(key) || [];
      arr.push(e);
      childrenByParent.set(key, arr);
    }
    for (const arr of childrenByParent.values()) {
      arr.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    }

    const visited = new Set();
    const walk = (parentKey, depth) => {
      const items = childrenByParent.get(parentKey) || [];
      for (const item of items) {
        if (visited.has(item.id)) continue;
        visited.add(item.id);
        const btn = makeEl('button', {
          type: 'button',
          className: 'struct-node' + (item.id === selectedStructId ? ' selected' : '') + (item.visible ? '' : ' hidden-node'),
          style: `padding-left:${10 + depth * 14}px`,
          title: `${item.name} · ${item.id} · v${item.version || 1}`,
        });
        btn.append(makeEl('span', { className: 'struct-node-label', textContent: item.name }));
        btn.append(makeEl('span', { className: 'struct-node-kind', textContent: TYPE_LABELS[item.type] || item.type }));
        if (issueMap.has(item.id)) {
          btn.append(makeEl('span', { className: 'struct-node-flag', textContent: '!', title: issueMap.get(item.id) }));
        }
        btn.addEventListener('click', () => {
          selectedStructId = item.id;
          clearPendingStructDelete();
          renderStructTree();
          renderStructInspector();
        });
        list.append(btn);
        walk(item.id, depth + 1);
      }
    };
    walk('__root__', 0);
  }

  function clearPendingStructDelete() {
    if (pendingStructDelete?.timer) clearTimeout(pendingStructDelete.timer);
    pendingStructDelete = null;
    const repBtn = document.getElementById('si-del-reparent');
    const casBtn = document.getElementById('si-del-cascade');
    if (repBtn) repBtn.textContent = 'Удалить (сохранить детей)';
    if (casBtn) casBtn.textContent = 'Удалить с вложенными';
  }

  function renderStructInspector() {
    const empty = document.getElementById('struct-inspector-empty');
    const form = document.getElementById('struct-inspector-form');
    if (!empty || !form) return;
    const entity = structEntities.find(e => e.id === selectedStructId);
    if (!entity) {
      empty.hidden = false;
      form.hidden = true;
      return;
    }
    empty.hidden = true;
    form.hidden = false;

    const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

    setText('si-type-kicker', (TYPE_LABELS[entity.type] || entity.type).toUpperCase());
    setText('si-title', entity.name);
    setText('si-id', entity.id);
    setText('si-version', 'v' + (entity.version || 1));
    setVal('si-name', entity.name);
    setVal('si-type', entity.type);
    setChk('si-visible', entity.visible !== false);
    setVal('si-action', entity.action || '');
    setVal('si-layout', entity.layout || 'stack');
    setVal('si-block-kind', entity.blockKind || 'text');
    setVal('si-display-mode', entity.displayMode || 'inline');
    setVal('si-update-mode', entity.updateMode || 'static');
    setVal('si-block-role', entity.blockRole || 'standalone');
    setVal('si-button-label', entity.buttonLabel || '');
    setVal('si-url', entity.url || '');
    setVal('si-items', Array.isArray(entity.items) ? entity.items.join('\n') : '');
    setVal('si-description', entity.description || '');
    setVal('si-content', entity.content || '');

    // Populate parent dropdown excluding self & descendants (prevents cycles)
    const excluded = getDescendantIds(entity.id);
    const parentSel = document.getElementById('si-parent');
    if (parentSel) {
      parentSel.replaceChildren(makeEl('option', { value: '', textContent: 'Корневой уровень' }));
      for (const candidate of structEntities) {
        if (excluded.has(candidate.id)) continue;
        parentSel.append(makeEl('option', {
          value: candidate.id,
          textContent: `[${TYPE_LABELS[candidate.type] || candidate.type}] ${candidate.name} (${candidate.id})`,
        }));
      }
      parentSel.value = entity.parentId || '';
    }

    // Populate targetId dropdown
    const targetSel = document.getElementById('si-target');
    if (targetSel) {
      targetSel.replaceChildren(makeEl('option', { value: '', textContent: '— не задана —' }));
      for (const candidate of structEntities) {
        if (candidate.id === entity.id) continue;
        targetSel.append(makeEl('option', {
          value: candidate.id,
          textContent: `[${TYPE_LABELS[candidate.type] || candidate.type}] ${candidate.name} (${candidate.id})`,
        }));
      }
      targetSel.value = entity.targetId || '';
    }

    // Toggle type-specific sections
    const linkFields = document.getElementById('si-link-fields');
    const secFields = document.getElementById('si-section-fields');
    const blkFields = document.getElementById('si-block-fields');
    if (linkFields) linkFields.hidden = !['menu_item', 'section', 'subsection'].includes(entity.type);
    if (secFields) secFields.hidden = entity.type !== 'page_section';
    if (blkFields) blkFields.hidden = entity.type !== 'block';
    const openListContractBtn = document.getElementById('si-open-list-contract');
    if (openListContractBtn) openListContractBtn.hidden = !(entity.type === 'block' && (entity.blockKind || 'text') === 'list');

    // Leaf page rule shortcut
    const ensureBtn = document.getElementById('si-ensure-page');
    const hasLeafError = (structValidation?.issues || []).some(i => i.code === 'LEAF_REQUIRES_PAGE' && i.entityId === entity.id);
    if (ensureBtn) ensureBtn.hidden = !hasLeafError;

    // Open page in /chat link
    const openPageLink = document.getElementById('si-open-page-link');
    const pageId = getLinkedPageId(entity);
    if (openPageLink) {
      if (pageId) {
        openPageLink.hidden = false;
        openPageLink.setAttribute('href', mainBaseUrl + '/chat?pageId=' + encodeURIComponent(pageId));
      } else {
        openPageLink.hidden = true;
      }
    }

    // Preserved data notice (from type conversions)
    const preservedBox = document.getElementById('si-preserved-box');
    if (preservedBox) {
      const hasPreserved = entity.preservedData && Object.keys(entity.preservedData).length > 0;
      if (hasPreserved) {
        preservedBox.hidden = false;
        preservedBox.textContent = 'Сохранённые данные после преобразования типа: ' + JSON.stringify(entity.preservedData);
      } else {
        preservedBox.hidden = true;
      }
    }

    // Explicit Relation Manager links (§7 & §9)
    const relTargetSel = document.getElementById('si-rel-target');
    if (relTargetSel) {
      relTargetSel.replaceChildren(makeEl('option', { value: '', textContent: '— выбрать целевой ID —' }));
      for (const candidate of structEntities) {
        if (candidate.id === entity.id) continue;
        relTargetSel.append(makeEl('option', {
          value: candidate.id,
          textContent: `[${TYPE_LABELS[candidate.type] || candidate.type}] ${candidate.name} (${candidate.id})`,
        }));
      }
    }
    const relList = document.getElementById('si-relations-list');
    if (relList) {
      relList.replaceChildren();
      const outgoing = structRelations.filter(r => r.sourceId === entity.id);
      const incoming = structRelations.filter(r => r.targetId === entity.id);
      if (outgoing.length === 0 && incoming.length === 0) {
        relList.append(makeEl('div', { className: 'rel-empty', textContent: 'Явных связей пока нет. Связь сохраняется даже при перемещении блока по дереву.' }));
      } else {
        for (const r of [...outgoing.map(x => ({ ...x, dir: '→' })), ...incoming.map(x => ({ ...x, dir: '←' }))]) {
          const otherId = r.dir === '→' ? r.targetId : r.sourceId;
          const other = structEntities.find(e => e.id === otherId);
          const row = makeEl('div', { className: 'rel-item' }, [
            makeEl('span', { textContent: r.dir }),
            makeEl('span', { className: 'rel-kind-badge', textContent: r.kind }),
            makeEl('code', { className: 'id-mono', textContent: otherId }),
            makeEl('span', { textContent: other ? other.name : '' }),
          ]);
          if (r.label) row.append(makeEl('span', { className: 'rel-empty', textContent: '· ' + r.label }));
          const delBtn = makeEl('button', { type: 'button', className: 'btn-ghost btn-sm', textContent: '×' });
          delBtn.addEventListener('click', () => void removeEntityRelation(entity.id, r.id));
          row.append(delBtn);
          relList.append(row);
        }
      }
    }
  }

  async function addEntityRelation() {
    const entity = structEntities.find(e => e.id === selectedStructId);
    if (!entity) return;
    const targetId = document.getElementById('si-rel-target')?.value || '';
    const kind = document.getElementById('si-rel-kind')?.value || 'linked-to';
    const label = document.getElementById('si-rel-label')?.value?.trim() || '';
    if (!targetId) {
      setChatUiStatus('Выберите целевую сущность для связи', 'bad');
      return;
    }
    try {
      await mainApi(`/entities/${encodeURIComponent(entity.id)}/relations`, {
        method: 'POST',
        body: JSON.stringify({ targetId, kind, ...(label ? { label } : {}) }),
      });
      const labelEl = document.getElementById('si-rel-label');
      if (labelEl) labelEl.value = '';
      await loadStructure();
      broadcastChatUpdate();
      setChatUiStatus(`Связь ${entity.id} —[${kind}]→ ${targetId} создана`, 'good');
    } catch (error) {
      setChatUiStatus('Ошибка создания связи: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function removeEntityRelation(entityId, relId) {
    try {
      await mainApi(`/entities/${encodeURIComponent(entityId)}/relations/${encodeURIComponent(relId)}`, { method: 'DELETE' });
      await loadStructure();
      broadcastChatUpdate();
      setChatUiStatus(`Связь ${relId} удалена`, 'good');
    } catch (error) {
      setChatUiStatus('Ошибка удаления связи: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function detachSelectedEntity() {
    const entity = structEntities.find(e => e.id === selectedStructId);
    if (!entity) return;
    try {
      const data = await mainApi(`/entities/${encodeURIComponent(entity.id)}/detach`, { method: 'POST' });
      structEntities = data?.structure?.entities || structEntities;
      structRelations = data?.structure?.relations || structRelations;
      structValidation = data?.validation || structValidation;
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      setChatUiStatus(`Узел ${entity.id} убран из меню/родителя, но сохранён в Entity Registry`, 'good');
      void loadRegistry();
    } catch (error) {
      setChatUiStatus('Ошибка открепления: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function loadStructure() {
    try {
      const data = await mainApi('/workspace/structure');
      structEntities = data?.structure?.entities || [];
      structRelations = data?.structure?.relations || [];
      structValidation = data?.validation || null;
      if (selectedStructId && !structEntities.some(e => e.id === selectedStructId)) {
        selectedStructId = null;
      }
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
    } catch (error) {
      setChatUiStatus('Не удалось загрузить структуру /chat: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  function suggestParentFor(type) {
    const sel = structEntities.find(e => e.id === selectedStructId);
    if (type === 'menu') return null;
    if (type === 'page_section') {
      if (sel?.type === 'page') return sel.id;
      const p = structEntities.find(e => e.type === 'page');
      return p ? p.id : (sel?.id ?? 'menu-main');
    }
    if (type === 'block') {
      if (sel?.type === 'page_section') return sel.id;
      if (sel?.type === 'page') {
        const s = structEntities.find(e => e.parentId === sel.id && e.type === 'page_section');
        return s ? s.id : sel.id;
      }
      const s = structEntities.find(e => e.type === 'page_section');
      return s ? s.id : (sel?.id ?? 'menu-main');
    }
    if (type === 'page') {
      if (sel && ['section', 'subsection', 'menu'].includes(sel.type)) return sel.id;
      return 'menu-main';
    }
    if (sel && ['menu', 'section', 'subsection'].includes(sel.type)) return sel.id;
    return structEntities.some(e => e.id === 'menu-main') ? 'menu-main' : null;
  }

  async function createStructEntity(type) {
    const parentId = suggestParentFor(type);
    const defaultName = 'Новый: ' + (TYPE_LABELS[type] || type);
    setChatUiStatus('Создание сущности…');
    try {
      const data = await mainApi('/workspace/structure/entities', {
        method: 'POST',
        body: JSON.stringify({
          name: defaultName,
          type,
          parentId,
          autoCreatePage: type === 'section' || type === 'subsection',
        }),
      });
      structEntities = data?.structure?.entities || structEntities;
      structValidation = data?.validation || structValidation;
      selectedStructId = data?.entity?.id || selectedStructId;
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      const pageNote = data?.createdPage ? ` (создана страница ${data.createdPage.id})` : '';
      setChatUiStatus(`Создана сущность ${data.entity.id}${pageNote}`, 'good');
      void loadRegistry();
    } catch (error) {
      setChatUiStatus('Ошибка создания: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function ensurePageFor(entityId) {
    setChatUiStatus('Создание страницы для конечной ветви…');
    try {
      const data = await mainApi(`/workspace/structure/entities/${encodeURIComponent(entityId)}/ensure-page`, { method: 'POST' });
      structEntities = data?.structure?.entities || structEntities;
      structValidation = data?.validation || structValidation;
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      setChatUiStatus(`Страница ${data.page?.id || ''} привязана к ${entityId}`, 'good');
      void loadRegistry();
    } catch (error) {
      setChatUiStatus('Ошибка создания страницы: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function saveSelectedEntity() {
    const entity = structEntities.find(e => e.id === selectedStructId);
    if (!entity) return;
    const val = (id) => document.getElementById(id)?.value ?? '';
    const chk = (id) => Boolean(document.getElementById(id)?.checked);
    const itemsRaw = val('si-items');
    const items = itemsRaw.split('\n').map(s => s.trim()).filter(Boolean);
    const patch = {
      expectedVersion: entity.version || 1,
      name: val('si-name').trim() || entity.name,
      type: val('si-type'),
      parentId: val('si-parent') || null,
      visible: chk('si-visible'),
      targetId: val('si-target') || '',
      action: val('si-action').trim(),
      layout: val('si-layout'),
      blockKind: val('si-block-kind'),
      displayMode: val('si-display-mode'),
      updateMode: val('si-update-mode'),
      blockRole: val('si-block-role'),
      buttonLabel: val('si-button-label'),
      url: val('si-url').trim(),
      description: val('si-description'),
      content: val('si-content'),
      items,
    };
    setChatUiStatus('Сохранение узла…');
    try {
      const data = await mainApi(`/entities/${encodeURIComponent(entity.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      structEntities = data?.structure?.entities || structEntities;
      structRelations = data?.structure?.relations || structRelations;
      structValidation = data?.validation || structValidation;
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      const ver = data?.entity?.version || 1;
      setChatUiStatus(data?.warning || `Сохранено: ${entity.id} (v${ver})`, 'good');
      void loadRegistry();
    } catch (error) {
      setChatUiStatus('Ошибка сохранения: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function moveSelectedSibling(delta) {
    const entity = structEntities.find(e => e.id === selectedStructId);
    if (!entity) return;
    const siblings = structEntities
      .filter(e => e.parentId === entity.parentId)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const idx = siblings.findIndex(e => e.id === entity.id);
    if (idx === -1) return;
    const nextPos = Math.max(0, Math.min(siblings.length - 1, idx + delta));
    if (nextPos === idx) return;
    try {
      const data = await mainApi(`/workspace/structure/entities/${encodeURIComponent(entity.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ position: nextPos }),
      });
      structEntities = data?.structure?.entities || structEntities;
      structValidation = data?.validation || structValidation;
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      setChatUiStatus(`Порядок обновлён: ${entity.id}`, 'good');
    } catch (error) {
      setChatUiStatus('Ошибка перемещения: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function handleDeleteClick(mode) {
    const entity = structEntities.find(e => e.id === selectedStructId);
    if (!entity) return;
    const btn = document.getElementById(mode === 'cascade' ? 'si-del-cascade' : 'si-del-reparent');
    if (!pendingStructDelete || pendingStructDelete.id !== entity.id || pendingStructDelete.mode !== mode) {
      clearPendingStructDelete();
      if (btn) btn.textContent = mode === 'cascade' ? 'Точно удалить со всеми?' : 'Точно удалить узел?';
      pendingStructDelete = {
        id: entity.id,
        mode,
        timer: setTimeout(clearPendingStructDelete, 4500),
      };
      return;
    }
    clearPendingStructDelete();
    try {
      const data = await mainApi(`/workspace/structure/entities/${encodeURIComponent(entity.id)}?mode=${mode}`, { method: 'DELETE' });
      structEntities = data?.structure?.entities || [];
      structValidation = data?.validation || null;
      selectedStructId = null;
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      const cleared = Array.isArray(data?.clearedReferenceIds) && data.clearedReferenceIds.length > 0
        ? `, очищено ссылок: ${data.clearedReferenceIds.length}`
        : '';
      setChatUiStatus(`Удалено узлов: ${(data?.deletedIds || []).length}${cleared}`, 'good');
      void loadRegistry();
    } catch (error) {
      setChatUiStatus('Ошибка удаления: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  document.querySelectorAll('[data-struct-add]').forEach(btn => {
    btn.addEventListener('click', () => void createStructEntity(btn.dataset.structAdd));
  });
  document.getElementById('si-save')?.addEventListener('click', () => void saveSelectedEntity());
  document.getElementById('si-detach')?.addEventListener('click', () => void detachSelectedEntity());
  document.getElementById('si-rel-add')?.addEventListener('click', () => void addEntityRelation());
  document.getElementById('si-move-up')?.addEventListener('click', () => void moveSelectedSibling(-1));
  document.getElementById('si-move-down')?.addEventListener('click', () => void moveSelectedSibling(1));
  document.getElementById('si-ensure-page')?.addEventListener('click', () => {
    if (selectedStructId) void ensurePageFor(selectedStructId);
  });
  document.getElementById('si-del-reparent')?.addEventListener('click', () => void handleDeleteClick('reparent'));
  document.getElementById('si-del-cascade')?.addEventListener('click', () => void handleDeleteClick('cascade'));
  document.getElementById('si-type')?.addEventListener('change', (e) => {
    const t = e.target.value;
    const lf = document.getElementById('si-link-fields');
    const sf = document.getElementById('si-section-fields');
    const bf = document.getElementById('si-block-fields');
    if (lf) lf.hidden = !['menu_item', 'section', 'subsection'].includes(t);
    if (sf) sf.hidden = t !== 'page_section';
    if (bf) bf.hidden = t !== 'block';
  });
  document.getElementById('si-copy-id')?.addEventListener('click', async () => {
    const idText = document.getElementById('si-id')?.textContent || '';
    if (!idText) return;
    try {
      await navigator.clipboard.writeText(idText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = idText;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setChatUiStatus(`ID скопирован: ${idText}`, 'good');
  });
  document.getElementById('struct-reset-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('struct-reset-btn');
    if (!pendingStructReset) {
      pendingStructReset = true;
      if (btn) btn.textContent = 'Подтвердить сброс?';
      clearTimeout(pendingStructResetTimer);
      pendingStructResetTimer = setTimeout(() => {
        pendingStructReset = false;
        if (btn) btn.textContent = 'Сбросить структуру';
      }, 4500);
      return;
    }
    pendingStructReset = false;
    clearTimeout(pendingStructResetTimer);
    if (btn) btn.textContent = 'Сбросить структуру';
    try {
      const data = await mainApi('/workspace/structure/reset', { method: 'POST' });
      structEntities = data?.structure?.entities || [];
      structValidation = data?.validation || null;
      selectedStructId = null;
      renderStructValidation();
      renderStructTree();
      renderStructInspector();
      broadcastChatUpdate();
      setChatUiStatus('Структура сброшена к базовой схеме', 'good');
      void loadRegistry();
    } catch (error) {
      setChatUiStatus('Ошибка сброса: ' + (error.message || 'неизвестно'), 'bad');
    }
  });

  // ---- Entity Registry (§14) ----
  let selectedRegistryId = null;

  async function loadRegistry() {
    const tbody = document.getElementById('reg-table-body');
    const statsRow = document.getElementById('reg-stats-row');
    const siteBadge = document.getElementById('reg-site-badge');
    if (!tbody) return;
    const q = document.getElementById('reg-search')?.value?.trim() || '';
    const t = document.getElementById('reg-type-filter')?.value || '';
    const st = document.getElementById('reg-status-filter')?.value || '';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (t) params.set('type', t);
    if (st) params.set('status', st);
    try {
      const [data, catData] = await Promise.all([
        mainApi('/workspace/registry' + (params.toString() ? '?' + params.toString() : '')),
        mainApi('/blocks/catalog').catch(() => null),
      ]);
      const catEl = document.getElementById('reg-catalog-chips');
      if (catEl && Array.isArray(catData?.entries)) {
        catEl.replaceChildren();
        for (const entry of catData.entries) {
          catEl.append(makeEl('span', {
            className: 'catalog-entry-meta',
            textContent: `${entry.type} (${entry.defaultDisplayMode}/${entry.defaultUpdateMode})`,
            title: entry.description || entry.label,
          }));
        }
      }
      if (siteBadge) siteBadge.textContent = data.siteId || 'chat-main';
      if (statsRow && data.stats) {
        statsRow.replaceChildren(
          makeEl('span', { textContent: `Всего: ${data.stats.total}` }),
          makeEl('span', { textContent: '·' }),
          makeEl('span', { textContent: `Активные: ${data.stats.active}` }),
          makeEl('span', { textContent: '·' }),
          makeEl('span', { textContent: `Скрытые: ${data.stats.hidden}` }),
          makeEl('span', { textContent: '·' }),
          makeEl('span', { textContent: `Сайтов: ${data.stats.sitesCount}` }),
        );
      }
      tbody.replaceChildren();
      const records = data.records || [];
      if (records.length === 0) {
        const tr = makeEl('tr');
        const td = makeEl('td', { textContent: 'Записей по текущему фильтру не найдено.' });
        td.colSpan = 8;
        tr.append(td);
        tbody.append(tr);
        return;
      }
      for (const rec of records) {
        const tr = makeEl('tr');
        tr.append(
          makeEl('td', {}, [makeEl('code', { className: 'id-mono', textContent: rec.id })]),
          makeEl('td', { textContent: TYPE_LABELS[rec.type] || rec.type }),
          makeEl('td', { style: 'font-weight:500;', textContent: rec.name }),
          makeEl('td', { className: 'mono', style: 'color:var(--text-muted);font-size:12px;', textContent: rec.parentId || '—' }),
          makeEl('td', { textContent: STATUS_LABELS[rec.status] || rec.status }),
          makeEl('td', { className: 'mono', textContent: 'v' + rec.version }),
          makeEl('td', { className: 'mono', style: 'color:var(--text-muted);font-size:12px;', textContent: rec.updatedAt ? new Date(rec.updatedAt).toLocaleString('ru-RU', { hour12: false }) : '—' }),
        );
        const actTd = makeEl('td');
        const inspectBtn = makeEl('button', { type: 'button', className: 'btn-secondary btn-sm', textContent: 'API / Связи' });
        inspectBtn.addEventListener('click', () => {
          selectedRegistryId = rec.id;
          void runRegistryAction(rec.id, 'get');
        });
        actTd.append(inspectBtn);
        tr.append(actTd);
        tbody.append(tr);
      }
    } catch (error) {
      setChatUiStatus('Ошибка загрузки реестра: ' + (error.message || 'неизвестно'), 'bad');
    }
  }

  async function runRegistryAction(entityId, action) {
    const card = document.getElementById('reg-detail-card');
    const title = document.getElementById('reg-detail-title');
    const out = document.getElementById('reg-detail-output');
    if (!card || !out) return;
    card.hidden = false;
    if (title) title.textContent = `entityId="${entityId}" · action="${action}"`;
    out.textContent = 'Выполнение запроса через Entity Registry…';
    try {
      const result = await mainApi('/workspace/entities/action', {
        method: 'POST',
        body: JSON.stringify({ entityId, action }),
      });
      out.textContent = JSON.stringify(result, null, 2);
    } catch (error) {
      out.textContent = 'Ошибка: ' + (error.message || 'неизвестно');
    }
  }

  document.getElementById('reg-refresh-btn')?.addEventListener('click', () => void loadRegistry());
  document.getElementById('reg-search')?.addEventListener('input', () => void loadRegistry());
  document.getElementById('reg-type-filter')?.addEventListener('change', () => void loadRegistry());
  document.getElementById('reg-status-filter')?.addEventListener('change', () => void loadRegistry());
  document.getElementById('reg-action-canonical')?.addEventListener('click', async () => {
    if (!selectedRegistryId) return;
    const card = document.getElementById('reg-detail-card');
    const title = document.getElementById('reg-detail-title');
    const out = document.getElementById('reg-detail-output');
    if (!card || !out) return;
    card.hidden = false;
    if (title) title.textContent = `GET /api/entities/${selectedRegistryId}`;
    try {
      const bundle = await mainApi(`/entities/${encodeURIComponent(selectedRegistryId)}`);
      out.textContent = JSON.stringify(bundle, null, 2);
    } catch (error) {
      out.textContent = 'Ошибка: ' + (error.message || 'неизвестно');
    }
  });
  document.getElementById('reg-action-get')?.addEventListener('click', () => { if (selectedRegistryId) void runRegistryAction(selectedRegistryId, 'get'); });
  document.getElementById('reg-action-relations')?.addEventListener('click', () => { if (selectedRegistryId) void runRegistryAction(selectedRegistryId, 'relations'); });
  document.getElementById('reg-action-content')?.addEventListener('click', () => { if (selectedRegistryId) void runRegistryAction(selectedRegistryId, 'content'); });
  document.getElementById('reg-open-in-constructor')?.addEventListener('click', () => {
    if (!selectedRegistryId) return;
    selectedStructId = selectedRegistryId;
    switchChatSubtab('structure');
  });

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
      broadcastChatUpdate();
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
  paneAppearance?.querySelectorAll('input, select').forEach(el => {
    el.addEventListener('input', readChatUiControls);
    el.addEventListener('change', readChatUiControls);
  });

  document.getElementById('proj-hub-create-btn')?.addEventListener('click', () => void createProjectFromHub());
  document.getElementById('proj-hub-connect-btn')?.addEventListener('click', () => void connectToProject(document.getElementById('proj-connect-id')?.value || ''));
  document.getElementById('proj-hub-refresh')?.addEventListener('click', () => void loadProjects());
  document.getElementById('proj-disconnect-btn')?.addEventListener('click', disconnectProject);
  document.getElementById('proj-add-confirm')?.addEventListener('click', () => void confirmCreateElement());
  document.getElementById('proj-add-cancel')?.addEventListener('click', () => {
    const box = document.getElementById('proj-inline-add-box');
    if (box) box.hidden = true;
  });

  // ---- §19–§25 List Registry & Card Component Registry ----
  let listSummaries = [];
  let cardComponentCatalog = [];
  let selectedListId = null;
  let activeListBundle = null;
  let lrFilterState = { search: '', filter1: '', filter2: '' };
  let lrEditingItemId = null;
  let lrPendingDeleteId = null;

  function makeDom(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null) continue;
        if (k === 'className') node.className = v;
        else if (k === 'textContent') node.textContent = v;
        else if (k === 'checked' || k === 'disabled' || k === 'hidden') node[k] = Boolean(v);
        else if (k === 'value') node.value = String(v);
        else if (k === 'type') node.type = String(v);
        else node.setAttribute(k, String(v));
      }
    }
    if (children) {
      for (const c of children) {
        if (c) node.append(c);
      }
    }
    return node;
  }

  async function loadListRegistry(preferIdOrEntityId) {
    try {
      const data = await mainApi('/lists');
      listSummaries = Array.isArray(data?.lists) ? data.lists : [];
      cardComponentCatalog = Array.isArray(data?.cardComponents) ? data.cardComponents : [];
      if (preferIdOrEntityId) {
        const match = listSummaries.find(s => s.config.id === preferIdOrEntityId || s.config.entityId === preferIdOrEntityId);
        if (match) selectedListId = match.config.id;
      }
      if (!selectedListId && listSummaries.length > 0) {
        selectedListId = listSummaries[0].config.id;
      }
      renderListRegistrySidebar();
      renderCardComponentCatalog();
      if (selectedListId) {
        await loadListBundle(selectedListId);
      } else {
        const empty = document.getElementById('lr-config-empty');
        const panel = document.getElementById('lr-config-panel');
        if (empty) empty.hidden = false;
        if (panel) panel.hidden = true;
      }
    } catch (error) {
      setChatUiStatus('Не удалось загрузить реестр списков: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  function renderListRegistrySidebar() {
    const container = document.getElementById('lr-list-items');
    if (!container) return;
    container.replaceChildren();
    if (listSummaries.length === 0) {
      container.append(makeDom('p', { className: 'panel-note', textContent: 'Списки не зарегистрированы.' }));
      return;
    }
    for (const entry of listSummaries) {
      const cfg = entry.config;
      const btn = makeDom('button', {
        type: 'button',
        className: 'lr-item' + (cfg.id === selectedListId ? ' active' : ''),
      }, [
        makeDom('div', { className: 'lr-item-top' }, [
          makeDom('span', { textContent: cfg.name }),
          makeDom('span', { className: 'lr-mode-text ' + (cfg.mode === 'editable' ? 'editable' : 'readonly'), textContent: cfg.mode === 'editable' ? 'editable' : 'read-only' }),
        ]),
        makeDom('div', { className: 'lr-item-meta' }, [
          makeDom('code', { textContent: cfg.id }),
          makeDom('span', { textContent: '· ' + entry.itemCount + ' зап.' }),
          cfg.entityId ? makeDom('span', { textContent: '· ' + cfg.entityId }) : null,
        ]),
      ]);
      btn.addEventListener('click', () => {
        selectedListId = cfg.id;
        lrFilterState = { search: '', filter1: '', filter2: '' };
        lrPendingDeleteId = null;
        renderListRegistrySidebar();
        void loadListBundle(cfg.id);
      });
      container.append(btn);
    }
  }

  function renderCardComponentCatalog() {
    const container = document.getElementById('ccr-catalog-list');
    if (!container) return;
    container.replaceChildren();
    for (const comp of cardComponentCatalog) {
      const mandatory = Array.isArray(comp.mandatoryForModes) && comp.mandatoryForModes.length > 0;
      const toggleInput = makeDom('input', {
        type: 'checkbox',
        checked: comp.enabled,
        disabled: mandatory,
        title: mandatory ? 'Обязательный компонент контракта' : 'Включить/выключить компонент в общем каталоге',
      });
      toggleInput.addEventListener('change', () => {
        void toggleGlobalCardComponent(comp.id, toggleInput.checked);
      });
      const row = makeDom('div', { className: 'ccr-row' + (comp.enabled ? '' : ' disabled') }, [
        makeDom('div', { className: 'ccr-info' }, [
          makeDom('span', { className: 'ccr-title', textContent: comp.label }),
          makeDom('span', { className: 'ccr-sub', textContent: comp.id + ' · ' + comp.category + (mandatory ? ' · обязательный' : '') }),
        ]),
        toggleInput,
      ]);
      container.append(row);
    }
  }

  async function toggleGlobalCardComponent(id, enabled) {
    try {
      const data = await mainApi('/card-components/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
      if (Array.isArray(data?.components)) cardComponentCatalog = data.components;
      renderCardComponentCatalog();
      if (selectedListId) await loadListBundle(selectedListId);
      setChatUiStatus('Компонент «' + id + '» ' + (enabled ? 'включён' : 'отключён') + ' в реестре карточек', 'good');
    } catch (error) {
      setChatUiStatus('Ошибка изменения компонента: ' + (error.message || 'ошибка'), 'bad');
      renderCardComponentCatalog();
    }
  }

  async function loadListBundle(listId) {
    try {
      const params = new URLSearchParams();
      if (lrFilterState.search) params.set('search', lrFilterState.search);
      if (lrFilterState.filter1) params.set('filter1', lrFilterState.filter1);
      if (lrFilterState.filter2) params.set('filter2', lrFilterState.filter2);
      const qs = params.toString();
      const bundle = await mainApi('/lists/' + encodeURIComponent(listId) + (qs ? '?' + qs : ''));
      activeListBundle = bundle;
      renderListConfigurator(bundle);
      renderContractListPreview(bundle);
    } catch (error) {
      setChatUiStatus('Ошибка загрузки списка: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  function renderListConfigurator(bundle) {
    const empty = document.getElementById('lr-config-empty');
    const panel = document.getElementById('lr-config-panel');
    if (empty) empty.hidden = true;
    if (panel) panel.hidden = false;

    const cfg = bundle.config;
    const setText = (id, text) => { const n = document.getElementById(id); if (n) n.textContent = text; };
    const setVal = (id, v) => { const n = document.getElementById(id); if (n) n.value = v ?? ''; };
    const setChk = (id, v) => { const n = document.getElementById(id); if (n) n.checked = Boolean(v); };

    setText('lr-cfg-title', cfg.name);
    setText('lr-cfg-id-badge', cfg.id);
    setText('lr-cfg-mode-pill', cfg.mode + ' · v' + (cfg.version || 1));
    setVal('lr-cfg-name', cfg.name);
    setVal('lr-cfg-mode', cfg.mode);
    setVal('lr-cfg-entity', cfg.entityId || '');
    setVal('lr-cfg-add-label', cfg.header?.addButtonLabel || '');
    setChk('lr-hdr-search', cfg.header?.search);
    setChk('lr-hdr-filters', cfg.header?.filters?.enabled);
    setChk('lr-hdr-auto', cfg.header?.filters?.autoDiscover);
    const addChk = document.getElementById('lr-hdr-add');
    if (addChk) {
      addChk.checked = cfg.mode === 'editable' ? true : Boolean(cfg.header?.addButton);
      addChk.disabled = cfg.mode === 'editable';
    }
    const customFields = Array.isArray(cfg.header?.filters?.customFields) ? cfg.header.filters.customFields : [];
    setVal('lr-hdr-f1', customFields[0] || '');
    setVal('lr-hdr-f2', customFields[1] || '');

    // Contract warnings
    const warnBox = document.getElementById('lr-contract-warnings');
    if (warnBox) {
      warnBox.replaceChildren();
      const warnings = Array.isArray(bundle.contractWarnings) ? bundle.contractWarnings : [];
      if (warnings.length === 0) {
        warnBox.hidden = true;
      } else {
        warnBox.hidden = false;
        for (const w of warnings) warnBox.append(makeDom('div', { textContent: '⚠ ' + w.message }));
      }
    }

    // Card component checkboxes
    const compGrid = document.getElementById('lr-card-comp-grid');
    if (compGrid) {
      compGrid.replaceChildren();
      const comps = Array.isArray(bundle.availableComponents) ? bundle.availableComponents : [];
      for (const comp of comps) {
        const allowed = Array.isArray(comp.allowedModes) && comp.allowedModes.includes(cfg.mode);
        const mandatory = Array.isArray(comp.mandatoryForModes) && comp.mandatoryForModes.includes(cfg.mode);
        const checked = mandatory ? true : (allowed ? Boolean(cfg.card?.components?.[comp.id]) : false);
        const chk = makeDom('input', {
          type: 'checkbox',
          checked,
          disabled: mandatory || !allowed,
        });
        chk.dataset.compId = comp.id;
        const badgeText = mandatory ? 'обязат.' : (!allowed ? 'недоступ.' : (!comp.enabled ? 'выкл. глобал.' : comp.category));
        const chip = makeDom('label', {
          className: 'lr-comp-chip' + (mandatory ? ' locked' : '') + ((!allowed || !comp.enabled) ? ' off' : ''),
          title: comp.description || '',
        }, [
          chk,
          makeDom('span', { textContent: comp.label }),
          makeDom('small', { textContent: badgeText }),
        ]);
        compGrid.append(chip);
      }
    }
  }

  function statusToneClass(val) {
    const s = String(val || '').toLowerCase();
    if (s.includes('ошиб') || s.includes('error')) return ' status-err';
    if (s.includes('отключ') || s.includes('вниман') || s.includes('warn')) return ' status-warn';
    if (s.includes('актив') || s.includes('норм') || s.includes('работ')) return ' status-ok';
    return '';
  }

  function renderContractListPreview(bundle) {
    const root = document.getElementById('lr-live-preview');
    const meta = document.getElementById('lr-preview-meta');
    if (!root) return;
    root.replaceChildren();

    const cfg = bundle.config;
    const isEditable = cfg.mode === 'editable';
    const globalEnabled = new Set((bundle.availableComponents || []).filter(c => c.enabled).map(c => c.id));
    const hasComp = (id) => Boolean(cfg.card?.components?.[id]) && globalEnabled.has(id);

    if (meta) {
      const fNames = (bundle.discoveredFilters || []).map(f => f.label + ' (' + (f.source === 'auto' ? 'авто' : 'ручн.') + ')').join(', ');
      meta.textContent = 'Показано ' + bundle.filteredItems + ' из ' + bundle.totalItems + ' зап. · Фильтры: ' + (fNames || 'отключены');
    }

    // 1. Mandatory List Header
    const header = makeDom('div', { className: 'clb-header' });
    if (cfg.header?.search) {
      const searchInput = makeDom('input', {
        type: 'search',
        className: 'clb-search',
        placeholder: 'Поиск по списку «' + cfg.name + '»…',
        value: lrFilterState.search,
      });
      searchInput.addEventListener('input', () => {
        lrFilterState.search = searchInput.value;
        void loadListBundle(cfg.id);
      });
      header.append(searchInput);
    }
    const filters = Array.isArray(bundle.discoveredFilters) ? bundle.discoveredFilters : [];
    filters.forEach((flt, idx) => {
      const key = idx === 0 ? 'filter1' : 'filter2';
      const sel = makeDom('select', { className: 'clb-filter' });
      sel.append(makeDom('option', { value: '', textContent: flt.label + (flt.source === 'auto' ? ' (авто)' : '') + ': все' }));
      for (const opt of flt.options || []) {
        sel.append(makeDom('option', { value: opt.value, textContent: opt.value + ' (' + opt.count + ')' }));
      }
      sel.value = lrFilterState[key] || '';
      sel.addEventListener('change', () => {
        lrFilterState[key] = sel.value;
        void loadListBundle(cfg.id);
      });
      header.append(sel);
    });
    if (isEditable || cfg.header?.addButton) {
      const addBtn = makeDom('button', {
        type: 'button',
        className: 'btn-primary btn-sm',
        textContent: '+ ' + (cfg.header?.addButtonLabel || 'Добавить элемент'),
      });
      addBtn.addEventListener('click', () => openListItemModal(null));
      header.append(addBtn);
    }
    root.append(header);

    // 2. Cards (Clean unboxed metadata separated by middots — Zero-Pill discipline)
    const cardsWrap = makeDom('div', { className: 'clb-cards' });
    const items = Array.isArray(bundle.items) ? bundle.items : [];
    if (items.length === 0) {
      cardsWrap.append(makeDom('div', { className: 'clb-card', style: 'justify-content:center;color:var(--text-muted);', textContent: 'Нет записей, подходящих под условия поиска или фильтрации.' }));
    }
    for (const item of items) {
      const bodyChildren = [];
      const titleRow = makeDom('div', { className: 'clb-title-row' });
      if (hasComp('title')) titleRow.append(makeDom('span', { className: 'clb-title', textContent: item.title }));
      if (hasComp('badge') && item.badge) titleRow.append(makeDom('span', { className: 'clb-meta', textContent: '· ' + item.badge }));
      if (hasComp('counter') && typeof item.counter === 'number') titleRow.append(makeDom('span', { className: 'clb-meta mono', textContent: '· ×' + item.counter }));
      bodyChildren.push(titleRow);

      if (hasComp('description') && item.description) bodyChildren.push(makeDom('div', { className: 'clb-desc', textContent: item.description }));
      if (hasComp('metadata') && (item.metadata || item.category)) {
        bodyChildren.push(makeDom('div', { className: 'clb-meta', textContent: [item.category, item.metadata].filter(Boolean).join(' · ') }));
      }

      const metaParts = [];
      if (hasComp('status') && item.status) metaParts.push(makeDom('span', { className: statusToneClass(item.status).trim(), textContent: item.status }));
      if (hasComp('indicator') && item.indicator) metaParts.push(makeDom('span', { className: statusToneClass(item.indicator).trim(), textContent: item.indicator }));
      if (hasComp('date') && item.date) metaParts.push(makeDom('span', { className: 'mono', textContent: item.date }));
      if (hasComp('relation') && item.relation) metaParts.push(makeDom('span', { className: 'mono', textContent: '→ ' + item.relation }));
      if (metaParts.length > 0) {
        const metaLine = makeDom('div', { className: 'clb-meta-line' });
        metaParts.forEach((node, i) => {
          if (i > 0) metaLine.append(makeDom('span', { textContent: '·' }));
          metaLine.append(node);
        });
        bodyChildren.push(metaLine);
      }

      if (hasComp('progress') && typeof item.progress === 'number') {
        const bar = makeDom('div', { className: 'clb-progress-bar' });
        bar.style.width = Math.max(0, Math.min(100, item.progress)) + '%';
        bodyChildren.push(makeDom('div', { className: 'clb-progress', title: item.progress + '%' }, [bar]));
      }

      const main = makeDom('div', { className: 'clb-card-main' }, [
        hasComp('icon') ? makeDom('div', { className: 'clb-icon', textContent: item.icon || '•' }) : null,
        makeDom('div', { className: 'clb-body' }, bodyChildren),
      ]);

      const side = makeDom('div', { className: 'clb-card-side' });
      if (isEditable && hasComp('toggle')) {
        const isOn = Boolean(item.toggle);
        const tBtn = makeDom('button', {
          type: 'button',
          className: 'clb-toggle' + (isOn ? ' on' : ''),
          textContent: isOn ? 'ON' : 'OFF',
        });
        tBtn.addEventListener('click', () => { void toggleListItem(cfg.id, item.id, !isOn); });
        side.append(tBtn);
      }
      if (hasComp('action-custom')) {
        const customBtn = makeDom('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          textContent: cfg.card?.customActionLabel || 'Открыть',
        });
        customBtn.addEventListener('click', () => setChatUiStatus('Действие для записи «' + item.title + '» (' + item.id + ')'));
        side.append(customBtn);
      }
      if (isEditable && hasComp('action-edit')) {
        const eBtn = makeDom('button', { type: 'button', className: 'btn-secondary btn-sm', textContent: 'Изменить' });
        eBtn.addEventListener('click', () => openListItemModal(item));
        side.append(eBtn);
      }
      if (isEditable && hasComp('action-delete')) {
        const armed = lrPendingDeleteId === item.id;
        const dBtn = makeDom('button', {
          type: 'button',
          className: 'btn-danger btn-sm',
          textContent: armed ? 'Подтвердить?' : 'Удалить',
        });
        dBtn.addEventListener('click', () => {
          if (lrPendingDeleteId !== item.id) {
            lrPendingDeleteId = item.id;
            renderContractListPreview(bundle);
            return;
          }
          lrPendingDeleteId = null;
          void deleteListItem(cfg.id, item.id);
        });
        side.append(dBtn);
      }

      cardsWrap.append(makeDom('div', { className: 'clb-card' }, [main, side.childElementCount > 0 ? side : null]));
    }
    root.append(cardsWrap);
  }

  async function saveListConfig() {
    if (!selectedListId) return;
    const mode = document.getElementById('lr-cfg-mode')?.value || 'editable';
    const compChecks = document.querySelectorAll('#lr-card-comp-grid input[type="checkbox"]');
    const components = {};
    compChecks.forEach(chk => {
      if (chk.dataset.compId) components[chk.dataset.compId] = chk.checked;
    });
    const f1 = document.getElementById('lr-hdr-f1')?.value || '';
    const f2 = document.getElementById('lr-hdr-f2')?.value || '';
    const customFields = (f1 || f2) ? [f1 || undefined, f2 || undefined] : [];
    const payload = {
      name: document.getElementById('lr-cfg-name')?.value || '',
      mode,
      entityId: (document.getElementById('lr-cfg-entity')?.value || '').trim() || null,
      header: {
        search: Boolean(document.getElementById('lr-hdr-search')?.checked),
        addButton: Boolean(document.getElementById('lr-hdr-add')?.checked),
        addButtonLabel: document.getElementById('lr-cfg-add-label')?.value || '',
        filters: {
          enabled: Boolean(document.getElementById('lr-hdr-filters')?.checked),
          count: 2,
          autoDiscover: Boolean(document.getElementById('lr-hdr-auto')?.checked),
          customFields,
        },
      },
      card: { components },
    };
    try {
      const updated = await mainApi('/lists/' + encodeURIComponent(selectedListId), {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      activeListBundle = updated;
      const summaryIdx = listSummaries.findIndex(s => s.config.id === selectedListId);
      if (summaryIdx >= 0) {
        listSummaries[summaryIdx] = {
          config: updated.config,
          itemCount: updated.totalItems,
          discoveredFilters: updated.discoveredFilters,
        };
      }
      renderListRegistrySidebar();
      renderListConfigurator(updated);
      renderContractListPreview(updated);
      broadcastChatUpdate();
      setChatUiStatus('Контракт списка «' + updated.config.name + '» сохранён', 'good');
    } catch (error) {
      setChatUiStatus('Ошибка сохранения списка: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  async function toggleListItem(listId, itemId, nextVal) {
    try {
      await mainApi('/lists/' + encodeURIComponent(listId) + '/items/' + encodeURIComponent(itemId), {
        method: 'PATCH',
        body: JSON.stringify({ toggle: nextVal, status: nextVal ? 'Активен' : 'Отключён' }),
      });
      broadcastChatUpdate();
      await loadListBundle(listId);
    } catch (error) {
      setChatUiStatus('Ошибка переключателя: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  async function deleteListItem(listId, itemId) {
    try {
      await mainApi('/lists/' + encodeURIComponent(listId) + '/items/' + encodeURIComponent(itemId), {
        method: 'DELETE',
      });
      broadcastChatUpdate();
      await loadListRegistry(listId);
      setChatUiStatus('Запись удалена из списка', 'good');
    } catch (error) {
      setChatUiStatus('Ошибка удаления записи: ' + (error.message || 'ошибка'), 'bad');
    }
  }

  function openListItemModal(item) {
    if (!activeListBundle || activeListBundle.config.mode !== 'editable') return;
    lrEditingItemId = item ? item.id : null;
    const modal = document.getElementById('lr-item-modal');
    const titleEl = document.getElementById('lr-modal-title');
    const errEl = document.getElementById('lr-modal-error');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (titleEl) titleEl.textContent = item ? (activeListBundle.config.form?.editTitle || 'Редактирование записи') : (activeListBundle.config.form?.createTitle || 'Новая запись');
    const setV = (id, v) => { const n = document.getElementById(id); if (n) n.value = v ?? ''; };
    setV('lrf-title', item?.title || '');
    setV('lrf-icon', item?.icon || '•');
    setV('lrf-description', item?.description || '');
    setV('lrf-category', item?.category || '');
    setV('lrf-status', item?.status || 'Активен');
    setV('lrf-indicator', item?.indicator || 'Норма');
    setV('lrf-badge', item?.badge || '');
    setV('lrf-metadata', item?.metadata || '');
    setV('lrf-counter', item?.counter !== undefined ? String(item.counter) : '');
    setV('lrf-progress', item?.progress !== undefined ? String(item.progress) : '');
    setV('lrf-date', item?.date || new Date().toISOString().slice(0, 10));
    setV('lrf-relation', item?.relation || '');
    const tgl = document.getElementById('lrf-toggle');
    if (tgl) tgl.checked = item ? Boolean(item.toggle) : true;
    if (modal) modal.hidden = false;
    document.getElementById('lrf-title')?.focus();
  }

  function closeListItemModal() {
    const modal = document.getElementById('lr-item-modal');
    if (modal) modal.hidden = true;
    lrEditingItemId = null;
  }

  async function submitListItemModal(ev) {
    ev.preventDefault();
    if (!selectedListId) return;
    const errEl = document.getElementById('lr-modal-error');
    const numVal = (id) => {
      const raw = (document.getElementById(id)?.value || '').trim();
      return raw === '' ? null : Number(raw);
    };
    const payload = {
      title: document.getElementById('lrf-title')?.value || '',
      icon: document.getElementById('lrf-icon')?.value || '•',
      description: document.getElementById('lrf-description')?.value || '',
      category: document.getElementById('lrf-category')?.value || '',
      status: document.getElementById('lrf-status')?.value || '',
      indicator: document.getElementById('lrf-indicator')?.value || 'Норма',
      badge: document.getElementById('lrf-badge')?.value || '',
      metadata: document.getElementById('lrf-metadata')?.value || '',
      counter: numVal('lrf-counter'),
      progress: numVal('lrf-progress'),
      date: document.getElementById('lrf-date')?.value || '',
      relation: document.getElementById('lrf-relation')?.value || '',
      toggle: Boolean(document.getElementById('lrf-toggle')?.checked),
    };
    try {
      const url = lrEditingItemId
        ? '/lists/' + encodeURIComponent(selectedListId) + '/items/' + encodeURIComponent(lrEditingItemId)
        : '/lists/' + encodeURIComponent(selectedListId) + '/items';
      await mainApi(url, { method: lrEditingItemId ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      closeListItemModal();
      broadcastChatUpdate();
      await loadListRegistry(selectedListId);
      setChatUiStatus(lrEditingItemId ? 'Запись обновлена' : 'Запись добавлена в список', 'good');
    } catch (error) {
      if (errEl) {
        errEl.hidden = false;
        errEl.textContent = error.message || 'Ошибка сохранения';
        errEl.className = 'inline-toast bad';
      }
    }
  }

  document.getElementById('si-open-list-contract')?.addEventListener('click', () => {
    const id = document.getElementById('si-id')?.textContent?.trim();
    switchChatSubtab('lists');
    if (id) void loadListRegistry(id);
  });
  document.getElementById('lr-toggle-create')?.addEventListener('click', () => {
    const box = document.getElementById('lr-create-box');
    if (box) box.hidden = !box.hidden;
  });
  document.getElementById('lr-create-cancel')?.addEventListener('click', () => {
    const box = document.getElementById('lr-create-box');
    if (box) box.hidden = true;
  });
  document.getElementById('lr-create-confirm')?.addEventListener('click', async () => {
    const name = (document.getElementById('lr-new-name')?.value || '').trim();
    if (!name) return;
    try {
      const created = await mainApi('/lists', {
        method: 'POST',
        body: JSON.stringify({
          name,
          mode: document.getElementById('lr-new-mode')?.value || 'editable',
          entityId: (document.getElementById('lr-new-entity')?.value || '').trim() || undefined,
        }),
      });
      document.getElementById('lr-new-name').value = '';
      document.getElementById('lr-new-entity').value = '';
      document.getElementById('lr-create-box').hidden = true;
      selectedListId = created.config.id;
      await loadListRegistry(selectedListId);
      setChatUiStatus('Список «' + created.config.name + '» создан', 'good');
    } catch (error) {
      setChatUiStatus('Ошибка создания списка: ' + (error.message || 'ошибка'), 'bad');
    }
  });
  document.getElementById('ccr-toggle-add')?.addEventListener('click', () => {
    const box = document.getElementById('ccr-add-box');
    if (box) box.hidden = !box.hidden;
  });
  document.getElementById('ccr-add-cancel')?.addEventListener('click', () => {
    const box = document.getElementById('ccr-add-box');
    if (box) box.hidden = true;
  });
  document.getElementById('ccr-add-confirm')?.addEventListener('click', async () => {
    const id = (document.getElementById('ccr-new-id')?.value || '').trim();
    const label = (document.getElementById('ccr-new-label')?.value || '').trim();
    if (!id || !label) return;
    try {
      await mainApi('/card-components', {
        method: 'POST',
        body: JSON.stringify({
          id,
          label,
          category: document.getElementById('ccr-new-cat')?.value || 'info',
        }),
      });
      document.getElementById('ccr-new-id').value = '';
      document.getElementById('ccr-new-label').value = '';
      document.getElementById('ccr-add-box').hidden = true;
      await loadListRegistry(selectedListId);
      setChatUiStatus('Компонент «' + label + '» добавлен в реестр карточек', 'good');
    } catch (error) {
      setChatUiStatus('Ошибка регистрации компонента: ' + (error.message || 'ошибка'), 'bad');
    }
  });
  document.getElementById('lr-cfg-save')?.addEventListener('click', () => void saveListConfig());
  document.getElementById('lr-cfg-mode')?.addEventListener('change', (ev) => {
    const addChk = document.getElementById('lr-hdr-add');
    if (addChk) {
      if (ev.target.value === 'editable') { addChk.checked = true; addChk.disabled = true; }
      else { addChk.disabled = false; }
    }
  });
  document.getElementById('lr-refresh-preview')?.addEventListener('click', () => {
    if (selectedListId) void loadListBundle(selectedListId);
  });
  document.getElementById('lr-modal-close')?.addEventListener('click', closeListItemModal);
  document.getElementById('lr-modal-cancel')?.addEventListener('click', closeListItemModal);
  document.getElementById('lr-item-form')?.addEventListener('submit', (ev) => void submitListItemModal(ev));

  const urlParams = new URLSearchParams(location.search);
  const startInProjects = Boolean(urlParams.get('projectId')) || urlParams.get('mode') === 'projects';
  switchStudioTab(startInProjects ? 'builder' : 'chat-ui');
  if (!startInProjects && urlParams.get('subtab') === 'lists') {
    switchChatSubtab('lists');
  }

  applyLayout();
  loadAuth();
})();