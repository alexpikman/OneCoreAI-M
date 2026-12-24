import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { SkillImportMarkdownInput, SkillRecord, SkillTrustLevel } from '../../contracts/skills@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const VALID_TRUST = new Set<SkillTrustLevel>(['builtin', 'verified', 'community', 'untrusted']);

function parseSkillMarkdown(markdown: string): { name: string; description: string; version: string; tags: string[]; advisoryPermissions: string[]; instructions: string } {
  const normalized = markdown.replace(/\r\n/g, '\n').trim();
  let name = '';
  let description = '';
  let version = '1.0.0';
  let tags: string[] = [];
  let advisoryPermissions: string[] = [];
  let instructions = normalized;

  if (normalized.startsWith('---\n')) {
    const end = normalized.indexOf('\n---\n', 4);
    if (end > 4) {
      const fm = normalized.slice(4, end).split('\n');
      instructions = normalized.slice(end + 5).trim();
      for (const line of fm) {
        const idx = line.indexOf(':');
        if (idx <= 0) continue;
        const k = line.slice(0, idx).trim().toLowerCase();
        const v = line.slice(idx + 1).trim();
        if (k === 'name') name = v;
        if (k === 'description') description = v;
        if (k === 'version' && v) version = v;
        if (k === 'tags') tags = v.replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean);
        if (k === 'permissions') advisoryPermissions = v.replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean);
      }
    }
  }
  if (!name) {
    const heading = instructions.match(/^#\s+(.+)$/m);
    name = heading?.[1]?.trim() ?? 'custom-skill';
  }
  if (!description) description = instructions.slice(0, 140).replace(/\s+/g, ' ');
  return { name, description, version, tags, advisoryPermissions, instructions };
}

