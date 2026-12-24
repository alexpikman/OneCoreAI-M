import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  ModelCapabilityProfile,
  ModelChatRequest,
  ModelChatResponse,
  ModelMessage,
  ModelProviderId,
  ModelProviderInfo,
  ModelRouteDecision,
  ModelRouteRequest,
  ModelRouteRule,
  ModelTaskKind,
} from '../../contracts/models@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

interface ModelsConfig {
  version: 1;
  defaultProfile: ModelCapabilityProfile;
  rules: ModelRouteRule[];
  updatedAt: string;
}

const VALID_PROVIDERS = new Set<ModelProviderId>(['gemini', 'openai', 'anthropic', 'local']);
const VALID_PROFILES = new Set<ModelCapabilityProfile>(['lightweight', 'standard', 'strong']);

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

function costTierForModel(model: string): 'low' | 'medium' | 'high' {
  const m = model.toLowerCase();
  if (m.includes('mini') || m.includes('haiku') || m.includes('flash') && m.includes('2.0') || m.includes('llama')) return 'low';
  if (m.includes('pro') || m.includes('opus') || m === 'gpt-4o' || m === 'gpt-4.1') return 'high';
  return 'medium';
}

function isAllowedEndpointUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('LOCAL_LLM_BASE_URL must use http:// or https://');
  }
  return parsed;
}

export function discoverProviders(): ModelProviderInfo[] {
  return [
    {
      id: 'gemini',
      name: 'Google Gemini',
      envVar: 'GEMINI_API_KEY',
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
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
      envVar: 'OPENAI_API_KEY',
      configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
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
      envVar: 'ANTHROPIC_API_KEY',
      configured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      defaultModel: 'claude-sonnet-4-5',
      models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-5-haiku-latest'],
      supportsStreaming: true,
      supportsTools: true,
      localEndpoint: false,
      description: 'Ключ читается исключительно на сервере из ANTHROPIC_API_KEY.',
    },
    {
      id: 'local',
      name: 'Local / OpenAI-compatible (Ollama, vLLM)',
      envVar: 'LOCAL_LLM_BASE_URL',
      configured: Boolean(process.env.LOCAL_LLM_BASE_URL?.trim()),
      defaultModel: 'llama3.2',
      models: ['llama3.2', 'qwen2.5-coder', 'mistral', 'deepseek-r1'],
      supportsStreaming: true,
      supportsTools: false,
      localEndpoint: true,
      description: 'Адрес эндпоинта читается на сервере из LOCAL_LLM_BASE_URL.',
    },
  ];
}

export class ModelsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private config: ModelsConfig = {
    version: 1,
    defaultProfile: 'standard',
    rules: structuredClone(DEFAULT_RULES),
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
        providers: discoverProviders(),
        config: structuredClone(this.config),
      }));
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
    const providers = discoverProviders();
    const configured = providers.filter(p => p.configured).length;
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: `providers=${providers.length}, configured=${configured}`,
    };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Models module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<ModelsConfig>;
      if (parsed.version === 1 && Array.isArray(parsed.rules) && parsed.rules.length > 0) {
        this.config = {
          version: 1,
          defaultProfile: parsed.defaultProfile && VALID_PROFILES.has(parsed.defaultProfile) ? parsed.defaultProfile : 'standard',
          rules: parsed.rules,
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

  private route(raw: unknown): ModelRouteDecision {
    this.ensureRunning();
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as ModelRouteRequest;
    const providers = discoverProviders();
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
    if (req.preferredProvider && VALID_PROVIDERS.has(req.preferredProvider)) {
      const pInfo = byId.get(req.preferredProvider);
      candidates.push({
        provider: req.preferredProvider,
        model: req.preferredModel?.trim() || pInfo?.defaultModel || matchedRule.model,
        configured: pInfo?.configured ?? false,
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
      estimatedCostTier: costTierForModel(chosen.model),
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
    if (params.provider === 'gemini') {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return {
          ok: true,
          configured: false,
          role: 'system',
          reply: 'Провайдер Google Gemini не настроен. Задайте GEMINI_API_KEY на сервере для живых ответов модели.',
          errorCode: 'NOT_CONFIGURED',
        };
      }
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`;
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

    if (params.provider === 'openai' || params.provider === 'local') {
      const isLocal = params.provider === 'local';
      const apiKey = isLocal ? process.env.LOCAL_LLM_API_KEY?.trim() : process.env.OPENAI_API_KEY?.trim();
      const baseUrlRaw = isLocal ? process.env.LOCAL_LLM_BASE_URL?.trim() : 'https://api.openai.com/v1';
      if ((!isLocal && !apiKey) || (isLocal && !baseUrlRaw)) {
        return {
          ok: true,
          configured: false,
          role: 'system',
          reply: isLocal
            ? 'Локальный эндпоинт не настроен. Задайте LOCAL_LLM_BASE_URL на сервере.'
            : 'Провайдер OpenAI не настроен. Задайте OPENAI_API_KEY на сервере.',
          errorCode: 'NOT_CONFIGURED',
        };
      }
      try {
        const base = isLocal ? isAllowedEndpointUrl(baseUrlRaw!).toString().replace(/\/+$/, '') : baseUrlRaw!;
        const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (apiKey) headers.authorization = `Bearer ${apiKey}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: params.model,
            messages: [...(params.systemPrompt.trim() ? [{ role: 'system', content: params.systemPrompt }] : []), ...history],
            temperature: params.temperature,
            max_tokens: params.maxTokens,
          }),
          signal: AbortSignal.timeout(params.timeoutMs),
        });
        const data = await res.json().catch(() => ({})) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
        if (!res.ok) {
          const msg = data.error?.message ?? `HTTP ${res.status}`;
          return { ok: false, configured: true, role: 'system', reply: `Ошибка ${params.provider}: ${msg}`, error: msg, errorCode: res.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM_ERROR' };
        }
        const text = (data.choices?.[0]?.message?.content ?? '').trim();
        return { ok: true, configured: true, role: 'assistant', reply: text || '(Пустой ответ модели)' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, configured: true, role: 'system', reply: `Сбой ${params.provider}: ${msg}`, error: msg, errorCode: msg.includes('Timeout') ? 'TIMEOUT' : 'NETWORK_ERROR' };
      }
    }

    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: true,
        configured: false,
        role: 'system',
        reply: 'Провайдер Anthropic не настроен. Задайте ANTHROPIC_API_KEY на сервере.',
        errorCode: 'NOT_CONFIGURED',
      };
    }
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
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
        if (typeof r.id !== 'string' || typeof r.model !== 'string' || typeof r.provider !== 'string' || !VALID_PROVIDERS.has(r.provider as ModelProviderId)) continue;
        const profile: ModelCapabilityProfile = typeof r.profile === 'string' && VALID_PROFILES.has(r.profile as ModelCapabilityProfile)
          ? (r.profile as ModelCapabilityProfile)
          : 'standard';
        sanitized.push({
          id: r.id.trim().slice(0, 80),
          profile,
          provider: r.provider as ModelProviderId,
          model: r.model.trim().slice(0, 120),
          fallbacks: Array.isArray(r.fallbacks)
            ? r.fallbacks
                .filter((fb): fb is { provider: ModelProviderId; model: string } =>
                  typeof fb === 'object' && fb !== null && VALID_PROVIDERS.has((fb as { provider?: ModelProviderId }).provider as ModelProviderId) && typeof (fb as { model?: unknown }).model === 'string')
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
