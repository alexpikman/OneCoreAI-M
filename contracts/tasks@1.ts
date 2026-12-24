export type TaskStatus = 'queued' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface TaskCheckpoint {
  checkpointId: string;
  timestamp: string;
  progress: number;
  note: string;
  snapshot?: Record<string, unknown>;
}

export interface TaskOperationRecord {
  operationId: string;
  parentOperationId?: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeAgentId?: string;
  projectId?: string;
  sessionId?: string;
  dependencies: string[];
  progress: number;
  attempts: number;
  maxAttempts: number;
  acceptanceCriteria: string[];
  result?: unknown;
  error?: string;
  checkpoints: TaskCheckpoint[];
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface TaskCreateInput {
  title: string;
  description?: string;
  parentOperationId?: string;
  priority?: TaskPriority;
  assigneeAgentId?: string;
  projectId?: string;
  sessionId?: string;
  dependencies?: string[];
  acceptanceCriteria?: string[];
  maxAttempts?: number;
  metadata?: Record<string, unknown>;
}
