export type BuiltInModelProviderId = 'gemini' | 'openai' | 'anthropic' | 'local';
export type ModelProviderId = BuiltInModelProviderId | string;
export type ModelProviderKind = 'cloud' | 'local';
export type ModelProviderProtocol = 'gemini' | 'openai-compatible' | 'anthropic' | 'ollama' | 'gguf-runtime';
export type ModelCapabilityProfile = 'lightweight' | 'standard' | 'strong';
export type ModelRuntimeProfileId = 'embedded-local' | 'isolated-cluster';
export type ModelTaskKind =
  | 'chat'
  | 'planning'
  | 'routing'
  | 'coding'
  | 'review'
  | 'research'
  | 'analysis'
  | 'qa'
  | 'summarization'
  | 'builder';

export interface ModelProviderInfo {
  id: ModelProviderId;
  name: string;
  kind: ModelProviderKind;
  protocol: ModelProviderProtocol;
  envVar: string;
  baseUrl?: string;
  configured: boolean;
  enabled: boolean;
  builtIn: boolean;
  defaultModel: string;
  models: string[];
  supportsStreaming: boolean;
  supportsTools: boolean;
  localEndpoint: boolean;
  runtimeProfile?: ModelRuntimeProfileId;
  description: string;
}

export interface CustomProviderEntry {
  id: string;
  name: string;
  kind: ModelProviderKind;
  protocol: ModelProviderProtocol;
  baseUrl?: string;
  /** Environment variable NAME only (never a raw secret value). */
  envVar: string;
  defaultModel: string;
  models: string[];
  enabled: boolean;
  runtimeProfile?: ModelRuntimeProfileId;
  supportsStreaming?: boolean;
  supportsTools?: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomModelEntry {
  id: string;
  providerId: ModelProviderId;
  name: string;
  displayName?: string;
  kind: ModelProviderKind;
  profile: ModelCapabilityProfile;
  enabled: boolean;
  runtimeProfile?: ModelRuntimeProfileId;
  ggufPath?: string;
  contextLength?: number;
  quantization?: string;
  estimatedRamMb?: number;
  gpuLayers?: number;
  maxTokens?: number;
  notes?: string;
  source: 'built-in' | 'custom' | 'gguf-scan';
  createdAt: string;
  updatedAt: string;
}

export interface ModelRouteRule {
  id: string;
  taskKind?: ModelTaskKind;
  role?: string;
  agentId?: string;
  profile: ModelCapabilityProfile;
  provider: ModelProviderId;
  model: string;
  fallbacks: Array<{ provider: ModelProviderId; model: string }>;
  maxCostTier?: 'low' | 'medium' | 'high';
  maxLatencyMs?: number;
}

export interface ModelRouteRequest {
  taskKind?: ModelTaskKind;
  role?: string;
  agentId?: string;
  profile?: ModelCapabilityProfile;
  preferredProvider?: ModelProviderId;
  preferredModel?: string;
  requireConfigured?: boolean;
}

export interface ModelRouteDecision {
  provider: ModelProviderId;
  model: string;
  profile: ModelCapabilityProfile;
  configured: boolean;
  fallbackUsed: boolean;
  routeRuleId?: string;
  reason: string;
  estimatedCostTier: 'low' | 'medium' | 'high';
  candidates: Array<{ provider: ModelProviderId; model: string; configured: boolean }>;
}

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
}

export interface ModelChatRequest {
  provider?: ModelProviderId;
  model?: string;
  profile?: ModelCapabilityProfile;
  taskKind?: ModelTaskKind;
  role?: string;
  agentId?: string;
  systemPrompt?: string;
  messages: ModelMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  contextHash?: string;
}

export interface ModelChatResponse {
  ok: boolean;
  configured: boolean;
  provider: ModelProviderId;
  model: string;
  role: 'assistant' | 'system';
  reply: string;
  latencyMs: number;
  fallbackUsed: boolean;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  error?: string;
  errorCode?: 'NOT_CONFIGURED' | 'TIMEOUT' | 'RATE_LIMIT' | 'UPSTREAM_ERROR' | 'INVALID_REQUEST' | 'NETWORK_ERROR';
}

export interface ModelRegistrySnapshot {
  providers: ModelProviderInfo[];
  customProviders: CustomProviderEntry[];
  models: CustomModelEntry[];
  defaultProfile: ModelCapabilityProfile;
  rules: ModelRouteRule[];
  updatedAt: string;
}

export interface ModelTestResult {
  ok: boolean;
  providerId: ModelProviderId;
  model: string;
  latencyMs: number;
  configured: boolean;
  status: 'reachable' | 'unconfigured' | 'error';
  message: string;
}
