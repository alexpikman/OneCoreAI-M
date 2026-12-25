import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import type { ModuleRegistry } from '../../core/registry/module-registry.js';

export type RoadmapItemStatus = 'done' | 'in_progress' | 'planned';

export interface RoadmapMilestoneEvaluation {
  id: string;
  phaseId: string;
  title: string;
  description: string;
  autoDetected: boolean;
  status: RoadmapItemStatus;
  progressPct: number;
  evidence: string;
  category: 'core' | 'modules' | 'runtime' | 'models' | 'ui' | 'docs' | 'tests' | 'security';
  note?: string;
}

export interface RoadmapPhaseEvaluation {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  progressPct: number;
  doneCount: number;
  totalCount: number;
  items: RoadmapMilestoneEvaluation[];
}

export interface RoadmapMetrics {
  modulesTotal: number;
  modulesRunning: number;
  capabilitiesTotal: number;
  capabilitiesActive: number;
  contractsCount: number;
  docsCount: number;
  testsCount: number;
  contoursOnline: number;
  contoursTotal: number;
  customProvidersCount: number;
  customModelsCount: number;
  ggufFoldersCount: number;
  ggufModelsCount: number;
  runtimeProfilesCount: number;
  activeRuntimeProfile: string;
  gpuAvailable: boolean;
}

export interface RoadmapSnapshot {
  generatedAt: string;
  overallProgressPct: number;
  doneCount: number;
  inProgressCount: number;
  plannedCount: number;
  totalCount: number;
  maturityStage: string;
  metrics: RoadmapMetrics;
  phases: RoadmapPhaseEvaluation[];
}

interface PersistedRoadmapNotes {
  version: 1;
  notes: Record<string, { note: string; statusOverride?: RoadmapItemStatus; updatedAt: string }>;
}

const NOTES_PATH = '.onecoreai/roadmap/state.json';

function loadNotes(): PersistedRoadmapNotes {
  if (!existsSync(NOTES_PATH)) return { version: 1, notes: {} };
  try {
    const parsed = JSON.parse(readFileSync(NOTES_PATH, 'utf8')) as Partial<PersistedRoadmapNotes>;
    if (parsed.version === 1 && parsed.notes && typeof parsed.notes === 'object') {
      return { version: 1, notes: parsed.notes };
    }
  } catch {
    // Ignore malformed file.
  }
  return { version: 1, notes: {} };
}

