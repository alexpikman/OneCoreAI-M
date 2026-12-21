import { apiRequest } from './client';
import type { DirectionId, ModuleHealthEntry, RegisteredModule } from './diagnostics';

export interface DirectionSummary {
  direction: DirectionId;
  label: string;
  targetService: 'main' | 'hub' | 'builder' | 'runtime';
  moduleCount: number;
  runningCount: number;
  degradedCount: number;
  failedCount: number;
  capabilities: string[];
  modules: RegisteredModule[];
}

export interface ModuleDetailRecord extends RegisteredModule {
  health?: ModuleHealthEntry;
  config?: Record<string, unknown>;
  stateSnapshot?: Record<string, unknown>;
  capabilities?: Array<{
    address: string;
    contract: string;
    status: 'active' | 'degraded' | 'unavailable';
    reason?: string;
  }>;
}

export interface UploadModuleFile {
  path: string;
  content: string;
}

export interface UploadModulePreview {
  moduleId: string;
  valid: boolean;
  direction?: string;
  targetService?: string;
  provides: string[];
  requires: string[];
  permissions: string[];
  errors: string[];
}

export const DIRECTION_CATALOG: ReadonlyArray<{
  id: DirectionId;
  label: string;
  targetService: 'main' | 'hub' | 'builder' | 'runtime';
  description: string;
}> = [
  { id: 'agents', label: 'Агенты', targetService: 'runtime', description: 'Исполнители сценариев и ролевые агенты' },
  { id: 'models', label: 'Модели', targetService: 'runtime', description: 'Провайдеры LLM и маршрутизация запросов' },
  { id: 'tools', label: 'Инструменты', targetService: 'runtime', description: 'Внешние адаптеры и прикладные действия' },
  { id: 'orchestration', label: 'Оркестрация', targetService: 'runtime', description: 'Планирование, диагностика и координация' },
  { id: 'knowledge', label: 'Знания', targetService: 'main', description: 'Справочники, базы знаний и индексация' },
  { id: 'memory', label: 'Память', targetService: 'hub', description: 'Долговременный и сессионный контекст' },
  { id: 'journal', label: 'Журнал', targetService: 'main', description: 'Фиксация действий, событий и аудита' },
];

export function inferModuleDirection(mod: RegisteredModule): DirectionId | undefined {
  if (mod.direction) return mod.direction;
  if (mod.manifest.direction) return mod.manifest.direction;
  const id = mod.manifest.id.toLowerCase();
  if (id === 'journal' || id.startsWith('journal.')) return 'journal';
  if (id.includes('knowledge')) return 'knowledge';
  if (id.includes('memory')) return 'memory';
  if (id.includes('agent')) return 'agents';
  if (id.includes('model')) return 'models';
  if (id.includes('tool')) return 'tools';
  if (id.startsWith('system.')) return 'orchestration';
  return undefined;
}

export async function fetchDirections(): Promise<{ directions: DirectionSummary[] } | null> {
  try {
    return await apiRequest<{ directions: DirectionSummary[] }>('/api/directions');
  } catch {
    return null;
  }
}

export async function fetchModules(): Promise<{ modules: RegisteredModule[] } | null> {
  try {
    return await apiRequest<{ modules: RegisteredModule[] }>('/api/modules');
  } catch {
    return null;
  }
}

export async function fetchModuleDetail(id: string): Promise<ModuleDetailRecord | null> {
  try {
    return await apiRequest<ModuleDetailRecord>(`/api/modules/${encodeURIComponent(id)}`);
  } catch {
    return null;
  }
}

export function startModule(id: string): Promise<{ ok: boolean; status: string }> {
  return apiRequest<{ ok: boolean; status: string }>(`/api/modules/${encodeURIComponent(id)}/start`, {
    method: 'POST',
    body: {},
  });
}

export function stopModule(id: string): Promise<{ ok: boolean; status: string }> {
  return apiRequest<{ ok: boolean; status: string }>(`/api/modules/${encodeURIComponent(id)}/stop`, {
    method: 'POST',
    body: {},
  });
}

export function reloadModule(id: string): Promise<{ ok: boolean; status: string }> {
  return apiRequest<{ ok: boolean; status: string }>(`/api/modules/${encodeURIComponent(id)}/reload`, {
    method: 'POST',
    body: {},
  });
}

export function deleteModule(id: string): Promise<{ ok: boolean; deleted: boolean }> {
  return apiRequest<{ ok: boolean; deleted: boolean }>(`/api/modules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function previewOrInstallModule(params: {
  files: UploadModuleFile[];
  confirm: boolean;
}): Promise<{ preview: UploadModulePreview; installed?: boolean; module?: RegisteredModule }> {
  return apiRequest<{ preview: UploadModulePreview; installed?: boolean; module?: RegisteredModule }>(
    '/api/modules/upload',
    {
      method: 'POST',
      body: params,
    },
  );
}
