export interface ExecutionTraceRecord {
  traceId: string;
  timestamp: string;
  agentId: string;
  role: string;
  provider?: string;
  model?: string;
  operationId?: string;
  runId?: string;
  parentTraceId?: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  toolCallsCount: number;
  blockedCallsCount: number;
  ok: boolean;
  error?: string;
  contextHash?: string;
}

export interface EvaluationRubricScore {
  completeness: number;
  policyCompliance: number;
  reliability: number;
  efficiency: number;
  overall: number;
}

export interface EvaluationReport {
  reportId: string;
  createdAt: string;
  subject: string;
  traceIds: string[];
  scores: EvaluationRubricScore;
  passed: boolean;
  findings: string[];
  recommendations: string[];
}

export interface EvaluationSummary {
  totalTraces: number;
  successRate: number;
  avgLatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  blockedCalls: number;
  recurringErrors: Array<{ error: string; count: number }>;
  activeAgents: Array<{ agentId: string; runs: number; errors: number; avgLatencyMs: number }>;
  recommendations: string[];
  recentReports: EvaluationReport[];
}
