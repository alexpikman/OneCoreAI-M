import type { ReactNode } from 'react';
import { StatusDot } from './StatusDot';

export interface ServerCardData {
  service: 'main' | 'hub' | 'builder' | 'runtime';
  title: string;
  port: number;
  status: 'online' | 'offline';
  latencyMs?: number;
  errorCode?: string;
  errorMessage?: string;
}

interface StatusCardProps {
  server: ServerCardData;
}

export function StatusCard({ server }: StatusCardProps): ReactNode {
  const isOnline = server.status === 'online';
  const latencyText =
    typeof server.latencyMs === 'number' && Number.isFinite(server.latencyMs)
      ? `${Math.round(server.latencyMs)} мс`
      : '—';

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-3.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[var(--text)] truncate">{server.title}</span>
        <StatusDot tone={isOnline ? 'ok' : 'err'} label={isOnline ? 'online' : 'offline'} mono />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 text-xs text-[var(--text-muted)] font-mono-tabular">
        <span>:{server.port}</span>
        <span>{latencyText}</span>
      </div>
      {!isOnline && (server.errorCode || server.errorMessage) && (
        <div
          className="mt-2 text-xs text-[var(--err)] truncate"
          title={[server.errorCode, server.errorMessage].filter(Boolean).join(': ')}
        >
          {server.errorCode ? `${server.errorCode}` : server.errorMessage}
        </div>
      )}
    </div>
  );
}
