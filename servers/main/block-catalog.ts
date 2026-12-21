export type FunctionalBlockType =
  | 'list'
  | 'list-header'
  | 'form'
  | 'info'
  | 'indicator'
  | 'relation-tree'
  | 'event-log'
  | 'chart'
  | 'control'
  | 'auxiliary';

export type ContentBlockType =
  | 'heading'
  | 'text'
  | 'image'
  | 'button'
  | 'video'
  | 'card'
  | 'gallery'
  | 'table';

export type BlockKind = FunctionalBlockType | ContentBlockType;

/** §8.2 Display mode — separated from functional block type. */
export type BlockDisplayMode = 'inline' | 'modal' | 'sidebar' | 'dropdown' | 'panel';

/** §8.3 Update mode — separated from data category. */
export type BlockUpdateMode = 'static' | 'on-demand' | 'interval' | 'live';

/** §8.4 Block relation role. */
export type BlockRole = 'standalone' | 'primary' | 'auxiliary' | 'multi-linked' | 'nested';

export interface BlockCatalogEntry {
  type: string;
  label: string;
  category: 'functional' | 'content' | 'custom';
  description: string;
  defaultDisplayMode: BlockDisplayMode;
  defaultUpdateMode: BlockUpdateMode;
  supportsNesting: boolean;
  allowedRoles: BlockRole[];
}

export const DISPLAY_MODES = new Set<BlockDisplayMode>(['inline', 'modal', 'sidebar', 'dropdown', 'panel']);
export const UPDATE_MODES = new Set<BlockUpdateMode>(['static', 'on-demand', 'interval', 'live']);
export const BLOCK_ROLES = new Set<BlockRole>(['standalone', 'primary', 'auxiliary', 'multi-linked', 'nested']);

