import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { McpServerRecord, McpServerRegisterInput, McpTransport } from '../../contracts/integrations@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const VALID_TRANSPORTS = new Set<McpTransport>(['http', 'sse', 'stdio']);

export class IntegrationsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private servers = new Map<string, McpServerRecord>();

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('integrations.list@1', ctx.moduleId, () => this.list());
      caps.registerHandler('integrations.register@1', ctx.moduleId, (payload) => this.register(payload));
      caps.registerHandler('integrations.toggle@1', ctx.moduleId, (payload) => this.toggle(payload));
      caps.registerHandler('integrations.inspect@1', ctx.moduleId, async (payload) => this.inspect(payload));
      caps.registerHandler('integrations.remove@1', ctx.moduleId, (payload) => this.remove(payload));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'integrations stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `mcpServers=${this.servers.size}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Integrations module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { servers?: McpServerRecord[] };
      if (Array.isArray(parsed.servers)) {
        for (const s of parsed.servers) if (s && typeof s.serverId === 'string') this.servers.set(s.serverId, s);
      }
    } catch {
      // Keep empty map.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, servers: [...this.servers.values()] }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private list(): Array<McpServerRecord & { missingEnvVars: string[] }> {
    this.ensureRunning();
    return [...this.servers.values()].map(s => ({
      ...structuredClone(s),
      missingEnvVars: s.secretEnvVars.filter(v => !process.env[v]?.trim()),
    }));
  }

  private register(raw: unknown): McpServerRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<McpServerRegisterInput>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    const transport: McpTransport = typeof rec.transport === 'string' && VALID_TRANSPORTS.has(rec.transport) ? rec.transport : 'http';
    if (!name) throw new TypeError('integrations.register requires name');
    if ((transport === 'http' || transport === 'sse') && typeof rec.endpoint === 'string' && rec.endpoint.trim()) {
      const parsed = new URL(rec.endpoint.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new TypeError('MCP endpoint must use http:// or https://');
      }
    }
    const now = new Date().toISOString();
    const serverId = typeof rec.serverId === 'string' && rec.serverId.trim()
      ? rec.serverId.trim().replace(/[^a-zA-Z0-9._-]/g, '-')
      : `mcp_${randomUUID().slice(0, 10)}`;
    const record: McpServerRecord = {
      serverId,
      name,
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 300) : '',
      transport,
      ...(typeof rec.endpoint === 'string' && rec.endpoint.trim() ? { endpoint: rec.endpoint.trim() } : {}),
      ...(typeof rec.command === 'string' && rec.command.trim() ? { command: rec.command.trim().slice(0, 200) } : {}),
      // Only env-var REFERENCE names are stored — never raw secret values.
      secretEnvVars: Array.isArray(rec.secretEnvVars)
        ? rec.secretEnvVars.filter((v): v is string => typeof v === 'string' && /^[A-Z][A-Z0-9_]*$/.test(v.trim())).map(v => v.trim())
        : [],
      enabled: rec.enabled !== false,
      healthStatus: 'unknown',
      discoveredTools: Array.isArray(rec.discoveredTools) ? rec.discoveredTools : [],
      createdAt: now,
      updatedAt: now,
    };
    this.servers.set(serverId, record);
    this.persist();
    return structuredClone(record);
  }

  private toggle(raw: unknown): McpServerRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.serverId === 'string' ? rec.serverId.trim() : '';
    const srv = this.servers.get(id);
    if (!srv) throw new Error(`MCP server not found: ${id}`);
    srv.enabled = typeof rec.enabled === 'boolean' ? rec.enabled : !srv.enabled;
    srv.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(srv);
  }

  private async inspect(raw: unknown): Promise<McpServerRecord> {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { serverId?: unknown })?.serverId === 'string' ? String((raw as { serverId: string }).serverId).trim() : '';
    const srv = this.servers.get(id);
    if (!srv) throw new Error(`MCP server not found: ${id}`);
    const now = new Date().toISOString();
    srv.lastCheckedAt = now;
    const missingEnv = srv.secretEnvVars.filter(v => !process.env[v]?.trim());
    if (missingEnv.length > 0) {
      srv.healthStatus = 'degraded';
      srv.lastError = `Не заданы переменные окружения: ${missingEnv.join(', ')}`;
    } else if (!srv.enabled) {
      srv.healthStatus = 'offline';
      srv.lastError = 'Сервер отключён.';
    } else {
      srv.healthStatus = srv.transport === 'stdio' ? 'unknown' : 'healthy';
      delete srv.lastError;
    }
    srv.updatedAt = now;
    this.persist();
    return structuredClone(srv);
  }

  private remove(raw: unknown): { deleted: boolean; serverId: string } {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { serverId?: unknown })?.serverId === 'string' ? String((raw as { serverId: string }).serverId).trim() : '';
    if (!this.servers.delete(id)) throw new Error(`MCP server not found: ${id}`);
    this.persist();
    return { deleted: true, serverId: id };
  }
}

export function createIntegrationsAdapter(storagePath?: string): IntegrationsModule {
  return new IntegrationsModule(storagePath);
}
