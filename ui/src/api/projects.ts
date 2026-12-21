export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}
export interface EntityRecord {
  id: string;
  type: string;
  data: unknown;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
export interface PlacementRecord {
  id: string;
  entityId: string;
  parentId: string | null;
  region: string;
  position: number;
  overrides: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
async function projectRequest<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: options.body === undefined ? {} : { 'content-type': 'application/json' },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const payload = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload as T;
}
export const fetchProjects = () => projectRequest<{ projects: ProjectRecord[] }>('/api/projects');
export const createProject = (name: string) => projectRequest<{ project: ProjectRecord }>('/api/projects', { method: 'POST', body: { name, scaffoldHome: true } });
export const scaffoldProjectHome = (projectId: string, force = false) =>
  projectRequest<{ created: boolean; entitiesCount: number; placementsCount: number }>(
    `/api/projects/${encodeURIComponent(projectId)}/scaffold-home`,
    { method: 'POST', body: { force } },
  );
export const fetchProjectStructure = async (projectId: string) => {
  const root = `/api/projects/${encodeURIComponent(projectId)}`;
  const [project, entities, placements] = await Promise.all([
    projectRequest<{ project: ProjectRecord }>(root),
    projectRequest<{ entities: EntityRecord[] }>(root + '/entities'),
    projectRequest<{ placements: PlacementRecord[] }>(root + '/placements'),
  ]);
  return { project: project.project, entities: entities.entities, placements: placements.placements };
};
export const loginProjectSession = (username: string, password: string) =>
  projectRequest<{ user: { id: string; username: string } }>('/api/auth/login', {
    method: 'POST', body: { username, password },
  });
