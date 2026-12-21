import { useMemo, useState, type ReactNode } from 'react';
import { Plus, Search } from 'lucide-react';
import type { CapabilityEntry } from '../api/capabilities';
import type { RegisteredModule } from '../api/diagnostics';
import { deleteModule, reloadModule, startModule, stopModule } from '../api/modules';
import { ModuleCard } from '../components/ModuleCard';
import { ModuleUpload } from '../components/ModuleUpload';

interface ModulesProps {
  modules: RegisteredModule[];
  capabilities: CapabilityEntry[];
  onOpenModule: (moduleId: string) => void;
  onRefresh: () => void;
}

export function Modules({
  modules,
  capabilities,
  onOpenModule,
  onRefresh,
}: ModulesProps): ReactNode {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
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
      const matchesQuery =
        !q ||
        mod.manifest.id.toLowerCase().includes(q) ||
        mod.manifest.name.toLowerCase().includes(q);
      const matchesStatus = !statusFilter || mod.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [modules, search, statusFilter]);

  const runAction = async (moduleId: string, action: () => Promise<unknown>) => {
    setBusyId(moduleId);
    setActionError(null);
    try {
      await action();
      onRefresh();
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
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">Модули</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Реестр модулей платформы, управление жизненным циклом и подключение плагинов
          </p>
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

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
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
          className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
        >
          <option value="">Все статусы</option>
          <option value="running">running</option>
          <option value="degraded">degraded</option>
          <option value="stopped">stopped</option>
          <option value="failed">failed</option>
          <option value="registered">registered</option>
        </select>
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
              onOpen={() => onOpenModule(mod.manifest.id)}
              onStart={() => void runAction(mod.manifest.id, () => startModule(mod.manifest.id))}
              onStop={() => void runAction(mod.manifest.id, () => stopModule(mod.manifest.id))}
              onReload={() => void runAction(mod.manifest.id, () => reloadModule(mod.manifest.id))}
              onDelete={() => void runAction(mod.manifest.id, () => deleteModule(mod.manifest.id))}
            />
          ))}
        </div>
      )}

      {showUpload && (
        <ModuleUpload
          onClose={() => setShowUpload(false)}
          onInstalled={(moduleId) => {
            onRefresh();
            onOpenModule(moduleId);
          }}
        />
      )}
    </div>
  );
}
