import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  ContentManager,
  DEFAULT_SITE_ID,
  EntityRegistry,
  SiteRegistry,
  type EntityActionResult,
  type EntityContentRecord,
  type EntityRegistryRecord,
  type EntityRelations,
  type EntityStatus,
  type RegistryStats,
  type SiteRegistryRecord,
} from './entity-registry.js';
import {
  BlockCatalog,
  BLOCK_ROLES,
  DISPLAY_MODES,
  UPDATE_MODES,
  type BlockCatalogEntry,
  type BlockDisplayMode,
  type BlockKind,
  type BlockRole,
  type BlockUpdateMode,
} from './block-catalog.js';
import {
  RelationManager,
  RELATION_KINDS,
  type EntityRelation,
  type RelationKind,
} from './relation-manager.js';

export type { BlockCatalogEntry, BlockDisplayMode, BlockKind, BlockRole, BlockUpdateMode, EntityRelation, RelationKind };

export type StructureEntityType =
  | 'menu'
  | 'menu_item'
  | 'section'
  | 'subsection'
  | 'page'
  | 'page_section'
  | 'block';

export type PageSectionLayout = 'stack' | 'hero' | 'columns-2' | 'columns-3';

export interface StructureEntity {
  /** Permanent unique identifier. NEVER changes on rename, move, or type conversion. */
  id: string;
  /** Site scope for per-site Entity Registry isolation. */
  siteId?: string;
  name: string;
  type: StructureEntityType;
  parentId: string | null;
  position: number;
  visible: boolean;
  /** Registry lifecycle status ('active' | 'hidden' | 'archived'). */
  status?: EntityStatus;
  /** Monotonically increasing version number updated on every entity mutation. */
  version?: number;
  /** Optional navigation target entity ID (for menu_item links pointing to a page/section/subsection). */
  targetId?: string;
  /** Optional built-in chat workspace action (e.g. "drawer:context", "href:/journal"). */
  action?: string;
  /** Optional icon hint name for menu rendering. */
  icon?: string;
  /** Optional section visual layout. */
  layout?: PageSectionLayout;
  /** Optional block kind when type === 'block' (extensible via BlockCatalog). */
  blockKind?: string;
  /** §8.2 Display mode separated from functional type. */
  displayMode?: BlockDisplayMode;
  /** §8.3 Update mode separated from data category. */
  updateMode?: BlockUpdateMode;
  /** §8.4 Role of the block inside functional groups. */
  blockRole?: BlockRole;
  /** Main text / body content for pages, sections, or blocks. */
  content?: string;
  /** Optional subtitle / description. */
  description?: string;
  /** Optional URL for images, videos, or buttons. */
  url?: string;
  /** Optional label for buttons or CTAs. */
  buttonLabel?: string;
  /** Optional structured items (for lists, galleries, tables). */
  items?: string[];
  /** Preserves arbitrary fields across type conversions so content is never silently lost. */
  preservedData?: Record<string, unknown>;
  /** History of type conversions / important structural notes. */
  meta?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StructureDocument {
  version: 1;
  entities: StructureEntity[];
  /** Explicit ID-based relations managed by RelationManager (§7 & §9). */
  relations?: EntityRelation[];
  updatedAt: string;
}

export interface StructureValidationIssue {
  code: 'LEAF_REQUIRES_PAGE' | 'BROKEN_TARGET' | 'ORPHAN_PARENT' | 'CYCLE_DETECTED';
  severity: 'error' | 'warning';
  entityId: string;
  entityName: string;
  message: string;
}

export interface StructureValidationResult {
  valid: boolean;
  issues: StructureValidationIssue[];
  stats: {
    total: number;
    menus: number;
    sections: number;
    subsections: number;
    pages: number;
    pageSections: number;
    blocks: number;
    menuItems: number;
  };
}

export const ENTITY_TYPES = new Set<StructureEntityType>([
  'menu',
  'menu_item',
  'section',
  'subsection',
  'page',
  'page_section',
  'block',
]);

export const STRUCTURAL_NODE_TYPES = new Set<StructureEntityType>(['section', 'subsection']);

export const BLOCK_KINDS = new Set<string>([
  'list', 'list-header', 'form', 'info', 'indicator', 'relation-tree', 'event-log', 'chart', 'control', 'auxiliary',
  'heading', 'text', 'image', 'button', 'video', 'card', 'gallery', 'table',
]);

export const SECTION_LAYOUTS = new Set<PageSectionLayout>(['stack', 'hero', 'columns-2', 'columns-3']);

const TYPE_PREFIX: Record<StructureEntityType, string> = {
  menu: 'menu',
  menu_item: 'item',
  section: 'section',
  subsection: 'sub',
  page: 'page',
  page_section: 'sec',
  block: 'blk',
};

function nowIso(): string {
  return new Date().toISOString();
}

function generateId(type: StructureEntityType): string {
  return `${TYPE_PREFIX[type]}-${randomUUID().slice(0, 8)}`;
}

function sanitizeId(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80);
  return cleaned.length > 0 ? cleaned : fallback;
}

function cleanStr(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  return raw.slice(0, maxLen);
}

function isSafeActionOrUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('drawer:')) return /^drawer:[a-z0-9_-]+$/i.test(trimmed);
  if (trimmed.startsWith('href:')) {
    const dest = trimmed.slice(5).trim();
    return dest.startsWith('/') || /^https?:\/\//i.test(dest);
  }
  return trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed);
}

