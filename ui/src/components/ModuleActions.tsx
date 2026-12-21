import type { ReactNode } from 'react';
import { Power, PowerOff, RotateCw, Trash2 } from 'lucide-react';
import type { RegisteredModule } from '../api/diagnostics';

interface ModuleActionsProps {
  module: RegisteredModule;
  busy?: boolean;
  compact?: boolean;
  onStart: () => void;
  onStop: () => void;
  onReload: () => void;
  onDelete: () => void;
}

export function ModuleActions({
  module,
  busy = false,
  compact = false,
  onStart,
  onStop,
  onReload,
  onDelete,
}: ModuleActionsProps): ReactNode {
  const isActive = module.status === 'running' || module.status === 'degraded' || module.status === 'starting';
  const btnCls =
    'inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!isActive ? (
        <button type="button" disabled={busy} onClick={onStart} className={btnCls} title="Включить модуль">
          <Power className="h-3.5 w-3.5 text-[var(--ok)]" />
          {!compact && 'Включить'}
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={onStop} className={btnCls} title="Выключить модуль">
          <PowerOff className="h-3.5 w-3.5 text-[var(--warn)]" />
          {!compact && 'Выключить'}
        </button>
      )}
      <button type="button" disabled={busy} onClick={onReload} className={btnCls} title="Перезагрузить модуль">
        <RotateCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        {!compact && 'Перезагрузить'}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onDelete}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--err)] hover:border-[var(--err)]/60 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
        title="Удалить модуль"
      >
        <Trash2 className="h-3.5 w-3.5" />
        {!compact && 'Удалить'}
      </button>
    </div>
  );
}