const BUILTIN_CATALOG: BlockCatalogEntry[] = [
  // §8.1 Functional types
  {
    type: 'list',
    label: 'Список / таблица',
    category: 'functional',
    description: 'Основное представление коллекции сущностей или инструментов.',
    defaultDisplayMode: 'inline',
    defaultUpdateMode: 'on-demand',
    supportsNesting: true,
    allowedRoles: ['standalone', 'primary', 'multi-linked', 'nested'],
  },
  {
    type: 'list-header',
    label: 'Шапка списка',
    category: 'functional',
    description: 'Вспомогательная панель заголовка, фильтров и действий списка.',
    defaultDisplayMode: 'inline',
    defaultUpdateMode: 'static',
    supportsNesting: false,
    allowedRoles: ['auxiliary', 'standalone', 'nested'],
  },
  {
    type: 'form',
    label: 'Форма',
    category: 'functional',
    description: 'Создание и редактирование данных (может открываться в модалке или боковой панели).',
    defaultDisplayMode: 'modal',
    defaultUpdateMode: 'static',
    supportsNesting: false,
    allowedRoles: ['standalone', 'auxiliary', 'multi-linked'],
  },
  {
    type: 'info',
    label: 'Информационный блок',
    category: 'functional',
    description: 'Справка, контекстная карточка или пояснение.',
    defaultDisplayMode: 'inline',
    defaultUpdateMode: 'static',
    supportsNesting: true,
    allowedRoles: ['standalone', 'auxiliary', 'nested'],
  },
  {
    type: 'indicator',
    label: 'Индикатор / показатели',
    category: 'functional',
    description: 'Сводные метрики, доступность и статусные показатели.',
    defaultDisplayMode: 'inline',
    defaultUpdateMode: 'interval',
    supportsNesting: false,
    allowedRoles: ['standalone', 'auxiliary', 'multi-linked'],
  },
  {
    type: 'relation-tree',
    label: 'Дерево связей',
    category: 'functional',
    description: 'Отображение ID-связей между сущностями и блоками.',
    defaultDisplayMode: 'panel',
    defaultUpdateMode: 'on-demand',
    supportsNesting: false,
    allowedRoles: ['auxiliary', 'standalone', 'multi-linked'],
  },
  {
    type: 'event-log',
    label: 'Журнал событий',
    category: 'functional',
    description: 'Поток событий и телеметрии (часто используется в режиме Live).',
    defaultDisplayMode: 'panel',
    defaultUpdateMode: 'live',
    supportsNesting: false,
    allowedRoles: ['auxiliary', 'standalone', 'multi-linked'],
  },
  {
    type: 'chart',
    label: 'График / визуализация',
    category: 'functional',
    description: 'Визуализация показателей и динамики.',
    defaultDisplayMode: 'inline',
    defaultUpdateMode: 'interval',
    supportsNesting: false,
    allowedRoles: ['standalone', 'auxiliary', 'multi-linked'],
  },
  {
    type: 'control',
    label: 'Блок управления',
    category: 'functional',
    description: 'Кнопки команд, переключатели и действия над сущностью.',
    defaultDisplayMode: 'inline',
    defaultUpdateMode: 'static',
    supportsNesting: false,
    allowedRoles: ['auxiliary', 'standalone', 'primary'],
  },
  {
    type: 'auxiliary',
    label: 'Вспомогательное представление',
    category: 'functional',
    description: 'Связанное вспомогательное представление другого объекта.',
    defaultDisplayMode: 'sidebar',
    defaultUpdateMode: 'on-demand',
    supportsNesting: true,
    allowedRoles: ['auxiliary', 'multi-linked', 'nested'],
  },
  // Content block types (compatible with v1 pages)
  { type: 'heading', label: 'Заголовок', category: 'content', description: 'Крупный заголовок секции или страницы.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: false, allowedRoles: ['standalone', 'nested'] },
  { type: 'text', label: 'Текст', category: 'content', description: 'Текстовый абзац или описание.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: false, allowedRoles: ['standalone', 'nested'] },
  { type: 'image', label: 'Изображение', category: 'content', description: 'Визуальный медиа-элемент по безопасному URL.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: false, allowedRoles: ['standalone', 'nested'] },
  { type: 'button', label: 'Кнопка', category: 'content', description: 'Переход по безопасному маршруту или URL.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: false, allowedRoles: ['standalone', 'auxiliary', 'nested'] },
  { type: 'video', label: 'Видео', category: 'content', description: 'Ссылка на видео-материал.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: false, allowedRoles: ['standalone', 'nested'] },
  { type: 'card', label: 'Карточка', category: 'content', description: 'Сгруппированный контентный блок с описанием и действием.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: true, allowedRoles: ['standalone', 'nested'] },
  { type: 'gallery', label: 'Галерея', category: 'content', description: 'Сетка изображений или карточек.', defaultDisplayMode: 'inline', defaultUpdateMode: 'static', supportsNesting: false, allowedRoles: ['standalone', 'nested'] },
  { type: 'table', label: 'Таблица', category: 'content', description: 'Простая таблица по разделителю |.', defaultDisplayMode: 'inline', defaultUpdateMode: 'on-demand', supportsNesting: false, allowedRoles: ['standalone', 'primary', 'nested'] },
];

/**
 * §7 Extensible Block Catalog — registers built-in and custom functional block types
 * together with display modes and update modes.
 */
export class BlockCatalog {
  private readonly entries = new Map<string, BlockCatalogEntry>();

  constructor() {
    for (const entry of BUILTIN_CATALOG) {
      this.entries.set(entry.type, { ...entry, allowedRoles: [...entry.allowedRoles] });
    }
  }

  has(type: string): boolean {
    return this.entries.has(type);
  }

  get(type: string): BlockCatalogEntry | undefined {
    const found = this.entries.get(type);
    return found ? { ...found, allowedRoles: [...found.allowedRoles] } : undefined;
  }

  list(category?: BlockCatalogEntry['category']): BlockCatalogEntry[] {
    const all = [...this.entries.values()];
    const filtered = category ? all.filter(e => e.category === category) : all;
    return filtered.map(e => ({ ...e, allowedRoles: [...e.allowedRoles] }));
  }

  register(entry: {
    type: string;
    label: string;
    description?: string;
    defaultDisplayMode?: BlockDisplayMode;
    defaultUpdateMode?: BlockUpdateMode;
    supportsNesting?: boolean;
    allowedRoles?: BlockRole[];
  }): BlockCatalogEntry {
    const type = entry.type.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 50);
    if (!type) throw new TypeError('Block type identifier is required');
    const displayMode = entry.defaultDisplayMode && DISPLAY_MODES.has(entry.defaultDisplayMode) ? entry.defaultDisplayMode : 'inline';
    const updateMode = entry.defaultUpdateMode && UPDATE_MODES.has(entry.defaultUpdateMode) ? entry.defaultUpdateMode : 'static';
    const roles = Array.isArray(entry.allowedRoles) && entry.allowedRoles.length > 0
      ? entry.allowedRoles.filter(r => BLOCK_ROLES.has(r))
      : (['standalone', 'auxiliary'] as BlockRole[]);
    const record: BlockCatalogEntry = {
      type,
      label: (entry.label?.trim() || type).slice(0, 80),
      category: 'custom',
      description: (entry.description?.trim() || 'Пользовательский тип блока').slice(0, 400),
      defaultDisplayMode: displayMode,
      defaultUpdateMode: updateMode,
      supportsNesting: Boolean(entry.supportsNesting),
      allowedRoles: roles.length > 0 ? roles : ['standalone'],
    };
    this.entries.set(type, record);
    return { ...record, allowedRoles: [...record.allowedRoles] };
  }

  metadata(): {
    displayModes: BlockDisplayMode[];
    updateModes: BlockUpdateMode[];
    roles: BlockRole[];
  } {
    return {
      displayModes: [...DISPLAY_MODES],
      updateModes: [...UPDATE_MODES],
      roles: [...BLOCK_ROLES],
    };
  }
}
