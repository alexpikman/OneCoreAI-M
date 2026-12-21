import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  queryJournal,
  recordJournalEntry,
  type JournalEntryRecord,
  type JournalSeverity,
} from '../api/capabilities';
import { ApiError } from '../api/client';
import { JournalEntry } from '../components/JournalEntry';
import { JournalFilter, type JournalFilterDraft } from '../components/JournalFilter';

const EMPTY_FILTER: JournalFilterDraft = {
  moduleId: '',
  action: '',
  severity: '',
  correlationId: '',
  from: '',
  to: '',
};

interface JournalProps {
  refreshSignal: number;
  onAuthRequired: () => void;
}

export function Journal({ refreshSignal, onAuthRequired }: JournalProps): ReactNode {
  const [draft, setDraft] = useState<JournalFilterDraft>(EMPTY_FILTER);
  const [applied, setApplied] = useState<JournalFilterDraft>(EMPTY_FILTER);
  const [limit, setLimit] = useState(25);
  const [offset, setOffset] = useState(0);
  const [entries, setEntries] = useState<JournalEntryRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newModuleId, setNewModuleId] = useState('ui-console');
  const [newAction, setNewAction] = useState('manual.note');
  const [newSeverity, setNewSeverity] = useState<JournalSeverity>('info');
  const [newCorrelationId, setNewCorrelationId] = useState('');
  const [newPayload, setNewPayload] = useState('{"message": "Проверка записи"}');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fromIso = applied.from ? new Date(applied.from).toISOString() : undefined;
      const toIso = applied.to ? new Date(applied.to).toISOString() : undefined;
      const result = await queryJournal({
        ...(applied.moduleId ? { moduleId: applied.moduleId } : {}),
        ...(applied.action ? { action: applied.action } : {}),
        ...(applied.severity ? { severity: applied.severity } : {}),
        ...(applied.correlationId ? { correlationId: applied.correlationId } : {}),
        ...(fromIso ? { from: fromIso } : {}),
        ...(toIso ? { to: toIso } : {}),
        limit,
        offset,
      });
      setEntries(result.entries);
      setTotal(result.total);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthRequired();
      }
      setError(err instanceof Error ? err.message : 'Не удалось загрузить журнал');
    } finally {
      setLoading(false);
    }
  }, [applied, limit, offset, onAuthRequired]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries, refreshSignal]);

  const handleApply = () => {
    setOffset(0);
    setApplied({ ...draft });
  };

  const handleReset = () => {
    setDraft(EMPTY_FILTER);
    setApplied(EMPTY_FILTER);
    setOffset(0);
  };

  const handleRecord = async (event: FormEvent) => {
    event.preventDefault();
    let parsedPayload: unknown = null;
    try {
      parsedPayload = newPayload.trim() ? JSON.parse(newPayload) : null;
      setSaveError(null);
    } catch (err) {
      setSaveError(`Некорректный JSON: ${err instanceof Error ? err.message : 'ошибка'}`);
      return;
    }

    setSaving(true);
    try {
      await recordJournalEntry({
        moduleId: newModuleId.trim() || 'ui-console',
        action: newAction.trim() || 'manual.note',
        severity: newSeverity,
        ...(newCorrelationId.trim() ? { correlationId: newCorrelationId.trim() } : {}),
        payload: parsedPayload,
      });
      setShowAddForm(false);
      setOffset(0);
      await loadEntries();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthRequired();
      }
      setSaveError(err instanceof Error ? err.message : 'Ошибка записи');
    } finally {
      setSaving(false);
    }
  };

  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + entries.length, total);
  const canPrev = offset > 0;
  const canNext = offset + limit < total;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">Журнал</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Персистентные записи модуля <span className="font-mono-tabular">journal</span> через контракт <span className="font-mono-tabular">journal.query@1</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Добавить запись
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={(e) => void handleRecord(e)}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-[var(--text)]">Новая запись (journal.record@1)</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">moduleId</span>
              <input
                type="text"
                required
                value={newModuleId}
                onChange={(e) => setNewModuleId(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--text)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">action</span>
              <input
                type="text"
                required
                value={newAction}
                onChange={(e) => setNewAction(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--text)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">severity</span>
              <select
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as JournalSeverity)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="info">info</option>
                <option value="warning">warning</option>
                <option value="error">error</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-muted)]">correlationId (необяз.)</span>
              <input
                type="text"
                value={newCorrelationId}
                onChange={(e) => setNewCorrelationId(e.target.value)}
                placeholder="corr-..."
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--text)]"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-muted)]">payload (JSON)</span>
            <textarea
              rows={3}
              value={newPayload}
              onChange={(e) => setNewPayload(e.target.value)}
              spellCheck={false}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md p-2.5 text-xs font-mono-tabular text-[var(--text)]"
            />
          </label>
          {saveError && <div className="text-xs text-[var(--err)]">{saveError}</div>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 text-xs text-[var(--text-secondary)] border border-[var(--border)] rounded-md cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Сохранение…' : 'Записать'}
            </button>
          </div>
        </form>
      )}

      <JournalFilter
        value={draft}
        onChange={setDraft}
        onApply={handleApply}
        onReset={handleReset}
        loading={loading}
      />

      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            <div className="px-4 py-2.5 border-b border-[var(--border)] grid grid-cols-[20px_150px_84px_150px_minmax(0,1fr)_160px] gap-3 text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
              <span />
              <span>Время</span>
              <span>Уровень</span>
              <span>Модуль</span>
              <span>Действие</span>
              <span className="text-right">Correlation ID</span>
            </div>

            {error ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--err)]">{error}</div>
            ) : loading && entries.length === 0 ? (
              <div className="divide-y divide-[var(--border)]">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="px-4 py-3">
                    <div className="h-4 w-full max-w-2xl rounded bg-[var(--surface-subtle)] animate-pulse" />
                  </div>
                ))}
              </div>
            ) : entries.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-2">
                <div className="text-xs text-[var(--text-muted)]">Записи по текущему фильтру не найдены.</div>
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                >
                  Добавить запись через journal.record@1
                </button>
              </div>
            ) : (
              entries.map((entry) => (
                <JournalEntry
                  key={entry.recordId}
                  entry={entry}
                  expanded={expandedId === entry.recordId}
                  onToggle={() => setExpandedId((prev) => (prev === entry.recordId ? null : entry.recordId))}
                />
              ))
            )}
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-3 font-mono-tabular">
            <span>
              {pageStart}–{pageEnd} из {total}
            </span>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setOffset(0);
              }}
              aria-label="Записей на странице"
              className="bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-xs text-[var(--text)]"
            >
              <option value={25}>25 / стр.</option>
              <option value={50}>50 / стр.</option>
              <option value={100}>100 / стр.</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canPrev || loading}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border)] rounded hover:border-[var(--border-strong)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Назад
            </button>
            <button
              type="button"
              disabled={!canNext || loading}
              onClick={() => setOffset(offset + limit)}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border)] rounded hover:border-[var(--border-strong)] disabled:opacity-40 cursor-pointer"
            >
              Вперёд
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
