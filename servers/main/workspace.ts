import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';

export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'local';

export interface ProviderDescriptor {
  id: ProviderId;
  name: string;
  envVar: string;
  configured: boolean;
  defaultModel: string;
  models: readonly string[];
  description: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  provider: ProviderId;
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
}

export type ChatUiMode = 'chat' | 'plan' | 'act';
export type ChatUiProfile = 'lite' | 'standard' | 'profi';
export type ChatUiEnv = 'prod' | 'debug';
export type ChatUiAccent = 'blue' | 'indigo' | 'teal' | 'rose';

export interface ChatMenuVisibility {
  context: boolean;
  providers: boolean;
  models: boolean;
  agents: boolean;
  integrations: boolean;
  settings: boolean;
  modules: boolean;
  system: boolean;
  journal: boolean;
}

export interface ChatUiSettings {
  leftWidth: number;
  rightWidth: number;
  showLeftSidebar: boolean;
  showRightMonitor: boolean;
  showSystemResources: boolean;
  showLiveTrace: boolean;
  showProjectCard: boolean;
  showModeBar: boolean;
  showProfileBar: boolean;
  showEnvBar: boolean;
  compactMessages: boolean;
  activeMode: ChatUiMode;
  activeProfile: ChatUiProfile;
  activeEnv: ChatUiEnv;
  accentColor: ChatUiAccent;
  composerPlaceholder: string;
  menuVisibility: ChatMenuVisibility;
}

export interface WorkspaceConfig {
  version: 1;
  activeAgentId: string;
  activeProvider: ProviderId;
  activeModel: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  agents: AgentProfile[];
  chatUi: ChatUiSettings;
  updatedAt: string;
}

export interface ServerConsoleEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  stream: 'stdout' | 'stderr' | 'console';
  message: string;
}

const DEFAULT_AGENTS: AgentProfile[] = [
  {
    id: 'orchestrator',
    name: 'Orchestrator',
    role: 'Координатор задач и маршрутизации',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    systemPrompt: 'Ты — координатор OneCoreAI-M. Помогаешь планировать задачи, анализировать архитектуру и координировать работу модулей и сервисов.',
    temperature: 0.5,
    maxTokens: 2048,
  },
  {
    id: 'architect',
    name: 'Architect',
    role: 'Проектирование систем и контрактов',
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    systemPrompt: 'Ты — системный архитектор OneCoreAI-M. Отвечай чётко, фокусируйся на контрактах, изоляции модулей, отказах и границах сервисов.',
    temperature: 0.3,
    maxTokens: 4096,
  },
  {
    id: 'coder',
    name: 'Coder',
    role: 'Реализация модулей и тестов',
    provider: 'openai',
    model: 'gpt-4o-mini',
    systemPrompt: 'Ты — инженер-разработчик. Пиши чистый, строгий TypeScript с минимальными правками и проверяемыми решениями.',
    temperature: 0.2,
    maxTokens: 4096,
  },
  {
    id: 'reviewer',
    name: 'Reviewer',
    role: 'Аудит, диагностика и ревью',
    provider: 'anthropic',
    model: 'claude-sonnet-4-5',
    systemPrompt: 'Ты — ревьюер и диагност. Ищи первопричины сбоев, риски надёжности и несоответствия контрактам.',
    temperature: 0.2,
    maxTokens: 2048,
  },
];

const VALID_PROVIDERS = new Set<ProviderId>(['gemini', 'openai', 'anthropic', 'local']);

