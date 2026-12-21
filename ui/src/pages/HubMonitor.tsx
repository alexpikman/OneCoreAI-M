import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, BookmarkCheck, RotateCcw, Search } from 'lucide-react';
import {
  createHubCheckpoint,
  fetchHubSession,
  recoverHubSession,
  type HubRecoverySnapshot,
  type HubSession,
} from '../api/hub';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import { formatDateTime, formatMs, formatTime } from '../utils/format';

export function HubMonitor(): ReactNode {
  const {
    hubSessions,
    hubRecoverableCount,
    hubError,
    processes,
    focus,
    setFocus,
    navigateTo,
    refresh,
  } = usePlatform();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [detailSession, setDetailSession] = useState<HubSession | null>(null);
  const [checkpointSummary, setCheckpointSummary] = useState('');
  const [recoveryResult, setRecoveryResult] = useState<HubRecoverySnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const hubProc = processes.find((p) => p.service === 'hub');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hubSessions.filter((s) => {
      const matchesQ =
        !q ||
        s.sessionId.toLowerCase().includes(q) ||
        s.agentId.toLowerCase().includes(q) ||
        s.modelId.toLowerCase().includes(q) ||
        s.taskState.goal.toLowerCase().includes(q);
      const matchesStatus = !statusFilter || s.recoveryState.status === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [hubSessions, search, statusFilter]);

  const activeSessionId = focus.sessionId ?? filtered[0]?.sessionId ?? null;

  useEffect(() => {
    if (!activeSessionId) {
      setDetailSession(null);
      return;
    }
    let active = true;
    void fetchHubSession(activeSessionId)
      .then((res) => {
        if (active) setDetailSession(res.session);
      })
      .catch(() => {
        if (active) {
          setDetailSession(hubSessions.find((s) => s.sessionId === activeSessionId) ?? null);
        }
      });
    return () => {
      active = false;
    };
  }, [activeSessionId, hubSessions]);

  const activeSession =
    detailSession && detailSession.sessionId === activeSessionId
      ? detailSession
      : hubSessions.find((s) => s.sessionId === activeSessionId) ?? null;

  const handleCheckpoint = async () => {
    if (!activeSession) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await createHubCheckpoint(activeSession.sessionId, checkpointSummary.trim() || undefined);
      setDetailSession(res.session);
      setCheckpointSummary('');
      refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Не удалось создать checkpoint');
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async () => {
    if (!activeSession) return;
    setBusy(true);
    setActionError(null);
    try {
      const snapshot = await recoverHubSession(activeSession.sessionId);
      setRecoveryResult(snapshot);
      setDetailSession(snapshot.session);
      refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Не удалось выполнить восстановление');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Монитор HUB (Сессии, Checkpoints & Recovery)
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Персистентное состояние сессий диалогов, задач и восстановления сбоев через{' '}
            <span className="font-mono-tabular">/api/hub/sessions</span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          {hubProc && (
            <button
              type="button"
              onClick={() => navigateTo('processes', { serviceId: 'hub' })}
              className="inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
            >
              HUB :{hubProc.port ?? 'Not Available'} ({formatMs(hubProc.latencyMs)})
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <StateBadge
            state={hubError ? 'Unavailable' : hubProc?.status === 'online' ? 'Running' : 'Unavailable'}
            label={hubError ? 'Unavailable' : hubProc?.status === 'online' ? 'HUB Online' : 'HUB Offline'}
          />
        </div>
      </div>

      {/* Summary Bar */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Всего сессий</div>
          <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
            {hubError ? 'Not Available' : hubSessions.length}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">К восстановлению (recoverable)</div>
          <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
            {hubError ? 'Not Available' : hubRecoverableCount}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Объявленных Agent ID</div>
          <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
            {new Set(hubSessions.map((s) => s.agentId)).size}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Объявленных Model ID</div>
          <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
            {new Set(hubSessions.map((s) => s.modelId)).size}
          </div>
        </div>
      </section>

      {hubError ? (
        <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded-lg p-5 text-xs text-[var(--err)]">
          HUB недоступен: {hubError}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по sessionId, agentId, modelId или задаче…"
                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs text-[var(--text)]"
            >
              <option value="">Все recovery-статусы</option>
              <option value="active">active</option>
              <option value="recoverable">recoverable</option>
              <option value="recovering">recovering</option>
              <option value="recovered">recovered</option>
              <option value="failed">failed</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-10 text-center space-y-1.5">
              <div className="text-xs font-medium text-[var(--text)]">
                Активных или сохранённых сессий в HUB нет
              </div>
              <p className="text-xs text-[var(--text-muted)] max-w-xl mx-auto">
                Хранилище сессий HUB подключено и готово к работе, но доменные агенты и провайдеры моделей ещё не создали ни одной сессии в текущем состоянии AS-IS.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_440px] gap-5 items-start">
              <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
                        <th className="py-2.5 px-4">Session ID</th>
                        <th className="py-2.5 px-4">Agent / Model</th>
                        <th className="py-2.5 px-4">Задача</th>
                        <th className="py-2.5 px-4">Recovery</th>
                        <th className="py-2.5 px-4 text-right">Обновлена</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] text-xs">
                      {filtered.map((s) => {
                        const isSel = activeSession?.sessionId === s.sessionId;
                        return (
                          <tr
                            key={s.sessionId}
                            onClick={() => {
                              setRecoveryResult(null);
                              setFocus({ sessionId: s.sessionId });
                            }}
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--surface-subtle)]/60'
                            }`}
                          >
                            <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[var(--text)]">
                              {s.sessionId}
                            </td>
                            <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-secondary)]">
                              <div>{s.agentId}</div>
                              <div className="text-[11px] text-[var(--text-muted)]">{s.modelId}</div>
                            </td>
                            <td className="py-2.5 px-4 text-[var(--text)] truncate max-w-[200px]">
                              {s.taskState.goal || '—'} ({s.taskState.status})
                            </td>
                            <td className="py-2.5 px-4 font-mono-tabular">
                              <span
                                className={
                                  s.recoveryState.status === 'failed'
                                    ? 'text-[var(--err)]'
                                    : s.recoveryState.status === 'recoverable'
                                      ? 'text-[var(--warn)]'
                                      : 'text-[var(--ok)]'
                                }
                              >
                                {s.recoveryState.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-mono-tabular text-right text-[var(--text-muted)]">
                              {formatTime(s.updatedAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {activeSession && (
                <aside className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-4">
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
                    <div>
                      <div className="text-sm font-semibold font-mono-tabular text-[var(--text)]">
                        {activeSession.sessionId}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                        agent: {activeSession.agentId} · model: {activeSession.modelId}
                      </div>
                    </div>
                    <StateBadge
                      state={
                        activeSession.recoveryState.status === 'failed'
                          ? 'Failed'
                          : activeSession.recoveryState.status === 'recoverable'
                            ? 'Degraded'
                            : 'Running'
                      }
                      label={activeSession.recoveryState.status}
                    />
                  </div>

                  {actionError && (
                    <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded p-2.5 text-xs text-[var(--err)]">
                      {actionError}
                    </div>
                  )}

                  <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1 text-xs">
                    <div className="text-[11px] text-[var(--text-muted)] uppercase tracking-wider">Задача (taskState)</div>
                    <div className="font-medium text-[var(--text)]">
                      {activeSession.taskState.goal || 'Цель не задана'}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      status: {activeSession.taskState.status}
                      {activeSession.taskState.step ? ` · step: ${activeSession.taskState.step}` : ''}
                      {` · resumeCursor: ${activeSession.recoveryState.resumeCursor}`}
                    </div>
                  </div>

                  {/* Checkpoint & Recovery Actions */}
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={checkpointSummary}
                        onChange={(e) => setCheckpointSummary(e.target.value)}
                        placeholder="Комментарий к checkpoint…"
                        className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs text-[var(--text)]"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCheckpoint()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] rounded disabled:opacity-50 cursor-pointer"
                      >
                        <BookmarkCheck className="h-3.5 w-3.5" />
                        Checkpoint
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRecover()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Запросить recovery snapshot
                    </button>
                  </div>

                  {activeSession.checkpoint && (
                    <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1 text-[11px] font-mono-tabular">
                      <div className="text-[var(--text-muted)]">
                        Последний Checkpoint #{activeSession.checkpoint.sequence} ({activeSession.checkpoint.checkpointId})
                      </div>
                      <div className="text-[var(--text)]">
                        {activeSession.checkpoint.summary ?? 'Без описания'} · {formatDateTime(activeSession.checkpoint.createdAt)}
                      </div>
                    </div>
                  )}

                  {recoveryResult && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[var(--ok)]">
                        Recovery Snapshot получен (прерванных запросов: {recoveryResult.interruptedRequests.length})
                      </div>
                      <pre className="m-0 p-2.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[11px] font-mono-tabular text-[var(--text-secondary)] overflow-x-auto max-h-40">
                        {JSON.stringify(recoveryResult.resumeFromCheckpoint, null, 2)}
                      </pre>
                    </div>
                  )}

                  <div>
                    <div className="text-[11px] text-[var(--text-muted)] uppercase tracking-wider mb-1.5">
                      Сообщения ({activeSession.conversationContext.length}) · Запросы ({activeSession.requestState.length})
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {activeSession.conversationContext.length === 0 ? (
                        <div className="text-xs text-[var(--text-muted)]">Сообщений в контексте нет.</div>
                      ) : (
                        activeSession.conversationContext.map((msg) => (
                          <div
                            key={msg.id}
                            className="bg-[var(--bg)] border border-[var(--border)] rounded p-2 text-xs"
                          >
                            <div className="flex justify-between text-[11px] font-mono-tabular text-[var(--text-muted)]">
                              <span>{msg.role}</span>
                              <span>{formatTime(msg.timestamp)}</span>
                            </div>
                            <div className="mt-0.5 text-[var(--text)] whitespace-pre-wrap">{msg.content}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </aside>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
