import type { ExecutionMode } from './permissions@1.js';
import type { ModelCapabilityProfile, ModelMessage, ModelProviderId } from './models@1.js';

export interface ContextBuildRequest {
  userMessage: string;
  sessionId?: string;
  projectId?: string;
  taskId?: string;
  agentId: string;
  agentName?: string;
  role: string;
  systemPrompt?: string;
  mode?: ExecutionMode;
  profile?: ModelCapabilityProfile;
  provider?: ModelProviderId;
  model?: string;
  history?: ModelMessage[];
  previousResults?: Array<{ label: string; content: string }>;
  allowedToolNames?: string[];
  tokenBudget?: number;
  includeMemory?: boolean;
  includeKnowledge?: boolean;
  includeSkills?: boolean;
}

export interface ContextLayerSummary {
  layer: string;
  itemsIncluded: number;
  itemsDropped: number;
  estimatedTokens: number;
}

export interface ContextConflict {
  key: string;
  sources: string[];
  resolution: string;
}

export interface ContextBuildOutput {
  contextHash: string;
  systemPrompt: string;
  messages: ModelMessage[];
  allowedTools: string[];
  activeSkills: string[];
  memoryCount: number;
  knowledgeCount: number;
  estimatedTokens: number;
  tokenBudget: number;
  deduplicatedCount: number;
  conflicts: ContextConflict[];
  layers: ContextLayerSummary[];
  builtAt: string;
}
