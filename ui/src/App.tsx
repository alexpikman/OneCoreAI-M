import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { KeyRound, Moon, RefreshCw, Sun } from 'lucide-react';
import {
  fetchCapabilities,
  queryJournal,
  type CapabilityEntry,
  type JournalEntryRecord,
} from './api/capabilities';
import { ApiError, getApiToken, setApiToken } from './api/client';
import {
  fetchDiagnosticEvents,
  fetchDiagnosticsHealth,
  fetchMainHealth,
  fetchPlatformStatus,
  type DiagnosticFeedEntry,
  type HealthSnapshot,
  type PlatformStatus,
} from './api/diagnostics';
import { fetchDirections, fetchModules, type DirectionSummary } from './api/modules';
import { StatusDot } from './components/StatusDot';
import { useEventStream } from './hooks/useEventStream';
import { Capabilities } from './pages/Capabilities';
import { Directions } from './pages/Directions';
import { Journal } from './pages/Journal';
import { ModuleDetail } from './pages/ModuleDetail';
import { Modules } from './pages/Modules';
import { Overview } from './pages/Overview';

type Tab = 'overview' | 'directions' | 'modules' | 'capabilities' | 'journal';
type Theme = 'light' | 'dark';

const THEME_KEY = 'onecore-theme';

function loadInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage errors.
  }
  return 'light';
}

