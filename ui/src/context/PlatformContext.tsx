import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchCapabilities,
  queryJournal,
  type CapabilityEntry,
  type JournalEntryRecord,
} from '../api/capabilities';
import { ApiError, getApiToken, setApiToken } from '../api/client';
import {
  fetchCommunications,
  fetchDiagnosticEvents,
  fetchDiagnosticsHealth,
  fetchLogs,
  fetchMainHealth,
  fetchPlatformStatus,
  fetchProcesses,
  fetchTopology,
  type CircuitBreakerState,
  type CommunicationTraceEntry,
  type DiagnosticFeedEntry,
  type DiagnosticsTopology,
  type DirectionId,
  type HealthLogEntry,
  type HealthSnapshot,
  type LaunchPlanSnapshot,
  type MonitoredServiceId,
  type PlatformStatus,
  type ProcessEntry,
} from '../api/diagnostics';
import { type PlatformEventEnvelope, type StreamConnectionState } from '../api/events';
import { fetchHubSessions, type HubSession } from '../api/hub';
import { fetchDirections, fetchModules, type DirectionSummary } from '../api/modules';
import { useEventStream } from '../hooks/useEventStream';

export type ControlTab =
  | 'overview'
  | 'architecture'
  | 'processes'
  | 'modules'
  | 'capabilities'
  | 'communication'
  | 'hub'
  | 'events'
  | 'logs'
  | 'projects';

export type Theme = 'light' | 'dark';
export type ModuleViewMode = 'list' | 'directions';
export type LogsSubTab = 'logs' | 'breakers' | 'journal';

export interface NavigationFocus {
  moduleId?: string | null;
  capabilityAddress?: string;
  serviceId?: MonitoredServiceId | null;
  sessionId?: string | null;
  correlationId?: string;
  commId?: number | null;
  moduleViewMode?: ModuleViewMode;
  directionFilter?: DirectionId | '';
  logsSubTab?: LogsSubTab;
}

interface PlatformContextValue {
  tab: ControlTab;
  focus: NavigationFocus;
  navigateTo: (nextTab: ControlTab, nextFocus?: NavigationFocus) => void;
  setFocus: (patch: NavigationFocus) => void;
  theme: Theme;
  toggleTheme: () => void;

  status: PlatformStatus | null;
  mainLatencyMs: number | null;
  health: HealthSnapshot | null;
  topology: DiagnosticsTopology | null;
  processes: ProcessEntry[];
  sseClientsCount: number | null;
  directions: DirectionSummary[] | null;
  capabilities: CapabilityEntry[];
  policyEnforced: boolean | null;
  policyConfigured: boolean | null;
  diagnosticEntries: DiagnosticFeedEntry[];
  healthLogs: HealthLogEntry[];
  launchPlan: LaunchPlanSnapshot | null;
  breakers: {
    hub: CircuitBreakerState;
    builder: CircuitBreakerState;
    runtime: CircuitBreakerState;
  } | null;
  communications: CommunicationTraceEntry[];
  communicationsTotal: number;
  hubSessions: HubSession[];
  hubRecoverableCount: number;
  hubError: string | null;
  journalPreview: JournalEntryRecord[];
  journalTotal: number;
  journalError: string | null;

  eventStreamStatus: StreamConnectionState;
  eventStreamError: string | null;
  liveEvents: PlatformEventEnvelope[];

  loading: boolean;
  refreshSignal: number;
  lastSyncedAt: string | null;
  stale: boolean;
  pageError: string | null;
  partialNotices: string[];
  refresh: () => void;

  authRequired: boolean;
  hasToken: boolean;
  showTokenModal: boolean;
  setShowTokenModal: (open: boolean) => void;
  saveToken: (value: string) => void;
  markAuthRequired: (message?: string) => void;
}

const THEME_KEY = 'onecore-theme-v2';

function loadInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage errors.
  }
  return 'light';
}

const VALID_TABS: readonly ControlTab[] = [
  'overview',
  'architecture',
  'processes',
  'modules',
  'capabilities',
  'communication',
  'hub',
  'events',
  'logs',
  'projects',
];