export function defaultStructureDocument(): StructureDocument {
  const ts = nowIso();
  const entities: StructureEntity[] = [
    {
      id: 'menu-main',
      name: 'Главное меню',
      type: 'menu',
      parentId: null,
      position: 0,
      visible: true,
      description: 'Основная навигация рабочей области /chat',
      createdAt: ts,
      updatedAt: ts,
    },
    { id: 'item-context', name: 'Контекст', type: 'menu_item', parentId: 'menu-main', position: 0, visible: true, action: 'drawer:context', icon: 'context', createdAt: ts, updatedAt: ts },
    { id: 'item-providers', name: 'Провайдеры', type: 'menu_item', parentId: 'menu-main', position: 1, visible: true, action: 'drawer:providers', icon: 'providers', createdAt: ts, updatedAt: ts },
    { id: 'item-models', name: 'Модели', type: 'menu_item', parentId: 'menu-main', position: 2, visible: true, action: 'drawer:models', icon: 'models', createdAt: ts, updatedAt: ts },
    { id: 'item-agents', name: 'Агенты', type: 'menu_item', parentId: 'menu-main', position: 3, visible: true, action: 'drawer:agents', icon: 'agents', createdAt: ts, updatedAt: ts },
    { id: 'item-integrations', name: 'Интеграции', type: 'menu_item', parentId: 'menu-main', position: 4, visible: true, action: 'href:/ui/?tab=capabilities', icon: 'integrations', createdAt: ts, updatedAt: ts },
    { id: 'item-settings', name: 'Настройки', type: 'menu_item', parentId: 'menu-main', position: 5, visible: true, action: 'drawer:settings', icon: 'settings', createdAt: ts, updatedAt: ts },
    { id: 'item-modules', name: 'Модули', type: 'menu_item', parentId: 'menu-main', position: 6, visible: true, action: 'href:/ui/?tab=modules', icon: 'modules', createdAt: ts, updatedAt: ts },
    { id: 'item-system', name: 'Система', type: 'menu_item', parentId: 'menu-main', position: 7, visible: true, action: 'href:/ui/', icon: 'system', createdAt: ts, updatedAt: ts },
    { id: 'item-journal', name: 'Журналы', type: 'menu_item', parentId: 'menu-main', position: 8, visible: true, action: 'href:/journal', icon: 'journal', createdAt: ts, updatedAt: ts },
    {
      id: 'section-docs',
      name: 'Страницы проекта',
      type: 'section',
      parentId: 'menu-main',
      position: 9,
      visible: true,
      description: 'Пример раздела со вложенной страницей, секцией и блоками',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'page-overview',
      name: 'Обзор рабочей области',
      type: 'page',
      parentId: 'section-docs',
      position: 0,
      visible: true,
      description: 'Создана через модульно-блочный конструктор OneCore Studio',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'sec-hero',
      name: 'Первый экран',
      type: 'page_section',
      parentId: 'page-overview',
      position: 0,
      visible: true,
      layout: 'hero',
      description: 'Вступительная секция страницы',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'blk-title',
      name: 'Заголовок',
      type: 'block',
      parentId: 'sec-hero',
      position: 0,
      visible: true,
      blockKind: 'heading',
      content: 'Модульно-блочный конструктор OneCoreAI-M',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'blk-desc',
      name: 'Описание',
      type: 'block',
      parentId: 'sec-hero',
      position: 1,
      visible: true,
      blockKind: 'text',
      content: 'Эта страница построена из постоянных сущностей (меню, разделы, подразделы, страницы, секции и блоки). Вы можете редактировать, перемещать и преобразовывать их в OneCore Studio без потери ID и содержимого.',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'blk-cta',
      name: 'Кнопка перехода',
      type: 'block',
      parentId: 'sec-hero',
      position: 2,
      visible: true,
      blockKind: 'button',
      buttonLabel: 'Редактировать в OneCore Studio',
      url: '/studio/?tab=chat-ui',
      createdAt: ts,
      updatedAt: ts,
    },
    // §9 Example Functional Block Group (independent permanent IDs linked via RelationManager)
    {
      id: 'page-agent-tools',
      name: 'Инструменты агентов',
      type: 'page',
      parentId: 'section-docs',
      position: 1,
      visible: true,
      description: 'Пример функциональной группы блоков версии 2.0 (block-100..105)',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'sec-agent-tools',
      name: 'Функциональная группа',
      type: 'page_section',
      parentId: 'page-agent-tools',
      position: 0,
      visible: true,
      layout: 'columns-2',
      description: 'Все блоки самостоятельны, связаны по ID и не зависят от положения в дереве.',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'block-101',
      name: 'Шапка списка инструментов',
      type: 'block',
      parentId: 'sec-agent-tools',
      position: 0,
      visible: true,
      blockKind: 'list-header',
      displayMode: 'inline',
      updateMode: 'static',
      blockRole: 'auxiliary',
      description: 'Заголовок, поиск и быстрые фильтры списка block-100',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'block-103',
      name: 'Индикатор доступности',
      type: 'block',
      parentId: 'sec-agent-tools',
      position: 1,
      visible: true,
      blockKind: 'indicator',
      displayMode: 'inline',
      updateMode: 'interval',
      blockRole: 'auxiliary',
      content: 'Статус инструментов и контуров обновляется периодически',
      items: ['Main API · онлайн', 'Builder Studio · онлайн', 'Runtime · онлайн', 'HUB · онлайн'],
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'block-100',
      name: 'Список инструментов агентов',
      type: 'block',
      parentId: 'sec-agent-tools',
      position: 2,
      visible: true,
      blockKind: 'list',
      displayMode: 'inline',
      updateMode: 'on-demand',
      blockRole: 'primary',
      description: 'Основной блок группы — перемещение не нарушает связи со вспомогательными блоками.',
      items: ['search_code · поиск по проекту', 'read_file · чтение модулей', 'registry_lookup · поиск в Entity Registry', 'live_telemetry · сбор телеметрии'],
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'block-102',
      name: 'Форма создания инструмента',
      type: 'block',
      parentId: 'sec-agent-tools',
      position: 3,
      visible: true,
      blockKind: 'form',
      displayMode: 'modal',
      updateMode: 'static',
      blockRole: 'auxiliary',
      description: 'Функциональный тип form в режиме отображения modal.',
      buttonLabel: 'Добавить инструмент',
      items: ['Идентификатор инструмента', 'Название', 'Режим обновления'],
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'block-104',
      name: 'Live-мониторинг инструментов',
      type: 'block',
      parentId: 'sec-agent-tools',
      position: 4,
      visible: true,
      blockKind: 'event-log',
      displayMode: 'panel',
      updateMode: 'live',
      blockRole: 'auxiliary',
      content: 'Потоковый журнал вызовов и событий в режиме Live.',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'block-105',
      name: 'Дерево связей инструментов',
      type: 'block',
      parentId: 'sec-agent-tools',
      position: 5,
      visible: true,
      blockKind: 'relation-tree',
      displayMode: 'panel',
      updateMode: 'on-demand',
      blockRole: 'auxiliary',
      description: 'Связи с block-100 через RelationManager (независимо от дерева меню).',
      createdAt: ts,
      updatedAt: ts,
    },
  ];
  const relations: EntityRelation[] = [
    { id: 'rel-101-100', sourceId: 'block-101', targetId: 'block-100', kind: 'header-for', label: 'Шапка для списка', createdAt: ts },
    { id: 'rel-102-100', sourceId: 'block-102', targetId: 'block-100', kind: 'controls', label: 'Создаёт записи списка', createdAt: ts },
    { id: 'rel-103-100', sourceId: 'block-103', targetId: 'block-100', kind: 'displays', label: 'Доступность инструментов', createdAt: ts },
    { id: 'rel-104-100', sourceId: 'block-104', targetId: 'block-100', kind: 'auxiliary-of', label: 'Live-журнал основного блока', createdAt: ts },
    { id: 'rel-105-100', sourceId: 'block-105', targetId: 'block-100', kind: 'auxiliary-of', label: 'Граф связей группы', createdAt: ts },
  ];
  return { version: 1, entities, relations, updatedAt: ts };
}

