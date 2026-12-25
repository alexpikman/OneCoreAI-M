import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  CustomModelEntry,
  CustomProviderEntry,
  ModelCapabilityProfile,
  ModelChatRequest,
  ModelChatResponse,
  ModelMessage,
  ModelProviderId,
  ModelProviderInfo,
  ModelProviderKind,
  ModelProviderProtocol,
  ModelRegistrySnapshot,
  ModelRouteDecision,
  ModelRouteRequest,
  ModelRouteRule,
  ModelRuntimeProfileId,
  ModelTaskKind,
  ModelTestResult,
} from '../../contracts/models@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

interface ModelsConfig {
  version: 1;
  defaultProfile: ModelCapabilityProfile;
  rules: ModelRouteRule[];
  customProviders: CustomProviderEntry[];
  customModels: CustomModelEntry[];
  updatedAt: string;
}

const VALID_PROFILES = new Set<ModelCapabilityProfile>(['lightweight', 'standard', 'strong']);
const VALID_KINDS = new Set<ModelProviderKind>(['cloud', 'local']);
const VALID_PROTOCOLS = new Set<ModelProviderProtocol>(['gemini', 'openai-compatible', 'anthropic', 'ollama', 'gguf-runtime']);
const VALID_RUNTIMES = new Set<ModelRuntimeProfileId>(['embedded-local', 'isolated-cluster']);
const BUILTIN_IDS = new Set<string>(['gemini', 'openai', 'anthropic', 'local']);

const DEFAULT_RULES: ModelRouteRule[] = [
  {
    id: 'rule-lightweight',
    profile: 'lightweight',
    provider: 'gemini',
    model: 'gemini-2.0-flash',
    fallbacks: [
      { provider: 'openai', model: 'gpt-4o-mini' },
      { provider: 'anthropic', model: 'claude-3-5-haiku-latest' },
      { provider: 'local', model: 'llama3.2' },
    ],
    maxCostTier: 'low',
  },
  {
    id: 'rule-standard',
    profile: 'standard',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    fallbacks: [
      { provider: 'openai', model: 'gpt-4o-mini' },
      { provider: 'anthropic', model: 'claude-sonnet-4-5' },
      { provider: 'local', model: 'qwen2.5-coder' },
    ],
    maxCostTier: 'medium',
  },
  {
    id: 'rule-strong',
    profile: 'strong',
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    fallbacks: [
      { provider: 'anthropic', model: 'claude-sonnet-4-5' },
      { provider: 'openai', model: 'gpt-4o' },
      { provider: 'local', model: 'deepseek-r1' },
    ],
    maxCostTier: 'high',
  },
];

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function profileForTask(taskKind?: ModelTaskKind, role?: string): ModelCapabilityProfile {
  const r = (role ?? '').toLowerCase();
  if (taskKind === 'routing' || taskKind === 'summarization' || r === 'dispatcher') return 'lightweight';
  if (taskKind === 'planning' || taskKind === 'review' || r === 'architect' || r === 'manager' || r === 'reviewer') return 'strong';
  return 'standard';
}

function costTierForModel(model: string, kind: ModelProviderKind = 'cloud'): 'low' | 'medium' | 'high' {
  if (kind === 'local') return 'low';
  const m = model.toLowerCase();
  if (m.includes('mini') || m.includes('haiku') || (m.includes('flash') && m.includes('2.0')) || m.includes('llama')) return 'low';
  if (m.includes('pro') || m.includes('opus') || m === 'gpt-4o' || m === 'gpt-4.1') return 'high';
  return 'medium';
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return cleaned || `${fallbackPrefix}-${randomUUID().slice(0, 6)}`;
}

function sanitizeEnvVarName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
  return cleaned.slice(0, 80);
}

function isAllowedEndpointUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Endpoint URL must use http:// or https://');
  }
  return parsed;
}

function readEnvValue(envVar: string): string | undefined {
  if (!envVar || !/^[A-Z][A-Z0-9_]*$/.test(envVar)) return undefined;
  const val = process.env[envVar]?.trim();
  return val ? val : undefined;
}

