import { useMemo, type ReactNode } from 'react';
import type { CapabilityEntry, JournalEntryRecord } from '../api/capabilities';
import type { HealthSnapshot, ModuleHealthEntry, PlatformStatus } from '../api/diagnostics';
import { CapabilityList } from '../components/CapabilityList';
import { JournalView } from '../components/JournalView';
import { ModuleList } from '../components/ModuleList';
import { StatusCard, type ServerCardData } from '../components/StatusCard';

interface OverviewProps {
  status: PlatformStatus | null;
  mainLatencyMs: number | null;
  health: HealthSnapshot | null;
  capabilities: CapabilityEntry[];
  journalEntries: JournalEntryRecord[];
  journalTotal: number;
  journalError: string | null;
  loading: boolean;
  onOpenJournal: () => void;
  onSelectCapability: (address: string) => void;
}

export function Overview({
  status,
  mainLatencyMs,
  health,
  capabilities,
  journalEntries,
  journalTotal,
  journalError,
  loading,
  onOpenJournal,
  onSelectCapability,
}: OverviewProps): ReactNode {
  const servers: ServerCardData[] = useMemo(() => {
    const list: ServerCardData[] = [
      {
        service: 'main',
        title: 'Main',
        port: status?.main.port ?? 3101,
        status: status ? 'online' : 'offline',
        ...(mainLatencyMs !== null ? { latencyMs: mainLatencyMs } : {}),
      },
    ];
    if (status?.contours.hub) {
      list.push({
        service: 'hub',
        title: 'HUB',
        port: status.contours.hub.port,
        status: status.contours.hub.status,
        latencyMs: status.contours.hub.latencyMs,
        ...(status.contours.hub.error ? { errorCode: status.contours.hub.error.code, errorMessage: status.contours.hub.error.message } : {}),
      });
    }
    if (status?.contours.builder) {
      list.push({
        service: 'builder',
        title: 'Builder',
        port: status.contours.builder.port,
        status: status.contours.builder.status,
        latencyMs: status.contours.builder.latencyMs,
        ...(status.contours.builder.error ? { errorCode: status.contours.builder.error.code, errorMessage: status.contours.builder.error.message } : {}),
      });
    }
    if (status?.contours.runtime) {
      list.push({
        service: 'runtime',
        title: 'Runtime',
        port: status.contours.runtime.port,
        status: status.contours.runtime.status,
        latencyMs: status.contours.runtime.latencyMs,
        ...(status.contours.runtime.error ? { errorCode: status.contours.runtime.error.code, errorMessage: status.contours.runtime.error.message } : {}),
      });
    }
    return list;
  }, [status, mainLatencyMs]);

  const healthByModule = useMemo(() => {
    const map = new Map<string, ModuleHealthEntry>();
    for (const entry of health?.modules ?? []) {
      map.set(entry.moduleId, entry);
    }
    return map;
  }, [health]);

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">Обзор платформы</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Состояние серверных контуров, модулей, возможностей и последних записей журнала
          </p>
        </div>
        {health?.generatedAt && (
          <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
            Обновлено {new Date(health.generatedAt).toLocaleTimeString('ru-RU', { hour12: false })}
          </span>
        )}
      </div>

      <section aria-label="Статус серверов" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {servers.map((server) => (
          <StatusCard key={server.service} server={server} />
        ))}
      </section>

      <ModuleList
        modules={status?.modules ?? []}
        healthByModule={healthByModule}
        loading={loading}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 min-w-0">
          <CapabilityList
            capabilities={capabilities}
            loading={loading}
            onSelectAddress={onSelectCapability}
          />
        </div>
        <div className="xl:col-span-7 min-w-0">
          <JournalView
            entries={journalEntries}
            total={journalTotal}
            loading={loading}
            error={journalError}
            onOpenFullJournal={onOpenJournal}
          />
        </div>
      </div>
    </div>
  );
}