function normalizePositions(entities: StructureEntity[]): void {
  const byParent = new Map<string, StructureEntity[]>();
  for (const e of entities) {
    const key = e.parentId ?? '__root__';
    const arr = byParent.get(key) ?? [];
    arr.push(e);
    byParent.set(key, arr);
  }
  for (const group of byParent.values()) {
    group.sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
    group.forEach((item, idx) => { item.position = idx; });
  }
}

export function validateStructure(doc: StructureDocument): StructureValidationResult {
  const byId = new Map<string, StructureEntity>();
  for (const entity of doc.entities) byId.set(entity.id, entity);

  const childrenOf = new Map<string, StructureEntity[]>();
  for (const entity of doc.entities) {
    if (entity.parentId !== null) {
      const list = childrenOf.get(entity.parentId) ?? [];
      list.push(entity);
      childrenOf.set(entity.parentId, list);
    }
  }

  const issues: StructureValidationIssue[] = [];
  const stats = {
    total: doc.entities.length,
    menus: 0,
    sections: 0,
    subsections: 0,
    pages: 0,
    pageSections: 0,
    blocks: 0,
    menuItems: 0,
  };

  for (const entity of doc.entities) {
    switch (entity.type) {
      case 'menu': stats.menus += 1; break;
      case 'menu_item': stats.menuItems += 1; break;
      case 'section': stats.sections += 1; break;
      case 'subsection': stats.subsections += 1; break;
      case 'page': stats.pages += 1; break;
      case 'page_section': stats.pageSections += 1; break;
      case 'block': stats.blocks += 1; break;
    }

    if (entity.parentId !== null && !byId.has(entity.parentId)) {
      issues.push({
        code: 'ORPHAN_PARENT',
        severity: 'warning',
        entityId: entity.id,
        entityName: entity.name,
        message: `Родительский узел "${entity.parentId}" не найден.`,
      });
    }

    // Cycle check
    const seen = new Set<string>([entity.id]);
    let cursor = entity.parentId;
    while (cursor !== null) {
      if (seen.has(cursor)) {
        issues.push({
          code: 'CYCLE_DETECTED',
          severity: 'error',
          entityId: entity.id,
          entityName: entity.name,
          message: `Обнаружена циклическая вложенность в узле "${entity.name}".`,
        });
        break;
      }
      seen.add(cursor);
      cursor = byId.get(cursor)?.parentId ?? null;
    }

    // Target link check
    if (entity.targetId && !byId.has(entity.targetId)) {
      issues.push({
        code: 'BROKEN_TARGET',
        severity: 'warning',
        entityId: entity.id,
        entityName: entity.name,
        message: `Ссылка указывает на несуществующую сущность "${entity.targetId}".`,
      });
    }

    // Rule 5.1: Leaf structural nodes (section / subsection without child section/subsection) MUST have a page.
    if (STRUCTURAL_NODE_TYPES.has(entity.type)) {
      const children = childrenOf.get(entity.id) ?? [];
      const hasStructuralChildren = children.some(c => STRUCTURAL_NODE_TYPES.has(c.type));
      const hasPage = children.some(c => c.type === 'page') || (entity.targetId !== undefined && byId.get(entity.targetId)?.type === 'page');
      if (!hasStructuralChildren && !hasPage) {
        issues.push({
          code: 'LEAF_REQUIRES_PAGE',
          severity: 'error',
          entityId: entity.id,
          entityName: entity.name,
          message: `Конечный ${entity.type === 'section' ? 'раздел' : 'подраздел'} "${entity.name}" обязан иметь собственную страницу.`,
        });
      }
    }
  }

  return {
    valid: issues.every(i => i.severity !== 'error'),
    issues,
    stats,
  };
}

