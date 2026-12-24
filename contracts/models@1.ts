export type ModelProviderId = 'gemini' | 'openai' | 'anthropic' | 'local';
export type ModelCapabilityProfile = 'lightweight' | 'standard' | 'strong';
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
  envVar: string;
  configured: boolean;
  defaultModel: string;
  models: string[];
  supportsStreaming: boolean;
  supportsTools: boolean;
  localEndpoint: boolean;
  description: string;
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
