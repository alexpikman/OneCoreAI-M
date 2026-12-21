import { useMemo, useState, type ReactNode } from 'react';
import type { CapabilityEntry } from '../api/capabilities';
import type { DirectionId, RegisteredModule } from '../api/diagnostics';
import {
  DIRECTION_CATALOG,
  inferModuleDirection,
  type DirectionSummary,
} from '../api/modules';
import { DirectionCard } from '../components/DirectionCard';
import { StatusDot, type DotTone } from '../components/StatusDot';

interface DirectionsProps {
  modules: RegisteredModule[];
  capabilities: CapabilityEntry[];
  serverDirections?: DirectionSummary[] | null;
  onOpenModule: (moduleId: string) => void;
}

function moduleTone(status: RegisteredModule['status']): DotTone {
  if (status === 'running') return 'ok';
  if (status === 'degraded' || status === 'starting') return 'warn';
  if (status === 'failed' || status === 'stopped') return 'err';
  return 'muted';
}

export function Directions({
  modules,
  capabilities,
  serverDirections,
  onOpenModule,
}: DirectionsProps): ReactNode {
  const [selectedDirection, setSelectedDirection] = useState<DirectionId | null>(null);

  const summaries: DirectionSummary[] = useMemo(() => {
    if (serverDirections && serverDirections.length > 0) {
      return serverDirections;
    }

    const capByModule = new Map<string, string[]>();
    for (const cap of capabilities) {
      const list = capByModule.get(cap.providerModule) ?? [];
      list.push(cap.address);
      capByModule.set(cap.providerModule, list);
    }

    return DIRECTION_CATALOG.map((meta) => {
      const matched = modules.filter((mod) => inferModuleDirection(mod) === meta.id);
      const capSet = new Set<string>();
      for (const mod of matched) {
        for (const addr of capByModule.get(mod.manifest.id) ?? []) capSet.add(addr);
        for (const prov of mod.manifest.provides ?? []) {
          capSet.add(prov.address ?? `${prov.name ?? ''}@${(prov.version ?? '1').split('.')[0]}`);
        }
      }

      return {
        direction: meta.id,
        label: meta.label,
        targetService: meta.targetService,
        moduleCount: matched.length,
        runningCount: matched.filter((m) => m.status === 'running').length,
        degradedCount: matched.filter((m) => m.status === 'degraded').length,
        failedCount: matched.filter((m) => m.status === 'failed').length,
        capabilities: [...capSet],
        modules: matched,
      };
    });
  }, [serverDirections, modules, capabilities]);

  const activeSummary = useMemo(() => {
    if (!selectedDirection) return null;
    return summaries.find((s) => s.direction === selectedDirection) ?? null;
  }, [summaries, selectedDirection]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">Направления</h1>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">
          Распределение модулей по семи направлениям платформы и целевым серверным контурам
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {summaries.map((summary) => {
          const meta = DIRECTION_CATALOG.find((d) => d.id === summary.direction);
          return (
            <DirectionCard
              key={summary.direction}
              summary={summary}
              description={meta?.description ?? ''}
              selected={selectedDirection === summary.direction}
              onSelect={() =>
                setSelectedDirection((prev) =>
                  prev === summary.direction ? null : summary.direction,
                )
              }
            />
          );
        })}
      </div>

      {activeSummary && (
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">
                Модули направления «{activeSummary.label}»
              </h2>
              <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {activeSummary.direction} → {activeSummary.targetService}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDirection(null)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Скрыть
            </button>
          </div>

          {activeSummary.modules.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              В этом направлении пока нет подключённых модулей.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {activeSummary.modules.map((mod) => (
                <button
                  key={mod.manifest.id}
                  type="button"
                  onClick={() => onOpenModule(mod.manifest.id)}
                  className="w-full text-left px-4 py-3 flex items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/70 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text)]">{mod.manifest.name}</div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {mod.manifest.id} · v{mod.manifest.version}
                    </div>
                  </div>
                  <StatusDot tone={moduleTone(mod.status)} label={mod.status} mono />
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
