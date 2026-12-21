import type { ReactNode } from 'react';
import type { RegisteredModule } from '../api/diagnostics';

interface ModuleSettingsProps {
  module: RegisteredModule;
  config?: Record<string, unknown>;
}

export function ModuleSettings({ module, config }: ModuleSettingsProps): ReactNode {
  const m = module.manifest;

  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)]">
        <h2 className="text-sm font-semibold text-[var(--text)]">Настройки и требования</h2>
      </div>
      <div className="p-4 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="border border-[var(--border)] rounded-md p-3 space-y-1">
            <div className="text-[11px] text-[var(--text-muted)]">Изоляция и ресурсы</div>
            <div className="font-mono-tabular text-[var(--text)]">
              {m.resources ? `${m.resources.isolation} · ${m.resources.memoryMb} MB` : 'shared'}
            </div>
          </div>
          <div className="border border-[var(--border)] rounded-md p-3 space-y-1">
            <div className="text-[11px] text-[var(--text-muted)]">API и хранение</div>
            <div className="font-mono-tabular text-[var(--text)]">
              apiVersion {m.apiVersion} · {m.requiresPersistence ? 'persistent' : 'in-memory'}
            </div>
          </div>
        </div>

        <div>
          <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1.5">Зависимости (требует)</div>
          {(m.requires ?? []).length === 0 && (m.dependencies ?? []).length === 0 && (m.consumes ?? []).length === 0 ? (
            <div className="text-[var(--text-muted)]">Зависимостей нет.</div>
          ) : (
            <div className="flex flex-wrap gap-2 font-mono-tabular text-[var(--text-secondary)]">
              {(m.requires ?? []).map((req) => (
                <span key={req.address} className="px-2 py-1 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                  {req.address}{req.optional ? ' (optional)' : ''}
                </span>
              ))}
              {(m.dependencies ?? []).map((dep) => (
                <span key={dep.id} className="px-2 py-1 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                  {dep.id}@{dep.version}{dep.optional ? ' (optional)' : ''}
                </span>
              ))}
              {(m.consumes ?? []).map((con) => (
                <span key={`${con.name}@${con.version}`} className="px-2 py-1 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                  {con.name}@{con.version}
                </span>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1.5">Разрешения (permissions)</div>
          {(m.permissions ?? []).length === 0 ? (
            <div className="text-[var(--text-muted)]">Не запрошены.</div>
          ) : (
            <div className="flex flex-wrap gap-2 font-mono-tabular text-[var(--text-secondary)]">
              {(m.permissions ?? []).map((perm) => (
                <span key={perm} className="px-2 py-1 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                  {perm}
                </span>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1.5">Конфигурация (ConfigProvider)</div>
          <pre className="m-0 p-3 rounded-md bg-[var(--bg)] border border-[var(--border)] font-mono-tabular text-[var(--text-secondary)] overflow-x-auto">
            {config && Object.keys(config).length > 0 ? JSON.stringify(config, null, 2) : '{}'}
          </pre>
        </div>
      </div>
    </section>
  );
}
