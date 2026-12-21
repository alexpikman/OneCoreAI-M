import type { DirectionRegistry } from '../../core/direction-registry/direction-registry.js';
import type { TargetService } from '../../core/direction-registry/types.js';
import type { ModuleManifest } from '../../core/types.js';

export type DirectionId =
  | 'agents'
  | 'models'
  | 'tools'
  | 'orchestration'
  | 'knowledge'
  | 'memory'
  | 'journal';

export interface DirectionCatalogItem {
  readonly id: DirectionId;
  readonly label: string;
  readonly defaultTargetService: TargetService;
  readonly description: string;
}

export const DIRECTION_CATALOG: readonly DirectionCatalogItem[] = [
  {
    id: 'agents',
    label: 'Агенты',
    defaultTargetService: 'runtime',
    description: 'Исполнители сценариев и ролевые агенты',
  },
  {
    id: 'models',
    label: 'Модели',
    defaultTargetService: 'runtime',
    description: 'Провайдеры LLM и маршрутизация запросов',
  },
  {
    id: 'tools',
    label: 'Инструменты',
    defaultTargetService: 'runtime',
    description: 'Внешние адаптеры и прикладные действия',
  },
  {
    id: 'orchestration',
    label: 'Оркестрация',
    defaultTargetService: 'runtime',
    description: 'Планирование, диагностика и координация',
  },
  {
    id: 'knowledge',
    label: 'Знания',
    defaultTargetService: 'main',
    description: 'Справочники, базы знаний и индексация',
  },
  {
    id: 'memory',
    label: 'Память',
    defaultTargetService: 'hub',
    description: 'Долговременный и сессионный контекст',
  },
  {
    id: 'journal',
    label: 'Журнал',
    defaultTargetService: 'main',
    description: 'Фиксация действий, событий и аудита',
  },
];

const KNOWN_DIRECTION_IDS = new Set<string>(DIRECTION_CATALOG.map((item) => item.id));

export function isKnownDirectionId(value: string): value is DirectionId {
  return KNOWN_DIRECTION_IDS.has(value);
}

export function inferModuleDirection(manifest: ModuleManifest): DirectionId | undefined {
  if (manifest.direction !== undefined && isKnownDirectionId(manifest.direction)) {
    return manifest.direction;
  }
  const id = manifest.id.toLowerCase();
  if (id === 'journal' || id.startsWith('journal.')) return 'journal';
  if (id.includes('knowledge')) return 'knowledge';
  if (id.includes('memory')) return 'memory';
  if (id.includes('agent')) return 'agents';
  if (id.includes('model')) return 'models';
  if (id.includes('tool')) return 'tools';
  if (id.startsWith('system.')) return 'orchestration';
  return undefined;
}

export function resolveModuleTargetService(
  manifest: ModuleManifest,
  directionRegistry: DirectionRegistry,
  moduleServiceMap?: Readonly<Record<string, TargetService>>,
): TargetService {
  const explicitService = moduleServiceMap?.[manifest.id];
  if (explicitService !== undefined) return explicitService;
  const direction = inferModuleDirection(manifest);
  if (direction !== undefined) {
    const mapped = directionRegistry.getTargetService(direction);
    if (mapped !== undefined) return mapped;
  }
  return 'main';
}