function seedSkills(): SkillRecord[] {
  const now = new Date().toISOString();
  return [
    {
      skillId: 'skill-strict-contracts',
      name: 'strict-contracts',
      description: 'Проверка контрактов, границ модулей и отказоустойчивости при проектировании и ревью.',
      version: '1.0.0',
      instructions: 'Всегда проверяй: 1) нет ли прямых импортов между модулями; 2) описаны ли контракты в contracts/; 3) что произойдёт при остановке зависимости; 4) не дублируется ли существующая инфраструктура.',
      trust: 'builtin',
      provenance: 'OneCoreAI-M Built-in',
      enabled: true,
      dependencies: [],
      advisoryPermissions: [],
      assignedAgents: [],
      assignedRoles: ['architect', 'reviewer', 'developer', 'qa'],
      tags: ['architecture', 'contracts'],
      createdAt: now,
      updatedAt: now,
    },
    {
      skillId: 'skill-builder-safety',
      name: 'builder-safety',
      description: 'Безопасная работа с проектами и структурой OneCore Studio.',
      version: '1.0.0',
      instructions: 'Перед изменением структуры проекта сначала прочитай текущее состояние через builder.projects.list и builder.structure.get. Для удаления проекта всегда запрашивай Approval Ticket у пользователя.',
      trust: 'builtin',
      provenance: 'OneCoreAI-M Built-in',
      enabled: true,
      dependencies: [],
      advisoryPermissions: ['builder.read'],
      assignedAgents: ['builder-interface'],
      assignedRoles: ['builder_interface'],
      tags: ['builder', 'safety'],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export class SkillsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private skills: SkillRecord[] = seedSkills();

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('skills.register@1', ctx.moduleId, (payload) => this.register(payload));
      caps.registerHandler('skills.import-md@1', ctx.moduleId, (payload) => this.importMd(payload));
      caps.registerHandler('skills.list@1', ctx.moduleId, () => this.skills.map(s => structuredClone(s)));
      caps.registerHandler('skills.get@1', ctx.moduleId, (payload) => this.get(payload));
      caps.registerHandler('skills.assign@1', ctx.moduleId, (payload) => this.assign(payload));
      caps.registerHandler('skills.toggle@1', ctx.moduleId, (payload) => this.toggle(payload));
      caps.registerHandler('skills.resolve@1', ctx.moduleId, (payload) => this.resolve(payload));
    }
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'skills stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `skills=${this.skills.length}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Skills module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { skills?: SkillRecord[] };
      if (Array.isArray(parsed.skills) && parsed.skills.length > 0) this.skills = parsed.skills;
    } catch {
      // Keep builtin skills.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, skills: this.skills }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private register(raw: unknown): SkillRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    const instructions = typeof rec.instructions === 'string' ? rec.instructions.trim().slice(0, 16000) : '';
    if (!name || !instructions) throw new TypeError('skills.register requires name and instructions');
    const now = new Date().toISOString();
    const skill: SkillRecord = {
      skillId: typeof rec.skillId === 'string' && rec.skillId.trim() ? rec.skillId.trim() : `skill_${randomUUID().slice(0, 10)}`,
      name,
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 300) : name,
      version: typeof rec.version === 'string' && rec.version.trim() ? rec.version.trim() : '1.0.0',
      instructions,
      trust: typeof rec.trust === 'string' && VALID_TRUST.has(rec.trust as SkillTrustLevel) ? (rec.trust as SkillTrustLevel) : 'community',
      provenance: typeof rec.provenance === 'string' && rec.provenance.trim() ? rec.provenance.trim() : 'manual',
      enabled: rec.enabled !== false,
      dependencies: Array.isArray(rec.dependencies) ? rec.dependencies.filter((x): x is string => typeof x === 'string') : [],
      // Hard invariant: advisoryPermissions are purely informational and NEVER grant rights.
      advisoryPermissions: Array.isArray(rec.advisoryPermissions) ? rec.advisoryPermissions.filter((x): x is string => typeof x === 'string') : [],
      assignedAgents: Array.isArray(rec.assignedAgents) ? rec.assignedAgents.filter((x): x is string => typeof x === 'string') : [],
      assignedRoles: Array.isArray(rec.assignedRoles) ? rec.assignedRoles.filter((x): x is string => typeof x === 'string') : [],
      tags: Array.isArray(rec.tags) ? rec.tags.filter((x): x is string => typeof x === 'string') : [],
      createdAt: now,
      updatedAt: now,
    };
    const idx = this.skills.findIndex(s => s.skillId === skill.skillId || s.name === skill.name);
    if (idx >= 0) this.skills[idx] = skill;
    else this.skills.push(skill);
    this.persist();
    return structuredClone(skill);
  }

  private importMd(raw: unknown): SkillRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<SkillImportMarkdownInput>;
    if (typeof rec.markdown !== 'string' || !rec.markdown.trim()) {
      throw new TypeError('skills.import-md requires markdown text');
    }
    const parsed = parseSkillMarkdown(rec.markdown);
    return this.register({
      ...parsed,
      provenance: rec.provenance ?? 'SKILL.md import',
      trust: rec.trust ?? 'community',
      enabled: rec.enabled !== false,
    });
  }

  private get(raw: unknown): SkillRecord | null {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { skillId?: unknown })?.skillId === 'string' ? String((raw as { skillId: string }).skillId).trim() : '';
    const found = this.skills.find(s => s.skillId === id || s.name === id);
    return found ? structuredClone(found) : null;
  }

  private assign(raw: unknown): SkillRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.skillId === 'string' ? rec.skillId.trim() : '';
    const skill = this.skills.find(s => s.skillId === id || s.name === id);
    if (!skill) throw new Error(`Skill not found: ${id}`);
    if (typeof rec.agentId === 'string' && rec.agentId.trim() && !skill.assignedAgents.includes(rec.agentId.trim())) {
      skill.assignedAgents.push(rec.agentId.trim());
    }
    if (typeof rec.role === 'string' && rec.role.trim() && !skill.assignedRoles.includes(rec.role.trim())) {
      skill.assignedRoles.push(rec.role.trim());
    }
    skill.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(skill);
  }

  private toggle(raw: unknown): SkillRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.skillId === 'string' ? rec.skillId.trim() : '';
    const skill = this.skills.find(s => s.skillId === id || s.name === id);
    if (!skill) throw new Error(`Skill not found: ${id}`);
    skill.enabled = typeof rec.enabled === 'boolean' ? rec.enabled : !skill.enabled;
    skill.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(skill);
  }

  private resolve(raw: unknown): SkillRecord[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const agentId = typeof rec.agentId === 'string' ? rec.agentId.trim() : '';
    const role = typeof rec.role === 'string' ? rec.role.trim().toLowerCase() : '';
    return this.skills
      .filter(s => s.enabled && s.trust !== 'untrusted')
      .filter(s => s.assignedAgents.includes(agentId) || s.assignedRoles.includes(role) || s.assignedRoles.includes('*'))
      .map(s => structuredClone(s));
  }
}

export function createSkillsAdapter(storagePath?: string): SkillsModule {
  return new SkillsModule(storagePath);
}
