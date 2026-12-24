import type { ExecutionMode } from './permissions@1.js';

export type OrchestrationStepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped';

export interface OrchestrationStep {
  stepId: string;
  title: string;
  instruction: string;
  agentId: string;
  role: string;
  dependsOn: string[];
  acceptanceCriteria: string[];
  status: OrchestrationStepStatus;
  operationId?: string;
  attempts: number;
  maxAttempts: number;
  output?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface OrchestrationRun {
  runId: string;
  goal: string;
  managerAgentId: string;
  dispatcherAgentId: string;
  finalizedByAgentId?: string;
  projectId?: string;
  sessionId?: string;
  mode: ExecutionMode;
  maxConcurrency: number;
  status: 'planned' | 'running' | 'completed' | 'failed' | 'cancelled';
  steps: OrchestrationStep[];
  finalDecision?: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  error?: string;
}

export interface OrchestrationPlanInput {
  goal: string;
  projectId?: string;
  sessionId?: string;
  mode?: ExecutionMode;
  maxConcurrency?: number;
  managerAgentId?: string;
  dispatcherAgentId?: string;
  customSteps?: Array<{
    stepId?: string;
    title: string;
    instruction: string;
    agentId: string;
    dependsOn?: string[];
    acceptanceCriteria?: string[];
  }>;
}