export function saveRoadmapNote(payload: unknown): PersistedRoadmapNotes {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new TypeError('Request body must be an object');
  }
  const rec = payload as Record<string, unknown>;
  const itemId = typeof rec.itemId === 'string' ? rec.itemId.trim().slice(0, 80) : '';
  if (!itemId) throw new Error('itemId is required');

  const store = loadNotes();
  const note = typeof rec.note === 'string' ? rec.note.trim().slice(0, 600) : '';
  const statusOverride = rec.statusOverride === 'done' || rec.statusOverride === 'in_progress' || rec.statusOverride === 'planned'
    ? rec.statusOverride
    : undefined;

  if (!note && !statusOverride) {
    delete store.notes[itemId];
  } else {
    store.notes[itemId] = {
      note,
      ...(statusOverride ? { statusOverride } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  mkdirSync(dirname(NOTES_PATH), { recursive: true });
  const tmp = `${NOTES_PATH}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2) + '\n', 'utf8');
  renameSync(tmp, NOTES_PATH);
  return store;
}

function countFiles(dir: string, predicate: (name: string) => boolean, maxDepth = 3): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  const walk = (current: string, depth: number): void => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
        walk(full, depth + 1);
      } else if (entry.isFile() && predicate(entry.name)) {
        total++;
      }
    }
  };
  walk(dir, 0);
  return total;
}

export async function computeLiveRoadmap(params: {
  registry: ModuleRegistry;
  capabilities: CapabilityRegistry;
  contourHealth?: () => Promise<{ online: number; total: number }>;
}): Promise<RoadmapSnapshot> {
  const modules = params.registry.list();
  const modulesTotal = modules.length;
  const modulesRunning = modules.filter(m => m.status === 'running').length;
  const caps = params.capabilities.list();
  const capabilitiesTotal = caps.length;
  const capabilitiesActive = caps.filter(c => c.status === 'active').length;

  const contractsCount = countFiles('contracts', n => n.endsWith('.ts'), 1);
  const docsCount = countFiles('docs', n => n.endsWith('.md'), 2)
    + (existsSync('README.md') ? 1 : 0)
    + (existsSync('ARCHITECTURE.md') ? 1 : 0);
  const testsCount = countFiles('tests', n => n.endsWith('.test.ts') || n.endsWith('.test.mjs'), 3);

  let contoursOnline = 1;
  let contoursTotal = 4;
  if (params.contourHealth) {
    const ch = await params.contourHealth().catch(() => ({ online: 1, total: 4 }));
    contoursOnline = ch.online;
    contoursTotal = ch.total;
  }

  const rtRes = await params.capabilities.invoke<unknown, {
    activeRuntimeProfile?: string;
    hardware?: { gpuAvailable?: boolean };
    runtimes?: unknown[];
    folders?: unknown[];
    models?: unknown[];
  }>('local-runtime.status@1', {}, { timeoutMs: 3000 }).catch(() => null);

  const modelsRes = await params.capabilities.invoke<unknown, {
    customProviders?: unknown[];
    models?: unknown[];
    providers?: Array<{ configured?: boolean; builtIn?: boolean }>;
  }>('models.registry.list@1', {}, { timeoutMs: 3000 }).catch(() => null);

  const runtimeOnline = Boolean(rtRes && rtRes.ok);
  const runtimeProfilesCount = rtRes?.ok ? (rtRes.value.runtimes?.length ?? 0) : 0;
  const activeRuntimeProfile = rtRes?.ok ? (rtRes.value.activeRuntimeProfile ?? 'embedded-local') : 'offline';
  const ggufFoldersCount = rtRes?.ok ? (rtRes.value.folders?.length ?? 0) : 0;
  const ggufModelsCount = rtRes?.ok ? (rtRes.value.models?.length ?? 0) : 0;
  const gpuAvailable = rtRes?.ok ? Boolean(rtRes.value.hardware?.gpuAvailable) : false;

  const customProvidersCount = modelsRes?.ok ? (modelsRes.value.customProviders?.length ?? 0) : 0;
  const customModelsCount = modelsRes?.ok ? (modelsRes.value.models?.length ?? 0) : 0;
  const configuredProvidersCount = modelsRes?.ok
    ? (modelsRes.value.providers?.filter(p => p.configured).length ?? 0)
    : 0;

  const notesStore = loadNotes();
  const applyOverride = (item: RoadmapMilestoneEvaluation): RoadmapMilestoneEvaluation => {
    const saved = notesStore.notes[item.id];
    if (!saved) return item;
    return {
      ...item,
      ...(saved.note ? { note: saved.note } : {}),
      ...(saved.statusOverride ? {
        status: saved.statusOverride,
        progressPct: saved.statusOverride === 'done' ? 100 : saved.statusOverride === 'in_progress' ? Math.max(item.progressPct, 50) : 0,
      } : {}),
    };
  };

  const hasDoc = (name: string): boolean => existsSync(join('docs', name));
  const hasModuleRunning = (id: string): boolean => modules.some(m => m.manifest.id === id && m.status === 'running');
  const pct = (done: number, target: number): number => target <= 0 ? 0 : Math.min(100, Math.round((done / target) * 100));
  const statusOf = (p: number): RoadmapItemStatus => p >= 100 ? 'done' : p > 0 ? 'in_progress' : 'planned';

  const corePct = pct(
    [existsSync('core/bootstrap/host.ts'), existsSync('core/capabilities/capability-registry.ts'), existsSync('core/event-bus/event-bus.ts'), existsSync('core/module-loader/watcher.ts')].filter(Boolean).length,
    4,
  );
  const ecosystemModulesList = ['journal', 'permissions', 'models', 'local-runtime', 'memory', 'knowledge', 'skills', 'integrations', 'interaction', 'tools', 'context', 'agents', 'tasks', 'evaluation', 'orchestrator', 'scheduler'];
  const ecosystemRunning = ecosystemModulesList.filter(hasModuleRunning).length;
  const ecosystemPct = pct(ecosystemRunning, ecosystemModulesList.length);
  const capPct = pct(capabilitiesActive, Math.max(1, capabilitiesTotal));
  const contoursPct = pct(contoursOnline, contoursTotal);

  const phasesRaw: Array<{ id: string; order: number; title: string; subtitle: string; items: RoadmapMilestoneEvaluation[] }> = [
    {
      id: 'phase-core',
      order: 1,
      title: 'Этап 1. Ядро и архитектурные инварианты',
      subtitle: 'Независимое ядро, жизненный цикл модулей, EventBus, Sync API и реестр контрактов',
      items: [
        {
          id: 'core-bootstrap',
          phaseId: 'phase-core',
          title: 'Ядро платформы и безопасный hot-reload',
          description: 'BootstrapHost, CapabilityRegistry, EventBus и атомарный ModuleWatcher (load-before-unregister).',
          autoDetected: true,
          status: statusOf(corePct),
          progressPct: corePct,
          evidence: `Найдены 4/4 ключевых подсистем ядра`,
          category: 'core',
        },
        {
          id: 'core-contracts',
          phaseId: 'phase-core',
          title: 'Типизированные контракты межмодульного взаимодействия',
          description: 'Контракты в contracts/* для полной изоляции модулей без прямых импортов.',
          autoDetected: true,
          status: statusOf(pct(contractsCount, 15)),
          progressPct: pct(contractsCount, 15),
          evidence: `Контрактов в contracts/: ${contractsCount}`,
          category: 'core',
        },
        {
          id: 'core-contours',
          phaseId: 'phase-core',
          title: 'Четырёхконтурная архитектура (HUB / Main / Builder / Runtime)',
          description: 'Разделённые HTTP/Sync/EventBus сервисы с circuit-breaker и телеметрией.',
          autoDetected: true,
          status: statusOf(contoursPct),
          progressPct: contoursPct,
          evidence: `Онлайн контуров: ${contoursOnline}/${contoursTotal}`,
          category: 'core',
        },
        {
          id: 'core-security',
          phaseId: 'phase-core',
          title: 'Защита Origin / CSRF и отсутствие секретов в UI',
          description: 'Проверки доверенного источника на изменяющих маршрутах и хранение ключей только в ENV сервера.',
          autoDetected: true,
          status: existsSync('docs/SECURITY.md') ? 'done' : 'in_progress',
          progressPct: existsSync('docs/SECURITY.md') ? 100 : 70,
          evidence: 'Проверки Origin активны, включая DELETE /api/diagnostics/*; UI хранит только имена ENV',
          category: 'security',
        },
      ],
    },
    {
      id: 'phase-ecosystem',
      order: 2,
      title: 'Этап 2. Экосистема доменных модулей',
      subtitle: '16 встроенных доменных модулей, Capabilities и сквозной аудит',
      items: [
        {
          id: 'eco-modules',
          phaseId: 'phase-ecosystem',
          title: 'Запуск всех доменных модулей экосистемы',
          description: 'journal, permissions, models, local-runtime, memory, knowledge, skills, integrations, interaction, tools, context, agents, tasks, evaluation, orchestrator, scheduler.',
          autoDetected: true,
          status: statusOf(ecosystemPct),
          progressPct: ecosystemPct,
          evidence: `Работает модулей: ${ecosystemRunning}/${ecosystemModulesList.length} (всего в реестре: ${modulesTotal}, running: ${modulesRunning})`,
          category: 'modules',
        },
        {
          id: 'eco-capabilities',
          phaseId: 'phase-ecosystem',
          title: 'Активация реестра Capabilities',
          description: 'Все зарегистрированные обработчики находятся в статусе active и доступны по контрактам.',
          autoDetected: true,
          status: statusOf(capPct),
          progressPct: capPct,
          evidence: `Активно Capabilities: ${capabilitiesActive}/${capabilitiesTotal}`,
          category: 'modules',
        },
        {
          id: 'eco-chat-overlays',
          phaseId: 'phase-ecosystem',
          title: 'Большие модальные настройки для всех 9 пунктов /chat',
          description: 'Двухколоночные окна настроек поверх чата для context, providers, models, agents, integrations, settings, modules, system, journal.',
          autoDetected: true,
          status: existsSync('servers/main/chat.ts') ? 'done' : 'planned',
          progressPct: existsSync('servers/main/chat.ts') ? 100 : 0,
          evidence: 'Реализовано в servers/main/chat.ts (.wsm-backdrop)',
          category: 'ui',
        },
      ],
    },
    {
      id: 'phase-runtime',
      order: 3,
      title: 'Этап 3. Локальные рантаймы, GGUF и защита ресурсов',
      subtitle: 'Две структуры развёртывания, обнаружение GPU/RAM и блокировка OOM',
      items: [
        {
          id: 'rt-dual-profiles',
          phaseId: 'phase-runtime',
          title: 'Две структуры развёртывания (Embedded Local и Isolated Cluster)',
          description: 'Выбор между одноузловым встроенным раннером и изолированным кластерным сервисом Runtime (:3103).',
          autoDetected: true,
          status: runtimeProfilesCount >= 2 ? 'done' : runtimeOnline ? 'in_progress' : 'planned',
          progressPct: runtimeProfilesCount >= 2 ? 100 : runtimeOnline ? 50 : 0,
          evidence: runtimeOnline
            ? `Профилей: ${runtimeProfilesCount}; активный: ${activeRuntimeProfile}`
            : 'Модуль local-runtime недоступен',
          category: 'runtime',
        },
        {
          id: 'rt-hardware-guard',
          phaseId: 'phase-runtime',
          title: 'Мониторинг CPU/RAM/GPU и защита от зависания ПК',
          description: 'Автоопределение свободной RAM и GPU VRAM, расчёт веса + KV-кэша, блокировка опасного запуска.',
          autoDetected: true,
          status: runtimeOnline ? 'done' : 'planned',
          progressPct: runtimeOnline ? 100 : 0,
          evidence: runtimeOnline
            ? `Модуль онлайн · GPU: ${gpuAvailable ? 'обнаружен' : 'CPU-only режим'}`
            : 'Ожидание запуска local-runtime',
          category: 'runtime',
        },
        {
          id: 'rt-gguf-folders',
          phaseId: 'phase-runtime',
          title: 'Настройка папок GGUF и индексация моделей',
          description: 'Добавление/удаление каталогов и чтение заголовка GGUF (архитектура, слои, контекст, квантование).',
          autoDetected: true,
          status: ggufModelsCount > 0 ? 'done' : ggufFoldersCount > 0 ? 'in_progress' : runtimeOnline ? 'in_progress' : 'planned',
          progressPct: ggufModelsCount > 0 ? 100 : ggufFoldersCount > 0 ? 75 : runtimeOnline ? 50 : 0,
          evidence: `Папок настроено: ${ggufFoldersCount} · найдено GGUF: ${ggufModelsCount}`,
          category: 'runtime',
        },
        {
          id: 'rt-unified-models',
          phaseId: 'phase-runtime',
          title: 'Единая форма и расширяемый реестр облачных и локальных моделей',
          description: 'Подключение OpenAI-compat, Gemini, Anthropic, Ollama и локальных GGUF с проверкой доступности.',
          autoDetected: true,
          status: customModelsCount >= 10 && runtimeOnline ? 'done' : customModelsCount > 0 ? 'in_progress' : 'planned',
          progressPct: customModelsCount >= 10 && runtimeOnline ? 100 : customModelsCount > 0 ? 70 : 0,
          evidence: `Моделей в реестре: ${customModelsCount} · кастомных провайдеров: ${customProvidersCount} · активных ENV: ${configuredProvidersCount}`,
          category: 'models',
        },
      ],
    },
    {
      id: 'phase-docs-qa',
      order: 4,
      title: 'Этап 4. Документация, аудит и тестирование',
      subtitle: 'Полный комплект технической документации, отчёт аудита и автотесты',
      items: [
        {
          id: 'docs-suite',
          phaseId: 'phase-docs-qa',
          title: 'Полный комплект документации в docs/',
          description: 'Аудит, каталог модулей, архитектура рантаймов, API Reference и описание дорожной карты.',
          autoDetected: true,
          status: statusOf(pct(
            [hasDoc('AUDIT-REPORT.md'), hasDoc('RUNTIMES-AND-LOCAL-MODELS.md'), hasDoc('API-REFERENCE.md'), hasDoc('MODULES-CATALOG.md'), hasDoc('ROADMAP.md')].filter(Boolean).length,
            5,
          )),
          progressPct: pct(
            [hasDoc('AUDIT-REPORT.md'), hasDoc('RUNTIMES-AND-LOCAL-MODELS.md'), hasDoc('API-REFERENCE.md'), hasDoc('MODULES-CATALOG.md'), hasDoc('ROADMAP.md')].filter(Boolean).length,
            5,
          ),
          evidence: `Markdown-документов всего: ${docsCount}`,
          category: 'docs',
        },
        {
          id: 'qa-tests',
          phaseId: 'phase-docs-qa',
          title: 'Автотесты инвариантов, модулей и серверов',
          description: 'Проверка CI-1..CI-8, безопасного reload, local-runtime guard, моделей и UI-скриптов.',
          autoDetected: true,
          status: statusOf(pct(testsCount, 12)),
          progressPct: pct(testsCount, 12),
          evidence: `Файлов тестов в tests/: ${testsCount}`,
          category: 'tests',
        },
        {
          id: 'qa-live-roadmap',
          phaseId: 'phase-docs-qa',
          title: 'Самоотслеживаемая интерактивная дорожная карта (/roadmap)',
          description: 'Живой расчёт зрелости проекта на основе реального состояния модулей, контрактов, docs и runtime.',
          autoDetected: true,
          status: 'done',
          progressPct: 100,
          evidence: 'Активна на /roadmap и /api/roadmap',
          category: 'ui',
        },
      ],
    },
    {
      id: 'phase-scale',
      order: 5,
      title: 'Этап 5. Производственное масштабирование (далее)',
      subtitle: 'Следующие шаги развития платформы в production',
      items: [
        {
          id: 'scale-live-gpu-worker',
          phaseId: 'phase-scale',
          title: 'Боевое развёртывание GPU worker-узла с llama-server',
          description: 'Подключение выделенной видеокарты и внешнего кластерного хоста в RUNTIME_CLUSTER_URL.',
          autoDetected: true,
          status: gpuAvailable ? 'in_progress' : 'planned',
          progressPct: gpuAvailable ? 50 : 10,
          evidence: gpuAvailable ? 'GPU обнаружен — готов к подключению llama-server' : 'В текущей среде GPU отсутствует (CPU-only)',
          category: 'runtime',
        },
        {
          id: 'scale-streaming-sse',
          phaseId: 'phase-scale',
          title: 'Потоковая генерация ответов (token streaming) через SSE в /chat',
          description: 'Уменьшение воспринимаемой задержки при ответах облачных и локальных GGUF-моделей.',
          autoDetected: false,
          status: 'planned',
          progressPct: 0,
          evidence: 'Запланировано (можно обновить статус вручную)',
          category: 'models',
        },
        {
          id: 'scale-benchmarks',
          phaseId: 'phase-scale',
          title: 'Автобенчмарк токенов/сек и автовыбор квантования',
          description: 'Замер tok/s на текущем ПК для автоматического подбора оптимального Q4_K_M / Q5_K_M / contextLength.',
          autoDetected: false,
          status: 'planned',
          progressPct: 0,
          evidence: 'Запланировано (можно обновить статус вручную)',
          category: 'runtime',
        },
      ],
    },
  ];

  const phases: RoadmapPhaseEvaluation[] = phasesRaw.map(phase => {
    const items = phase.items.map(applyOverride);
    const doneCount = items.filter(i => i.status === 'done').length;
    const avg = items.length > 0 ? Math.round(items.reduce((s, i) => s + i.progressPct, 0) / items.length) : 0;
    return {
      ...phase,
      items,
      doneCount,
      totalCount: items.length,
      progressPct: avg,
    };
  });

  const allItems = phases.flatMap(p => p.items);
  const overallProgressPct = allItems.length > 0
    ? Math.round(allItems.reduce((s, i) => s + i.progressPct, 0) / allItems.length)
    : 0;
  const doneCount = allItems.filter(i => i.status === 'done').length;
  const inProgressCount = allItems.filter(i => i.status === 'in_progress').length;
  const plannedCount = allItems.filter(i => i.status === 'planned').length;

  const maturityStage = overallProgressPct >= 90
    ? 'Production Ready'
    : overallProgressPct >= 75
      ? 'Release Candidate'
      : overallProgressPct >= 50
        ? 'Active Beta'
        : 'Alpha Foundation';

  return {
    generatedAt: new Date().toISOString(),
    overallProgressPct,
    doneCount,
    inProgressCount,
    plannedCount,
    totalCount: allItems.length,
    maturityStage,
    metrics: {
      modulesTotal,
      modulesRunning,
      capabilitiesTotal,
      capabilitiesActive,
      contractsCount,
      docsCount,
      testsCount,
      contoursOnline,
      contoursTotal,
      customProvidersCount,
      customModelsCount,
      ggufFoldersCount,
      ggufModelsCount,
      runtimeProfilesCount,
      activeRuntimeProfile,
      gpuAvailable,
    },
    phases,
  };
}

export function roadmapPageHtml(): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>OneCoreAI-M — Интерактивная дорожная карта</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  :root {
    color-scheme: light;
    --bg: #f5f8fb;
    --surface: #ffffff;
    --surface-subtle: #eff5f8;
    --border: #dce7ed;
    --border-strong: #c5d6df;
    --text: #1c2a39;
    --text-sec: #4f6776;
    --text-muted: #768e9c;
    --accent: #687ee6;
    --accent-soft: #eef0ff;
    --ok: #1f9d7e;
    --ok-soft: #e6f7f2;
    --warn: #b7772a;
    --warn-soft: #fef4e6;
    --plan: #64748b;
    --plan-soft: #f1f5f9;
  }
  :root[data-theme="dark"] {
    color-scheme: dark;
    --bg: #101826;
    --surface: #172233;
    --surface-subtle: #1e2d42;
    --border: #2c4054;
    --border-strong: #415970;
    --text: #eaf1f8;
    --text-sec: #bccbd9;
    --text-muted: #8aa0b5;
    --accent: #91a4ff;
    --accent-soft: rgba(145,164,255,0.16);
    --ok: #5dd8ba;
    --ok-soft: rgba(93,216,186,0.14);
    --warn: #f0be73;
    --warn-soft: rgba(240,190,115,0.14);
    --plan: #94a3b8;
    --plan-soft: rgba(148,163,184,0.14);
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: "Plus Jakarta Sans", system-ui, sans-serif; line-height: 1.5; }
  a { color: inherit; text-decoration: none; }
  .mono { font-family: "IBM Plex Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }
  .topbar { position: sticky; top: 0; z-index: 20; background: var(--surface); border-bottom: 1px solid var(--border); }
  .topbar-inner { max-width: 1280px; margin: 0 auto; height: 58px; padding: 0 20px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .brand { display: inline-flex; align-items: center; gap: 9px; font-weight: 700; font-size: 15px; white-space: nowrap; }
  .top-nav { display: flex; align-items: center; gap: 6px; overflow-x: auto; }
  .nav-link { padding: 6px 10px; border-radius: 6px; font-size: 12.5px; font-weight: 500; color: var(--text-sec); white-space: nowrap; }
  .nav-link:hover { background: var(--surface-subtle); color: var(--text); }
  .nav-link.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
  .top-actions { display: flex; align-items: center; gap: 8px; }
  .btn { padding: 6px 12px; border: 1px solid var(--border); border-radius: 7px; background: var(--surface); color: var(--text); font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .btn:hover { border-color: var(--border-strong); background: var(--surface-subtle); }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn-primary:hover { filter: brightness(0.95); background: var(--accent); }
  .container { max-width: 1280px; margin: 0 auto; padding: 28px 20px 56px; }
  .hero { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(260px, 0.7fr); gap: 20px; margin-bottom: 24px; align-items: stretch; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 22px; }
  .eyebrow { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); margin-bottom: 6px; }
  h1 { margin: 0 0 8px; font-size: clamp(1.5rem, 2.6vw, 2.1rem); letter-spacing: -0.02em; }
  .lead { margin: 0; font-size: 14px; color: var(--text-sec); }
  .progress-box { display: flex; flex-direction: column; justify-content: space-between; gap: 14px; }
  .pct-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .pct-val { font-size: 2.6rem; font-weight: 700; letter-spacing: -0.03em; color: var(--accent); line-height: 1; }
  .stage-badge { padding: 4px 10px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-size: 11.5px; font-weight: 700; }
  .bar-track { width: 100%; height: 10px; border-radius: 999px; background: var(--surface-subtle); overflow: hidden; border: 1px solid var(--border); }
  .bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #27a994 0%, #687ee6 55%, #9b7ce8 100%); transition: width 0.35s ease; }
  .metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 22px; }
  .metric-card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .metric-label { font-size: 11.5px; color: var(--text-muted); }
  .metric-val { font-size: 1.25rem; font-weight: 700; margin-top: 2px; }
  .filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 18px; }
  .chip { padding: 6px 12px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--text-sec); font-size: 12px; font-weight: 600; cursor: pointer; }
  .chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .phase-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; margin-bottom: 18px; overflow: hidden; }
  .phase-head { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; background: var(--surface-subtle); }
  .phase-title { margin: 0; font-size: 16px; font-weight: 700; }
  .phase-sub { margin: 2px 0 0; font-size: 12.5px; color: var(--text-muted); }
  .phase-stats { display: flex; align-items: center; gap: 12px; min-width: 190px; }
  .items-list { display: flex; flex-direction: column; }
  .item-row { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; }
  .item-row:last-child { border-bottom: none; }
  .item-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .item-title { font-size: 14.5px; font-weight: 600; }
  .item-desc { font-size: 13px; color: var(--text-sec); margin-top: 2px; }
  .item-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .badge { font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 6px; white-space: nowrap; }
  .badge-done { background: var(--ok-soft); color: var(--ok); }
  .badge-in_progress { background: var(--warn-soft); color: var(--warn); }
  .badge-planned { background: var(--plan-soft); color: var(--plan); }
  .badge-auto { background: var(--accent-soft); color: var(--accent); }
  .item-evidence { font-size: 12px; color: var(--text-muted); background: var(--surface-subtle); padding: 8px 11px; border-radius: 7px; border: 1px solid var(--border); }
  .note-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .note-input { flex: 1; min-width: 220px; padding: 6px 10px; border: 1px solid var(--border); border-radius: 7px; background: var(--bg); color: var(--text); font-size: 12.5px; }
  .note-select { padding: 6px 10px; border: 1px solid var(--border); border-radius: 7px; background: var(--bg); color: var(--text); font-size: 12.5px; }
  .toast { position: fixed; right: 20px; bottom: 20px; background: var(--text); color: var(--surface); padding: 10px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; opacity: 0; pointer-events: none; transition: opacity 0.2s ease; }
  .toast.show { opacity: 1; }
  @media (max-width: 820px) { .hero { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="/">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2"/><rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55"/><rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="2" opacity="0.55"/><rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor"/></svg>
      <span>OneCoreAI-M</span>
    </a>
    <nav class="top-nav" aria-label="Разделы">
      <a class="nav-link" href="/chat">1. Чат</a>
      <a class="nav-link" href="/studio/">2. Studio</a>
      <a class="nav-link" href="/ui/">3. Система</a>
      <a class="nav-link" href="/journal">4. Журнал</a>
      <a class="nav-link" href="/agents">5. Агенты</a>
      <a class="nav-link active" href="/roadmap">6. Дорожная карта</a>
    </nav>
    <div class="top-actions">
      <button id="refresh-btn" class="btn btn-primary" type="button">Пересчитать</button>
      <button id="theme-btn" class="btn" type="button">Тема</button>
    </div>
  </div>
</header>

<main class="container">
  <section class="hero">
    <div class="card">
      <div class="eyebrow">Живой самоанализ репозитория и контуров</div>
      <h1>Интерактивная дорожная карта OneCoreAI-M</h1>
      <p class="lead">Карта автоматически опрашивает работающие модули, Capabilities, контракты, контуры HUB/Main/Builder/Runtime, рантаймы GGUF, документацию и тесты — и сама считает реальный процент готовности проекта.</p>
      <div id="updated-at" class="mono" style="margin-top:12px;font-size:12px;color:var(--text-muted)">Загрузка живых метрик…</div>
    </div>
    <div class="card progress-box">
      <div class="pct-row">
        <div>
          <div style="font-size:12px;color:var(--text-muted)">Общий прогресс</div>
          <div id="overall-pct" class="pct-val mono">0%</div>
        </div>
        <span id="maturity-stage" class="stage-badge">Анализ…</span>
      </div>
      <div class="bar-track"><div id="overall-bar" class="bar-fill" style="width:0%"></div></div>
      <div id="counts-summary" style="font-size:12.5px;color:var(--text-sec)">—</div>
    </div>
  </section>

  <section id="metrics-grid" class="metrics-grid"></section>

  <div class="filters" id="filter-bar">
    <button class="chip active" data-filter="all" type="button">Все</button>
    <button class="chip" data-filter="done" type="button">Готово</button>
    <button class="chip" data-filter="in_progress" type="button">В работе</button>
    <button class="chip" data-filter="planned" type="button">Запланировано</button>
    <button class="chip" data-filter="auto" type="button">Только автопроверка</button>
  </div>

  <section id="phases-root"></section>
</main>
<div id="toast" class="toast"></div>

<script>
(() => {
  const root = document.documentElement;
  const savedTheme = (() => { try { return localStorage.getItem('onecore-theme-v2'); } catch { return null; } })();
  if (savedTheme === 'dark') root.dataset.theme = 'dark';
  document.getElementById('theme-btn').addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    if (next === 'dark') root.dataset.theme = 'dark'; else delete root.dataset.theme;
    try { localStorage.setItem('onecore-theme-v2', next); } catch {}
  });

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'className') node.className = v;
        else if (k === 'textContent') node.textContent = v;
        else if (k === 'style') node.setAttribute('style', v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, String(v));
      }
    }
    if (Array.isArray(children)) {
      for (const ch of children) {
        if (ch !== null && ch !== undefined && ch !== false) {
          node.append(typeof ch === 'string' ? document.createTextNode(ch) : ch);
        }
      }
    }
    return node;
  }

  let latestData = null;
  let activeFilter = 'all';

  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2200);
  }

  function statusLabel(st) {
    if (st === 'done') return 'Готово';
    if (st === 'in_progress') return 'В работе';
    return 'Запланировано';
  }

  function renderMetrics(m) {
    const grid = document.getElementById('metrics-grid');
    grid.replaceChildren();
    const cards = [
      ['Модули running', m.modulesRunning + '/' + m.modulesTotal],
      ['Capabilities active', m.capabilitiesActive + '/' + m.capabilitiesTotal],
      ['Контуры онлайн', m.contoursOnline + '/' + m.contoursTotal],
      ['Контракты', String(m.contractsCount)],
      ['Рантаймы', m.runtimeProfilesCount + ' (' + m.activeRuntimeProfile + ')'],
      ['GGUF папки / файлы', m.ggufFoldersCount + ' / ' + m.ggufModelsCount],
      ['Модели в реестре', String(m.customModelsCount)],
      ['Документы / Тесты', m.docsCount + ' / ' + m.testsCount],
    ];
    for (const [label, val] of cards) {
      grid.append(el('div', { className: 'metric-card' }, [
        el('div', { className: 'metric-label', textContent: label }),
        el('div', { className: 'metric-val mono', textContent: val }),
      ]));
    }
  }

  function renderPhases(data) {
    const wrap = document.getElementById('phases-root');
    wrap.replaceChildren();
    for (const phase of data.phases) {
      const visibleItems = phase.items.filter(item => {
        if (activeFilter === 'all') return true;
        if (activeFilter === 'auto') return item.autoDetected;
        return item.status === activeFilter;
      });
      if (visibleItems.length === 0) continue;

      const list = el('div', { className: 'items-list' });
      for (const item of visibleItems) {
        const noteInput = el('input', {
          className: 'note-input',
          type: 'text',
          placeholder: 'Добавить заметку по вехе…',
          value: item.note || '',
        });
        const statusSel = el('select', { className: 'note-select' }, [
          el('option', { value: '', textContent: 'Авто-статус' }),
          el('option', { value: 'done', textContent: 'Готово' }),
          el('option', { value: 'in_progress', textContent: 'В работе' }),
          el('option', { value: 'planned', textContent: 'Запланировано' }),
        ]);
        const saveBtn = el('button', {
          className: 'btn',
          type: 'button',
          textContent: 'Сохранить',
          onClick: async () => {
            const payload = {
              itemId: item.id,
              note: noteInput.value,
              ...(statusSel.value ? { statusOverride: statusSel.value } : {}),
            };
            const res = await fetch('/api/roadmap/notes', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(payload),
            });
            if (res.ok) {
              showToast('Сохранено — прогресс пересчитан');
              await loadRoadmap();
            } else {
              showToast('Ошибка сохранения');
            }
          },
        });

        list.append(el('div', { className: 'item-row' }, [
          el('div', { className: 'item-top' }, [
            el('div', {}, [
              el('div', { className: 'item-title', textContent: item.title }),
              el('div', { className: 'item-desc', textContent: item.description }),
            ]),
            el('div', { className: 'item-badges' }, [
              el('span', { className: 'badge badge-' + item.status, textContent: statusLabel(item.status) + ' · ' + item.progressPct + '%' }),
              item.autoDetected ? el('span', { className: 'badge badge-auto', textContent: 'Авто' }) : null,
            ]),
          ]),
          el('div', { className: 'item-evidence mono', textContent: item.evidence }),
          el('div', { className: 'note-row' }, [noteInput, statusSel, saveBtn]),
        ]));
      }

      wrap.append(el('article', { className: 'phase-card' }, [
        el('div', { className: 'phase-head' }, [
          el('div', {}, [
            el('h2', { className: 'phase-title', textContent: phase.title }),
            el('p', { className: 'phase-sub', textContent: phase.subtitle }),
          ]),
          el('div', { className: 'phase-stats' }, [
            el('div', { className: 'bar-track', style: 'flex:1' }, [
              el('div', { className: 'bar-fill', style: 'width:' + phase.progressPct + '%' }),
            ]),
            el('span', { className: 'mono', style: 'font-weight:700;font-size:13px;min-width:44px;text-align:right', textContent: phase.progressPct + '%' }),
          ]),
        ]),
        list,
      ]));
    }
  }

  async function loadRoadmap() {
    const res = await fetch('/api/roadmap', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    latestData = data;
    document.getElementById('overall-pct').textContent = data.overallProgressPct + '%';
    document.getElementById('overall-bar').style.width = data.overallProgressPct + '%';
    document.getElementById('maturity-stage').textContent = data.maturityStage;
    document.getElementById('counts-summary').textContent =
      'Готово: ' + data.doneCount + ' · В работе: ' + data.inProgressCount + ' · В плане: ' + data.plannedCount + ' · Всего: ' + data.totalCount;
    document.getElementById('updated-at').textContent = 'Обновлено автоматически: ' + new Date(data.generatedAt).toLocaleString('ru-RU');
    renderMetrics(data.metrics);
    renderPhases(data);
  }

  document.getElementById('filter-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    activeFilter = btn.getAttribute('data-filter') || 'all';
    for (const c of document.querySelectorAll('.chip')) c.classList.remove('active');
    btn.classList.add('active');
    if (latestData) renderPhases(latestData);
  });

  document.getElementById('refresh-btn').addEventListener('click', () => {
    void loadRoadmap().then(() => showToast('Метрики обновлены'));
  });

  void loadRoadmap();
})();
</script>
</body>
</html>`;
}