export function discoverBuiltInProviders(): ModelProviderInfo[] {
  return [
    {
      id: 'gemini',
      name: 'Google Gemini',
      kind: 'cloud',
      protocol: 'gemini',
      envVar: 'GEMINI_API_KEY',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      configured: Boolean(readEnvValue('GEMINI_API_KEY')),
      enabled: true,
      builtIn: true,
      defaultModel: 'gemini-2.5-flash',
      models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      supportsStreaming: true,
      supportsTools: true,
      localEndpoint: false,
      description: 'Ключ читается исключительно на сервере из GEMINI_API_KEY.',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      kind: 'cloud',
      protocol: 'openai-compatible',
      envVar: 'OPENAI_API_KEY',
      baseUrl: 'https://api.openai.com/v1',
      configured: Boolean(readEnvValue('OPENAI_API_KEY')),
      enabled: true,
      builtIn: true,
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
      supportsStreaming: true,
      supportsTools: true,
      localEndpoint: false,
      description: 'Ключ читается исключительно на сервере из OPENAI_API_KEY.',
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      kind: 'cloud',
      protocol: 'anthropic',
      envVar: 'ANTHROPIC_API_KEY',
      baseUrl: 'https://api.anthropic.com/v1',
      configured: Boolean(readEnvValue('ANTHROPIC_API_KEY')),
      enabled: true,
      builtIn: true,
      defaultModel: 'claude-sonnet-4-5',
      models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-5-haiku-latest'],
      supportsStreaming: true,
      supportsTools: true,
      localEndpoint: false,
      description: 'Ключ читается исключительно на сервере из ANTHROPIC_API_KEY.',
    },
    {
      id: 'local',
      name: 'Local Runtime / OpenAI-compatible',
      kind: 'local',
      protocol: 'gguf-runtime',
      envVar: 'LOCAL_LLM_BASE_URL',
      ...((): { baseUrl?: string } => {
        const u = readEnvValue('LOCAL_LLM_BASE_URL');
        return u !== undefined ? { baseUrl: u } : {};
      })(),
      configured: Boolean(readEnvValue('LOCAL_LLM_BASE_URL') || readEnvValue('RUNTIME_CLUSTER_URL')),
      enabled: true,
      builtIn: true,
      defaultModel: 'llama3.2',
      models: ['llama3.2', 'qwen2.5-coder', 'mistral', 'deepseek-r1'],
      supportsStreaming: true,
      supportsTools: false,
      localEndpoint: true,
      runtimeProfile: readEnvValue('RUNTIME_PROFILE') === 'isolated-cluster' ? 'isolated-cluster' : 'embedded-local',
      description: 'Локальный раннер GGUF (embedded-local / isolated-cluster) или Ollama / vLLM через LOCAL_LLM_BASE_URL.',
    },
  ];
}

export function discoverProviders(
  customProviders: CustomProviderEntry[] = [],
  customModels: CustomModelEntry[] = [],
): ModelProviderInfo[] {
  const builtIn = discoverBuiltInProviders().map(p => {
    const extraModels = customModels.filter(m => m.providerId === p.id && m.enabled).map(m => m.name);
    const merged = Array.from(new Set([...p.models, ...extraModels]));
    return { ...p, models: merged };
  });

  const custom = customProviders.map<ModelProviderInfo>(cp => {
    const extraModels = customModels.filter(m => m.providerId === cp.id && m.enabled).map(m => m.name);
    const models = Array.from(new Set([...cp.models, ...extraModels]));
    const envReady = cp.envVar ? Boolean(readEnvValue(cp.envVar)) : true;
    const configured = cp.protocol === 'gguf-runtime'
      ? true
      : cp.kind === 'local'
        ? Boolean(cp.baseUrl?.trim() || readEnvValue(cp.envVar))
        : Boolean(cp.envVar ? envReady : cp.baseUrl?.trim());
    return {
      id: cp.id,
      name: cp.name,
      kind: cp.kind,
      protocol: cp.protocol,
      envVar: cp.envVar,
      ...(cp.baseUrl ? { baseUrl: cp.baseUrl } : {}),
      configured,
      enabled: cp.enabled,
      builtIn: false,
      defaultModel: cp.defaultModel || models[0] || 'default',
      models,
      supportsStreaming: cp.supportsStreaming ?? true,
      supportsTools: cp.supportsTools ?? (cp.kind === 'cloud'),
      localEndpoint: cp.kind === 'local',
      ...(cp.runtimeProfile ? { runtimeProfile: cp.runtimeProfile } : {}),
      description: cp.description || (cp.kind === 'local'
        ? `Локальный провайдер (${cp.protocol})${cp.baseUrl ? ' · ' + cp.baseUrl : ''}`
        : `Облачный провайдер (${cp.protocol}) · ключ из ENV ${cp.envVar || 'не указан'}`),
    };
  });

  return [...builtIn, ...custom];
}