export function getProviderStatuses(): ProviderDescriptor[] {
  return [
    {
      id: 'gemini',
      name: 'Google Gemini',
      envVar: 'GEMINI_API_KEY',
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      defaultModel: 'gemini-2.5-flash',
      models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      description: 'REST API Google Gemini (ключ хранится только на сервере в GEMINI_API_KEY).',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      envVar: 'OPENAI_API_KEY',
      configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
      description: 'OpenAI Chat Completions (ключ хранится только на сервере в OPENAI_API_KEY).',
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      envVar: 'ANTHROPIC_API_KEY',
      configured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      defaultModel: 'claude-sonnet-4-5',
      models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-5-haiku-latest'],
      description: 'Anthropic Messages API (ключ хранится только на сервере в ANTHROPIC_API_KEY).',
    },
    {
      id: 'local',
      name: 'Local / Compatible (Ollama, vLLM)',
      envVar: 'LOCAL_LLM_BASE_URL',
      configured: Boolean(process.env.LOCAL_LLM_BASE_URL?.trim()),
      defaultModel: 'llama3.2',
      models: ['llama3.2', 'qwen2.5-coder', 'mistral', 'deepseek-r1'],
      description: 'OpenAI-совместимый локальный эндпоинт (адрес в LOCAL_LLM_BASE_URL на сервере).',
    },
  ];
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cleanString(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

function sanitizeAgent(input: unknown): AgentProfile | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const rec = input as Record<string, unknown>;
  const id = cleanString(rec.id, '', 64).replace(/[^a-zA-Z0-9._-]/g, '-');
  const name = cleanString(rec.name, '', 80);
  if (!id || !name) return null;
  const provider: ProviderId = typeof rec.provider === 'string' && VALID_PROVIDERS.has(rec.provider as ProviderId)
    ? (rec.provider as ProviderId)
    : 'gemini';
  return {
    id,
    name,
    role: cleanString(rec.role, 'Агент рабочей зоны', 160),
    provider,
    model: cleanString(rec.model, 'gemini-2.5-flash', 120),
    systemPrompt: typeof rec.systemPrompt === 'string' ? rec.systemPrompt.slice(0, 8000) : '',
    temperature: clampNumber(rec.temperature, 0.5, 0, 2),
    maxTokens: Math.round(clampNumber(rec.maxTokens, 2048, 64, 32768)),
  };
}

const VALID_MODES = new Set<ChatUiMode>(['chat', 'plan', 'act']);
const VALID_PROFILES = new Set<ChatUiProfile>(['lite', 'standard', 'profi']);
const VALID_ENVS = new Set<ChatUiEnv>(['prod', 'debug']);
const VALID_ACCENTS = new Set<ChatUiAccent>(['blue', 'indigo', 'teal', 'rose']);

const MENU_KEYS: ReadonlyArray<keyof ChatMenuVisibility> = [
  'context',
  'providers',
  'models',
  'agents',
  'integrations',
  'settings',
  'modules',
  'system',
  'journal',
];

export function defaultChatUiSettings(): ChatUiSettings {
  return {
    leftWidth: 248,
    rightWidth: 320,
    showLeftSidebar: true,
    showRightMonitor: true,
    showSystemResources: true,
    showLiveTrace: true,
    showProjectCard: true,
    showModeBar: true,
    showProfileBar: true,
    showEnvBar: true,
    compactMessages: false,
    activeMode: 'act',
    activeProfile: 'profi',
    activeEnv: 'prod',
    accentColor: 'blue',
    composerPlaceholder: '',
    menuVisibility: {
      context: true,
      providers: true,
      models: true,
      agents: true,
      integrations: true,
      settings: true,
      modules: true,
      system: true,
      journal: true,
    },
  };
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitizeChatUi(input: unknown, base: ChatUiSettings): ChatUiSettings {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return structuredClone(base);
  }
  const rec = input as Record<string, unknown>;
  const menuRec = typeof rec.menuVisibility === 'object' && rec.menuVisibility !== null && !Array.isArray(rec.menuVisibility)
    ? rec.menuVisibility as Record<string, unknown>
    : {};
  const menuVisibility: ChatMenuVisibility = { ...base.menuVisibility };
  for (const key of MENU_KEYS) {
    menuVisibility[key] = boolOr(menuRec[key], base.menuVisibility[key]);
  }
  return {
    leftWidth: Math.round(clampNumber(rec.leftWidth, base.leftWidth, 180, 420)),
    rightWidth: Math.round(clampNumber(rec.rightWidth, base.rightWidth, 240, 480)),
    showLeftSidebar: boolOr(rec.showLeftSidebar, base.showLeftSidebar),
    showRightMonitor: boolOr(rec.showRightMonitor, base.showRightMonitor),
    showSystemResources: boolOr(rec.showSystemResources, base.showSystemResources),
    showLiveTrace: boolOr(rec.showLiveTrace, base.showLiveTrace),
    showProjectCard: boolOr(rec.showProjectCard, base.showProjectCard),
    showModeBar: boolOr(rec.showModeBar, base.showModeBar),
    showProfileBar: boolOr(rec.showProfileBar, base.showProfileBar),
    showEnvBar: boolOr(rec.showEnvBar, base.showEnvBar),
    compactMessages: boolOr(rec.compactMessages, base.compactMessages),
    activeMode: typeof rec.activeMode === 'string' && VALID_MODES.has(rec.activeMode as ChatUiMode)
      ? (rec.activeMode as ChatUiMode)
      : base.activeMode,
    activeProfile: typeof rec.activeProfile === 'string' && VALID_PROFILES.has(rec.activeProfile as ChatUiProfile)
      ? (rec.activeProfile as ChatUiProfile)
      : base.activeProfile,
    activeEnv: typeof rec.activeEnv === 'string' && VALID_ENVS.has(rec.activeEnv as ChatUiEnv)
      ? (rec.activeEnv as ChatUiEnv)
      : base.activeEnv,
    accentColor: typeof rec.accentColor === 'string' && VALID_ACCENTS.has(rec.accentColor as ChatUiAccent)
      ? (rec.accentColor as ChatUiAccent)
      : base.accentColor,
    composerPlaceholder: typeof rec.composerPlaceholder === 'string'
      ? rec.composerPlaceholder.slice(0, 180)
      : base.composerPlaceholder,
    menuVisibility,
  };
}

function defaultWorkspaceConfig(): WorkspaceConfig {
  const first = DEFAULT_AGENTS[0]!;
  return {
    version: 1,
    activeAgentId: first.id,
    activeProvider: first.provider,
    activeModel: first.model,
    temperature: first.temperature,
    maxTokens: first.maxTokens,
    systemPrompt: first.systemPrompt,
    agents: DEFAULT_AGENTS.map(a => ({ ...a })),
    chatUi: defaultChatUiSettings(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Non-secret workspace configuration store (agents, selected provider/model, generation params).
 * API keys are NEVER stored here; they come exclusively from server environment variables.
 */
export class WorkspaceConfigStore {
  private config: WorkspaceConfig;

  constructor(private readonly storagePath?: string) {
    this.config = defaultWorkspaceConfig();
    if (storagePath !== undefined && existsSync(storagePath)) {
      try {
        const parsed = JSON.parse(readFileSync(storagePath, 'utf8')) as Partial<WorkspaceConfig>;
        if (parsed && parsed.version === 1) {
          this.config = this.mergePatch(parsed);
        }
      } catch {
        // Keep safe defaults if config file is corrupted.
      }
    }
  }

  get(): WorkspaceConfig {
    return structuredClone(this.config);
  }

  update(patch: unknown): WorkspaceConfig {
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
      throw new TypeError('Workspace config update must be an object');
    }
    this.config = this.mergePatch(patch as Record<string, unknown>);
    this.config.updatedAt = new Date().toISOString();
    this.persist();
    return this.get();
  }

  private mergePatch(patch: Record<string, unknown>): WorkspaceConfig {
    const nextAgents = Array.isArray(patch.agents)
      ? patch.agents.map(sanitizeAgent).filter((a): a is AgentProfile => a !== null).slice(0, 50)
      : this.config.agents;
    const agents = nextAgents.length > 0 ? nextAgents : this.config.agents;
    const activeProvider: ProviderId = typeof patch.activeProvider === 'string' && VALID_PROVIDERS.has(patch.activeProvider as ProviderId)
      ? (patch.activeProvider as ProviderId)
      : this.config.activeProvider;
    const activeAgentId = cleanString(patch.activeAgentId, this.config.activeAgentId, 64);
    return {
      version: 1,
      activeAgentId: agents.some(a => a.id === activeAgentId) ? activeAgentId : agents[0]!.id,
      activeProvider,
      activeModel: cleanString(patch.activeModel, this.config.activeModel, 120),
      temperature: clampNumber(patch.temperature, this.config.temperature, 0, 2),
      maxTokens: Math.round(clampNumber(patch.maxTokens, this.config.maxTokens, 64, 32768)),
      systemPrompt: typeof patch.systemPrompt === 'string' ? patch.systemPrompt.slice(0, 8000) : this.config.systemPrompt,
      agents,
      chatUi: sanitizeChatUi(patch.chatUi, this.config.chatUi),
      updatedAt: typeof patch.updatedAt === 'string' ? patch.updatedAt : this.config.updatedAt,
    };
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const temp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(temp, JSON.stringify(this.config, null, 2) + '\n', 'utf8');
    renameSync(temp, this.storagePath);
  }
}

export interface ChatTurnMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
}

export interface ChatCompletionResult {
  ok: boolean;
  configured: boolean;
  provider: ProviderId;
  model: string;
  reply: string;
  role: 'assistant' | 'system';
  error?: string;
}

function isAllowedLocalBaseUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('LOCAL_LLM_BASE_URL must use http:// or https://');
  }
  return parsed;
}

