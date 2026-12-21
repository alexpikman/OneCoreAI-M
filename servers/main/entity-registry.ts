import type {
  BlockDisplayMode,
  BlockRole,
  BlockUpdateMode,
  PageSectionLayout,
  StructureEntity,
  StructureEntityType,
} from './structure-store.js';

export type EntityStatus = 'active' | 'hidden' | 'archived';

export interface SiteRegistryRecord {
  siteId: string;
  name: string;
  route: string;
  status: 'active' | 'archived';
  entityCount: number;
  updatedAt: string;
}

/**
 * §14.1 Registration record held by the Entity Registry.
 * Intentionally excludes heavy body content — only identity, type, parent, status, version, and references.
 */
export interface EntityRegistryRecord {
  /** Permanent unique identifier. NEVER changes on rename, move, or type conversion. */
  id: string;
  /** Site isolation scope (allows per-site registries beneath a top-level Site Registry). */
  siteId: string;
  /** Current entity type (may change via controlled conversion without changing id). */
  type: StructureEntityType;
  /** Current display name. */
  name: string;
  /** Parent entity ID, or null for root nodes. */
  parentId: string | null;
  /** Lifecycle visibility state. */
  status: EntityStatus;
  /** Monotonically increasing record version incremented on every mutation. */
  version: number;
  /** Pointer to the entity's payload stored in ContentManager. */
  contentRef: string;
  /** Optional navigation target reference ID. */
  targetId?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * §14.4 ID-based relations graph derived from the Entity Registry.
 */
export interface EntityRelations {
  entityId: string;
  parent: EntityRegistryRecord | null;
  children: EntityRegistryRecord[];
  pages: EntityRegistryRecord[];
  sections: EntityRegistryRecord[];
  blocks: EntityRegistryRecord[];
  /** Navigation items and structural nodes whose targetId references this entity. */
  navLinks: EntityRegistryRecord[];
  /** All descendant IDs within the subtree (preserved when moving a page or section). */
  subtreeIds: string[];
}

/**
 * Content payload managed by ContentManager separately from registry identity.
 */
export interface EntityContentRecord {
  contentRef: string;
  entityId: string;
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
  action?: string;
  icon?: string;
  preservedData?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  updatedAt: string;
}

export interface RegistryStats {
  total: number;
  active: number;
  hidden: number;
  archived: number;
  byType: Record<StructureEntityType, number>;
  sitesCount: number;
}

export interface EntityActionResult {
  ok: boolean;
  siteId: string;
  entityId: string;
  action: string;
  registryRecord: EntityRegistryRecord;
  content?: EntityContentRecord;
  relations?: EntityRelations;
  data?: unknown;
  warning?: string;
  /** §14.2 execution trace showing registry resolution -> handler dispatch -> content fetch. */
  trace: string[];
}

export const DEFAULT_SITE_ID = 'chat-main';

export function buildContentRef(entityId: string): string {
  return `content:${entityId}`;
}

export function deriveStatus(entity: StructureEntity): EntityStatus {
  if (entity.status === 'archived') return 'archived';
  return entity.visible ? 'active' : 'hidden';
}

/**
 * §14.6 ContentManager — keeps page/section/block content decoupled from registry identity records.
 */
export class ContentManager {
  private readonly records = new Map<string, EntityContentRecord>();

  syncFromEntities(entities: StructureEntity[]): void {
    const next = new Map<string, EntityContentRecord>();
    for (const entity of entities) {
      const contentRef = buildContentRef(entity.id);
      const record: EntityContentRecord = {
        contentRef,
        entityId: entity.id,
        updatedAt: entity.updatedAt,
      };
      if (entity.layout !== undefined) record.layout = entity.layout;
      if (entity.blockKind !== undefined) record.blockKind = entity.blockKind;
      if (entity.displayMode !== undefined) record.displayMode = entity.displayMode;
      if (entity.updateMode !== undefined) record.updateMode = entity.updateMode;
      if (entity.blockRole !== undefined) record.blockRole = entity.blockRole;
      if (entity.content !== undefined) record.content = entity.content;
      if (entity.description !== undefined) record.description = entity.description;
      if (entity.url !== undefined) record.url = entity.url;
      if (entity.buttonLabel !== undefined) record.buttonLabel = entity.buttonLabel;
      if (entity.items !== undefined) record.items = [...entity.items];
      if (entity.action !== undefined) record.action = entity.action;
      if (entity.icon !== undefined) record.icon = entity.icon;
      if (entity.preservedData !== undefined) record.preservedData = structuredClone(entity.preservedData);
      if (entity.meta !== undefined) record.meta = structuredClone(entity.meta);
      next.set(contentRef, record);
    }
    this.records.clear();
    for (const [key, value] of next) this.records.set(key, value);
  }

  getByRef(contentRef: string): EntityContentRecord | undefined {
    const rec = this.records.get(contentRef);
    return rec ? structuredClone(rec) : undefined;
  }

  getByEntityId(entityId: string): EntityContentRecord | undefined {
    return this.getByRef(buildContentRef(entityId));
  }
}

/**
 * §14 Entity Registry — single source of truth for entity identity, uniqueness,
 * current type, location, versioning, and ID-based relations within a site scope.
 */
export class EntityRegistry {
  private readonly records = new Map<string, EntityRegistryRecord>();