export function App(): ReactNode {
  const [tab, setTab] = useState<Tab>('overview');
  const [theme, setTheme] = useState<Theme>(loadInitialTheme);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [mainLatencyMs, setMainLatencyMs] = useState<number | null>(null);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilityEntry[]>([]);
  const [serverDirections, setServerDirections] = useState<DirectionSummary[] | null>(null);
  const [diagnosticEntries, setDiagnosticEntries] = useState<DiagnosticFeedEntry[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntryRecord[]>([]);
  const [journalTotal, setJournalTotal] = useState(0);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [selectedCapability, setSelectedCapability] = useState<string>('');
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);

  const [showTokenModal, setShowTokenModal] = useState(false);
  const [tokenDraft, setTokenDraft] = useState<string>(() => getApiToken());
  const [tokenVersion, setTokenVersion] = useState<string>(() => getApiToken());
  const [hasToken, setHasToken] = useState<boolean>(() => getApiToken().length > 0);
  const [authRequired, setAuthRequired] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors.
    }
  }, [theme]);

  const loadPlatformData = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const [mainRes, statusRes, healthRes, capRes, dirsRes, modsRes, diagRes] = await Promise.all([
        fetchMainHealth().catch(() => null),
        fetchPlatformStatus(),
        fetchDiagnosticsHealth(),
        fetchCapabilities(),
        fetchDirections(),
        fetchModules(),
        fetchDiagnosticEvents('all', 100).catch(() => ({ entries: [], count: 0, limit: 100 })),
      ]);
      setAuthRequired(false);
      setMainLatencyMs(mainRes?.latencyMs ?? null);
      setStatus(
        modsRes?.modules
          ? { ...statusRes, modules: modsRes.modules }
          : statusRes,
      );
      setHealth(healthRes);
      setCapabilities(capRes.capabilities);
      setServerDirections(dirsRes?.directions ?? null);
      setDiagnosticEntries(diagRes.entries);

      try {
        const jRes = await queryJournal({ limit: 10, offset: 0 });
        setJournalEntries(jRes.entries);
        setJournalTotal(jRes.total);
        setJournalError(null);
      } catch (jErr) {
        setJournalEntries([]);
        setJournalTotal(0);
        setJournalError(jErr instanceof Error ? jErr.message : 'Журнал недоступен');
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAuthRequired(true);
        setPageError('Сервер защищён ONECORE_API_TOKEN. Введите токен доступа для просмотра данных.');
      } else {
        setPageError(error instanceof Error ? error.message : 'Не удалось получить данные от Main');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlatformData();
  }, [loadPlatformData, refreshSignal]);

  const eventStream = useEventStream(tokenVersion, (event) => {
    if (
      event.eventName.startsWith('module.') ||
      event.eventName.startsWith('capability.') ||
      event.eventName === 'journal.entry.recorded'
    ) {
      setRefreshSignal((prev) => prev + 1);
    }
  });

  const triggerRefresh = () => {
    setRefreshSignal((prev) => prev + 1);
  };

  const handleSaveToken = (event: FormEvent) => {
    event.preventDefault();
    setApiToken(tokenDraft);
    const trimmed = tokenDraft.trim();
    setHasToken(trimmed.length > 0);
    setTokenVersion(trimmed);
    setShowTokenModal(false);
    setAuthRequired(false);
    triggerRefresh();
  };

  const handleSelectCapability = (address: string) => {
    setSelectedCapability(address);
    setSelectedModuleId(null);
    setTab('capabilities');
  };

  const handleOpenModule = (moduleId: string) => {
    setSelectedModuleId(moduleId);
    setTab('modules');
  };

  const navItems: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: 'Обзор' },
    { id: 'directions', label: 'Направления' },
    { id: 'modules', label: 'Модули' },
    { id: 'capabilities', label: 'Возможности' },
    { id: 'journal', label: 'Журнал' },
  ];

  const streamIndicator =
    eventStream.status === 'connected'
      ? { tone: 'ok' as const, label: 'связь жива' }
      : eventStream.status === 'connecting'
        ? { tone: 'warn' as const, label: 'подключение' }
        : { tone: 'err' as const, label: 'связь потеряна' };

  const activeModule = selectedModuleId
    ? (status?.modules ?? []).find((m) => m.manifest.id === selectedModuleId)
    : undefined;
  const activeModuleHealth = selectedModuleId
    ? health?.modules.find((m) => m.moduleId === selectedModuleId)
    : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-20 h-14 bg-[var(--surface)] border-b border-[var(--border)] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            className="text-[var(--accent)] shrink-0"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2" />
            <rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2" opacity="0.55" />
            <rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2" opacity="0.55" />
            <rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor" />
          </svg>
          <span className="text-sm font-semibold tracking-tight whitespace-nowrap shrink-0">
            OneCoreAI-M
          </span>
          <span className="hidden md:inline-flex pl-2 border-l border-[var(--border)]" title={eventStream.lastError ?? 'SSE поток событий'}>
            <StatusDot tone={streamIndicator.tone} label={streamIndicator.label} />
          </span>
        </div>

        <nav aria-label="Разделы" className="flex items-center h-full gap-1 sm:gap-5 overflow-x-auto">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id !== 'modules') setSelectedModuleId(null);
                }}
                className={`relative h-full px-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-[var(--accent)]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTokenDraft(getApiToken());
              setShowTokenModal(true);
            }}
            title="Токен доступа ONECORE_API_TOKEN"
            aria-label="Токен доступа"
            className={`p-2 rounded-md border transition-colors shrink-0 cursor-pointer ${
              authRequired
                ? 'border-[var(--err)] text-[var(--err)] bg-[var(--err-soft)]'
                : hasToken
                  ? 'border-[var(--ok)] text-[var(--ok)] bg-[var(--ok-soft)]'
                  : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            aria-label="Переключить тему"
            className="p-2 rounded-md border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={triggerRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
        {pageError && (
          <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--err)]">
            <span>{pageError}</span>
            {authRequired && (
              <button
                type="button"
                onClick={() => setShowTokenModal(true)}
                className="px-3 py-1 bg-[var(--err)] text-white rounded font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ввести токен
              </button>
            )}
          </div>
        )}

        {tab === 'overview' && (
          <Overview
            status={status}
            mainLatencyMs={mainLatencyMs}
            health={health}
            capabilities={capabilities}
            journalEntries={journalEntries}
            journalTotal={journalTotal}
            journalError={journalError}
            loading={loading}
            onOpenJournal={() => setTab('journal')}
            onSelectCapability={handleSelectCapability}
          />
        )}

        {tab === 'directions' && (
          <Directions
            modules={status?.modules ?? []}
            capabilities={capabilities}
            serverDirections={serverDirections}
            onOpenModule={handleOpenModule}
          />
        )}

        {tab === 'modules' && (
          selectedModuleId ? (
            <ModuleDetail
              moduleId={selectedModuleId}
              fallbackModule={activeModule}
              capabilities={capabilities}
              healthEntry={activeModuleHealth}
              diagnosticEntries={diagnosticEntries}
              liveEvents={eventStream.recentEvents}
              onBack={() => setSelectedModuleId(null)}
              onInvokeCapability={handleSelectCapability}
              onRefresh={triggerRefresh}
            />
          ) : (
            <Modules
              modules={status?.modules ?? []}
              capabilities={capabilities}
              onOpenModule={handleOpenModule}
              onRefresh={triggerRefresh}
            />
          )
        )}

        {tab === 'capabilities' && (
          <Capabilities
            capabilities={capabilities}
            initialAddress={selectedCapability}
            onAfterInvoke={(address) => {
              if (address === 'journal.record@1') {
                void loadPlatformData();
              }
            }}
          />
        )}

        {tab === 'journal' && (
          <Journal
            refreshSignal={refreshSignal}
            onAuthRequired={() => {
              setAuthRequired(true);
              setPageError('Сервер защищён ONECORE_API_TOKEN. Введите токен доступа для чтения или записи журнала.');
            }}
          />
        )}
      </main>

      {showTokenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSaveToken}
            className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-lg p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Токен доступа платформы</h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Если сервер запущен с <span className="font-mono-tabular">ONECORE_API_TOKEN</span>, укажите его для заголовка <span className="font-mono-tabular">Authorization: Bearer</span>. Значение хранится только в браузере.
              </p>
            </div>
            <input
              type="password"
              autoFocus
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
              placeholder="Оставьте пустым, если токен отключён"
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-3 py-2 text-xs font-mono-tabular text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTokenModal(false)}
                className="px-3 py-1.5 text-xs text-[var(--text-secondary)] border border-[var(--border)] rounded-md cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md cursor-pointer"
              >
                Сохранить
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
