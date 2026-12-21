import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type ListBlockMode = 'editable' | 'read-only';

export type CardComponentCategory =
  | 'base'
  | 'info'
  | 'indicator'
  | 'control'
  | 'action'
  | 'relation';

export type CardComponentId =
  | 'icon'
  | 'title'
  | 'description'
  | 'metadata'
  | 'status'
  | 'indicator'
  | 'counter'
  | 'toggle'
  | 'badge'
  | 'progress'
  | 'date'
  | 'action-edit'
  | 'action-delete'
  | 'action-custom'
  | 'relation'
  | (string & {});

/**
 * §20 Card Component Registry entry — describes an available reusable component
 * that can be enabled inside list item cards without altering base list code.
 */
export interface CardComponentEntry {
  id: string;
  label: string;
  category: CardComponentCategory;
  description: string;
  enabled: boolean;
  builtin: boolean;
  allowedModes: ListBlockMode[];
  /** Modes in which this component is part of the mandatory contract structure. */
  mandatoryForModes: ListBlockMode[];
  dataField?: string;
  displaySettings?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export type FormFieldType = 'text' | 'textarea' | 'select' | 'number' | 'boolean' | 'date';

export interface ListFormFieldSpec {
  key: string;
  label: string;
  type: FormFieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  group?: string;
  defaultValue?: string | number | boolean;
}

export interface ListHeaderConfig {
  search: boolean;
  filters: {
    enabled: boolean;
    count: number;
    autoDiscover: boolean;
    /** Optional admin-selected field keys overriding automatic discovery. */
    customFields?: [string?, string?];
  };
  addButton: boolean;
  addButtonLabel?: string;
}

export interface ListCardConfig {
  components: Record<string, boolean>;
  customActionLabel?: string;
}

export interface ListFormSchema {
  createTitle: string;
  editTitle: string;
  fields: ListFormFieldSpec[];
}

/**
 * §21 & §23 List Registry configuration for a single list block instance.
 * Decoupled from CardComponentRegistry and decoupled from actual data records.
 */
export interface ListConfig {
  /** Permanent unique identifier of the list configuration. */
  id: string;
  /** Optional permanent Entity Registry ID (e.g. 'block-100') linked to this list. */
  entityId?: string;
  type: 'list';
  name: string;
  description?: string;
  mode: ListBlockMode;
  header: ListHeaderConfig;
  card: ListCardConfig;
  form: ListFormSchema;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A data record displayed as a card inside a List Block.
 */
export interface ListItemRecord {
  id: string;
  listId: string;
  icon?: string;
  title: string;
  description?: string;
  category?: string;
  metadata?: string;
  status?: string;
  indicator?: string;
  counter?: number;
  toggle?: boolean;
  badge?: string;
  progress?: number;
  date?: string;
  relation?: string;
  customFields?: Record<string, string | number | boolean>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DiscoveredFilterOption {
  value: string;
  count: number;
}

export interface DiscoveredFilter {
  slot: 1 | 2;
  field: string;
  label: string;
  source: 'auto' | 'manual';
  options: DiscoveredFilterOption[];
}

export interface ListContractViolation {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ListBundle {
  config: ListConfig;
  availableComponents: CardComponentEntry[];
  discoveredFilters: DiscoveredFilter[];
  items: ListItemRecord[];
  totalItems: number;
  filteredItems: number;
  contractWarnings: ListContractViolation[];
}

export interface ListRegistryDocument {
  version: 1;
  cardComponents: CardComponentEntry[];
  lists: ListConfig[];
  items: ListItemRecord[];
  updatedAt: string;
}

const FIELD_LABELS: Record<string, string> = {
  category: 'Категория / тип',
  status: 'Статус',
  indicator: 'Индикатор',
  badge: 'Метка',
  relation: 'Связанная сущность',
  toggle: 'Переключатель',
};

const FILTERABLE_CANDIDATES = ['category', 'status', 'indicator', 'badge', 'relation'] as const;

function nowIso(): string {
  return new Date().toISOString();
}

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return cleaned.length > 0 ? cleaned : `${prefix}-${randomUUID().slice(0, 8)}`;
}

function cleanStr(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : undefined;
}

function defaultCardComponents(ts: string): CardComponentEntry[] {
  const base: Array<Omit<CardComponentEntry, 'createdAt' | 'updatedAt' | 'builtin' | 'enabled'>> = [
    {
      id: 'icon',
      label: 'Иконка объекта',
      category: 'base',
      description: 'Визуальная идентификация объекта в левой части карточки.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'icon',
    },
    {
      id: 'title',
      label: 'Наименование',
      category: 'base',
      description: 'Основное название объекта. Обязательный элемент любой карточки.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: ['editable', 'read-only'],
      dataField: 'title',
    },
    {
      id: 'description',
      label: 'Описание',
      category: 'info',
      description: 'Краткое пояснение или подзаголовок объекта.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'description',
    },
    {
      id: 'metadata',
      label: 'Дополнительные сведения',
      category: 'info',
      description: 'Ключевые характеристики, категория и технические метаданные.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'metadata',
    },
    {
      id: 'status',
      label: 'Статус',
      category: 'indicator',
      description: 'Текущее состояние объекта (Активен, В работе, Отключён и т.д.).',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'status',
    },
    {
      id: 'indicator',
      label: 'Индикатор',
      category: 'indicator',
      description: 'Точечный или цветовой показатель состояния/уровня.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'indicator',
    },
    {
      id: 'counter',
      label: 'Счётчик',
      category: 'indicator',
      description: 'Числовой показатель (количество запусков, правил, задач).',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'counter',
    },
    {
      id: 'toggle',
      label: 'Переключатель (ON/OFF)',
      category: 'control',
      description: 'Быстрое включение/отключение записи прямо в карточке.',
      allowedModes: ['editable'],
      mandatoryForModes: [],
      dataField: 'toggle',
    },
    {
      id: 'badge',
      label: 'Метка',
      category: 'info',
      description: 'Компактная метка типа, приоритета или уровня события.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'badge',
    },
    {
      id: 'progress',
      label: 'Прогресс',
      category: 'indicator',
      description: 'Полоса выполнения от 0% до 100%.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'progress',
    },
    {
      id: 'date',
      label: 'Дата',
      category: 'info',
      description: 'Дата создания, обновления или события.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'date',
    },
    {
      id: 'action-edit',
      label: 'Редактирование',
      category: 'action',
      description: 'Открывает модальное окно изменения записи. Обязательно для редактируемого списка.',
      allowedModes: ['editable'],
      mandatoryForModes: ['editable'],
    },
    {
      id: 'action-delete',
      label: 'Удаление',
      category: 'action',
      description: 'Удаление записи с двухшаговым подтверждением. Обязательно для редактируемого списка.',
      allowedModes: ['editable'],
      mandatoryForModes: ['editable'],
    },
    {
      id: 'action-custom',
      label: 'Пользовательское действие',
      category: 'action',
      description: 'Дополнительная кнопка действия, настраиваемая для конкретного списка.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
    },
    {
      id: 'relation',
      label: 'Связанная сущность',
      category: 'relation',
      description: 'Ссылка по постоянному ID на другую сущность или блок.',
      allowedModes: ['editable', 'read-only'],
      mandatoryForModes: [],
      dataField: 'relation',
    },
  ];
  return base.map((item) => ({
    ...item,
    enabled: true,
    builtin: true,
    createdAt: ts,
    updatedAt: ts,
  }));
}

function defaultFormFields(): ListFormFieldSpec[] {
  return [
    { key: 'title', label: 'Наименование', type: 'text', required: true, placeholder: 'Введите название', group: 'Основное' },
    { key: 'description', label: 'Описание', type: 'textarea', placeholder: 'Краткое описание объекта', group: 'Основное' },
    { key: 'category', label: 'Категория / тип', type: 'text', placeholder: 'Например: Поиск, Контроль доступа', group: 'Классификация' },
    { key: 'status', label: 'Статус', type: 'select', options: ['Активен', 'В работе', 'Отключён', 'Архив'], defaultValue: 'Активен', group: 'Классификация' },
    { key: 'metadata', label: 'Доп. сведения', type: 'text', placeholder: 'Важные характеристики', group: 'Дополнительно' },
    { key: 'indicator', label: 'Индикатор', type: 'select', options: ['Норма', 'Внимание', 'Ошибка', 'Инфо'], defaultValue: 'Норма', group: 'Дополнительно' },
    { key: 'badge', label: 'Метка', type: 'text', placeholder: 'Короткий тег', group: 'Дополнительно' },
    { key: 'counter', label: 'Счётчик', type: 'number', placeholder: '0', group: 'Показатели' },
    { key: 'progress', label: 'Прогресс (0–100)', type: 'number', placeholder: '0', group: 'Показатели' },
    { key: 'date', label: 'Дата', type: 'date', group: 'Дополнительно' },
    { key: 'relation', label: 'Связанная сущность (ID)', type: 'text', placeholder: 'Например: block-100', group: 'Связи' },
    { key: 'toggle', label: 'Включено', type: 'boolean', defaultValue: true, group: 'Управление' },
  ];
}

function defaultListsAndItems(ts: string): { lists: ListConfig[]; items: ListItemRecord[] } {
  const lists: ListConfig[] = [
    {
      id: 'list-agent-tools',
      entityId: 'block-100',
      type: 'list',
      name: 'Инструменты агентов',
      description: 'Редактируемый контрактный список инструментов, привязанный к сущности block-100.',
      mode: 'editable',
      header: {
        search: true,
        filters: { enabled: true, count: 2, autoDiscover: true },
        addButton: true,
        addButtonLabel: 'Добавить инструмент',
      },
      card: {
        components: {
          icon: true,
          title: true,
          description: true,
          metadata: true,
          status: true,
          indicator: true,
          counter: true,
          toggle: true,
          badge: true,
          progress: false,
          date: false,
          'action-edit': true,
          'action-delete': true,
          'action-custom': false,
          relation: true,
        },
      },
      form: {
        createTitle: 'Новый инструмент агента',
        editTitle: 'Редактирование инструмента',
        fields: defaultFormFields(),
      },
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'list-rules',
      type: 'list',
      name: 'Правила',
      description: 'Редактируемый список правил с переключателем доступности ON/OFF.',
      mode: 'editable',
      header: {
        search: true,
        filters: { enabled: true, count: 2, autoDiscover: true },
        addButton: true,
        addButtonLabel: 'Добавить правило',
      },
      card: {
        components: {
          icon: true,
          title: true,
          description: true,
          metadata: false,
          status: true,
          indicator: true,
          counter: false,
          toggle: true,
          badge: true,
          progress: false,
          date: false,
          'action-edit': true,
          'action-delete': true,
          'action-custom': false,
          relation: false,
        },
      },
      form: {
        createTitle: 'Новое правило',
        editTitle: 'Редактирование правила',
        fields: defaultFormFields(),
      },
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'list-projects',
      type: 'list',
      name: 'Проекты',
      description: 'Редактируемый список проектов с индикатором прогресса (без переключателя ON/OFF).',
      mode: 'editable',
      header: {
        search: true,
        filters: { enabled: true, count: 2, autoDiscover: true },
        addButton: true,
        addButtonLabel: 'Добавить проект',
      },
      card: {
        components: {
          icon: true,
          title: true,
          description: true,
          metadata: true,
          status: true,
          indicator: true,
          counter: false,
          toggle: false,
          badge: false,
          progress: true,
          date: true,
          'action-edit': true,
          'action-delete': true,
          'action-custom': false,
          relation: true,
        },
      },
      form: {
        createTitle: 'Новый проект',
        editTitle: 'Редактирование проекта',
        fields: defaultFormFields(),
      },
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'list-events',
      type: 'list',
      name: 'История событий',
      description: 'Информационный список (read-only) — добавление, редактирование и удаление отключены.',
      mode: 'read-only',
      header: {
        search: true,
        filters: { enabled: true, count: 2, autoDiscover: true },
        addButton: false,
      },
      card: {
        components: {
          icon: true,
          title: true,
          description: true,
          metadata: true,
          status: true,
          indicator: true,
          counter: false,
          toggle: false,
          badge: true,
          progress: false,
          date: true,
          'action-edit': false,
          'action-delete': false,
          'action-custom': false,
          relation: true,
        },
      },
      form: {
        createTitle: 'Новое событие',
        editTitle: 'Просмотр события',
        fields: defaultFormFields(),
      },
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const today = ts.slice(0, 10);
  const items: ListItemRecord[] = [
    // Инструменты агентов (linked to block-100)
    { id: 'tool-web-search', listId: 'list-agent-tools', icon: '🔍', title: 'Поиск в интернете', description: 'Веб-поиск и сбор актуальных источников для агента.', category: 'Поиск', metadata: 'search_web · Инструмент агента', status: 'Активен', indicator: 'Норма', counter: 128, toggle: true, badge: 'core', relation: 'block-103', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'tool-code-search', listId: 'list-agent-tools', icon: '🧭', title: 'Поиск по коду', description: 'Быстрая индексация и поиск символов по модулям проекта.', category: 'Поиск', metadata: 'search_code · Локальный индекс', status: 'Активен', indicator: 'Норма', counter: 94, toggle: true, badge: 'core', relation: 'block-105', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'tool-read-file', listId: 'list-agent-tools', icon: '📄', title: 'Чтение файлов', description: 'Чтение исходного кода, конфигов и документации в рабочей области.', category: 'Файлы', metadata: 'read_file · Read-only', status: 'Активен', indicator: 'Норма', counter: 215, toggle: true, badge: 'fs', relation: 'block-104', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'tool-registry-lookup', listId: 'list-agent-tools', icon: '🗂', title: 'Поиск в Entity Registry', description: 'Проверка существования сущностей и связей по постоянному ID.', category: 'Анализ', metadata: 'registry_lookup · API §14', status: 'Активен', indicator: 'Норма', counter: 61, toggle: true, badge: 'registry', relation: 'menu-main', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'tool-archive-sync', listId: 'list-agent-tools', icon: '📦', title: 'Архивация снапшотов', description: 'Отложенное резервное копирование модулей и конфигураций.', category: 'Файлы', metadata: 'snapshot_sync · Временно выключен', status: 'Отключён', indicator: 'Внимание', counter: 7, toggle: false, badge: 'backup', relation: 'block-100', version: 1, createdAt: ts, updatedAt: ts },
    // Правила
    { id: 'rule-access', listId: 'list-rules', icon: '🛡', title: 'Правило проверки доступа', description: 'Проверяет происхождение запросов перед изменением конфигураций.', category: 'Контроль доступа', status: 'Активен', indicator: 'Норма', toggle: true, badge: 'обязательно', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'rule-id-integrity', listId: 'list-rules', icon: '🔗', title: 'Сохранение постоянных ID', description: 'Запрещает смену ID при переименовании, перемещении и смене типа.', category: 'Целостность', status: 'Активен', indicator: 'Норма', toggle: true, badge: 'ядро', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'rule-list-contract', listId: 'list-rules', icon: '📋', title: 'Контракт блока «Список»', description: 'Редактируемый список обязан содержать кнопку добавления, изменение и удаление.', category: 'Структура', status: 'Активен', indicator: 'Норма', toggle: true, badge: 'v2.0', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'rule-auto-archive', listId: 'list-rules', icon: '🗄', title: 'Автоархивирование черновиков', description: 'Переводит неактивные черновики в архив спустя 30 дней.', category: 'Автоматизация', status: 'Отключён', indicator: 'Внимание', toggle: false, badge: 'опция', version: 1, createdAt: ts, updatedAt: ts },
    // Проекты
    { id: 'proj-onecore', listId: 'list-projects', icon: '🚀', title: 'OneCoreAI-M', description: 'Основная модульно-блочная платформа и рабочая область чата.', category: 'Платформа', metadata: '3 процесса + HUB', status: 'В работе', indicator: 'Норма', progress: 84, date: today, relation: 'menu-main', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'proj-studio-docs', listId: 'list-projects', icon: '📚', title: 'Конструктор документации', description: 'Внутренний портал документации, собираемый из блоков Studio.', category: 'Документация', metadata: 'Публикация в /chat', status: 'Активен', indicator: 'Норма', progress: 62, date: today, relation: 'page-overview', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'proj-telemetry', listId: 'list-projects', icon: '📈', title: 'Центр телеметрии', description: 'Информационная витрина показателей и журналов системы.', category: 'Мониторинг', metadata: 'Режим read-only', status: 'В работе', indicator: 'Инфо', progress: 45, date: today, relation: 'block-104', version: 1, createdAt: ts, updatedAt: ts },
    // История событий (read-only)
    { id: 'evt-1', listId: 'list-events', icon: '✅', title: 'Реестр сущностей синхронизирован', description: 'Все сущности страницы проверены на уникальность ID.', category: 'Реестр', metadata: 'source: EntityRegistry', status: 'Активен', indicator: 'Норма', badge: 'INFO', date: today, relation: 'menu-main', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'evt-2', listId: 'list-events', icon: '🔗', title: 'Обновлены связи группы инструментов', description: 'Актуализированы связи header-for и controls для block-100.', category: 'Связи', metadata: 'source: RelationManager', status: 'Активен', indicator: 'Норма', badge: 'SYNC', date: today, relation: 'block-100', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'evt-3', listId: 'list-events', icon: '⚠', title: 'Проверка резервного копирования', description: 'Инструмент snapshot_sync отключён администратором.', category: 'Реестр', metadata: 'source: ListRegistry', status: 'Отключён', indicator: 'Внимание', badge: 'WARN', date: today, relation: 'list-agent-tools', version: 1, createdAt: ts, updatedAt: ts },
  ];

  return { lists, items };
}

function getItemFieldValue(item: ListItemRecord, field: string): string | undefined {
  switch (field) {
    case 'category': return item.category;
    case 'status': return item.status;
    case 'indicator': return item.indicator;
    case 'badge': return item.badge;
    case 'relation': return item.relation;
    case 'toggle': return typeof item.toggle === 'boolean' ? (item.toggle ? 'Включено' : 'Отключено') : undefined;
    default: {
      const cf = item.customFields?.[field];
      return cf === undefined || cf === '' ? undefined : String(cf);
    }
  }
}

export class ListBlockStore {
  private readonly filePath: string;
  private doc: ListRegistryDocument;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.doc = this.loadOrSeed();
  }

  private loadOrSeed(): ListRegistryDocument {
    try {
      if (existsSync(this.filePath)) {
        const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<ListRegistryDocument>;
        if (Array.isArray(raw.cardComponents) && Array.isArray(raw.lists) && Array.isArray(raw.items)) {
          return {
            version: 1,
            cardComponents: raw.cardComponents,
            lists: raw.lists,
            items: raw.items,
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso(),
          };
        }
      }
    } catch {
      // Fall through to clean seed if file is missing or unreadable
    }
    const ts = nowIso();
    const { lists, items } = defaultListsAndItems(ts);
    const seeded: ListRegistryDocument = {
      version: 1,
      cardComponents: defaultCardComponents(ts),
      lists,
      items,
      updatedAt: ts,
    };
    this.saveDoc(seeded);
    return seeded;
  }

  private saveDoc(next: ListRegistryDocument): void {
    next.updatedAt = nowIso();
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    renameSync(tmp, this.filePath);
    this.doc = next;
  }

  // ---- §20 Card Component Registry ----
  listCardComponents(): CardComponentEntry[] {
    return this.doc.cardComponents.map((c) => structuredClone(c));
  }

  getCardComponent(id: string): CardComponentEntry | undefined {
    const found = this.doc.cardComponents.find((c) => c.id === id);
    return found ? structuredClone(found) : undefined;
  }

  registerCardComponent(input: {
    id: string;
    label: string;
    category?: CardComponentCategory;
    description?: string;
    allowedModes?: ListBlockMode[];
    dataField?: string;
  }): CardComponentEntry {
    const id = sanitizeId(input.id, 'comp');
    const label = cleanStr(input.label, 80);
    if (!label) throw new Error('Component label is required');
    const ts = nowIso();
    const allowedCategories: CardComponentCategory[] = ['base', 'info', 'indicator', 'control', 'action', 'relation'];
    const category = input.category && allowedCategories.includes(input.category) ? input.category : 'info';
    const allowedModes = Array.isArray(input.allowedModes) && input.allowedModes.length > 0
      ? input.allowedModes.filter((m): m is ListBlockMode => m === 'editable' || m === 'read-only')
      : (['editable', 'read-only'] as ListBlockMode[]);
    if (allowedModes.length === 0) allowedModes.push('editable', 'read-only');

    const existingIdx = this.doc.cardComponents.findIndex((c) => c.id === id);
    if (existingIdx >= 0) {
      throw new Error(`Card component "${id}" already exists`);
    }
    const entry: CardComponentEntry = {
      id,
      label,
      category,
      description: cleanStr(input.description, 240) ?? 'Пользовательский компонент карточки.',
      enabled: true,
      builtin: false,
      allowedModes,
      mandatoryForModes: [],
      dataField: cleanStr(input.dataField, 60) ?? id,
      createdAt: ts,
      updatedAt: ts,
    };
    this.saveDoc({
      ...this.doc,
      cardComponents: [...this.doc.cardComponents, entry],
    });
    return structuredClone(entry);
  }

  updateCardComponent(id: string, patch: {
    label?: string;
    description?: string;
    enabled?: boolean;
    allowedModes?: ListBlockMode[];
    displaySettings?: Record<string, unknown>;
  }): CardComponentEntry {
    const idx = this.doc.cardComponents.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error(`Card component "${id}" not found`);
    const current = this.doc.cardComponents[idx]!;
    if (patch.enabled === false && current.mandatoryForModes.length > 0) {
      throw new Error(`Component "${current.id}" is mandatory for mode(s): ${current.mandatoryForModes.join(', ')}`);
    }
    const updated: CardComponentEntry = {
      ...current,
      ...(typeof patch.label === 'string' && patch.label.trim() ? { label: patch.label.trim().slice(0, 80) } : {}),
      ...(typeof patch.description === 'string' ? { description: patch.description.trim().slice(0, 240) } : {}),
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(Array.isArray(patch.allowedModes) && patch.allowedModes.length > 0
        ? { allowedModes: patch.allowedModes.filter((m): m is ListBlockMode => m === 'editable' || m === 'read-only') }
        : {}),
      ...(patch.displaySettings !== undefined && typeof patch.displaySettings === 'object' && patch.displaySettings !== null && !Array.isArray(patch.displaySettings)
        ? { displaySettings: structuredClone(patch.displaySettings) }
        : {}),
      updatedAt: nowIso(),
    };
    const nextComponents = [...this.doc.cardComponents];
    nextComponents[idx] = updated;
    this.saveDoc({ ...this.doc, cardComponents: nextComponents });
    return structuredClone(updated);
  }

  // ---- Contract validation & normalization ----
  private enforceContract(config: ListConfig): ListContractViolation[] {
    const warnings: ListContractViolation[] = [];
    const compMap = new Map(this.doc.cardComponents.map((c) => [c.id, c]));

    // Ensure every registered component has a boolean entry in config.card.components
    for (const comp of this.doc.cardComponents) {
      if (typeof config.card.components[comp.id] !== 'boolean') {
        config.card.components[comp.id] = false;
      }
      // Mandatory component rule (§19.1, §19.3)
      if (comp.mandatoryForModes.includes(config.mode) && !config.card.components[comp.id]) {
        config.card.components[comp.id] = true;
        warnings.push({
          code: 'MANDATORY_COMPONENT_ENFORCED',
          severity: 'warning',
          message: `Компонент «${comp.label}» обязателен для режима ${config.mode} и включён автоматически.`,
        });
      }
      // Disallow components restricted to another mode
      if (!comp.allowedModes.includes(config.mode) && config.card.components[comp.id]) {
        config.card.components[comp.id] = false;
        warnings.push({
          code: 'COMPONENT_MODE_RESTRICTED',
          severity: 'warning',
          message: `Компонент «${comp.label}» недоступен в режиме ${config.mode} и отключён.`,
        });
      }
    }

    // Warn if an enabled component is globally disabled in Card Component Registry
    for (const [compId, isOn] of Object.entries(config.card.components)) {
      if (!isOn) continue;
      const reg = compMap.get(compId);
      if (reg && !reg.enabled) {
        warnings.push({
          code: 'COMPONENT_GLOBALLY_DISABLED',
          severity: 'warning',
          message: `Компонент «${reg.label}» отключён в глобальном реестре компонентов карточки.`,
        });
      }
    }

    // Header contract for editable vs read-only (§19.2)
    if (config.mode === 'editable' && !config.header.addButton) {
      config.header.addButton = true;
      warnings.push({
        code: 'ADD_BUTTON_REQUIRED',
        severity: 'warning',
        message: 'Для редактируемого списка кнопка «Добавить» обязательна и включена автоматически.',
      });
    }
    if (config.header.filters.count < 0) config.header.filters.count = 0;
    if (config.header.filters.count > 2) config.header.filters.count = 2;

    return warnings;
  }

  // ---- Auto-discovery of top 2 repeating filters (§19.1) ----
  discoverFilters(config: ListConfig, items: ListItemRecord[]): DiscoveredFilter[] {
    if (!config.header.filters.enabled || config.header.filters.count === 0) return [];
    const maxCount = Math.min(2, config.header.filters.count);
    const manualFields = (config.header.filters.customFields ?? []).filter((f): f is string => typeof f === 'string' && f.trim().length > 0);

    const buildFilterForField = (field: string, slot: 1 | 2, source: 'auto' | 'manual'): DiscoveredFilter => {
      const counts = new Map<string, number>();
      for (const item of items) {
        const val = getItemFieldValue(item, field);
        if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
      }
      const options = [...counts.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ru'))
        .slice(0, 12);
      return {
        slot,
        field,
        label: FIELD_LABELS[field] ?? field,
        source,
        options,
      };
    };

    const chosen: Array<{ field: string; source: 'auto' | 'manual' }> = [];
    for (const f of manualFields.slice(0, maxCount)) {
      if (!chosen.some((c) => c.field === f)) {
        chosen.push({ field: f, source: 'manual' });
      }
    }

    if (config.header.filters.autoDiscover && chosen.length < maxCount) {
      const candidatePool = new Set<string>(FILTERABLE_CANDIDATES);
      for (const item of items) {
        if (item.customFields) {
          for (const k of Object.keys(item.customFields)) candidatePool.add(k);
        }
      }
      const scored = [...candidatePool]
        .filter((f) => !chosen.some((c) => c.field === f))
        .map((field) => {
          const counts = new Map<string, number>();
          let nonEmpty = 0;
          for (const item of items) {
            const val = getItemFieldValue(item, field);
            if (val) {
              nonEmpty += 1;
              counts.set(val, (counts.get(val) ?? 0) + 1);
            }
          }
          const distinct = counts.size;
          const repeats = [...counts.values()].filter((c) => c > 1).reduce((s, c) => s + c, 0);
          // Prefer fields present in most items with 2..10 repeating categories
          const score = distinct >= 2 && distinct <= 12
            ? repeats * 3 + nonEmpty * 2 + (FILTERABLE_CANDIDATES.includes(field as typeof FILTERABLE_CANDIDATES[number]) ? 1 : 0)
            : (distinct === 1 && nonEmpty > 0 ? nonEmpty : 0);
          return { field, distinct, nonEmpty, score };
        })
        .filter((s) => s.nonEmpty > 0)
        .sort((a, b) => b.score - a.score || a.field.localeCompare(b.field));

      for (const cand of scored) {
        if (chosen.length >= maxCount) break;
        chosen.push({ field: cand.field, source: 'auto' });
      }
    }

    return chosen.map((c, i) => buildFilterForField(c.field, (i + 1) as 1 | 2, c.source));
  }

  // ---- §21 List Registry CRUD ----
  private findListIndex(idOrEntityId: string): number {
    const byId = this.doc.lists.findIndex((l) => l.id === idOrEntityId);
    if (byId >= 0) return byId;
    return this.doc.lists.findIndex((l) => l.entityId === idOrEntityId);
  }

  listSummaries(): Array<{
    config: ListConfig;
    itemCount: number;
    discoveredFilters: DiscoveredFilter[];
  }> {
    return this.doc.lists.map((config) => {
      const items = this.doc.items.filter((i) => i.listId === config.id);
      return {
        config: structuredClone(config),
        itemCount: items.length,
        discoveredFilters: this.discoverFilters(config, items),
      };
    });
  }

  getListBundle(
    idOrEntityId: string,
    query?: { search?: string; filter1?: string; filter2?: string },
  ): ListBundle | undefined {
    const idx = this.findListIndex(idOrEntityId);
    if (idx < 0) return undefined;
    const config = structuredClone(this.doc.lists[idx]!);
    const contractWarnings = this.enforceContract(config);
    const allItems = this.doc.items.filter((i) => i.listId === config.id);
    const discoveredFilters = this.discoverFilters(config, allItems);

    let filtered = allItems;
    const search = query?.search?.trim().toLowerCase() ?? '';
    if (search) {
      filtered = filtered.filter((item) =>
        [item.id, item.title, item.description, item.category, item.metadata, item.status, item.badge, item.relation]
          .filter((v): v is string => typeof v === 'string')
          .some((v) => v.toLowerCase().includes(search)),
      );
    }
    if (query?.filter1 && query.filter1.trim() && discoveredFilters[0]) {
      const field = discoveredFilters[0].field;
      const target = query.filter1.trim();
      filtered = filtered.filter((item) => getItemFieldValue(item, field) === target);
    }
    if (query?.filter2 && query.filter2.trim() && discoveredFilters[1]) {
      const field = discoveredFilters[1].field;
      const target = query.filter2.trim();
      filtered = filtered.filter((item) => getItemFieldValue(item, field) === target);
    }

    return {
      config,
      availableComponents: this.listCardComponents(),
      discoveredFilters,
      items: filtered.map((i) => structuredClone(i)),
      totalItems: allItems.length,
      filteredItems: filtered.length,
      contractWarnings,
    };
  }

  createList(input: {
    id?: string;
    entityId?: string;
    name: string;
    description?: string;
    mode?: ListBlockMode;
    header?: Partial<ListHeaderConfig>;
    card?: { components?: Record<string, boolean>; customActionLabel?: string };
  }): ListBundle {
    const name = cleanStr(input.name, 100);
    if (!name) throw new Error('List name is required');
    const id = input.id ? sanitizeId(input.id, 'list') : `list-${randomUUID().slice(0, 8)}`;
    if (this.doc.lists.some((l) => l.id === id)) {
      throw new Error(`List "${id}" already exists`);
    }
    const mode: ListBlockMode = input.mode === 'read-only' ? 'read-only' : 'editable';
    const ts = nowIso();
    const defaultComponents: Record<string, boolean> = {};
    for (const comp of this.doc.cardComponents) {
      if (mode === 'read-only') {
        defaultComponents[comp.id] = ['icon', 'title', 'description', 'status', 'indicator', 'date'].includes(comp.id);
      } else {
        defaultComponents[comp.id] = ['icon', 'title', 'description', 'status', 'indicator', 'action-edit', 'action-delete'].includes(comp.id);
      }
    }
    const entityIdVal = cleanStr(input.entityId, 80);
    const descVal = cleanStr(input.description, 240);
    const addLabelVal = cleanStr(input.header?.addButtonLabel, 60);
    const customActionVal = cleanStr(input.card?.customActionLabel, 40);
    const rawCustomFields = Array.isArray(input.header?.filters?.customFields)
      ? input.header.filters.customFields.slice(0, 2).filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [];
    const headerConfig: ListHeaderConfig = {
      search: input.header?.search ?? true,
      filters: {
        enabled: input.header?.filters?.enabled ?? true,
        count: typeof input.header?.filters?.count === 'number' ? input.header.filters.count : 2,
        autoDiscover: input.header?.filters?.autoDiscover ?? true,
        ...(rawCustomFields.length > 0 ? { customFields: rawCustomFields as [string?, string?] } : {}),
      },
      addButton: mode === 'editable' ? true : (input.header?.addButton ?? false),
    };
    if (addLabelVal) headerConfig.addButtonLabel = addLabelVal;

    const cardConfig: ListCardConfig = {
      components: { ...defaultComponents, ...(input.card?.components ?? {}) },
    };
    if (customActionVal) cardConfig.customActionLabel = customActionVal;

    const config: ListConfig = {
      id,
      ...(entityIdVal ? { entityId: entityIdVal } : {}),
      type: 'list',
      name,
      ...(descVal ? { description: descVal } : {}),
      mode,
      header: headerConfig,
      card: cardConfig,
      form: {
        createTitle: `Добавить: ${name}`,
        editTitle: `Редактировать: ${name}`,
        fields: defaultFormFields(),
      },
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    };
    this.enforceContract(config);
    this.saveDoc({
      ...this.doc,
      lists: [...this.doc.lists, config],
    });
    return this.getListBundle(id)!;
  }

  updateList(
    idOrEntityId: string,
    patch: {
      name?: string;
      description?: string;
      entityId?: string | null;
      mode?: ListBlockMode;
      header?: Partial<ListHeaderConfig>;
      card?: { components?: Record<string, boolean>; customActionLabel?: string };
      form?: Partial<ListFormSchema>;
    },
  ): ListBundle {
    const idx = this.findListIndex(idOrEntityId);
    if (idx < 0) throw new Error(`List "${idOrEntityId}" not found`);
    const current = structuredClone(this.doc.lists[idx]!);
    if (typeof patch.name === 'string' && patch.name.trim()) current.name = patch.name.trim().slice(0, 100);
    if (typeof patch.description === 'string') current.description = patch.description.trim().slice(0, 240);
    if (patch.entityId === null || patch.entityId === '') {
      delete current.entityId;
    } else if (typeof patch.entityId === 'string' && patch.entityId.trim()) {
      current.entityId = patch.entityId.trim().slice(0, 80);
    }
    const modeChanged = patch.mode && patch.mode !== current.mode;
    if (patch.mode === 'editable' || patch.mode === 'read-only') {
      current.mode = patch.mode;
      if (modeChanged && patch.mode === 'read-only') {
        current.header.addButton = false;
      }
    }
    if (patch.header) {
      if (typeof patch.header.search === 'boolean') current.header.search = patch.header.search;
      if (typeof patch.header.addButton === 'boolean') current.header.addButton = patch.header.addButton;
      if (typeof patch.header.addButtonLabel === 'string') {
        const lbl = patch.header.addButtonLabel.trim().slice(0, 60);
        if (lbl) current.header.addButtonLabel = lbl;
        else delete current.header.addButtonLabel;
      }
      if (patch.header.filters) {
        if (typeof patch.header.filters.enabled === 'boolean') current.header.filters.enabled = patch.header.filters.enabled;
        if (typeof patch.header.filters.count === 'number') current.header.filters.count = patch.header.filters.count;
        if (typeof patch.header.filters.autoDiscover === 'boolean') current.header.filters.autoDiscover = patch.header.filters.autoDiscover;
        if (Array.isArray(patch.header.filters.customFields)) {
          const cf0 = cleanStr(patch.header.filters.customFields[0], 60);
          const cf1 = cleanStr(patch.header.filters.customFields[1], 60);
          const nextCf: string[] = [];
          if (cf0) nextCf.push(cf0);
          if (cf1) nextCf.push(cf1);
          if (nextCf.length > 0) current.header.filters.customFields = nextCf as [string?, string?];
          else delete current.header.filters.customFields;
        }
      }
    }
    if (patch.card) {
      if (patch.card.components && typeof patch.card.components === 'object') {
        for (const [key, value] of Object.entries(patch.card.components)) {
          if (typeof value === 'boolean') current.card.components[key] = value;
        }
      }
      if (typeof patch.card.customActionLabel === 'string') {
        const lbl = patch.card.customActionLabel.trim().slice(0, 40);
        if (lbl) current.card.customActionLabel = lbl;
        else delete current.card.customActionLabel;
      }
    }
    if (patch.form) {
      if (typeof patch.form.createTitle === 'string' && patch.form.createTitle.trim()) {
        current.form.createTitle = patch.form.createTitle.trim().slice(0, 80);
      }
      if (typeof patch.form.editTitle === 'string' && patch.form.editTitle.trim()) {
        current.form.editTitle = patch.form.editTitle.trim().slice(0, 80);
      }
      if (Array.isArray(patch.form.fields) && patch.form.fields.length > 0) {
        current.form.fields = patch.form.fields;
      }
    }
    const contractWarnings = this.enforceContract(current);
    current.version += 1;
    current.updatedAt = nowIso();
    const nextLists = [...this.doc.lists];
    nextLists[idx] = current;
    this.saveDoc({ ...this.doc, lists: nextLists });
    const bundle = this.getListBundle(current.id)!;
    bundle.contractWarnings = contractWarnings;
    return bundle;
  }

  deleteList(idOrEntityId: string): boolean {
    const idx = this.findListIndex(idOrEntityId);
    if (idx < 0) return false;
    const removed = this.doc.lists[idx]!;
    this.saveDoc({
      ...this.doc,
      lists: this.doc.lists.filter((l) => l.id !== removed.id),
      items: this.doc.items.filter((i) => i.listId !== removed.id),
    });
    return true;
  }

  // ---- List Items CRUD (enforces editable vs read-only contract) ----
  createItem(idOrEntityId: string, input: Record<string, unknown>): ListItemRecord {
    const idx = this.findListIndex(idOrEntityId);
    if (idx < 0) throw new Error(`List "${idOrEntityId}" not found`);
    const config = this.doc.lists[idx]!;
    if (config.mode !== 'editable') {
      throw new Error(`Список «${config.name}» работает в режиме read-only: добавление записей запрещено контрактом.`);
    }
    const title = cleanStr(input.title, 140);
    if (!title) throw new Error('Поле «Наименование» обязательно для заполнения');
    const ts = nowIso();
    const item: ListItemRecord = {
      id: `item-${randomUUID().slice(0, 8)}`,
      listId: config.id,
      icon: cleanStr(input.icon, 16) ?? '•',
      title,
      status: cleanStr(input.status, 60) ?? 'Активен',
      indicator: cleanStr(input.indicator, 60) ?? 'Норма',
      toggle: typeof input.toggle === 'boolean' ? input.toggle : true,
      date: cleanStr(input.date, 40) ?? ts.slice(0, 10),
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    };
    const dDesc = cleanStr(input.description, 400); if (dDesc) item.description = dDesc;
    const dCat = cleanStr(input.category, 80); if (dCat) item.category = dCat;
    const dMeta = cleanStr(input.metadata, 200); if (dMeta) item.metadata = dMeta;
    const dBadge = cleanStr(input.badge, 40); if (dBadge) item.badge = dBadge;
    const dRel = cleanStr(input.relation, 80); if (dRel) item.relation = dRel;
    if (typeof input.counter === 'number' && Number.isFinite(input.counter)) item.counter = Math.round(input.counter);
    if (typeof input.progress === 'number' && Number.isFinite(input.progress)) item.progress = Math.max(0, Math.min(100, Math.round(input.progress)));
    this.saveDoc({
      ...this.doc,
      items: [item, ...this.doc.items],
    });
    return structuredClone(item);
  }

  updateItem(idOrEntityId: string, itemId: string, patch: Record<string, unknown>): ListItemRecord {
    const listIdx = this.findListIndex(idOrEntityId);
    if (listIdx < 0) throw new Error(`List "${idOrEntityId}" not found`);
    const config = this.doc.lists[listIdx]!;
    if (config.mode !== 'editable') {
      throw new Error(`Список «${config.name}» работает в режиме read-only: изменение записей запрещено контрактом.`);
    }
    const idx = this.doc.items.findIndex((i) => i.listId === config.id && i.id === itemId);
    if (idx < 0) throw new Error(`Item "${itemId}" not found in list "${config.id}"`);
    const current = structuredClone(this.doc.items[idx]!);

    if (patch.title !== undefined) {
      const nextTitle = cleanStr(patch.title, 140);
      if (!nextTitle) throw new Error('Поле «Наименование» обязательно для заполнения');
      current.title = nextTitle;
    }
    const setOptStr = (key: 'icon' | 'description' | 'category' | 'metadata' | 'status' | 'indicator' | 'badge' | 'date' | 'relation', maxLen: number) => {
      if (patch[key] === undefined) return;
      if (patch[key] === null || patch[key] === '') {
        delete current[key];
      } else {
        const cleaned = cleanStr(patch[key], maxLen);
        if (cleaned) current[key] = cleaned;
        else delete current[key];
      }
    };
    setOptStr('icon', 16);
    setOptStr('description', 400);
    setOptStr('category', 80);
    setOptStr('metadata', 200);
    setOptStr('status', 60);
    setOptStr('indicator', 60);
    setOptStr('badge', 40);
    setOptStr('date', 40);
    setOptStr('relation', 80);

    if (patch.counter !== undefined) {
      if (patch.counter === null || patch.counter === '') delete current.counter;
      else if (typeof patch.counter === 'number' && Number.isFinite(patch.counter)) current.counter = Math.round(patch.counter);
    }
    if (patch.progress !== undefined) {
      if (patch.progress === null || patch.progress === '') delete current.progress;
      else if (typeof patch.progress === 'number' && Number.isFinite(patch.progress)) current.progress = Math.max(0, Math.min(100, Math.round(patch.progress)));
    }
    if (typeof patch.toggle === 'boolean') {
      current.toggle = patch.toggle;
    }
    current.version += 1;
    current.updatedAt = nowIso();
    const nextItems = [...this.doc.items];
    nextItems[idx] = current;
    this.saveDoc({ ...this.doc, items: nextItems });
    return structuredClone(current);
  }

  deleteItem(idOrEntityId: string, itemId: string): boolean {
    const listIdx = this.findListIndex(idOrEntityId);
    if (listIdx < 0) throw new Error(`List "${idOrEntityId}" not found`);
    const config = this.doc.lists[listIdx]!;
    if (config.mode !== 'editable') {
      throw new Error(`Список «${config.name}» работает в режиме read-only: удаление записей запрещено контрактом.`);
    }
    const before = this.doc.items.length;
    const nextItems = this.doc.items.filter((i) => !(i.listId === config.id && i.id === itemId));
    if (nextItems.length === before) return false;
    this.saveDoc({ ...this.doc, items: nextItems });
    return true;
  }
}