  constructor(public readonly siteId: string = DEFAULT_SITE_ID) {}

  /**
   * Rebuilds the in-memory index atomically from the authoritative entity snapshot,
   * rejecting duplicate IDs to enforce §14.5 rule 1.
   */
  syncFromEntities(entities: StructureEntity[]): void {
    const next = new Map<string, EntityRegistryRecord>();
    for (const entity of entities) {
      if (next.has(entity.id)) {
        throw new Error(`Entity Registry uniqueness violation: duplicate id "${entity.id}"`);
      }
      const record: EntityRegistryRecord = {
        id: entity.id,
        siteId: entity.siteId ?? this.siteId,
        type: entity.type,
        name: entity.name,
        parentId: entity.parentId,
        status: deriveStatus(entity),
        version: typeof entity.version === 'number' && entity.version >= 1 ? Math.round(entity.version) : 1,
        contentRef: buildContentRef(entity.id),
        createdAt: entity.createdAt,
        updatedAt: entity.updatedAt,
      };
      if (entity.targetId !== undefined && entity.targetId.trim().length > 0) {
        record.targetId = entity.targetId.trim();
      }
      next.set(record.id, record);
    }
    this.records.clear();
    for (const [key, value] of next) this.records.set(key, value);
  }

  has(entityId: string): boolean {
    return this.records.has(entityId);
  }

  get(entityId: string): EntityRegistryRecord | undefined {
    const rec = this.records.get(entityId);
    return rec ? structuredClone(rec) : undefined;
  }

  list(filter?: { type?: StructureEntityType; status?: EntityStatus; query?: string }): EntityRegistryRecord[] {
    let items = [...this.records.values()];
    if (filter?.type) items = items.filter(r => r.type === filter.type);
    if (filter?.status) items = items.filter(r => r.status === filter.status);
    if (filter?.query && filter.query.trim().length > 0) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter(r =>
        r.id.toLowerCase().includes(q)
        || r.name.toLowerCase().includes(q)
        || r.type.toLowerCase().includes(q)
        || (r.parentId !== null && r.parentId.toLowerCase().includes(q))
        || (r.targetId !== undefined && r.targetId.toLowerCase().includes(q)),
      );
    }
    return items.map(r => structuredClone(r));
  }

  getStats(sitesCount = 1): RegistryStats {
    const byType: Record<StructureEntityType, number> = {
      menu: 0,
      menu_item: 0,
      section: 0,
      subsection: 0,
      page: 0,
      page_section: 0,
      block: 0,
    };
    let active = 0;
    let hidden = 0;
    let archived = 0;
    for (const rec of this.records.values()) {
      byType[rec.type] += 1;
      if (rec.status === 'active') active += 1;
      else if (rec.status === 'hidden') hidden += 1;
      else archived += 1;
    }
    return {
      total: this.records.size,
      active,
      hidden,
      archived,
      byType,
      sitesCount,
    };
  }

  /**
   * Computes all direct & transitive ID-based relations for an entity (§14.4).
   */
  getRelations(entityId: string): EntityRelations | undefined {
    const target = this.records.get(entityId);
    if (!target) return undefined;

    const all = [...this.records.values()];
    const parent = target.parentId !== null ? (this.records.get(target.parentId) ?? null) : null;
    const children = all.filter(r => r.parentId === entityId);

    const subtreeIds: string[] = [];
    const queue = [entityId];
    const seen = new Set<string>([entityId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const rec of all) {
        if (rec.parentId === cur && !seen.has(rec.id)) {
          seen.add(rec.id);
          subtreeIds.push(rec.id);
          queue.push(rec.id);
        }
      }
    }

    const subtreeSet = new Set(subtreeIds);
    const pages = all.filter(r => r.type === 'page' && (r.parentId === entityId || subtreeSet.has(r.id) || target.targetId === r.id));
    const sections = all.filter(r => r.type === 'page_section' && (r.parentId === entityId || subtreeSet.has(r.id)));
    const blocks = all.filter(r => r.type === 'block' && (r.parentId === entityId || subtreeSet.has(r.id)));
    const navLinks = all.filter(r => r.targetId === entityId);

    return {
      entityId,
      parent: parent ? structuredClone(parent) : null,
      children: children.map(r => structuredClone(r)),
      pages: pages.map(r => structuredClone(r)),
      sections: sections.map(r => structuredClone(r)),
      blocks: blocks.map(r => structuredClone(r)),
      navLinks: navLinks.map(r => structuredClone(r)),
      subtreeIds,
    };
  }
}

/**
 * Top-level catalog of site-scoped Entity Registries.
 */
export class SiteRegistry {
  private readonly sites = new Map<string, SiteRegistryRecord>();

  register(record: SiteRegistryRecord): void {
    this.sites.set(record.siteId, { ...record });
  }

  list(): SiteRegistryRecord[] {
    return [...this.sites.values()].map(s => ({ ...s }));
  }

  size(): number {
    return this.sites.size;
  }
}
