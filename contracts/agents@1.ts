import type { ExecutionMode } from './permissions@1.js';
import type { ModelCapabilityProfile, ModelMessage, ModelProviderId, ModelTaskKind } from './models@1.js';

export type AgentRole =
  | 'manager'
  | 'dispatcher'
  | 'researcher'
  | 'analyst'
  | 'architect'
  | 'developer'
  | 'reviewer'
  | 'qa'
  | 'builder_interface'
  | 'custom';

export type AgentLifecycleState = 'idle' | 'active' | 'busy' | 'paused' | 'stopped' | 'error';

export interface AgentCapabilitiesConfig {
  allowedTools: string[];
  allowedSkills: string[];
  allowedTaskKinds: ModelTaskKind[];
  canCreateSubAgents: boolean;
  canFinalizeUserTask: boolean;
  maxConcurrency: number;
}

export interface AgentRecord {
  agentId: string;
  name: string;
  role: AgentRole;
  description: string;
  systemPrompt: string;
  preferredProvider?: ModelProviderId;
  preferredModel?: string;
  profile: ModelCapabilityProfile;
  mode: ExecutionMode;
  temperature: number;
  maxTokens: number;
  state: AgentLifecycleState;
  capabilities: AgentCapabilitiesConfig;
  assignedProjects: string[];
  assignedTasks: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastActiveAt?: string;
  runCount: number;
  errorCount: number;
}

export interface AgentExecuteRequest {
  agentId: string;
  message: string;
  sessionId?: string;
  projectId?: string;
  taskId?: string;
  mode?: ExecutionMode;
  history?: ModelMessage[];
  previousResults?: Array<{ label: string; content: string }>;
  toolCalls?: Array<{ toolName: string; input: Record<string, unknown>; approvalTicketId?: string }>;
  correlationId?: string;
  callerId?: string;
}

export interface AgentExecuteResult {
  ok: boolean;
  agentId: string;
  role: AgentRole;
  reply: string;
  provider: ModelProviderId;
  model: string;
  configured: boolean;
  contextHash: string;
  estimatedTokens: number;
  latencyMs: number;
  toolResults: Array<{ toolName: string; ok: boolean; blockedByPermission?: boolean; requiresApproval?: boolean; error?: string; output?: unknown }>;
  error?: string;
  traceId: string;
}