function isDescendant(entities: StructureEntity[], candidateParentId: string, nodeId: string): boolean {
  const byId = new Map(entities.map(e => [e.id, e]));
  let cursor: string | null = candidateParentId;
  const seen = new Set<string>();
  while (cursor !== null) {
    if (cursor === nodeId) return true;
    if (seen.has(cursor)) return false;
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

function sanitizeEntity(input: unknown, fallbackIndex: number): StructureEntity | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const rec = input as Record<string, unknown>;
  const type: StructureEntityType = typeof rec.type === 'string' && ENTITY_TYPES.has(rec.type as StructureEntityType)
    ? (rec.type as StructureEntityType)
    : 'block';
  const id = sanitizeId(rec.id, generateId(type));
  const name = (typeof rec.name === 'string' && rec.name.trim().length > 0 ? rec.name.trim() : type).slice(0, 140);
  const parentId = typeof rec.parentId === 'string' && rec.parentId.trim().length > 0 ? rec.parentId.trim() : null;
  const position = typeof rec.position === 'number' && Number.isFinite(rec.position) ? Math.max(0, Math.round(rec.position)) : fallbackIndex;
  const visible = typeof rec.visible === 'boolean' ? rec.visible : true;
  const ts = nowIso();
  const entity: StructureEntity = {
    id,
    siteId: typeof rec.siteId === 'string' && rec.siteId.trim().length > 0 ? sanitizeId(rec.siteId, DEFAULT_SITE_ID) : DEFAULT_SITE_ID,
    name,
    type,
    parentId,
    position,
    visible,
    status: rec.status === 'archived' ? 'archived' : (visible ? 'active' : 'hidden'),
    version: typeof rec.version === 'number' && Number.isFinite(rec.version) && rec.version >= 1 ? Math.round(rec.version) : 1,
    createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : ts,
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : ts,
  };
  if (typeof rec.targetId === 'string' && rec.targetId.trim()) entity.targetId = rec.targetId.trim().slice(0, 80);
  if (typeof rec.action === 'string' && isSafeActionOrUrl(rec.action)) entity.action = rec.action.trim().slice(0, 300);
  const icon = cleanStr(rec.icon, 40);
  if (icon !== undefined && icon.trim()) entity.icon = icon.trim();
  if (typeof rec.layout === 'string' && SECTION_LAYOUTS.has(rec.layout as PageSectionLayout)) {
    entity.layout = rec.layout as PageSectionLayout;
  }
  if (typeof rec.blockKind === 'string' && rec.blockKind.trim().length > 0) {
    entity.blockKind = rec.blockKind.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 50);
  }
  if (typeof rec.displayMode === 'string' && DISPLAY_MODES.has(rec.displayMode as BlockDisplayMode)) {
    entity.displayMode = rec.displayMode as BlockDisplayMode;
  }
  if (typeof rec.updateMode === 'string' && UPDATE_MODES.has(rec.updateMode as BlockUpdateMode)) {
    entity.updateMode = rec.updateMode as BlockUpdateMode;
  }
  if (typeof rec.blockRole === 'string' && BLOCK_ROLES.has(rec.blockRole as BlockRole)) {
    entity.blockRole = rec.blockRole as BlockRole;
  }
  const content = cleanStr(rec.content, 16000);
  if (content !== undefined) entity.content = content;
  const description = cleanStr(rec.description, 2000);
  if (description !== undefined) entity.description = description;
  if (typeof rec.url === 'string' && isSafeActionOrUrl(rec.url)) entity.url = rec.url.trim().slice(0, 500);
  const buttonLabel = cleanStr(rec.buttonLabel, 120);
  if (buttonLabel !== undefined) entity.buttonLabel = buttonLabel;
  if (Array.isArray(rec.items)) {
    entity.items = rec.items.filter((x): x is string => typeof x === 'string').slice(0, 200).map(x => x.slice(0, 500));
  }
  if (typeof rec.preservedData === 'object' && rec.preservedData !== null && !Array.isArray(rec.preservedData)) {
    entity.preservedData = rec.preservedData as Record<string, unknown>;
  }
  if (typeof rec.meta === 'object' && rec.meta !== null && !Array.isArray(rec.meta)) {
    entity.meta = rec.meta as Record<string, unknown>;
  }
  return entity;
}

export class WorkspaceStructureStore {
  private doc: StructureDocument;
  private readonly siteRegistry = new SiteRegistry();
  private readonly entityRegistry: EntityRegistry;
  private readonly contentManager = new ContentManager();
  private readonly blockCatalog = new BlockCatalog();
  private readonly relationManager = new RelationManager();

