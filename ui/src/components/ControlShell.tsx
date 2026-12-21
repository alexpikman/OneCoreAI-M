import { useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Boxes,
  Cpu,
  Database,
  FileWarning,
  FolderTree,
  Home,
  KeyRound,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  Network,
  Radio,
  RefreshCw,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { getApiToken } from '../api/client';
import { usePlatform, type ControlTab } from '../context/PlatformContext';
import { formatTime } from '../utils/format';
import { StatusDot } from './StatusDot';

interface NavMeta {
  id: ControlTab;
  title: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavMeta[] = [
  { id: 'overview', title: 'Overview', subtitle: 'Состояние платформы', icon: LayoutDashboard },
  { id: 'architecture', title: 'Architecture', subtitle: 'Карта AS-IS / TO-BE', icon: Network },
  { id: 'processes', title: 'Processes', subtitle: '5 серверных контуров', icon: Cpu },
  { id: 'modules', title: 'Modules', subtitle: 'Модули и направления', icon: Boxes },
  { id: 'capabilities', title: 'Capabilities', subtitle: 'Контракты и вызов', icon: Wrench },
  { id: 'communication', title: 'Communication', subtitle: 'Поток взаимодействий', icon: ArrowLeftRight },
  { id: 'hub', title: 'HUB', subtitle: 'Сессии и recovery', icon: Database },
  { id: 'events', title: 'Events', subtitle: 'Поток EventBus / SSE', icon: Radio },
  { id: 'logs', title: 'Logs & Diagnostics', subtitle: 'Логи, брейкеры, журнал', icon: FileWarning },
  { id: 'projects', title: 'Projects', subtitle: 'Структура приложений', icon: FolderTree },
];

export function ControlShell({ children }: { children: ReactNode }): ReactNode {
  const {
    tab,
    focus,
    navigateTo,
    theme,
    toggleTheme,
    status,
    processes,
    capabilities,
    hubSessions,
    healthLogs,
    liveEvents,
    eventStreamStatus,
    eventStreamError,
    loading,
    lastSyncedAt,
    stale,
    pageError,
    partialNotices,
    refresh,
    authRequired,
    hasToken,
    showTokenModal,
    setShowTokenModal,
    saveToken,
  } = usePlatform();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [tokenDraft, setTokenDraft] = useState<string>(() => getApiToken());

  const activeNav = NAV_ITEMS.find((item) => item.id === tab) ?? NAV_ITEMS[0]!;
  const offlineContours = processes.filter((p) => p.configured && p.status !== 'online').length;
  const errorLogsCount = healthLogs.filter((l) => l.level === 'error').length;
  const moduleCount = status?.modules.length ?? 0;

  const streamIndicator =
    eventStreamStatus === 'connected'
      ? { tone: 'ok' as const, label: 'SSE активен' }
      : eventStreamStatus === 'connecting'
        ? { tone: 'warn' as const, label: 'SSE подключение' }
        : { tone: 'err' as const, label: 'SSE отключён' };

  const countFor = (id: ControlTab): string | null => {
    if (id === 'processes') return `${processes.filter((p) => p.status === 'online').length}/${processes.length || 5}`;
    if (id === 'modules') return String(moduleCount);
    if (id === 'capabilities') return String(capabilities.length);
    if (id === 'hub') return String(hubSessions.length);
    if (id === 'events') return String(liveEvents.length);
    if (id === 'logs' && errorLogsCount > 0) return `${errorLogsCount}!`;
    return null;
  };

  const breadcrumbDetail = (() => {
    if (tab === 'modules' && focus.moduleId) return focus.moduleId;
    if (tab === 'processes' && focus.serviceId) return focus.serviceId;
    if (tab === 'hub' && focus.sessionId) return focus.sessionId;
    if (tab === 'capabilities' && focus.capabilityAddress) return focus.capabilityAddress;
    if (tab === 'events' && focus.correlationId) return focus.correlationId;
    if (tab === 'logs' && focus.logsSubTab === 'journal') return 'Журнал';
    if (tab === 'logs' && focus.logsSubTab === 'breakers') return 'Circuit Breakers';
    return null;
  })();

  const handleSaveToken = (event: FormEvent) => {
    event.preventDefault();
    saveToken(tokenDraft);
  };

  const renderNavList = (onPick?: () => void) => (
    <nav aria-label="Разделы Control Center" className="px-2.5 py-3 space-y-0.5">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = tab === item.id;
        const badge = countFor(item.id);
        const isAlert = (item.id === 'logs' && errorLogsCount > 0) || (item.id === 'processes' && offlineContours > 0);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              navigateTo(item.id);
              onPick?.();
            }}
            className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-left transition-colors cursor-pointer ${
              active
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
              <div className="min-w-0">
                <div className="text-xs font-semibold leading-tight truncate">{item.title}</div>
                <div className="text-[11px] text-[var(--text-muted)] leading-tight truncate mt-0.5">
                  {item.subtitle}
                </div>
              </div>
            </div>
            {badge !== null && (
              <span
                className={`text-[11px] font-mono-tabular shrink-0 ${
                  isAlert ? 'text-[var(--warn)] font-semibold' : 'text-[var(--text-muted)]'
                }`}
              >
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--text)]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[var(--surface)] border-r border-[var(--border)] sticky top-0 h-screen">
        <div className="h-14 px-4 border-b border-[var(--border)] flex items-center gap-2.5 shrink-0">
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
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight leading-none truncate">
              OneCoreAI Control Center
            </div>
            <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-1 leading-none">
              OneCoreAI-M · Main :{status?.main.port ?? 3101}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNavList()}</div>

        <div className="px-2.5 py-2.5 border-t border-[var(--border)] space-y-1">
          <a
            href="/"
            className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition-colors whitespace-nowrap"
          >
            <Home className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            Главная страница
          </a>
          <a
            href="/studio/"
            className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition-colors whitespace-nowrap"
          >
            <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            OneCore Studio
          </a>
        </div>

        <div className="px-4 py-3 border-t border-[var(--border)] space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">Поток событий</span>
            <span title={eventStreamError ?? 'SSE /api/events/stream'}>
              <StatusDot tone={streamIndicator.tone} label={streamIndicator.label} />
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono-tabular text-[var(--text-muted)]">
            <span>Синхронизация</span>
            <span>{formatTime(lastSyncedAt)}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-[var(--surface)] border-r border-[var(--border)] h-full flex flex-col z-10">
            <div className="h-14 px-4 border-b border-[var(--border)] flex items-center justify-between">
              <span className="text-sm font-semibold">OneCoreAI Control Center</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Закрыть меню"
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNavList(() => setMobileNavOpen(false))}</div>
            <div className="px-2.5 py-2.5 border-t border-[var(--border)] space-y-1">
              <a
                href="/"
                className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition-colors whitespace-nowrap"
              >
                <Home className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                Главная страница
              </a>
              <a
                href="/studio/"
                className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition-colors whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                OneCore Studio
              </a>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 bg-[var(--surface)] border-b border-[var(--border)] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Открыть навигацию"
              className="lg:hidden p-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 min-w-0 text-xs">
              <a href="/" className="text-[var(--text-muted)] hover:text-[var(--text)] hidden sm:inline whitespace-nowrap">
                Главная
              </a>
              <span className="text-[var(--text-muted)] hidden sm:inline">/</span>
              <span className="text-[var(--text-muted)] hidden md:inline whitespace-nowrap">Control Center</span>
              <span className="text-[var(--text-muted)] hidden md:inline">/</span>
              <span className="font-semibold text-[var(--text)] truncate">{activeNav.title}</span>
              {breadcrumbDetail && (
                <>
                  <span className="text-[var(--text-muted)]">/</span>
                  <span className="font-mono-tabular text-[var(--accent)] truncate max-w-[200px]">
                    {breadcrumbDetail}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-mono-tabular text-[var(--text-muted)] pr-2 border-r border-[var(--border)]">
              <Activity className="h-3.5 w-3.5" />
              {stale ? 'Данные частично устарели' : `Обновлено ${formatTime(lastSyncedAt)}`}
            </span>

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
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
              aria-label="Переключить тему"
              className="p-2 rounded-md border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Обновить
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-4">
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

          {partialNotices.length > 0 && !pageError && (
            <div className="bg-[var(--warn-soft)] border border-[var(--warn)]/40 rounded-lg px-4 py-2.5 text-xs text-[var(--warn)]">
              Частичная деградация источников: {partialNotices.join(' · ')}
            </div>
          )}

          {children}
        </main>
      </div>

      {showTokenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSaveToken}
            className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-lg p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Токен доступа платформы</h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Если сервер запущен с <span className="font-mono-tabular">ONECORE_API_TOKEN</span>, укажите его для заголовка{' '}
                <span className="font-mono-tabular">Authorization: Bearer</span>. Значение хранится только в браузере.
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