export async function runProviderChat(options: {
  provider: ProviderId;
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  messages: ChatTurnMessage[];
  timeoutMs?: number;
}): Promise<ChatCompletionResult> {
  const timeoutMs = options.timeoutMs ?? 45_000;
  const { provider, model, systemPrompt, temperature, maxTokens, messages } = options;

  const history = messages
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .slice(-40);

  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: true,
        configured: false,
        provider,
        model,
        role: 'system',
        reply: 'Сообщение сохранено в HUB-сессии. Для автоматического ответа модели Google Gemini задайте переменную окружения GEMINI_API_KEY на сервере Main и перезапустите сервер.',
      };
    }
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const contents = history.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          ...(systemPrompt.trim() ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
          contents,
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => ({})) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = data.error?.message ?? `HTTP ${res.status}`;
        return { ok: false, configured: true, provider, model, role: 'system', reply: `Ошибка Gemini (${msg})`, error: msg };
      }
      const text = (data.candidates?.[0]?.content?.parts ?? [])
        .map(p => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim();
      return { ok: true, configured: true, provider, model, role: 'assistant', reply: text || '(Пустой ответ модели)' };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { ok: false, configured: true, provider, model, role: 'system', reply: `Сбой запроса к Gemini: ${msg}`, error: msg };
    }
  }

  if (provider === 'openai' || provider === 'local') {
    const isLocal = provider === 'local';
    const apiKey = isLocal ? process.env.LOCAL_LLM_API_KEY?.trim() : process.env.OPENAI_API_KEY?.trim();
    const baseUrlRaw = isLocal ? process.env.LOCAL_LLM_BASE_URL?.trim() : 'https://api.openai.com/v1';
    if (!isLocal && !apiKey) {
      return {
        ok: true,
        configured: false,
        provider,
        model,
        role: 'system',
        reply: 'Сообщение сохранено в HUB-сессии. Для автоматического ответа модели OpenAI задайте переменную окружения OPENAI_API_KEY на сервере Main.',
      };
    }
    if (isLocal && !baseUrlRaw) {
      return {
        ok: true,
        configured: false,
        provider,
        model,
        role: 'system',
        reply: 'Сообщение сохранено в HUB-сессии. Для локальной / OpenAI-совместимой модели задайте переменную LOCAL_LLM_BASE_URL (например, http://127.0.0.1:11434/v1) на сервере Main.',
      };
    }
    try {
      const base = isLocal ? isAllowedLocalBaseUrl(baseUrlRaw!).toString().replace(/\/+$/, '') : baseUrlRaw!;
      const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
      const formatted = [
        ...(systemPrompt.trim() ? [{ role: 'system', content: systemPrompt }] : []),
        ...history,
      ];
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, messages: formatted, temperature, max_tokens: maxTokens }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => ({})) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = data.error?.message ?? `HTTP ${res.status}`;
        return { ok: false, configured: true, provider, model, role: 'system', reply: `Ошибка ${provider} (${msg})`, error: msg };
      }
      const text = (data.choices?.[0]?.message?.content ?? '').trim();
      return { ok: true, configured: true, provider, model, role: 'assistant', reply: text || '(Пустой ответ модели)' };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { ok: false, configured: true, provider, model, role: 'system', reply: `Сбой запроса к ${provider}: ${msg}`, error: msg };
    }
  }

  // anthropic
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: true,
      configured: false,
      provider,
      model,
      role: 'system',
      reply: 'Сообщение сохранено в HUB-сессии. Для автоматического ответа Anthropic Claude задайте переменную окружения ANTHROPIC_API_KEY на сервере Main.',
    };
  }
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        ...(systemPrompt.trim() ? { system: systemPrompt } : {}),
        messages: history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({})) as {
      content?: Array<{ type?: string; text?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      const msg = data.error?.message ?? `HTTP ${res.status}`;
      return { ok: false, configured: true, provider, model, role: 'system', reply: `Ошибка Anthropic (${msg})`, error: msg };
    }
    const text = (data.content ?? [])
      .filter(part => part.type === 'text' && typeof part.text === 'string')
      .map(part => part.text ?? '')
      .join('')
      .trim();
    return { ok: true, configured: true, provider, model, role: 'assistant', reply: text || '(Пустой ответ модели)' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, configured: true, provider, model, role: 'system', reply: `Сбой запроса к Anthropic: ${msg}`, error: msg };
  }
}

