import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Layers, ZoomIn, ZoomOut } from 'lucide-react';
import type { MonitoredServiceId, RegisteredModule } from '../api/diagnostics';
import { DIRECTION_CATALOG, inferModuleDirection } from '../api/modules';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import { formatMs, mapModuleStatusToCanonical, type CanonicalState } from '../utils/format';

type ArchMode = 'as-is' | 'to-be' | 'compare';

type SelectedArchNode =
  | { kind: 'process'; id: MonitoredServiceId }
  | { kind: 'core'; id: string }
  | { kind: 'module'; id: string }
  | { kind: 'planned'; id: string }
  | { kind: 'edge'; index: number };

interface CoreSubsystemSpec {
  id: string;
  label: string;
  mechanism: string;
  status: CanonicalState;
  detail: string;
}

const AS_IS_CORE_SUBSYSTEMS: CoreSubsystemSpec[] = [
  {
    id: 'core.host',
    label: 'BootstrapHost & Dependency Planner',
    mechanism: 'planModuleLaunch + lifecycle',
    status: 'Implemented',
    detail: 'Топологический запуск модулей, rollback при сбое, периодический HealthMonitor.',
  },
  {
    id: 'core.registries',
    label: 'ModuleRegistry & CapabilityRegistry',
    mechanism: 'Единый реестр модулей и контрактов',
    status: 'Implemented',
    detail: 'Регистрация манифестов, статусов, capability-адресов и PolicyGate при вызове.',
  },
  {
    id: 'core.comms',
    label: 'EventBus, HTTP Relay & SyncApi',
    mechanism: 'Контрактные события и RPC',
    status: 'Implemented',
    detail: 'Валидация EventEnvelope/SyncApi, SSE трансляция и ретрансляция между контурами.',
  },
  {
    id: 'core.isolation',
    label: 'ErrorBoundary, CircuitBreaker & Storage',
    mechanism: 'Shared / Worker / Process + StateStore',
    status: 'Implemented',
    detail: 'Изоляция исполнения, circuit breakers на контуры, изолированные ConfigProvider и StateStore.',
  },
];

const COMPARISON_MATRIX: Array<{
  area: string;
  asIsState: 'Implemented' | 'Partial' | 'Missing';
  asIsNote: string;
  toBeTarget: string;
}> = [
  {
    area: 'Ядро платформы (Registry, Capabilities, Lifecycle, Planner, EventBus, StateStore, PolicyGate)',
    asIsState: 'Implemented',
    asIsNote: 'Работает в Main и покрыто модульными/серверными тестами',
    toBeTarget: 'Полная изоляция и hot-reload без перезапуска ядра',
  },
  {
    area: '5 серверных контуров (Main :3101, HUB :3100, Builder :3102, Runtime :3103, Preview Proxy)',
    asIsState: 'Implemented',
    asIsNote: 'Запускаются как отдельные HTTP-процессы с /health, /process, /api/sync и EventRelay',
    toBeTarget: 'Распределённое исполнение доменных модулей по целевым контурам',
  },
  {
    area: 'Системные и базовые модули (system.diagnostics, journal)',
    asIsState: 'Implemented',
    asIsNote: 'Зарегистрированы и работают (system.diagnostics@1, journal.record@1, journal.query@1)',
    toBeTarget: 'Расширение системными адаптерами телеметрии и аудита',
  },
  {
    area: 'Направления (DirectionRegistry) и загрузка плагинов',
    asIsState: 'Partial',
    asIsNote: '7 направлений определены, поддерживается загрузка и watch плагинов из modules/',
    toBeTarget: 'Наполненные доменные каталоги для каждого направления',
  },
  {
    area: 'HUB (сессии, checkpoints, recovery, контекст разговоров)',
    asIsState: 'Implemented',
    asIsNote: 'Персистентный HubSessionStore на диске + API сессий, чекпоинтов и восстановления',
    toBeTarget: 'Постоянная координация живых агентов и оркестратора',
  },
  {
    area: 'Доменные модули (Agents, Models & Routing, Tools, Orchestration, Knowledge, Memory)',
    asIsState: 'Missing',
    asIsNote: 'В текущем AS-IS базовые модули этих направлений не загружены (0 по умолчанию)',
    toBeTarget: 'Подключённые провайдеры моделей, агенты, инструменты, память и база знаний',
  },
];