function buildUnifiedModelsList(
  providers: ModelProviderInfo[],
  customModels: CustomModelEntry[],
): CustomModelEntry[] {
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const list: CustomModelEntry[] = [];

  for (const m of customModels) {
    const key = `${m.providerId}::${m.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(m);
  }

  for (const p of providers) {
    for (const modelName of p.models) {
      const key = `${p.id}::${modelName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        id: `${p.id}:${modelName}`,
        providerId: p.id,
        name: modelName,
        displayName: modelName,
        kind: p.kind,
        profile: costTierForModel(modelName, p.kind) === 'low' ? 'lightweight' : costTierForModel(modelName, p.kind) === 'high' ? 'strong' : 'standard',
        enabled: p.enabled,
        ...(p.runtimeProfile ? { runtimeProfile: p.runtimeProfile } : {}),
        source: p.builtIn ? 'built-in' : 'custom',
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return list;
}

export class ModelsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private config: ModelsConfig = {
    version: 1,
    defaultProfile: 'standard',
    rules: structuredClone(DEFAULT_RULES),
    customProviders: [],
    customModels: [],
    updatedAt: new Date().toISOString(),
  };

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('models.providers.list@1', ctx.moduleId, () => ({
        providers: discoverProviders(this.config.customProviders, this.config.customModels),
        config: structuredClone(this.config),
      }));
      caps.registerHandler('models.registry.list@1', ctx.moduleId, () => this.getRegistrySnapshot());
      caps.registerHandler('models.provider.upsert@1', ctx.moduleId, (payload) => this.upsertProvider(payload));
      caps.registerHandler('models.provider.delete@1', ctx.moduleId, (payload) => this.deleteProvider(payload));
      caps.registerHandler('models.model.upsert@1', ctx.moduleId, (payload) => this.upsertModel(payload));
      caps.registerHandler('models.model.delete@1', ctx.moduleId, (payload) => this.deleteModel(payload));
      caps.registerHandler('models.model.toggle@1', ctx.moduleId, (payload) => this.toggleModel(payload));
      caps.registerHandler('models.test@1', ctx.moduleId, async (payload) => this.testProvider(payload));
      caps.registerHandler('models.route@1', ctx.moduleId, (payload) => this.route(payload));
      caps.registerHandler('models.chat@1', ctx.moduleId, async (payload) => this.chat(payload));
      caps.registerHandler('models.config.update@1', ctx.moduleId, (payload) => this.updateConfig(payload));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'models stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    const providers = discoverProviders(this.config.customProviders, this.config.customModels);
    const configured = providers.filter(p => p.configured).length;
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: `providers=${providers.length}, configured=${configured}, customModels=${this.config.customModels.length}`,
    };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Models module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<ModelsConfig>;
      if (parsed.version === 1) {
        this.config = {
          version: 1,
          defaultProfile: parsed.defaultProfile && VALID_PROFILES.has(parsed.defaultProfile) ? parsed.defaultProfile : 'standard',
          rules: Array.isArray(parsed.rules) && parsed.rules.length > 0 ? parsed.rules : structuredClone(DEFAULT_RULES),
          customProviders: Array.isArray(parsed.customProviders) ? parsed.customProviders : [],
          customModels: Array.isArray(parsed.customModels) ? parsed.customModels : [],
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      }
    } catch {
      // Keep default routing rules.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.config, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  getRegistrySnapshot(): ModelRegistrySnapshot {
    const providers = discoverProviders(this.config.customProviders, this.config.customModels);
    return {
      providers,
      customProviders: structuredClone(this.config.customProviders),
      models: buildUnifiedModelsList(providers, this.config.customModels),
      defaultProfile: this.config.defaultProfile,
      rules: structuredClone(this.config.rules),
      updatedAt: this.config.updatedAt,
    };
  }

  private upsertProvider(raw: unknown): ModelRegistrySnapshot {
    this.ensureRunning();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('Provider payload must be an object');
    }
    const rec = raw as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    if (!name) throw new Error('Укажите название провайдера');

    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id : name;
    const id = sanitizeId(rawId, 'provider');
    if (BUILTIN_IDS.has(id)) {
      throw new Error(`Идентификатор "${id}" зарезервирован для встроенного провайдера`);
    }

    const kind: ModelProviderKind = typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind as ModelProviderKind)
      ? (rec.kind as ModelProviderKind)
      : 'local';
    const protocol: ModelProviderProtocol = typeof rec.protocol === 'string' && VALID_PROTOCOLS.has(rec.protocol as ModelProviderProtocol)
      ? (rec.protocol as ModelProviderProtocol)
      : (kind === 'local' ? 'openai-compatible' : 'openai-compatible');

    let baseUrl: string | undefined;
    if (typeof rec.baseUrl === 'string' && rec.baseUrl.trim()) {
      baseUrl = isAllowedEndpointUrl(rec.baseUrl.trim()).toString().replace(/\/+$/, '');
    }
    if (kind === 'cloud' && protocol === 'openai-compatible' && !baseUrl) {
      throw new Error('Для облачного OpenAI-совместимого провайдера укажите baseUrl');
    }

    const envVar = sanitizeEnvVarName(rec.envVar);
    const models = Array.isArray(rec.models)
      ? Array.from(new Set(rec.models.map(m => String(m).trim()).filter(Boolean))).slice(0, 64)
      : typeof rec.models === 'string'
        ? Array.from(new Set(rec.models.split(/[\n,]+/).map(m => m.trim()).filter(Boolean))).slice(0, 64)
        : [];
    const defaultModel = typeof rec.defaultModel === 'string' && rec.defaultModel.trim()
      ? rec.defaultModel.trim().slice(0, 120)
      : (models[0] ?? 'default');
    if (defaultModel && !models.includes(defaultModel)) models.unshift(defaultModel);

    const runtimeProfile = typeof rec.runtimeProfile === 'string' && VALID_RUNTIMES.has(rec.runtimeProfile as ModelRuntimeProfileId)
      ? (rec.runtimeProfile as ModelRuntimeProfileId)
      : undefined;

    const now = new Date().toISOString();
    const existing = this.config.customProviders.find(p => p.id === id);
    const entry: CustomProviderEntry = {
      id,
      name,
      kind,
      protocol,
      ...(baseUrl ? { baseUrl } : {}),
      envVar,
      defaultModel,
      models,
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : (existing?.enabled ?? true),
      ...(runtimeProfile ? { runtimeProfile } : {}),
      supportsStreaming: typeof rec.supportsStreaming === 'boolean' ? rec.supportsStreaming : true,
      supportsTools: typeof rec.supportsTools === 'boolean' ? rec.supportsTools : (kind === 'cloud'),
      ...(typeof rec.description === 'string' && rec.description.trim() ? { description: rec.description.trim().slice(0, 240) } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const idx = this.config.customProviders.findIndex(p => p.id === id);
    if (idx >= 0) this.config.customProviders[idx] = entry;
    else this.config.customProviders.push(entry);

    this.config.updatedAt = now;
    this.persist();
    return this.getRegistrySnapshot();
  }

  private deleteProvider(raw: unknown): ModelRegistrySnapshot {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) throw new Error('Provider id is required');
    if (BUILTIN_IDS.has(id)) throw new Error('Встроенного провайдера нельзя удалить');
    this.config.customProviders = this.config.customProviders.filter(p => p.id !== id);
    this.config.customModels = this.config.customModels.filter(m => m.providerId !== id);
    this.config.updatedAt = new Date().toISOString();
    this.persist();
    return this.getRegistrySnapshot();
  }

  private upsertModel(raw: unknown): ModelRegistrySnapshot {
    this.ensureRunning();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('Model payload must be an object');
    }
    const rec = raw as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 120) : '';
    if (!name) throw new Error('Укажите идентификатор или имя модели');
    const providerId = typeof rec.providerId === 'string' && rec.providerId.trim() ? rec.providerId.trim() : 'local';

    const providers = discoverProviders(this.config.customProviders, this.config.customModels);
    const provider = providers.find(p => p.id === providerId);
    const kind: ModelProviderKind = typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind as ModelProviderKind)
      ? (rec.kind as ModelProviderKind)
      : (provider?.kind ?? 'local');
    const profile: ModelCapabilityProfile = typeof rec.profile === 'string' && VALID_PROFILES.has(rec.profile as ModelCapabilityProfile)
      ? (rec.profile as ModelCapabilityProfile)
      : 'standard';
    const runtimeProfile = typeof rec.runtimeProfile === 'string' && VALID_RUNTIMES.has(rec.runtimeProfile as ModelRuntimeProfileId)
      ? (rec.runtimeProfile as ModelRuntimeProfileId)
      : provider?.runtimeProfile;

    const id = typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim().slice(0, 96)
      : `${providerId}:${sanitizeId(name, 'model')}`;
    const now = new Date().toISOString();
    const existing = this.config.customModels.find(m => m.id === id);

    const entry: CustomModelEntry = {
      id,
      providerId,
      name,
      displayName: typeof rec.displayName === 'string' && rec.displayName.trim() ? rec.displayName.trim().slice(0, 120) : name,
      kind,
      profile,
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : (existing?.enabled ?? true),
      ...(runtimeProfile ? { runtimeProfile } : {}),
      ...(typeof rec.ggufPath === 'string' && rec.ggufPath.trim() ? { ggufPath: rec.ggufPath.trim().slice(0, 400) } : {}),
      ...(typeof rec.contextLength === 'number' && Number.isFinite(rec.contextLength) ? { contextLength: Math.max(512, Math.min(262144, Math.round(rec.contextLength))) } : {}),
      ...(typeof rec.quantization === 'string' && rec.quantization.trim() ? { quantization: rec.quantization.trim().toUpperCase().slice(0, 32) } : {}),
      ...(typeof rec.estimatedRamMb === 'number' && Number.isFinite(rec.estimatedRamMb) ? { estimatedRamMb: Math.max(64, Math.round(rec.estimatedRamMb)) } : {}),
      ...(typeof rec.gpuLayers === 'number' && Number.isFinite(rec.gpuLayers) ? { gpuLayers: Math.max(0, Math.round(rec.gpuLayers)) } : {}),
      ...(typeof rec.maxTokens === 'number' && Number.isFinite(rec.maxTokens) ? { maxTokens: Math.max(64, Math.min(65536, Math.round(rec.maxTokens))) } : {}),
      ...(typeof rec.notes === 'string' && rec.notes.trim() ? { notes: rec.notes.trim().slice(0, 300) } : {}),
      source: rec.source === 'gguf-scan' ? 'gguf-scan' : 'custom',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const idx = this.config.customModels.findIndex(m => m.id === id);
    if (idx >= 0) this.config.customModels[idx] = entry;
    else this.config.customModels.push(entry);

    this.config.updatedAt = now;
    this.persist();
    return this.getRegistrySnapshot();
  }

  private deleteModel(raw: unknown): ModelRegistrySnapshot {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) throw new Error('Model id is required');
    this.config.customModels = this.config.customModels.filter(m => m.id !== id);
    this.config.updatedAt = new Date().toISOString();
    this.persist();
    return this.getRegistrySnapshot();
  }

  private toggleModel(raw: unknown): ModelRegistrySnapshot {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const model = this.config.customModels.find(m => m.id === id);
    if (!model) throw new Error('Пользовательская модель не найдена');
    model.enabled = typeof rec.enabled === 'boolean' ? rec.enabled : !model.enabled;
    model.updatedAt = new Date().toISOString();
    this.config.updatedAt = model.updatedAt;
    this.persist();
    return this.getRegistrySnapshot();
  }

  private async testProvider(raw: unknown): Promise<ModelTestResult> {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const providerId = typeof rec.providerId === 'string' && rec.providerId.trim() ? rec.providerId.trim() : 'local';
    const providers = discoverProviders(this.config.customProviders, this.config.customModels);
    const provider = providers.find(p => p.id === providerId);
    const model = typeof rec.model === 'string' && rec.model.trim() ? rec.model.trim() : (provider?.defaultModel ?? 'default');
    const started = performance.now();

    if (!provider) {
      return { ok: false, providerId, model, latencyMs: 0, configured: false, status: 'error', message: `Провайдер "${providerId}" не найден` };
    }
    if (!provider.configured) {
      return {
        ok: true,
        providerId,
        model,
        latencyMs: 0,
        configured: false,
        status: 'unconfigured',
        message: `Провайдер не настроен: задайте переменную окружения ${provider.envVar || 'baseUrl'} на сервере.`,
      };
    }

    if (provider.protocol === 'gguf-runtime' && this.ctx?.capabilities) {
      const res = await this.ctx.capabilities.invoke<unknown, { activeRuntimeProfile?: string; models?: unknown[] }>('local-runtime.status@1', {}, { timeoutMs: 4000 }).catch(() => null);
      const latencyMs = Math.round(performance.now() - started);
      if (res && res.ok) {
        return {
          ok: true,
          providerId,
          model,
          latencyMs,
          configured: true,
          status: 'reachable',
          message: `Модуль local-runtime онлайн (профиль: ${res.value.activeRuntimeProfile ?? 'embedded-local'}, GGUF-моделей: ${res.value.models?.length ?? 0}).`,
        };
      }
    }

    const baseUrl = provider.baseUrl?.trim() || (provider.envVar ? readEnvValue(provider.envVar) : undefined);
    if (provider.protocol === 'ollama' || provider.protocol === 'openai-compatible') {
      if (baseUrl) {
        try {
          const cleanBase = isAllowedEndpointUrl(baseUrl).toString().replace(/\/+$/, '');
          const probeUrl = provider.protocol === 'ollama'
            ? `${cleanBase.replace(/\/v1$/, '')}/api/tags`
            : `${cleanBase}/models`;
          const headers: Record<string, string> = {};
          const key = provider.envVar && !baseUrl.includes(provider.envVar) ? readEnvValue(provider.envVar) : undefined;
          if (key && !key.startsWith('http')) headers.authorization = `Bearer ${key}`;
          const res = await fetch(probeUrl, { headers, signal: AbortSignal.timeout(4000) });
          const latencyMs = Math.round(performance.now() - started);
          return {
            ok: res.ok,
            providerId,
            model,
            latencyMs,
            configured: true,
            status: res.ok ? 'reachable' : 'error',
            message: res.ok ? `Эндпоинт доступен (HTTP ${res.status}, ${latencyMs} мс).` : `Ответ эндпоинта: HTTP ${res.status}.`,
          };
        } catch (err) {
          return {
            ok: false,
            providerId,
            model,
            latencyMs: Math.round(performance.now() - started),
            configured: true,
            status: 'error',
            message: `Не удалось подключиться: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }
    }

    return {
      ok: true,
      providerId,
      model,
      latencyMs: Math.round(performance.now() - started),
      configured: true,
      status: 'reachable',
      message: `Переменная ${provider.envVar} задана на сервере. Готов к отправке запросов.`,
    };
  }

  private route(raw: unknown): ModelRouteDecision {
    this.ensureRunning();
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as ModelRouteRequest;
    const providers = discoverProviders(this.config.customProviders, this.config.customModels);
    const byId = new Map(providers.map(p => [p.id, p]));
    const profile: ModelCapabilityProfile = req.profile && VALID_PROFILES.has(req.profile)
      ? req.profile
      : profileForTask(req.taskKind, req.role);

    const matchedRule = this.config.rules.find(r => r.agentId !== undefined && req.agentId === r.agentId)
      ?? this.config.rules.find(r => r.role !== undefined && req.role !== undefined && r.role.toLowerCase() === req.role.toLowerCase())
      ?? this.config.rules.find(r => r.taskKind !== undefined && r.taskKind === req.taskKind)
      ?? this.config.rules.find(r => r.profile === profile)
      ?? DEFAULT_RULES[1]!;

    const candidates: Array<{ provider: ModelProviderId; model: string; configured: boolean }> = [];
    if (req.preferredProvider && byId.has(req.preferredProvider)) {
      const pInfo = byId.get(req.preferredProvider)!;
      candidates.push({
        provider: req.preferredProvider,
        model: req.preferredModel?.trim() || pInfo.defaultModel || matchedRule.model,
        configured: pInfo.enabled && pInfo.configured,
      });
    }
    candidates.push({
      provider: matchedRule.provider,
      model: matchedRule.model,
      configured: byId.get(matchedRule.provider)?.configured ?? false,
    });
    for (const fb of matchedRule.fallbacks) {
      if (!candidates.some(c => c.provider === fb.provider && c.model === fb.model)) {
        candidates.push({
          provider: fb.provider,
          model: fb.model,
          configured: byId.get(fb.provider)?.configured ?? false,
        });
      }
    }

    const chosenConfigured = candidates.find(c => c.configured);
    const chosen = chosenConfigured ?? candidates[0]!;
    const fallbackUsed = chosen !== candidates[0];
    const chosenProvider = byId.get(chosen.provider);

    const decision: ModelRouteDecision = {
      provider: chosen.provider,
      model: chosen.model,
      profile,
      configured: chosen.configured,
      fallbackUsed,
      routeRuleId: matchedRule.id,
      reason: chosenConfigured
        ? (fallbackUsed ? `Fallback на настроенный провайдер ${chosen.provider}` : `Выбран ${chosen.provider}/${chosen.model} по профилю ${profile}`)
        : `Ни один провайдер не настроен; по умолчанию выбран ${chosen.provider}/${chosen.model}`,
      estimatedCostTier: costTierForModel(chosen.model, chosenProvider?.kind ?? 'cloud'),
      candidates,
    };

    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'models.routed',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: this.ctx.moduleId,
      payload: decision,
    }).catch(() => undefined);

    return decision;
  }

  private async invokeSingleProvider(params: {
    provider: ModelProviderId;
    model: string;
    systemPrompt: string;
    messages: ModelMessage[];
    temperature: number;
    maxTokens: number;
    timeoutMs: number;
  }): Promise<{ ok: boolean; configured: boolean; role: 'assistant' | 'system'; reply: string; error?: string; errorCode?: ModelChatResponse['errorCode'] }> {
    const history = params.messages.filter(m => m.role === 'user' || m.role === 'assistant').slice(-40);
    const customProvider = this.config.customProviders.find(p => p.id === params.provider);

    if (params.provider === 'gemini' || customProvider?.protocol === 'gemini') {
      const envName = customProvider?.envVar || 'GEMINI_API_KEY';
      const apiKey = readEnvValue(envName);
      if (!apiKey) {
        return {
          ok: true,
          configured: false,
          role: 'system',
          reply: `Провайдер ${customProvider?.name ?? 'Google Gemini'} не настроен. Задайте ${envName} на сервере для живых ответов модели.`,
          errorCode: 'NOT_CONFIGURED',
        };
      }
      try {
        const base = (customProvider?.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
        const endpoint = `${base}/models/${encodeURIComponent(params.model)}:generateContent`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            ...(params.systemPrompt.trim() ? { systemInstruction: { parts: [{ text: params.systemPrompt }] } } : {}),
            contents: history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
            generationConfig: { temperature: params.temperature, maxOutputTokens: params.maxTokens },
          }),
          signal: AbortSignal.timeout(params.timeoutMs),
        });
        const data = await res.json().catch(() => ({})) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          const msg = data.error?.message ?? `HTTP ${res.status}`;
          return { ok: false, configured: true, role: 'system', reply: `Ошибка Gemini: ${msg}`, error: msg, errorCode: res.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM_ERROR' };
        }
        const text = (data.candidates?.[0]?.content?.parts ?? []).map(p => (typeof p.text === 'string' ? p.text : '')).join('').trim();
        return { ok: true, configured: true, role: 'assistant', reply: text || '(Пустой ответ модели)' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, configured: true, role: 'system', reply: `Сбой Gemini: ${msg}`, error: msg, errorCode: msg.includes('Timeout') ? 'TIMEOUT' : 'NETWORK_ERROR' };
      }
    }

    if (params.provider === 'anthropic' || customProvider?.protocol === 'anthropic') {
      const envName = customProvider?.envVar || 'ANTHROPIC_API_KEY';
      const apiKey = readEnvValue(envName);
      if (!apiKey) {
        return {
          ok: true,
          configured: false,
          role: 'system',
          reply: `Провайдер ${customProvider?.name ?? 'Anthropic'} не настроен. Задайте ${envName} на сервере.`,
          errorCode: 'NOT_CONFIGURED',
        };
      }
      try {
        const base = (customProvider?.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
        const res = await fetch(`${base}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({
            model: params.model,
            max_tokens: params.maxTokens,
            temperature: params.temperature,
            ...(params.systemPrompt.trim() ? { system: params.systemPrompt } : {}),
            messages: history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
          }),
          signal: AbortSignal.timeout(params.timeoutMs),
        });
        const data = await res.json().catch(() => ({})) as { content?: Array<{ type?: string; text?: string }>; error?: { message?: string } };
        if (!res.ok) {
          const msg = data.error?.message ?? `HTTP ${res.status}`;
          return { ok: false, configured: true, role: 'system', reply: `Ошибка Anthropic: ${msg}`, error: msg, errorCode: res.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM_ERROR' };
        }
        const text = (data.content ?? []).filter(p => p.type === 'text' && typeof p.text === 'string').map(p => p.text ?? '').join('').trim();
        return { ok: true, configured: true, role: 'assistant', reply: text || '(Пустой ответ модели)' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, configured: true, role: 'system', reply: `Сбой Anthropic: ${msg}`, error: msg, errorCode: msg.includes('Timeout') ? 'TIMEOUT' : 'NETWORK_ERROR' };
      }
    }

    // OpenAI, local, or custom OpenAI-compatible / Ollama / gguf-runtime endpoint
    const isLocal = params.provider === 'local' || customProvider?.kind === 'local';
    const envName = customProvider?.envVar || (isLocal ? 'LOCAL_LLM_API_KEY' : 'OPENAI_API_KEY');
    const apiKey = readEnvValue(envName);
    let baseUrlRaw = customProvider?.baseUrl
      || (isLocal ? readEnvValue('LOCAL_LLM_BASE_URL') : 'https://api.openai.com/v1');

    if (customProvider?.protocol === 'gguf-runtime' || params.provider === 'local') {
      const rtSnap = await this.ctx?.capabilities?.invoke<unknown, { runtimes?: Array<{ active: boolean; endpointUrl: string }> }>('local-runtime.runtimes.list@1', {}, { timeoutMs: 2500 }).catch(() => null);
      const activeRt = rtSnap?.ok ? rtSnap.value.runtimes?.find(r => r.active) : undefined;
      if (!baseUrlRaw && activeRt?.endpointUrl) baseUrlRaw = activeRt.endpointUrl;
    }

    if ((!isLocal && !apiKey) || (isLocal && !baseUrlRaw)) {
      return {
        ok: true,
        configured: false,
        role: 'system',
        reply: isLocal
          ? 'Локальный эндпоинт не настроен. Задайте LOCAL_LLM_BASE_URL или укажите baseUrl в настройках провайдера / раннера.'
          : `Провайдер ${customProvider?.name ?? 'OpenAI'} не настроен. Задайте ${envName} на сервере.`,
        errorCode: 'NOT_CONFIGURED',
      };
    }
    try {
      const base = isAllowedEndpointUrl(baseUrlRaw!).toString().replace(/\/+$/, '');
      const endpoint = customProvider?.protocol === 'ollama'
        ? (base.endsWith('/api/chat') ? base : `${base.replace(/\/v1$/, '')}/api/chat`)
        : (base.endsWith('/chat/completions') ? base : `${base}/chat/completions`);
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (apiKey && !apiKey.startsWith('http')) headers.authorization = `Bearer ${apiKey}`;
      const bodyPayload = customProvider?.protocol === 'ollama'
        ? {
            model: params.model,
            stream: false,
            messages: [...(params.systemPrompt.trim() ? [{ role: 'system', content: params.systemPrompt }] : []), ...history],
            options: { temperature: params.temperature, num_predict: params.maxTokens },
          }
        : {
            model: params.model,
            messages: [...(params.systemPrompt.trim() ? [{ role: 'system', content: params.systemPrompt }] : []), ...history],
            temperature: params.temperature,
            max_tokens: params.maxTokens,
          };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(params.timeoutMs),
      });
      const data = await res.json().catch(() => ({})) as {
        choices?: Array<{ message?: { content?: string } }>;
        message?: { content?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = data.error?.message ?? `HTTP ${res.status}`;
        return { ok: false, configured: true, role: 'system', reply: `Ошибка ${params.provider}: ${msg}`, error: msg, errorCode: res.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM_ERROR' };
      }
      const text = (data.choices?.[0]?.message?.content ?? data.message?.content ?? '').trim();
      return { ok: true, configured: true, role: 'assistant', reply: text || '(Пустой ответ модели)' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, configured: true, role: 'system', reply: `Сбой ${params.provider}: ${msg}`, error: msg, errorCode: msg.includes('Timeout') ? 'TIMEOUT' : 'NETWORK_ERROR' };
    }
  }

  private async chat(raw: unknown): Promise<ModelChatResponse> {
    this.ensureRunning();
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<ModelChatRequest>;
    const messages = Array.isArray(req.messages) ? req.messages : [];
    const systemPrompt = typeof req.systemPrompt === 'string' ? req.systemPrompt : '';
    const temperature = typeof req.temperature === 'number' && Number.isFinite(req.temperature) ? Math.max(0, Math.min(2, req.temperature)) : 0.4;
    const maxTokens = typeof req.maxTokens === 'number' && Number.isFinite(req.maxTokens) ? Math.round(Math.max(64, Math.min(32768, req.maxTokens))) : 2048;
    const timeoutMs = typeof req.timeoutMs === 'number' && Number.isFinite(req.timeoutMs) ? Math.max(1000, Math.min(120000, req.timeoutMs)) : 45000;

    const decision = this.route({
      ...(req.provider !== undefined ? { preferredProvider: req.provider } : {}),
      ...(req.model !== undefined ? { preferredModel: req.model } : {}),
      ...(req.profile !== undefined ? { profile: req.profile } : {}),
      ...(req.taskKind !== undefined ? { taskKind: req.taskKind } : {}),
      ...(req.role !== undefined ? { role: req.role } : {}),
      ...(req.agentId !== undefined ? { agentId: req.agentId } : {}),
    });

    const started = performance.now();
    const result = await this.invokeSingleProvider({
      provider: decision.provider,
      model: decision.model,
      systemPrompt,
      messages,
      temperature,
      maxTokens,
      timeoutMs,
    });
    const latencyMs = Math.round(performance.now() - started);
    const inputText = systemPrompt + '\n' + messages.map(m => m.content).join('\n');
    const response: ModelChatResponse = {
      ok: result.ok,
      configured: result.configured,
      provider: decision.provider,
      model: decision.model,
      role: result.role,
      reply: result.reply,
      latencyMs,
      fallbackUsed: decision.fallbackUsed,
      estimatedInputTokens: estimateTokens(inputText),
      estimatedOutputTokens: estimateTokens(result.reply),
      ...(result.error !== undefined ? { error: result.error } : {}),
      ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
    };

    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: response.ok ? 'models.completed' : 'models.failed',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: this.ctx.moduleId,
      payload: {
        provider: response.provider,
        model: response.model,
        configured: response.configured,
        latencyMs: response.latencyMs,
        estimatedInputTokens: response.estimatedInputTokens,
        estimatedOutputTokens: response.estimatedOutputTokens,
        ...(response.error !== undefined ? { error: response.error } : {}),
      },
    }).catch(() => undefined);

    return response;
  }

  private updateConfig(raw: unknown): ModelsConfig {
    this.ensureRunning();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('models config patch must be an object');
    }
    const patch = raw as Record<string, unknown>;
    if (typeof patch.defaultProfile === 'string' && VALID_PROFILES.has(patch.defaultProfile as ModelCapabilityProfile)) {
      this.config.defaultProfile = patch.defaultProfile as ModelCapabilityProfile;
    }
    if (Array.isArray(patch.rules)) {
      const sanitized: ModelRouteRule[] = [];
      for (const item of patch.rules) {
        if (typeof item !== 'object' || item === null) continue;
        const r = item as Record<string, unknown>;
        if (typeof r.id !== 'string' || typeof r.model !== 'string' || typeof r.provider !== 'string' || !r.provider.trim()) continue;
        const profile: ModelCapabilityProfile = typeof r.profile === 'string' && VALID_PROFILES.has(r.profile as ModelCapabilityProfile)
          ? (r.profile as ModelCapabilityProfile)
          : 'standard';
        sanitized.push({
          id: r.id.trim().slice(0, 80),
          profile,
          provider: r.provider.trim().slice(0, 64),
          model: r.model.trim().slice(0, 120),
          fallbacks: Array.isArray(r.fallbacks)
            ? r.fallbacks
                .filter((fb): fb is { provider: ModelProviderId; model: string } =>
                  typeof fb === 'object' && fb !== null && typeof (fb as { provider?: unknown }).provider === 'string' && typeof (fb as { model?: unknown }).model === 'string')
                .slice(0, 5)
            : [],
          ...(typeof r.role === 'string' && r.role.trim() ? { role: r.role.trim() } : {}),
          ...(typeof r.agentId === 'string' && r.agentId.trim() ? { agentId: r.agentId.trim() } : {}),
          ...(typeof r.taskKind === 'string' && r.taskKind.trim() ? { taskKind: r.taskKind.trim() as ModelTaskKind } : {}),
        });
      }
      if (sanitized.length > 0) this.config.rules = sanitized;
    }
    this.config.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(this.config);
  }
}

export function createModelsAdapter(storagePath?: string): ModelsModule {
  return new ModelsModule(storagePath);
}
