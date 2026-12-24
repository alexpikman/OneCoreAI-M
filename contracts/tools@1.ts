import type { ExecutionMode, RiskLevel } from './permissions@1.js';

export type ToolCategory = 'builder' | 'hub' | 'journal' | 'knowledge' | 'memory' | 'system' | 'mcp' | 'custom';

export interface ToolParameterSpec {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  required?: boolean;
  description: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  category: ToolCategory;
  riskLevel: RiskLevel;
  requiredMode: ExecutionMode;
  parameters: ToolParameterSpec[];
  source: 'builtin' | 'host' | 'mcp' | 'dynamic';
  enabled: boolean;
  requiresApproval?: boolean;
  tags?: string[];
}

export interface ToolExecutionRequest {
  toolName: string;
  input: Record<string, unknown>;
  callerId: string;
  callerKind?: 'user' | 'agent' | 'role' | 'system';
  role?: string;
  projectId?: string;
  sessionId?: string;
  mode?: ExecutionMode;
  approvalTicketId?: string;
  correlationId?: string;
}

export interface ToolExecutionResult {
  ok: boolean;
  toolName: string;
  executionId: string;
  latencyMs: number;
  output?: unknown;
  error?: string;
  blockedByPermission?: boolean;
  requiresApproval?: boolean;
  ticketConsumed?: boolean;
  timestamp: string;
}