export function Architecture(): ReactNode {
  const {
    processes,
    status,
    topology,
    capabilities,
    communications,
    launchPlan,
    navigateTo,
  } = usePlatform();

  const [mode, setMode] = useState<ArchMode>('as-is');
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<SelectedArchNode>({ kind: 'process', id: 'main' });

  const modules = status?.modules ?? [];

  const topologyLinks = useMemo(() => topology?.links ?? [], [topology]);

  const plannedDirections = useMemo(() => {
    const loadedDirs = new Set(modules.map((m) => inferModuleDirection(m)).filter(Boolean));
    return DIRECTION_CATALOG.filter((d) => !loadedDirs.has(d.id));
  }, [modules]);

  const processLayout = useMemo(() => {
    const ids: MonitoredServiceId[] = ['preview-proxy', 'main', 'hub', 'builder', 'runtime'];
    return ids.map((svc, idx) => {
      const proc = processes.find((p) => p.service === svc);
      return {
        id: svc,
        x: 40 + idx * 188,
        y: 28,
        proc,
      };
    });
  }, [processes]);

  const coreLayout = useMemo(
    () =>
      AS_IS_CORE_SUBSYSTEMS.map((item, idx) => ({
        ...item,
        x: 40 + idx * 235,
        y: 158,
      })),
    [],
  );

  const moduleLayout = useMemo(() => {
    const realNodes = modules.map((mod, idx) => ({
      kind: 'module' as const,
      id: mod.manifest.id,
      mod,
      x: 40 + (idx % 4) * 235,
      y: 292 + Math.floor(idx / 4) * 96,
    }));

    if (mode === 'as-is') {
      return { realNodes, plannedNodes: [] as Array<{ id: string; label: string; target: string; x: number; y: number }> };
    }

    const baseRow = Math.max(1, Math.ceil(realNodes.length / 4));
    const plannedNodes = plannedDirections.map((dir, idx) => ({
      id: `planned.${dir.id}`,
      label: `${dir.label} (${dir.id})`,
      target: dir.targetService,
      x: 40 + (idx % 4) * 235,
      y: 292 + (baseRow + Math.floor(idx / 4)) * 96,
    }));
    return { realNodes, plannedNodes };
  }, [modules, plannedDirections, mode]);

  const svgHeight = useMemo(() => {
    const totalModuleRows = Math.max(
      1,
      Math.ceil(modules.length / 4) + (mode !== 'as-is' ? Math.ceil(plannedDirections.length / 4) : 0),
    );
    return Math.max(410, 310 + totalModuleRows * 96);
  }, [modules.length, plannedDirections.length, mode]);

  const selectedModule: RegisteredModule | undefined =
    selected.kind === 'module'
      ? modules.find((m) => m.manifest.id === selected.id)
      : undefined;

  const selectedProcess =
    selected.kind === 'process'
      ? processes.find((p) => p.service === selected.id)
      : undefined;

  const selectedCore =
    selected.kind === 'core'
      ? AS_IS_CORE_SUBSYSTEMS.find((c) => c.id === selected.id)
      : undefined;

  const selectedPlanned =
    selected.kind === 'planned'
      ? DIRECTION_CATALOG.find((d) => `planned.${d.id}` === selected.id)
      : undefined;

  const selectedEdge =
    selected.kind === 'edge' ? topologyLinks[selected.index] : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Архитектурная карта платформы
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Интерактивная визуализация реальных процессов, механизмов ядра, модулей и связей (AS-IS vs TO-BE)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5">
            {(
              [
                { id: 'as-is', label: 'AS-IS (Реальность)' },
                { id: 'to-be', label: 'TO-BE (Целевая)' },
                { id: 'compare', label: 'Сравнение AS-IS / TO-BE' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                  mode === opt.id
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {mode !== 'compare' && (
            <div className="inline-flex items-center border border-[var(--border)] rounded-md bg-[var(--surface)]">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))}
                aria-label="Уменьшить масштаб"
                className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}
                aria-label="Увеличить масштаб"
                className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {mode === 'compare' ? (
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Матрица сравнения AS-IS и TO-BE</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Честное сопоставление реально работающей инфраструктуры и целевой доменной архитектуры
              </p>
            </div>
            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
              Модулей в рантайме: {modules.length} · Запланированных направлений без модулей: {plannedDirections.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Компонент / Слой</th>
                  <th className="py-2.5 px-4 font-medium">Статус AS-IS</th>
                  <th className="py-2.5 px-4 font-medium">Фактическое состояние (AS-IS)</th>
                  <th className="py-2.5 px-4 font-medium">Целевое состояние (TO-BE)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {COMPARISON_MATRIX.map((row) => (
                  <tr key={row.area} className="hover:bg-[var(--surface-subtle)]/50">
                    <td className="py-3 px-4 font-medium text-[var(--text)] align-top">{row.area}</td>
                    <td className="py-3 px-4 align-top">
                      <StateBadge
                        state={
                          row.asIsState === 'Implemented'
                            ? 'Implemented'
                            : row.asIsState === 'Partial'
                              ? 'Loaded'
                              : 'Planned'
                        }
                        label={row.asIsState}
                      />
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)] align-top">{row.asIsNote}</td>
                    <td className="py-3 px-4 text-[var(--text-muted)] align-top">{row.toBeTarget}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          {/* Interactive Graph */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Нажмите на любой процесс, подсистему, модуль или связь для инспекции</span>
              </div>
              <div className="flex items-center gap-3 font-mono-tabular">
                <span className="text-[var(--ok)]">● Running / Implemented</span>
                <span className="text-[var(--warn)]">● Degraded / Partial</span>
                <span className="text-[var(--err)]">● Offline / Failed</span>
                {mode === 'to-be' && <span className="text-[var(--text-muted)]">◌ Planned (TO-BE)</span>}
              </div>
            </div>

            <div className="overflow-auto bg-[var(--bg)] p-3">
              <svg
                viewBox={`0 0 980 ${svgHeight}`}
                style={{ width: `${Math.round(980 * zoom)}px`, height: `${Math.round(svgHeight * zoom)}px` }}
                className="block mx-auto select-none"
                role="img"
                aria-label="Архитектурная схема OneCoreAI-M"
              >
                <defs>
                  <marker id="arrow-link" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
                  </marker>
                  <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-strong)" />
                  </marker>
                </defs>

                {/* Layer labels */}
                <text x="16" y="18" fontSize="10" fill="var(--text-muted)" className="font-mono-tabular uppercase">
                  Слой 1 · Серверные процессы (Contours & Proxy)
                </text>
                <text x="16" y="145" fontSize="10" fill="var(--text-muted)" className="font-mono-tabular uppercase">
                  Слой 2 · Инфраструктурное ядро (Core)
                </text>
                <text x="16" y="278" fontSize="10" fill="var(--text-muted)" className="font-mono-tabular uppercase">
                  Слой 3 · Модули в реестре {mode === 'to-be' ? 'и запланированные направления TO-BE' : '(AS-IS)'}
                </text>

                {/* Inter-process lines Preview -> Main -> HUB/Builder/Runtime */}
                {processLayout.map((p) => {
                  if (p.id === 'main') return null;
                  const mainBox = processLayout.find((item) => item.id === 'main')!;
                  const x1 = p.x + 84;
                  const y1 = p.y + 78;
                  const x2 = mainBox.x + 84;
                  const y2 = mainBox.y + 78;
                  const midY = 122;
                  return (
                    <path
                      key={`proc-edge-${p.id}`}
                      d={`M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`}
                      fill="none"
                      stroke={p.proc?.status === 'online' ? 'var(--border-strong)' : 'var(--err)'}
                      strokeWidth="1.25"
                      strokeDasharray={p.proc?.status === 'online' ? undefined : '4 3'}
                    />
                  );
                })}

                {/* Connect Main Process to Core Subsystems */}
                {coreLayout.map((core) => (
                  <line
                    key={`core-link-${core.id}`}
                    x1={processLayout[1]!.x + 84}
                    y1={106}
                    x2={core.x + 106}
                    y2={core.y}
                    stroke="var(--border-strong)"
                    strokeWidth="1.2"
                  />
                ))}

                {/* Connect Real Modules to Core/Process */}
                {moduleLayout.realNodes.map((mNode) => (
                  <line
                    key={`mod-host-link-${mNode.id}`}
                    x1={coreLayout[1]!.x + 106}
                    y1={coreLayout[1]!.y + 74}
                    x2={mNode.x + 106}
                    y2={mNode.y}
                    stroke="var(--border-strong)"
                    strokeWidth="1.2"
                  />
                ))}

                {/* Topology links between modules */}
                {topologyLinks.map((link, idx) => {
                  const fromNode = moduleLayout.realNodes.find((n) => n.id === link.fromModuleId);
                  const toNode = moduleLayout.realNodes.find((n) => n.id === link.toModuleId);
                  if (!fromNode || !toNode) return null;
                  const isSel = selected.kind === 'edge' && selected.index === idx;
                  const x1 = fromNode.x + 212;
                  const y1 = fromNode.y + 36;
                  const x2 = toNode.x;
                  const y2 = toNode.y + 36;
                  return (
                    <g
                      key={`topo-${idx}-${link.fromModuleId}-${link.toModuleId}`}
                      onClick={() => setSelected({ kind: 'edge', index: idx })}
                      className="cursor-pointer"
                    >
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={isSel ? 'var(--accent)' : 'var(--accent)'}
                        strokeWidth={isSel ? 2.4 : 1.6}
                        strokeDasharray={link.kind === 'event' ? '5 3' : undefined}
                        markerEnd="url(#arrow-link)"
                      />
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 6}
                        textAnchor="middle"
                        fontSize="10"
                        fill="var(--accent)"
                        className="font-mono-tabular"
                      >
                        {link.contractName ?? link.eventName ?? link.kind}
                      </text>
                    </g>
                  );
                })}

                {/* Layer 1: Process Nodes */}
                {processLayout.map((node) => {
                  const isSel = selected.kind === 'process' && selected.id === node.id;
                  const online = node.proc?.status === 'online';
                  const statusStroke = online ? 'var(--ok)' : node.proc?.configured ? 'var(--err)' : 'var(--border)';
                  return (
                    <g
                      key={node.id}
                      onClick={() => setSelected({ kind: 'process', id: node.id })}
                      className="cursor-pointer"
                    >
                      <rect
                        x={node.x}
                        y={node.y}
                        width="168"
                        height="78"
                        rx="6"
                        fill="var(--surface)"
                        stroke={isSel ? 'var(--accent)' : statusStroke}
                        strokeWidth={isSel ? 2 : 1.25}
                      />
                      <circle cx={node.x + 14} cy={node.y + 20} r="4" fill={statusStroke} />
                      <text x={node.x + 25} y={node.y + 23} fontSize="12" fontWeight="600" fill="var(--text)">
                        {node.id}
                      </text>
                      <text x={node.x + 14} y={node.y + 44} fontSize="10.5" fill="var(--text-secondary)" className="font-mono-tabular">
                        port: {node.proc?.port ?? 'n/a'} · {node.proc?.status ?? 'unavailable'}
                      </text>
                      <text x={node.x + 14} y={node.y + 62} fontSize="10" fill="var(--text-muted)" className="font-mono-tabular">
                        cb: {node.proc?.circuitBreaker ?? 'n/a'}
                      </text>
                    </g>
                  );
                })}

                {/* Layer 2: Core Subsystems */}
                {coreLayout.map((core) => {
                  const isSel = selected.kind === 'core' && selected.id === core.id;
                  return (
                    <g
                      key={core.id}
                      onClick={() => setSelected({ kind: 'core', id: core.id })}
                      className="cursor-pointer"
                    >
                      <rect
                        x={core.x}
                        y={core.y}
                        width="214"
                        height="74"
                        rx="6"
                        fill="var(--surface)"
                        stroke={isSel ? 'var(--accent)' : 'var(--border)'}
                        strokeWidth={isSel ? 2 : 1.25}
                      />
                      <text x={core.x + 12} y={core.y + 23} fontSize="11.5" fontWeight="600" fill="var(--text)">
                        {core.label.slice(0, 28)}
                      </text>
                      <text x={core.x + 12} y={core.y + 43} fontSize="10" fill="var(--text-muted)" className="font-mono-tabular">
                        {core.mechanism}
                      </text>
                      <text x={core.x + 12} y={core.y + 60} fontSize="10" fill="var(--ok)" className="font-mono-tabular">
                        ● Implemented
                      </text>
                    </g>
                  );
                })}

                {/* Layer 3: Real Modules */}
                {moduleLayout.realNodes.map((mNode) => {
                  const isSel = selected.kind === 'module' && selected.id === mNode.id;
                  const mod = mNode.mod;
                  const toneColor =
                    mod.status === 'running'
                      ? 'var(--ok)'
                      : mod.status === 'degraded' || mod.status === 'starting'
                        ? 'var(--warn)'
                        : 'var(--err)';
                  return (
                    <g
                      key={mNode.id}
                      onClick={() => setSelected({ kind: 'module', id: mNode.id })}
                      className="cursor-pointer"
                    >
                      <rect
                        x={mNode.x}
                        y={mNode.y}
                        width="214"
                        height="76"
                        rx="6"
                        fill="var(--surface)"
                        stroke={isSel ? 'var(--accent)' : toneColor}
                        strokeWidth={isSel ? 2 : 1.25}
                      />
                      <circle cx={mNode.x + 13} cy={mNode.y + 20} r="4" fill={toneColor} />
                      <text x={mNode.x + 24} y={mNode.y + 24} fontSize="12" fontWeight="600" fill="var(--text)">
                        {mod.manifest.id}
                      </text>
                      <text x={mNode.x + 13} y={mNode.y + 44} fontSize="10.5" fill="var(--text-secondary)" className="font-mono-tabular">
                        {mod.status} · {mod.targetService ?? 'main'} · {mod.manifest.resources?.isolation ?? 'shared'}
                      </text>
                      <text x={mNode.x + 13} y={mNode.y + 61} fontSize="10" fill="var(--text-muted)" className="font-mono-tabular">
                        cap: {(mod.manifest.provides ?? []).length} · dir: {inferModuleDirection(mod) ?? 'none'}
                      </text>
                    </g>
                  );
                })}

                {/* Planned TO-BE Directions */}
                {moduleLayout.plannedNodes.map((pNode) => {
                  const isSel = selected.kind === 'planned' && selected.id === pNode.id;
                  return (
                    <g
                      key={pNode.id}
                      onClick={() => setSelected({ kind: 'planned', id: pNode.id })}
                      className="cursor-pointer"
                    >
                      <rect
                        x={pNode.x}
                        y={pNode.y}
                        width="214"
                        height="76"
                        rx="6"
                        fill="var(--surface-subtle)"
                        stroke={isSel ? 'var(--accent)' : 'var(--border-strong)'}
                        strokeWidth={isSel ? 2 : 1.2}
                        strokeDasharray="5 4"
                      />
                      <text x={pNode.x + 12} y={pNode.y + 24} fontSize="11.5" fontWeight="600" fill="var(--text-secondary)">
                        {pNode.label}
                      </text>
                      <text x={pNode.x + 12} y={pNode.y + 44} fontSize="10" fill="var(--text-muted)" className="font-mono-tabular">
                        target contour: {pNode.target}
                      </text>
                      <text x={pNode.x + 12} y={pNode.y + 61} fontSize="10" fill="var(--text-muted)" className="font-mono-tabular">
                        ◌ Planned (0 modules AS-IS)
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>

          {/* Inspector Side Panel */}
          <aside className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Инспектор элемента
              </span>
              {selectedProcess && (
                <StateBadge
                  state={selectedProcess.status === 'online' ? 'Running' : 'Unavailable'}
                  label={selectedProcess.status === 'online' ? 'Running' : 'Unavailable'}
                />
              )}
              {selectedModule && (
                <StateBadge state={mapModuleStatusToCanonical(selectedModule.status)} />
              )}
              {selectedCore && <StateBadge state={selectedCore.status} />}
              {selectedPlanned && <StateBadge state="Planned" />}
            </div>

            {selectedProcess && (
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)] font-mono-tabular">
                    {selectedProcess.service}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Независимый HTTP процесс платформы
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-2 font-mono-tabular text-[11px] bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                  <div>
                    <dt className="text-[var(--text-muted)]">Port</dt>
                    <dd className="text-[var(--text)] mt-0.5">{selectedProcess.port ?? 'Not Available'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">PID</dt>
                    <dd className="text-[var(--text)] mt-0.5">{selectedProcess.pid ?? 'Not Available'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Latency</dt>
                    <dd className="text-[var(--text)] mt-0.5">{formatMs(selectedProcess.latencyMs)}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Circuit Breaker</dt>
                    <dd className="text-[var(--text)] mt-0.5">{selectedProcess.circuitBreaker}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navigateTo('processes', { serviceId: selectedProcess.service })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                  >
                    Открыть Process Monitor <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  {selectedProcess.service === 'hub' && (
                    <button
                      type="button"
                      onClick={() => navigateTo('hub')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                    >
                      Открыть HUB <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedCore && (
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">{selectedCore.label}</div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                    {selectedCore.mechanism}
                  </div>
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">{selectedCore.detail}</p>
                {selectedCore.id === 'core.host' && launchPlan && (
                  <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1 text-[11px] font-mono-tabular">
                    <div className="text-[var(--text-muted)]">Порядок запуска (Dependency Planner):</div>
                    <div className="text-[var(--text)]">{launchPlan.order.join(' → ') || '—'}</div>
                  </div>
                )}
                {selectedCore.id === 'core.comms' && (
                  <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1 text-[11px] font-mono-tabular">
                    <div className="text-[var(--text-muted)]">Активный буфер коммуникаций:</div>
                    <div className="text-[var(--text)]">{communications.length} записей</div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    navigateTo(selectedCore.id === 'core.comms' ? 'communication' : 'logs', {
                      logsSubTab: 'breakers',
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                >
                  Перейти к диагностике <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedModule && (
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">{selectedModule.manifest.name}</div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    {selectedModule.manifest.id} · v{selectedModule.manifest.version}
                  </div>
                </div>
                {selectedModule.manifest.description && (
                  <p className="text-[var(--text-secondary)]">{selectedModule.manifest.description}</p>
                )}
                <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1.5 text-[11px] font-mono-tabular">
                  <div>Направление: {inferModuleDirection(selectedModule) ?? 'не задано'}</div>
                  <div>Контур: {selectedModule.targetService ?? 'main'}</div>
                  <div>Изоляция: {selectedModule.manifest.resources?.isolation ?? 'shared'}</div>
                  <div>
                    Возможности:{' '}
                    {capabilities
                      .filter((c) => c.providerModule === selectedModule.manifest.id)
                      .map((c) => c.address)
                      .join(', ') || '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigateTo('modules', { moduleId: selectedModule.manifest.id })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                >
                  Открыть карточку модуля <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedPlanned && (
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">
                    Направление «{selectedPlanned.label}»
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    {selectedPlanned.id} → {selectedPlanned.targetService}
                  </div>
                </div>
                <p className="text-[var(--text-secondary)]">{selectedPlanned.description}</p>
                <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 text-[11px] text-[var(--text-muted)]">
                  В текущем состоянии AS-IS модули этого направления не загружены. Направление зарегистрировано в
                  DirectionRegistry и готово принимать модули из каталога плагинов.
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigateTo('modules', {
                      moduleViewMode: 'directions',
                      directionFilter: selectedPlanned.id,
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                >
                  Открыть направления модулей <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedEdge && (
              <div className="space-y-3 text-xs">
                <div className="text-sm font-semibold text-[var(--text)] font-mono-tabular">
                  {selectedEdge.fromModuleId} → {selectedEdge.toModuleId}
                </div>
                <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1 text-[11px] font-mono-tabular">
                  <div>Тип связи: {selectedEdge.kind}</div>
                  {selectedEdge.contractName && <div>Контракт: {selectedEdge.contractName}</div>}
                  {selectedEdge.eventName && <div>Событие: {selectedEdge.eventName}</div>}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
