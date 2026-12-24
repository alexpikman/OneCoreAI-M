export type ScheduleKind = 'interval' | 'delay' | 'event';
export type ScheduleStatus = 'active' | 'paused' | 'completed' | 'cancelled' | 'error';

export interface ScheduledJobRecord {
  jobId: string;
  name: string;
  description: string;
  kind: ScheduleKind;
  targetType: 'task' | 'orchestrator';
  goal: string;
  agentId?: string;
  projectId?: string;
  intervalMs?: number;
  runAt?: string;
  eventPattern?: string;
  maxRetries: number;
  retryCount: number;
  status: ScheduleStatus;
  runCount: number;
  lastRunAt?: string;
  nextRunAt?: string;
  lastOperationId?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleCreateInput {
  name: string;
  description?: string;
  kind: ScheduleKind;
  targetType?: 'task' | 'orchestrator';
  goal: string;
  agentId?: string;
  projectId?: string;
  intervalMs?: number;
  delayMs?: number;
  eventPattern?: string;
  maxRetries?: number;
}
