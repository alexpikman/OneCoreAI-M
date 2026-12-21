import { useMemo, useState, type ReactNode } from 'react';
import { Plus, Search } from 'lucide-react';
import type { CapabilityEntry } from '../api/capabilities';
import type { RegisteredModule } from '../api/diagnostics';
import {
  DIRECTION_CATALOG,
  deleteModule,
  inferModuleDirection,
  reloadModule,
  startModule,
  stopModule,
} from '../api/modules';
import { ModuleCard } from '../components/ModuleCard';
import { ModuleUpload } from '../components/ModuleUpload';
import { usePlatform } from '../context/PlatformContext';
import { Directions } from './Directions';
import { ModuleDetail } from './ModuleDetail';

function resolveModuleAvailability(
  mod: RegisteredModule,
  caps: CapabilityEntry[],
): 'active' | 'degraded' | 'unavailable' {
  if (mod.status === 'failed' || mod.status === 'stopped') return 'unavailable';
  if (mod.status === 'degraded') return 'degraded';
  if (caps.some((c) => c.status === 'unavailable')) return 'unavailable';
  if (caps.some((c) => c.status === 'degraded')) return 'degraded';
  return mod.status === 'running' ? 'active' : 'degraded';
}

export function Modules(): ReactNode {
  const {
    status,
    health,
    capabilities,
    directions,
    diagnosticEntries,
    liveEvents,
    focus,
    setFocus,
    navigateTo,
    refresh,
  } = usePlatform();

  const modules = status?.modules ?? [];
  const viewMode = focus.moduleViewMode ?? 'list';
  const selectedModuleId = focus.moduleId ?? null;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [isolationFilter, setIsolationFilter] = useState('');
  const [processFilter, setProcessFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState<string>(focus.directionFilter ?? '');
  const [availabilityFilter, setAvailabilityFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  const capabilitiesByModule = useMemo(() => {
    const map = new Map<string, CapabilityEntry[]>();
    for (const cap of capabilities) {
      const list = map.get(cap.providerModule) ?? [];
      list.push(cap);
      map.set(cap.providerModule, list);
    }
    return map;
  }, [capabilities]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return modules.filter((mod) => {
      const modCaps = capabilitiesByModule.get(mod.manifest.id) ?? [];
      const dir = inferModuleDirection(mod) ?? '';
      const iso = mod.manifest.resources?.isolation ?? 'shared';
      const proc = mod.targetService ?? 'main';
      const avail = resolveModuleAvailability(mod, modCaps);

      const matchesQuery =
        !q ||
        mod.manifest.id.toLowerCase().includes(q) ||
        mod.manifest.name.toLowerCase().includes(q);
      const matchesStatus = !statusFilter || mod.status === statusFilter;
      const matchesIsolation = !isolationFilter || iso === isolationFilter;
      const matchesProcess = !processFilter || proc === processFilter;
      const matchesDirection = !directionFilter || dir === directionFilter;
      const matchesAvailability = !availabilityFilter || avail === availabilityFilter;
      return (
        matchesQuery &&
        matchesStatus &&
        matchesIsolation &&
        matchesProcess &&
        matchesDirection &&
        matchesAvailability
      );
    });
  }, [
    modules,
    capabilitiesByModule,
    search,
    statusFilter,
    isolationFilter,
    processFilter,
    directionFilter,
    availabilityFilter,
  ]);

  if (selectedModuleId) {
    const activeModule = modules.find((m) => m.manifest.id === selectedModuleId);
    const activeModuleHealth = health?.modules.find((m) => m.moduleId === selectedModuleId);
    return (
      <ModuleDetail
        moduleId={selectedModuleId}
        fallbackModule={activeModule}
        capabilities={capabilities}
        healthEntry={activeModuleHealth}
        diagnosticEntries={diagnosticEntries}
        liveEvents={liveEvents}
        onBack={() => setFocus({ moduleId: null })}
        onInvokeCapability={(address) => navigateTo('capabilities', { capabilityAddress: address })}
        onRefresh={refresh}
      />
    );
  }

  const runAction = async (moduleId: string, action: () => Promise<unknown>) => {
    setBusyId(moduleId);
    setActionError(null);
    try {
      await action();
      refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Операция не выполнена');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Модули и Направления
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Реестр модулей, распределение по 7 направлениям, управление жизненным циклом и подключение плагинов
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5">
            <button
              type="button"
              onClick={() => setFocus({ moduleViewMode: 'list' })}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                viewMode === 'list'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              Список ({modules.length})
            </button>
            <button
              type="button"
              onClick={() => setFocus({ moduleViewMode: 'directions' })}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                viewMode === 'directions'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              По направлениям (7)
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowUpload(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Добавить модуль
          </button>
        </div>
      </div>

      {viewMode === 'directions' ? (
        <Directions
          modules={modules}
          capabilities={capabilities}
          serverDirections={directions}
          onOpenModule={(moduleId) => setFocus({ moduleId })}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по ID или названию…"
                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Фильтр по состоянию"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="">Все состояния</option>
              <option value="running">running</option>
              <option value="degraded">degraded</option>
              <option value="stopped">stopped</option>
              <option value="failed">failed</option>
              <option value="registered">registered</option>
            </select>

            <select
              value={isolationFilter}
              onChange={(e) => setIsolationFilter(e.target.value)}
              aria-label="Фильтр по изоляции"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="">Вся изоляция</option>
              <option value="shared">shared</option>
              <option value="worker">worker</option>
              <option value="process">process</option>
            </select>

            <select
              value={processFilter}
              onChange={(e) => setProcessFilter(e.target.value)}
              aria-label="Фильтр по процессу"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="">Все контуры</option>
              <option value="main">main</option>
              <option value="hub">hub</option>
              <option value="builder">builder</option>
              <option value="runtime">runtime</option>
            </select>

            <div className="flex gap-2">
              <select
                value={directionFilter}
                onChange={(e) => setDirectionFilter(e.target.value)}
                aria-label="Фильтр по направлению"
                className="flex-1 min-w-0 bg-[var(--surface)] border border-[var(--border)] rounded-md px-2 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="">Все напр.</option>
                {DIRECTION_CATALOG.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
              <select
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
                aria-label="Фильтр по доступности"
                className="flex-1 min-w-0 bg-[var(--surface)] border border-[var(--border)] rounded-md px-2 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="">Доступность</option>
                <option value="active">active</option>
                <option value="degraded">degraded</option>
                <option value="unavailable">unavailable</option>
              </select>
            </div>
          </div>

          {actionError && (
            <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded-lg px-4 py-2.5 text-xs text-[var(--err)]">
              {actionError}
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-10 text-center text-xs text-[var(--text-muted)]">
              Подходящих модулей не найдено.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filtered.map((mod) => (
                <ModuleCard
                  key={mod.manifest.id}
                  module={mod}
                  capabilities={capabilitiesByModule.get(mod.manifest.id) ?? []}
                  busy={busyId === mod.manifest.id}
                  onOpen={() => setFocus({ moduleId: mod.manifest.id })}
                  onStart={() => void runAction(mod.manifest.id, () => startModule(mod.manifest.id))}
                  onStop={() => void runAction(mod.manifest.id, () => stopModule(mod.manifest.id))}
                  onReload={() => void runAction(mod.manifest.id, () => reloadModule(mod.manifest.id))}
                  onDelete={() => void runAction(mod.manifest.id, () => deleteModule(mod.manifest.id))}
                />
              ))}
            </div>
          )}
        </>
      )}

      {showUpload && (
        <ModuleUpload
          onClose={() => setShowUpload(false)}
          onInstalled={(moduleId) => {
            refresh();
            setFocus({ moduleId, moduleViewMode: 'list' });
          }}
        />
      )}
    </div>
  );
}
