import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createProject, fetchProjects, fetchProjectStructure, loginProjectSession, scaffoldProjectHome, type EntityRecord, type PlacementRecord, type ProjectRecord } from '../api/projects';

export function Projects(): ReactNode {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedProject, setSelectedProject] = useState<ProjectRecord | null>(null);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [placements, setPlacements] = useState<PlacementRecord[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadProjects = useCallback(async () => {
    const result = await fetchProjects();
    setProjects(result.projects);
    if (selectedId && !result.projects.some((project) => project.id === selectedId)) setSelectedId('');
  }, [selectedId]);

  const loadStructure = useCallback(async (projectId: string) => {
    if (!projectId) {
      setSelectedProject(null); setEntities([]); setPlacements([]);
      return;
    }
    const result = await fetchProjectStructure(projectId);
    setSelectedProject(result.project);
    setEntities(result.entities);
    setPlacements(result.placements);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchProjects().then((result) => {
      if (!active) return;
      setProjects(result.projects);
      setAuthenticated(true);
    }).catch((reason: unknown) => {
      if (!active) return;
      setAuthenticated(false);
      setError(reason instanceof Error ? reason.message : 'Не удалось загрузить проекты');
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (authenticated !== true || !selectedId) return;
    void loadStructure(selectedId).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Не удалось загрузить структуру'));
  }, [authenticated, selectedId, loadStructure]);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await loginProjectSession(username, password);
      setPassword(''); setAuthenticated(true); await loadProjects();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Ошибка входа'); }
    finally { setBusy(false); }
  };
  const handleCreate = async (event: FormEvent) => {
    event.preventDefault(); if (!newName.trim()) return;
    setBusy(true); setError('');
    try {
      const result = await createProject(newName.trim());
      setNewName(''); await loadProjects(); setSelectedId(result.project.id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось создать проект'); }
    finally { setBusy(false); }
  };

  if (authenticated === false) {
    return <section className="max-w-lg bg-[var(--surface)] border border-[var(--border)] rounded-lg p-5 space-y-4">
      <div><h1 className="text-lg font-semibold">Проекты и структура</h1><p className="text-xs text-[var(--text-muted)] mt-1">Войдите через Main. Сессия общая с OneCore Studio.</p></div>
      <form onSubmit={handleLogin} className="space-y-3">
        <label className="block text-xs text-[var(--text-secondary)]">Пользователь<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm" /></label>
        <label className="block text-xs text-[var(--text-secondary)]">Пароль<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm" /></label>
        <button disabled={busy} className="rounded-md bg-[var(--accent)] text-white px-4 py-2 text-xs font-semibold disabled:opacity-50">{busy ? 'Вход…' : 'Войти'}</button>
      </form>
      {error && <p role="alert" className="text-xs text-[var(--err)]">{error}</p>}
    </section>;
  }

  return <div className="space-y-5">
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-lg font-semibold">Проекты и структура</h1><p className="text-xs text-[var(--text-muted)] mt-1">Данные читаются из единого хранилища Main, которое использует OneCore Studio.</p></div>
        <div className="flex items-center gap-2">
          <a href="/studio/" className="border border-[var(--border)] rounded-md px-3 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--accent)] whitespace-nowrap">Открыть OneCore Studio</a>
          <button type="button" onClick={() => { void loadProjects().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Ошибка загрузки')); }} className="border border-[var(--border)] rounded-md px-3 py-2 text-xs whitespace-nowrap">Обновить</button>
        </div>
      </div>
      <form onSubmit={handleCreate} className="flex flex-wrap gap-2">
        <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Название нового проекта" className="min-w-[220px] flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm" />
        <button disabled={busy || !newName.trim()} className="rounded-md bg-[var(--accent)] text-white px-4 py-2 text-xs font-semibold disabled:opacity-50">Создать проект</button>
      </form>
      <label className="block text-xs text-[var(--text-muted)]">Выбранный проект
        <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)]">
          <option value="">Выберите проект</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-xs text-[var(--err)]">{error}</p>}
    </section>
    {selectedProject && <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{selectedProject.name}</h2>
          <p className="text-[11px] text-[var(--text-muted)] font-mono-tabular">{selectedProject.id} · {entities.length} сущностей · {placements.length} размещений</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/project/${encodeURIComponent(selectedProject.id)}`} className="rounded-md bg-[var(--accent)] text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap">Открыть главную проекта</a>
          <a href={`/studio/?projectId=${encodeURIComponent(selectedProject.id)}`} className="border border-[var(--border)] rounded-md px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--accent)] whitespace-nowrap">Редактировать в Studio</a>
          <button type="button" disabled={busy} onClick={() => { void scaffoldProjectHome(selectedProject.id, placements.length > 0).then(() => loadStructure(selectedProject.id)).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Не удалось сформировать главную')); }} className="border border-[var(--border)] rounded-md px-3 py-1.5 text-xs whitespace-nowrap">
            {placements.length === 0 ? 'Сформировать главную' : 'Добавить блоки главной'}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-left text-xs">
        <thead className="text-[var(--text-muted)] border-b border-[var(--border)]"><tr><th className="py-2 pr-3">Элемент</th><th className="py-2 pr-3">Тип</th><th className="py-2 pr-3">Родитель</th><th className="py-2 pr-3">Область</th><th className="py-2 pr-3">Entity ID</th></tr></thead>
        <tbody>{placements.slice().sort((a,b) => a.region.localeCompare(b.region) || a.position-b.position).map((placement) => {
          const entity = entities.find((item) => item.id === placement.entityId);
          const parent = placements.find((item) => item.id === placement.parentId);
          const parentEntity = parent ? entities.find((item) => item.id === parent.entityId) : undefined;
          let depth = 0;
          let cursor = parent;
          const visited = new Set<string>();
          while (cursor && !visited.has(cursor.id)) {
            visited.add(cursor.id);
            depth += 1;
            cursor = placements.find((item) => item.id === cursor?.parentId);
          }
          const data = entity?.data && typeof entity.data === 'object' ? entity.data as Record<string, unknown> : {};
          const parentData = parentEntity?.data && typeof parentEntity.data === 'object' ? parentEntity.data as Record<string, unknown> : {};
          const parentTitle = typeof parentData.title === 'string' ? parentData.title : parentEntity?.type ?? '—';
          return <tr key={placement.id} className="border-b border-[var(--border)] last:border-0"><td className="py-2 pr-3 font-medium"><span style={{ paddingLeft: depth * 16 }}>{depth > 0 ? '↳ ' : ''}{typeof data.title === 'string' ? data.title : entity?.type ?? 'Неизвестный элемент'}</span></td><td className="py-2 pr-3 text-[var(--text-secondary)]">{entity?.type ?? '—'}</td><td className="py-2 pr-3 text-[var(--text-secondary)]">{parentTitle}</td><td className="py-2 pr-3">{placement.region}</td><td className="py-2 pr-3 font-mono-tabular text-[10px] text-[var(--text-muted)]">{placement.entityId}</td></tr>;
        })}</tbody>
      </table></div>
      {placements.length === 0 && <p className="text-xs text-[var(--text-muted)]">В проекте пока нет размещённых элементов. Нажмите «Сформировать главную» или откройте OneCore Studio.</p>}
    </section>}
    {!selectedProject && <p className="text-xs text-[var(--text-muted)]">Выберите проект, чтобы увидеть его структуру.</p>}
  </div>;
}
