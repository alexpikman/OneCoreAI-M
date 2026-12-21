import { randomUUID } from 'node:crypto';

export type RelationKind =
  | 'auxiliary-of'
  | 'header-for'
  | 'controls'
  | 'displays'
  | 'linked-to'
  | 'nested-in'
  | 'reused-in';

export const RELATION_KINDS = new Set<RelationKind>([
  'auxiliary-of',
  'header-for',
  'controls',
  'displays',
  'linked-to',
  'nested-in',
  'reused-in',
]);

export interface EntityRelation {
  id: string;
  sourceId: string;
  targetId: string;
  kind: RelationKind;
  label?: string;
  createdAt: string;
}

/**
 * §7 RelationManager — explicit ID-based relations between entities and blocks,
 * completely independent of visual tree location.
 */
export class RelationManager {
  private relations: EntityRelation[] = [];

  load(items: unknown): void {
    if (!Array.isArray(items)) {
      this.relations = [];
      return;
    }
    const unique = new Map<string, EntityRelation>();
    for (const raw of items) {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
      const rec = raw as Record<string, unknown>;
      const sourceId = typeof rec.sourceId === 'string' ? rec.sourceId.trim() : '';
      const targetId = typeof rec.targetId === 'string' ? rec.targetId.trim() : '';
      const kind = typeof rec.kind === 'string' && RELATION_KINDS.has(rec.kind as RelationKind)
        ? (rec.kind as RelationKind)
        : 'linked-to';
      if (!sourceId || !targetId || sourceId === targetId) continue;
      const id = typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id.trim() : `rel-${randomUUID().slice(0, 8)}`;
      const entry: EntityRelation = {
        id,
        sourceId,
        targetId,
        kind,
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
      };
      if (typeof rec.label === 'string' && rec.label.trim().length > 0) entry.label = rec.label.trim().slice(0, 120);
      unique.set(id, entry);
    }
    this.relations = [...unique.values()];
  }

  snapshot(): EntityRelation[] {
    return this.relations.map(r => ({ ...r }));
  }

  listAll(): EntityRelation[] {
    return this.snapshot();
  }

  listForEntity(entityId: string): { outgoing: EntityRelation[]; incoming: EntityRelation[] } {
    return {
      outgoing: this.relations.filter(r => r.sourceId === entityId).map(r => ({ ...r })),
      incoming: this.relations.filter(r => r.targetId === entityId).map(r => ({ ...r })),
    };
  }

  add(input: { sourceId: string; targetId: string; kind: RelationKind; label?: string }): EntityRelation {
    const sourceId = input.sourceId.trim();
    const targetId = input.targetId.trim();
    if (!sourceId || !targetId) throw new TypeError('sourceId and targetId are required');
    if (sourceId === targetId) throw new TypeError('Self-referencing relation is not allowed');
    if (!RELATION_KINDS.has(input.kind)) throw new TypeError(`Unsupported relation kind: ${String(input.kind)}`);
    const duplicate = this.relations.find(r => r.sourceId === sourceId && r.targetId === targetId && r.kind === input.kind);
    if (duplicate) return { ...duplicate };
    const relation: EntityRelation = {
      id: `rel-${randomUUID().slice(0, 8)}`,
      sourceId,
      targetId,
      kind: input.kind,
      createdAt: new Date().toISOString(),
    };
    if (input.label && input.label.trim().length > 0) relation.label = input.label.trim().slice(0, 120);
    this.relations.push(relation);
    return { ...relation };
  }

  remove(relationId: string): boolean {
    const before = this.relations.length;
    this.relations = this.relations.filter(r => r.id !== relationId);
    return this.relations.length < before;
  }

  removeForDeletedIds(deletedIds: Set<string>): EntityRelation[] {
    const removed: EntityRelation[] = [];
    const kept: EntityRelation[] = [];
    for (const rel of this.relations) {
      if (deletedIds.has(rel.sourceId) || deletedIds.has(rel.targetId)) removed.push({ ...rel });
      else kept.push(rel);
    }
    this.relations = kept;
    return removed;
  }
}