function loadInitialTab(): ControlTab {
  try {
    const requested = new URLSearchParams(window.location.search).get('tab');
    if (requested && VALID_TABS.includes(requested as ControlTab)) {
      return requested as ControlTab;
    }
  } catch {
    // Ignore URL errors.
  }
  return 'overview';
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export function PlatformProvider({ children }: { children: ReactNode }): ReactNode {
  const [tab, setTab] = useState<ControlTab>(loadInitialTab);
  const [focus, setFocusState] = useState<NavigationFocus>({});
  const [theme, setTheme] = useState<Theme>(loadInitialTheme);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [mainLatencyMs, setMainLatencyMs] = useState<number | null>(null);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [topology, setTopology] = useState<DiagnosticsTopology | null>(null);
  const [processes, setProcesses] = useState<ProcessEntry[]>([]);
  const [sseClientsCount, setSseClientsCount] = useState<number | null>(null);
  const [directions, setDirections] = useState<DirectionSummary[] | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilityEntry[]>([]);
  const [policyEnforced, setPolicyEnforced] = useState<boolean | null>(null);
  const [policyConfigured, setPolicyConfigured] = useState<boolean | null>(null);
  const [diagnosticEntries, setDiagnosticEntries] = useState<DiagnosticFeedEntry[]>([]);
  const [healthLogs, setHealthLogs] = useState<HealthLogEntry[]>([]);
  const [launchPlan, setLaunchPlan] = useState<LaunchPlanSnapshot | null>(null);
  const [breakers, setBreakers] = useState<{
    hub: CircuitBreakerState;
    builder: CircuitBreakerState;
    runtime: CircuitBreakerState;
  } | null>(null);
  const [communications, setCommunications] = useState<CommunicationTraceEntry[]>([]);
  const [communicationsTotal, setCommunicationsTotal] = useState(0);
  const [hubSessions, setHubSessions] = useState<HubSession[]>([]);
  const [hubRecoverableCount, setHubRecoverableCount] = useState(0);
  const [hubError, setHubError] = useState<string | null>(null);
  const [journalPreview, setJournalPreview] = useState<JournalEntryRecord[]>([]);
  const [journalTotal, setJournalTotal] = useState(0);
  const [journalError, setJournalError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [partialNotices, setPartialNotices] = useState<string[]>([]);

  const [showTokenModal, setShowTokenModal] = useState(false);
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

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    const notices: string[] = [];

    try {
      const [
        mainRes,
        statusRes,
        healthRes,
        capRes,
        dirsRes,
        modsRes,
        diagRes,
        procRes,
        logsRes,
        commsRes,
        topoRes,
      ] = await Promise.all([
        fetchMainHealth().catch(() => null),
        fetchPlatformStatus(),
        fetchDiagnosticsHealth(),
        fetchCapabilities(),
        fetchDirections(),
        fetchModules(),
        fetchDiagnosticEvents('all', 120).catch(() => {
          notices.push('Буфер событий диагностики временно недоступен');
          return null;
        }),
        fetchProcesses().catch(() => {
          notices.push('Телеметрия процессов временно недоступна');
          return null;
        }),
        fetchLogs({ limit: 150 }).catch(() => {
          notices.push('Журнал здоровья ядра временно недоступен');
          return null;
        }),
        fetchCommunications('all', 150).catch(() => {
          notices.push('Трассировка коммуникаций временно недоступна');
          return null;
        }),
        fetchTopology().catch(() => {
          notices.push('Топология зависимостей временно недоступна');
          return null;
        }),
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
      setPolicyEnforced(capRes.policyEnforced ?? null);
      setPolicyConfigured(capRes.policyConfigured ?? null);
      if (dirsRes) setDirections(dirsRes.directions);
      if (diagRes) setDiagnosticEntries(diagRes.entries);
      if (procRes) {
        setProcesses(procRes.processes);
        setSseClientsCount(procRes.sseClients);
      }
      if (logsRes) {
        setHealthLogs(logsRes.logs);
        setBreakers(logsRes.breakers);
        setLaunchPlan(logsRes.launchPlan);
      }
      if (commsRes) {
        setCommunications(commsRes.entries);
        setCommunicationsTotal(commsRes.total);
      }
      if (topoRes) {
        setTopology(topoRes);
      }

      const [hubRes, journalRes] = await Promise.allSettled([
        fetchHubSessions(),
        queryJournal({ limit: 10, offset: 0 }),
      ]);

      if (hubRes.status === 'fulfilled') {
        setHubSessions(hubRes.value.sessions);
        setHubRecoverableCount(hubRes.value.recoverableCount);
        setHubError(null);
      } else {
        setHubError(hubRes.reason instanceof Error ? hubRes.reason.message : 'HUB недоступен');
      }

      if (journalRes.status === 'fulfilled') {
        setJournalPreview(journalRes.value.entries);
        setJournalTotal(journalRes.value.total);
        setJournalError(null);
      } else {
        setJournalError(journalRes.reason instanceof Error ? journalRes.reason.message : 'Журнал недоступен');
      }

      setPartialNotices(notices);
      setStale(notices.length > 0);
      setLastSyncedAt(new Date().toISOString());
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAuthRequired(true);
        setPageError('Сервер защищён ONECORE_API_TOKEN. Введите токен доступа для просмотра данных.');
      } else {
        setStale(true);
        setPageError(error instanceof Error ? error.message : 'Не удалось получить данные от Main');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshSignal]);

  const refresh = useCallback(() => {
    setRefreshSignal((prev) => prev + 1);
  }, []);

  const eventStream = useEventStream(tokenVersion, (event) => {
    if (
      event.eventName.startsWith('module.') ||
      event.eventName.startsWith('capability.') ||
      event.eventName === 'journal.entry.recorded' ||
      event.eventName.startsWith('hub.')
    ) {
      setRefreshSignal((prev) => prev + 1);
    }
  });

  const navigateTo = useCallback((nextTab: ControlTab, nextFocus?: NavigationFocus) => {
    setTab(nextTab);
    if (nextFocus) {
      setFocusState((prev) => ({
        ...prev,
        ...nextFocus,
        ...(nextTab !== 'modules' && nextFocus.moduleId === undefined ? { moduleId: null } : {}),
      }));
    } else if (nextTab !== 'modules') {
      setFocusState((prev) => ({ ...prev, moduleId: null }));
    }
  }, []);

  const setFocus = useCallback((patch: NavigationFocus) => {
    setFocusState((prev) => ({ ...prev, ...patch }));
  }, []);

  const saveToken = useCallback((value: string) => {
    setApiToken(value);
    const trimmed = value.trim();
    setHasToken(trimmed.length > 0);
    setTokenVersion(trimmed);
    setShowTokenModal(false);
    setAuthRequired(false);
    setRefreshSignal((prev) => prev + 1);
  }, []);

  const markAuthRequired = useCallback((message?: string) => {
    setAuthRequired(true);
    setPageError(message ?? 'Сервер защищён ONECORE_API_TOKEN. Введите токен доступа.');
  }, []);

  return (
    <PlatformContext.Provider
      value={{
        tab,
        focus,
        navigateTo,
        setFocus,
        theme,
        toggleTheme,
        status,
        mainLatencyMs,
        health,
        topology,
        processes,
        sseClientsCount,
        directions,
        capabilities,
        policyEnforced,
        policyConfigured,
        diagnosticEntries,
        healthLogs,
        launchPlan,
        breakers,
        communications,
        communicationsTotal,
        hubSessions,
        hubRecoverableCount,
        hubError,
        journalPreview,
        journalTotal,
        journalError,
        eventStreamStatus: eventStream.status,
        eventStreamError: eventStream.lastError,
        liveEvents: eventStream.recentEvents,
        loading,
        refreshSignal,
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
        markAuthRequired,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}

export function usePlatform(): PlatformContextValue {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used within PlatformProvider');
  }
  return ctx;
}