  constructor(private readonly storagePath?: string, public readonly siteId: string = DEFAULT_SITE_ID) {
    this.entityRegistry = new EntityRegistry(siteId);
    this.doc = defaultStructureDocument();
    if (storagePath !== undefined && existsSync(storagePath)) {
      try {
        const parsed = JSON.parse(readFileSync(storagePath, 'utf8')) as Partial<StructureDocument>;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.entities) && parsed.entities.length > 0) {
          const unique = new Map<string, StructureEntity>();
          parsed.entities.forEach((raw, idx) => {
            const item = sanitizeEntity(raw, idx);
            if (item && !unique.has(item.id)) unique.set(item.id, item);
          });
          if (unique.size > 0) {
            const entities = [...unique.values()];
            normalizePositions(entities);
            this.doc = {
              version: 1,
              entities,
              relations: Array.isArray(parsed.relations) ? parsed.relations : [],
              updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : nowIso(),
            };
          }
        }
      } catch {
        // Keep seeded defaults if file is corrupted.
      }
    }
    this.relationManager.load(this.doc.relations);
    this.syncRegistries();
  }

  private syncRegistries(): void {
    for (const entity of this.doc.entities) {
      if (!entity.siteId) entity.siteId = this.siteId;
      if (typeof entity.version !== 'number' || entity.version < 1) entity.version = 1;
      if (entity.status !== 'archived') entity.status = entity.visible ? 'active' : 'hidden';
    }
    this.doc.relations = this.relationManager.snapshot();
    this.entityRegistry.syncFromEntities(this.doc.entities);
    this.contentManager.syncFromEntities(this.doc.entities);
    this.siteRegistry.register({
      siteId: this.siteId,
      name: 'Рабочая область /chat',
      route: '/chat',
      status: 'active',
      entityCount: this.doc.entities.length,
      updatedAt: this.doc.updatedAt,
    });
  }

  getCatalog(): { entries: BlockCatalogEntry[]; displayModes: BlockDisplayMode[]; updateModes: BlockUpdateMode[]; roles: BlockRole[]; relationKinds: RelationKind[] } {
    return {
      entries: this.blockCatalog.list(),
      ...this.blockCatalog.metadata(),
      relationKinds: [...RELATION_KINDS],
    };
  }

  registerBlockType(input: {
    type: string;
    label: string;
    description?: string;
    defaultDisplayMode?: BlockDisplayMode;
    defaultUpdateMode?: BlockUpdateMode;
    supportsNesting?: boolean;
    allowedRoles?: BlockRole[];
  }): BlockCatalogEntry {
    return this.blockCatalog.register(input);
  }

  listRelations(entityId?: string): EntityRelation[] | { outgoing: EntityRelation[]; incoming: EntityRelation[] } {
    if (entityId) return this.relationManager.listForEntity(entityId);
    return this.relationManager.listAll();
  }

  addRelation(input: { sourceId: string; targetId: string; kind: RelationKind; label?: string }): EntityRelation {
    if (!this.entityRegistry.has(input.sourceId)) throw new Error(`Source entity "${input.sourceId}" not found in registry`);
    if (!this.entityRegistry.has(input.targetId)) throw new Error(`Target entity "${input.targetId}" not found in registry`);
    const relation = this.relationManager.add(input);
    this.doc.updatedAt = nowIso();
    this.syncRegistries();
    this.persist();
    return relation;
  }

  removeRelation(relationId: string): boolean {
    const removed = this.relationManager.remove(relationId);
    if (removed) {
      this.doc.updatedAt = nowIso();
      this.syncRegistries();
      this.persist();
    }
    return removed;
  }

  /** §6 Detach entity from navigation/parent without deleting it from Entity Registry. */
  detachEntity(entityId: string): {
    entity: StructureEntity;
    structure: StructureDocument;
    validation: StructureValidationResult;
  } {
    const entity = this.doc.entities.find(e => e.id === entityId);
    if (!entity) throw new Error(`Entity "${entityId}" not found`);
    entity.parentId = null;
    entity.version = (typeof entity.version === 'number' && entity.version >= 1 ? entity.version : 1) + 1;
    entity.updatedAt = nowIso();
    normalizePositions(this.doc.entities);
    this.doc.updatedAt = nowIso();
    this.syncRegistries();
    this.persist();
    return { entity: structuredClone(entity), ...this.get() };
  }

  /** §11 Canonical ID-first lookup bundling registry record, content, structural relations, and explicit RelationManager links. */
  getEntityBundle(entityId: string): {
    siteId: string;
    entity: EntityRegistryRecord;
    content?: EntityContentRecord;
    structuralRelations: EntityRelations;
    explicitRelations: { outgoing: EntityRelation[]; incoming: EntityRelation[] };
    blockMeta?: {
      blockKind?: string;
      displayMode: BlockDisplayMode;
      updateMode: BlockUpdateMode;
      blockRole: BlockRole;
      catalogEntry?: BlockCatalogEntry;
    };
  } | undefined {
    const record = this.entityRegistry.get(entityId);
    if (!record) return undefined;
    const raw = this.doc.entities.find(e => e.id === entityId);
    const content = this.contentManager.getByRef(record.contentRef);
    const structuralRelations = this.entityRegistry.getRelations(entityId)!;
    const explicitRelations = this.relationManager.listForEntity(entityId);
    const catalogEntry = raw?.blockKind ? this.blockCatalog.get(raw.blockKind) : undefined;
    return {
      siteId: this.siteId,
      entity: record,
      ...(content !== undefined ? { content } : {}),
      structuralRelations,
      explicitRelations,
      ...(raw?.type === 'block'
        ? {
            blockMeta: {
              ...(raw.blockKind !== undefined ? { blockKind: raw.blockKind } : {}),
              displayMode: raw.displayMode ?? catalogEntry?.defaultDisplayMode ?? 'inline',
              updateMode: raw.updateMode ?? catalogEntry?.defaultUpdateMode ?? 'static',
              blockRole: raw.blockRole ?? 'standalone',
              ...(catalogEntry !== undefined ? { catalogEntry } : {}),
            },
          }
        : {}),
    };
  }

  getSites(): SiteRegistryRecord[] {
    return this.siteRegistry.list();
  }

  getRegistry(filter?: { type?: StructureEntityType; status?: EntityStatus; query?: string }): {
    siteId: string;
    records: EntityRegistryRecord[];
    stats: RegistryStats;
    sites: SiteRegistryRecord[];
  } {
    return {
      siteId: this.siteId,
      records: this.entityRegistry.list(filter),
      stats: this.entityRegistry.getStats(this.siteRegistry.size()),
      sites: this.siteRegistry.list(),
    };
  }

  getRegistryRecord(entityId: string): {
    record: EntityRegistryRecord;
    content?: EntityContentRecord;
    relations: EntityRelations;
  } | undefined {
    const record = this.entityRegistry.get(entityId);
    if (!record) return undefined;
    const content = this.contentManager.getByRef(record.contentRef);
    const relations = this.entityRegistry.getRelations(entityId)!;
    return {
      record,
      ...(content !== undefined ? { content } : {}),
      relations,
    };
  }

  getEntityRelations(entityId: string): EntityRelations | undefined {
    return this.entityRegistry.getRelations(entityId);
  }

  /**
   * §14.2 Canonical ID-based API dispatcher:
   * 1. Pass entityId to EntityRegistry.
   * 2. Verify existence.
   * 3. Read current type & registration record.
   * 4. Route to handler.
   * 5. Fetch content from ContentManager when needed.
   * 6. Return unified result with trace.
   */
  dispatchEntityAction(
    entityId: string,
    action: string,
    payload?: Record<string, unknown>,
  ): EntityActionResult {
    const trace: string[] = [];
    trace.push(`1. Lookup "${entityId}" in EntityRegistry (${this.siteId})`);
    const record = this.entityRegistry.get(entityId);
    if (!record) {
      throw new Error(`Entity "${entityId}" not found in registry`);
    }
    trace.push(`2. Verified existence: type=${record.type}, status=${record.status}, version=v${record.version}`);

    switch (action) {
      case 'get': {
        trace.push(`3. Dispatch handler "get" for type=${record.type}`);
        const content = this.contentManager.getByRef(record.contentRef);
        const relations = this.entityRegistry.getRelations(entityId)!;
        trace.push(`4. Loaded content (${record.contentRef}) from ContentManager`);
        return {
          ok: true,
          siteId: this.siteId,
          entityId,
          action,
          registryRecord: record,
          ...(content !== undefined ? { content } : {}),
          relations,
          trace,
        };
      }
      case 'relations': {
        trace.push(`3. Dispatch handler "relations"`);
        const relations = this.entityRegistry.getRelations(entityId)!;
        return {
          ok: true,
          siteId: this.siteId,
          entityId,
          action,
          registryRecord: record,
          relations,
          trace,
        };
      }
      case 'content': {
        trace.push(`3. Dispatch handler "content" (${record.contentRef})`);
        const content = this.contentManager.getByRef(record.contentRef);
        return {
          ok: true,
          siteId: this.siteId,
          entityId,
          action,
          registryRecord: record,
          ...(content !== undefined ? { content } : {}),
          trace,
        };
      }
      case 'update': {
        trace.push(`3. Dispatch handler "update" via StructureManager`);
        const res = this.updateEntity(entityId, payload ?? {});
        const updatedRecord = this.entityRegistry.get(entityId)!;
        const content = this.contentManager.getByRef(updatedRecord.contentRef);
        trace.push(`4. Registry updated to version=v${updatedRecord.version}`);
        return {
          ok: true,
          siteId: this.siteId,
          entityId,
          action,
          registryRecord: updatedRecord,
          ...(content !== undefined ? { content } : {}),
          ...(res.warning !== undefined ? { warning: res.warning } : {}),
          data: { validation: res.validation },
          trace,
        };
      }
      case 'ensure_page': {
        trace.push(`3. Dispatch handler "ensure_page" via StructureManager`);
        const res = this.ensurePageForNode(entityId);
        const updatedRecord = this.entityRegistry.get(entityId)!;
        trace.push(`4. Ensured page "${res.page.id}" linked to "${entityId}"`);
        return {
          ok: true,
          siteId: this.siteId,
          entityId,
          action,
          registryRecord: updatedRecord,
          data: { page: res.page, validation: res.validation },
          trace,
        };
      }
      case 'delete': {
        const mode = payload?.mode === 'cascade' ? 'cascade' : 'reparent';
        trace.push(`3. Dispatch handler "delete" (mode=${mode})`);
        const res = this.deleteEntity(entityId, mode);
        trace.push(`4. Deleted ${res.deletedIds.length} entity(s), cleared ${res.clearedReferenceIds.length} ref(s)`);
        return {
          ok: true,
          siteId: this.siteId,
          entityId,
          action,
          registryRecord: record,
          data: { deletedIds: res.deletedIds, clearedReferenceIds: res.clearedReferenceIds, validation: res.validation },
          trace,
        };
      }
      default:
        throw new TypeError(`Unsupported entity action: "${action}". Allowed: get, relations, content, update, ensure_page, delete`);
    }
  }

  get(): { structure: StructureDocument; validation: StructureValidationResult } {
    const snapshot = structuredClone(this.doc);
    return { structure: snapshot, validation: validateStructure(snapshot) };
  }

  saveSnapshot(raw: unknown): { structure: StructureDocument; validation: StructureValidationResult } {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('Structure payload must be an object');
    }
    const rec = raw as Record<string, unknown>;
    if (!Array.isArray(rec.entities)) {
      throw new TypeError('entities array is required');
    }
    const unique = new Map<string, StructureEntity>();
    rec.entities.slice(0, 2000).forEach((entry, idx) => {
      const sanitized = sanitizeEntity(entry, idx);
      if (sanitized && !unique.has(sanitized.id)) {
        unique.set(sanitized.id, sanitized);
      }
    });
    const entities = [...unique.values()];
    normalizePositions(entities);
    this.doc = { version: 1, entities, updatedAt: nowIso() };
    this.syncRegistries();
    this.persist();
    return this.get();
  }

  createEntity(input: {
    id?: string;
    name: string;
    type: StructureEntityType;
    parentId?: string | null;
    position?: number;
    visible?: boolean;
    targetId?: string;
    action?: string;
    icon?: string;
    layout?: PageSectionLayout;
    blockKind?: string;
    displayMode?: BlockDisplayMode;
    updateMode?: BlockUpdateMode;
    blockRole?: BlockRole;
    content?: string;
    description?: string;
    url?: string;
    buttonLabel?: string;
    items?: string[];
    autoCreatePage?: boolean;
  }): { entity: StructureEntity; createdPage?: StructureEntity; structure: StructureDocument; validation: StructureValidationResult } {
    if (!ENTITY_TYPES.has(input.type)) {
      throw new TypeError(`Unsupported entity type: ${String(input.type)}`);
    }
    const parentId = input.parentId === undefined ? null : input.parentId;
    if (parentId !== null && !this.doc.entities.some(e => e.id === parentId)) {
      throw new Error(`Parent entity "${parentId}" not found`);
    }
    let id = sanitizeId(input.id, generateId(input.type));
    while (this.doc.entities.some(e => e.id === id)) {
      id = generateId(input.type);
    }
    const siblings = this.doc.entities.filter(e => e.parentId === parentId);
    const ts = nowIso();
    const entity: StructureEntity = {
      id,
      siteId: this.siteId,
      name: (input.name?.trim() || input.type).slice(0, 140),
      type: input.type,
      parentId,
      position: typeof input.position === 'number' && Number.isFinite(input.position) ? Math.max(0, Math.round(input.position)) : siblings.length,
      visible: input.visible !== false,
      status: input.visible === false ? 'hidden' : 'active',
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    };
    if (input.targetId?.trim()) entity.targetId = input.targetId.trim().slice(0, 80);
    if (input.action?.trim()) {
      if (!isSafeActionOrUrl(input.action)) throw new TypeError('Invalid action or URL');
      entity.action = input.action.trim().slice(0, 300);
    }
    if (input.icon?.trim()) entity.icon = input.icon.trim().slice(0, 40);
    if (input.layout && SECTION_LAYOUTS.has(input.layout)) entity.layout = input.layout;
    if (input.type === 'page_section' && !entity.layout) entity.layout = 'stack';
    if (input.blockKind?.trim()) {
      const cleanedKind = input.blockKind.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 50);
      entity.blockKind = cleanedKind;
      if (!this.blockCatalog.has(cleanedKind) && input.type === 'block') {
        entity.blockKind = 'text';
      }
    }
    if (input.type === 'block' && !entity.blockKind) entity.blockKind = 'text';
    if (input.type === 'block') {
      const entry = entity.blockKind ? this.blockCatalog.get(entity.blockKind) : undefined;
      entity.displayMode = input.displayMode && DISPLAY_MODES.has(input.displayMode) ? input.displayMode : (entry?.defaultDisplayMode ?? 'inline');
      entity.updateMode = input.updateMode && UPDATE_MODES.has(input.updateMode) ? input.updateMode : (entry?.defaultUpdateMode ?? 'static');
      entity.blockRole = input.blockRole && BLOCK_ROLES.has(input.blockRole) ? input.blockRole : 'standalone';
    }
    if (typeof input.content === 'string') entity.content = input.content.slice(0, 16000);
    if (typeof input.description === 'string') entity.description = input.description.slice(0, 2000);
    if (typeof input.url === 'string') {
      if (!isSafeActionOrUrl(input.url)) throw new TypeError('Invalid URL');
      if (input.url.trim()) entity.url = input.url.trim().slice(0, 500);
    }
    if (typeof input.buttonLabel === 'string') entity.buttonLabel = input.buttonLabel.slice(0, 120);
    if (Array.isArray(input.items)) {
      entity.items = input.items.filter((x): x is string => typeof x === 'string').slice(0, 200);
    }

    this.doc.entities.push(entity);

    let createdPage: StructureEntity | undefined;
    // Rule 5.1 helper: auto-create a standalone page for new leaf section/subsection when requested (default true).
    if (input.autoCreatePage !== false && STRUCTURAL_NODE_TYPES.has(entity.type)) {
      createdPage = this.createDefaultPageFor(entity.id, entity.name);
    }

    normalizePositions(this.doc.entities);
    this.doc.updatedAt = nowIso();
    this.syncRegistries();
    this.persist();
    return {
      entity: structuredClone(entity),
      ...(createdPage !== undefined ? { createdPage: structuredClone(createdPage) } : {}),
      ...this.get(),
    };
  }

  private createDefaultPageFor(parentId: string, name: string): StructureEntity {
    const ts = nowIso();
    const page: StructureEntity = {
      id: generateId('page'),
      name,
      type: 'page',
      parentId,
      position: 0,
      visible: true,
      description: `Страница для "${name}"`,
      createdAt: ts,
      updatedAt: ts,
    };
    const section: StructureEntity = {
      id: generateId('page_section'),
      name: 'Основная секция',
      type: 'page_section',
      parentId: page.id,
      position: 0,
      visible: true,
      layout: 'hero',
      createdAt: ts,
      updatedAt: ts,
    };
    const heading: StructureEntity = {
      id: generateId('block'),
      name: 'Заголовок',
      type: 'block',
      parentId: section.id,
      position: 0,
      visible: true,
      blockKind: 'heading',
      content: name,
      createdAt: ts,
      updatedAt: ts,
    };
    const text: StructureEntity = {
      id: generateId('block'),
      name: 'Описание',
      type: 'block',
      parentId: section.id,
      position: 1,
      visible: true,
      blockKind: 'text',
      content: 'Отредактируйте содержимое этой страницы в OneCore Studio.',
      createdAt: ts,
      updatedAt: ts,
    };
    this.doc.entities.push(page, section, heading, text);
    return page;
  }

  ensurePageForNode(entityId: string): { page: StructureEntity; structure: StructureDocument; validation: StructureValidationResult } {
    const target = this.doc.entities.find(e => e.id === entityId);
    if (!target) throw new Error(`Entity "${entityId}" not found`);
    const existing = this.doc.entities.find(e => e.parentId === entityId && e.type === 'page');
    if (existing) {
      return { page: structuredClone(existing), ...this.get() };
    }
    const page = this.createDefaultPageFor(target.id, target.name);
    normalizePositions(this.doc.entities);
    this.doc.updatedAt = nowIso();
    this.syncRegistries();
    this.persist();
    return { page: structuredClone(page), ...this.get() };
  }

  updateEntity(entityId: string, patch: Record<string, unknown>): {
    entity: StructureEntity;
    warning?: string;
    structure: StructureDocument;
    validation: StructureValidationResult;
  } {
    const entity = this.doc.entities.find(e => e.id === entityId);
    if (!entity) throw new Error(`Entity "${entityId}" not found`);
    // §11 Optimistic version conflict protection
    if (typeof patch.expectedVersion === 'number' && Number.isFinite(patch.expectedVersion)) {
      const currentVersion = typeof entity.version === 'number' ? entity.version : 1;
      if (patch.expectedVersion !== currentVersion) {
        throw new Error(`VERSION_CONFLICT: Entity "${entityId}" is at v${currentVersion}, expected v${patch.expectedVersion}`);
      }
    }
    let warning: string | undefined;

    // Permanent ID invariant: ignore any attempt to change entity.id
    if (typeof patch.name === 'string' && patch.name.trim().length > 0) {
      entity.name = patch.name.trim().slice(0, 140);
    }
    if (typeof patch.visible === 'boolean') {
      entity.visible = patch.visible;
    }

    // Controlled move with cycle prevention
    if ('parentId' in patch) {
      const nextParent = typeof patch.parentId === 'string' && patch.parentId.trim().length > 0
        ? patch.parentId.trim()
        : null;
      if (nextParent !== null) {
        if (nextParent === entity.id || isDescendant(this.doc.entities, nextParent, entity.id)) {
          throw new TypeError('Cannot move an entity inside itself or its descendant');
        }
        if (!this.doc.entities.some(e => e.id === nextParent)) {
          throw new Error(`Target parent "${nextParent}" not found`);
        }
      }
      entity.parentId = nextParent;
    }

    if (typeof patch.position === 'number' && Number.isFinite(patch.position)) {
      const targetPos = Math.max(0, Math.round(patch.position));
      const siblings = this.doc.entities
        .filter(e => e.parentId === entity.parentId && e.id !== entity.id)
        .sort((a, b) => a.position - b.position);
      const clamped = Math.min(siblings.length, targetPos);
      siblings.splice(clamped, 0, entity);
      siblings.forEach((s, idx) => { s.position = idx; });
    }

    // Controlled type conversion — NEVER changes entity.id, preserves all existing fields safely.
    if (typeof patch.type === 'string' && ENTITY_TYPES.has(patch.type as StructureEntityType)) {
      const nextType = patch.type as StructureEntityType;
      if (nextType !== entity.type) {
        const previousType = entity.type;
        const preserved: Record<string, unknown> = { ...(entity.preservedData ?? {}) };
        if (previousType === 'block' && entity.blockKind !== undefined) {
          preserved.previousBlockKind = entity.blockKind;
        }
        if (previousType === 'page_section' && entity.layout !== undefined) {
          preserved.previousLayout = entity.layout;
        }
        if (entity.content !== undefined && entity.content.length > 0) {
          preserved.previousContent = entity.content;
        }
        preserved.convertedFrom = previousType;
        preserved.convertedAt = nowIso();
        entity.preservedData = preserved;
        entity.type = nextType;
        entity.meta = {
          ...(entity.meta ?? {}),
          conversionHistory: [
            ...(Array.isArray(entity.meta?.conversionHistory) ? (entity.meta!.conversionHistory as unknown[]) : []),
            { from: previousType, to: nextType, at: nowIso() },
          ].slice(-20),
        };
        if (nextType === 'page_section' && !entity.layout) entity.layout = 'stack';
        if (nextType === 'block' && !entity.blockKind) entity.blockKind = 'text';
        warning = `Тип изменён: ${previousType} → ${nextType}. Постоянный ID (${entity.id}) и содержимое сохранены.`;
      }
    }

    if ('targetId' in patch) {
      if (typeof patch.targetId === 'string' && patch.targetId.trim()) {
        entity.targetId = patch.targetId.trim().slice(0, 80);
      } else {
        delete entity.targetId;
      }
    }
    if ('action' in patch) {
      if (typeof patch.action === 'string' && patch.action.trim()) {
        if (!isSafeActionOrUrl(patch.action)) throw new TypeError('Invalid action or URL');
        entity.action = patch.action.trim().slice(0, 300);
      } else {
        delete entity.action;
      }
    }
    if ('icon' in patch) {
      if (typeof patch.icon === 'string' && patch.icon.trim()) entity.icon = patch.icon.trim().slice(0, 40);
      else delete entity.icon;
    }
    if ('layout' in patch) {
      if (typeof patch.layout === 'string' && SECTION_LAYOUTS.has(patch.layout as PageSectionLayout)) {
        entity.layout = patch.layout as PageSectionLayout;
      }
    }
    if ('blockKind' in patch && typeof patch.blockKind === 'string') {
      const cleanedKind = patch.blockKind.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 50);
      if (cleanedKind && (this.blockCatalog.has(cleanedKind) || BLOCK_KINDS.has(cleanedKind))) {
        entity.blockKind = cleanedKind;
      }
    }
    if ('displayMode' in patch && typeof patch.displayMode === 'string' && DISPLAY_MODES.has(patch.displayMode as BlockDisplayMode)) {
      entity.displayMode = patch.displayMode as BlockDisplayMode;
    }
    if ('updateMode' in patch && typeof patch.updateMode === 'string' && UPDATE_MODES.has(patch.updateMode as BlockUpdateMode)) {
      entity.updateMode = patch.updateMode as BlockUpdateMode;
    }
    if ('blockRole' in patch && typeof patch.blockRole === 'string' && BLOCK_ROLES.has(patch.blockRole as BlockRole)) {
      entity.blockRole = patch.blockRole as BlockRole;
    }
    if ('content' in patch) {
      if (typeof patch.content === 'string') entity.content = patch.content.slice(0, 16000);
      else delete entity.content;
    }
    if ('description' in patch) {
      if (typeof patch.description === 'string') entity.description = patch.description.slice(0, 2000);
      else delete entity.description;
    }
    if ('url' in patch) {
      if (typeof patch.url === 'string' && patch.url.trim()) {
        if (!isSafeActionOrUrl(patch.url)) throw new TypeError('Invalid URL');
        entity.url = patch.url.trim().slice(0, 500);
      } else {
        delete entity.url;
      }
    }
    if ('buttonLabel' in patch) {
      if (typeof patch.buttonLabel === 'string') entity.buttonLabel = patch.buttonLabel.slice(0, 120);
      else delete entity.buttonLabel;
    }
    if ('items' in patch && Array.isArray(patch.items)) {
      entity.items = patch.items.filter((x): x is string => typeof x === 'string').slice(0, 200).map(x => x.slice(0, 500));
    }

    if ('status' in patch && (patch.status === 'active' || patch.status === 'hidden' || patch.status === 'archived')) {
      entity.status = patch.status;
      entity.visible = patch.status === 'active';
    } else if (typeof patch.visible === 'boolean') {
      entity.status = patch.visible ? 'active' : 'hidden';
    }

    entity.version = (typeof entity.version === 'number' && entity.version >= 1 ? entity.version : 1) + 1;
    entity.updatedAt = nowIso();
    normalizePositions(this.doc.entities);
    this.doc.updatedAt = nowIso();
    this.syncRegistries();
    this.persist();
    return {
      entity: structuredClone(entity),
      ...(warning !== undefined ? { warning } : {}),
      ...this.get(),
    };
  }

  deleteEntity(entityId: string, mode: 'reparent' | 'cascade' = 'reparent'): {
    deletedIds: string[];
    clearedReferenceIds: string[];
    removedRelationsCount: number;
    structure: StructureDocument;
    validation: StructureValidationResult;
  } {
    const target = this.doc.entities.find(e => e.id === entityId);
    if (!target) throw new Error(`Entity "${entityId}" not found`);

    const deletedIds: string[] = [];
    if (mode === 'cascade') {
      const queue = [entityId];
      const toDelete = new Set<string>();
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (toDelete.has(current)) continue;
        toDelete.add(current);
        deletedIds.push(current);
        for (const child of this.doc.entities) {
          if (child.parentId === current) queue.push(child.id);
        }
      }
      this.doc.entities = this.doc.entities.filter(e => !toDelete.has(e.id));
    } else {
      for (const child of this.doc.entities) {
        if (child.parentId === entityId) {
          child.parentId = target.parentId;
          child.version = (typeof child.version === 'number' && child.version >= 1 ? child.version : 1) + 1;
          child.updatedAt = nowIso();
        }
      }
      this.doc.entities = this.doc.entities.filter(e => e.id !== entityId);
      deletedIds.push(entityId);
    }

    // §14.5 Rule 6: Never leave silently dangling targetId references to deleted entities.
    const deletedSet = new Set(deletedIds);
    const clearedReferenceIds: string[] = [];
    for (const entity of this.doc.entities) {
      if (entity.targetId && deletedSet.has(entity.targetId)) {
        delete entity.targetId;
        entity.version = (typeof entity.version === 'number' && entity.version >= 1 ? entity.version : 1) + 1;
        entity.updatedAt = nowIso();
        clearedReferenceIds.push(entity.id);
      }
    }

    // §9 & §14.5: Do NOT destroy auxiliary blocks linked by explicit RelationManager relations;
    // simply remove relation edges referencing deleted entity IDs so no dangling links remain.
    const removedRelations = this.relationManager.removeForDeletedIds(deletedSet);

    normalizePositions(this.doc.entities);
    this.doc.updatedAt = nowIso();
    this.syncRegistries();
    this.persist();
    return { deletedIds, clearedReferenceIds, removedRelationsCount: removedRelations.length, ...this.get() };
  }

  reset(): { structure: StructureDocument; validation: StructureValidationResult } {
    this.doc = defaultStructureDocument();
    this.relationManager.load(this.doc.relations);
    this.syncRegistries();
    this.persist();
    return this.get();
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const temp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(temp, JSON.stringify(this.doc, null, 2) + '\n', 'utf8');
    renameSync(temp, this.storagePath);
  }
}
