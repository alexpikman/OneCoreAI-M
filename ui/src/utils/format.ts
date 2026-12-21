import type { DotTone } from '../components/StatusDot';

export type CanonicalState =
  | 'Implemented'
  | 'Registered'
  | 'Loaded'
  | 'Running'
  | 'Healthy'
  | 'Degraded'
  | 'Failed'
  | 'Unavailable'
  | 'Planned'
  | 'Unknown';

export function stateTone(state: CanonicalState): DotTone {
  switch (state) {
    case 'Running':
    case 'Healthy':
    case 'Implemented':
      return 'ok';
    case 'Degraded':
    case 'Loaded':
    case 'Registered':
      return 'warn';
    case 'Failed':
    case 'Unavailable':
      return 'err';
    case 'Planned':
    case 'Unknown':
    default:
      return 'muted';
  }
}

export function mapModuleStatusToCanonical(
  status: 'registered' | 'starting' | 'running' | 'degraded' | 'stopped' | 'failed',
): CanonicalState {
  switch (status) {
    case 'running':
      return 'Running';
    case 'degraded':
      return 'Degraded';
    case 'failed':
      return 'Failed';
    case 'stopped':
      return 'Unavailable';
    case 'starting':
      return 'Loaded';
    case 'registered':
    default:
      return 'Registered';
  }
}

export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not Available';
  if (value < 1) return '<1 мс';
  return `${Math.round(value)} мс`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Not Available';
  if (bytes < 1024) return `${bytes} Б`;
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.round(bytes / 1024)} КБ`;
  return `${mb.toFixed(1)} МБ`;
}

export function formatUptime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'Not Available';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}ч ${m}м ${s}с`;
  if (m > 0) return `${m}м ${s}с`;
  return `${s}с`;
}

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not Available';
  return String(value);
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return 'Not Available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not Available';
  return d.toLocaleTimeString('ru-RU', { hour12: false });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not Available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not Available';
  return `${d.toLocaleDateString('ru-RU')} ${d.toLocaleTimeString('ru-RU', { hour12: false })}`;
}