const MAX_CONSOLE_ENTRIES = 500;
const consoleBuffer: ServerConsoleEntry[] = [];
let consoleHookInstalled = false;

function redactSecrets(text: string): string {
  return text
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|token|password|secret|cookie)\s*[:=]\s*["']?)[^\s"',;]{4,}/gi, '$1[REDACTED]')
    .replace(/\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,})\b/g, '[REDACTED]');
}

function formatConsoleArgs(args: unknown[]): string {
  return redactSecrets(args.map((arg) => {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack ?? arg.message;
    try { return JSON.stringify(arg); } catch { return String(arg); }
  }).join(' ')).slice(0, 4000);
}

export function installServerConsoleCapture(): void {
  if (consoleHookInstalled) return;
  consoleHookInstalled = true;

  const push = (level: 'info' | 'warn' | 'error', stream: 'stdout' | 'stderr' | 'console', args: unknown[]): void => {
    consoleBuffer.push({
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      level,
      stream,
      message: formatConsoleArgs(args),
    });
    if (consoleBuffer.length > MAX_CONSOLE_ENTRIES) {
      consoleBuffer.splice(0, consoleBuffer.length - MAX_CONSOLE_ENTRIES);
    }
  };

  const origLog = console.log.bind(console);
  const origInfo = console.info.bind(console);
  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  console.log = (...args: unknown[]) => { push('info', 'stdout', args); origLog(...args); };
  console.info = (...args: unknown[]) => { push('info', 'stdout', args); origInfo(...args); };
  console.warn = (...args: unknown[]) => { push('warn', 'stderr', args); origWarn(...args); };
  console.error = (...args: unknown[]) => { push('error', 'stderr', args); origError(...args); };

  push('info', 'console', ['Server console ring buffer initialized']);
}

export function getServerConsoleLogs(limit = 200): ServerConsoleEntry[] {
  const safeLimit = Number.isInteger(limit) ? Math.min(MAX_CONSOLE_ENTRIES, Math.max(1, limit)) : 200;
  return consoleBuffer.slice(-safeLimit).reverse();
}

export function clearServerConsoleLogs(): void {
  consoleBuffer.length = 0;
}
