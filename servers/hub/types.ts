export type HubMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface HubMessage {
  readonly id: string;
  readonly role: HubMessageRole;
  readonly content: string;
  readonly timestamp: string;
  readonly metadata?: Record<string, unknown>;
}

export type HubTaskStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed';

export interface HubTaskState {
  readonly goal: string;
  readonly status: HubTaskStatus;
  readonly step?: string;
  readonly intermediateResults: readonly unknown[];
  readonly updatedAt: string;
  readonly metadata?: Record<string, unknown>;
}

export type HubRequestStatus = 'pending' | 'completed' | 'failed' | 'interrupted';

export interface HubRequestRecord {
  readonly requestId: string;
  readonly modelId: string;
  readonly status: HubRequestStatus;
  readonly input: unknown;
  readonly partialOutput?: string;
  readonly result?: unknown;
  readonly error?: string;
  readonly idempotencyKey?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface HubCheckpoint {
  readonly checkpointId: string;
  readonly sequence: number;
  readonly createdAt: string;
  readonly summary?: string;
  readonly conversationLength: number;
  readonly taskState: HubTaskState;
  readonly lastRequestId?: string;
}

export type HubRecoveryStatus = 'active' | 'recoverable' | 'recovering' | 'recovered' | 'failed';

export interface HubRecoveryState {
  readonly status: HubRecoveryStatus;
  readonly lastHeartbeatAt: string;
  readonly interruptedRequestIds: readonly string[];
  readonly lastError?: string;
  readonly recoveredAt?: string;
  readonly resumeCursor: number;
}

export interface HubSession {
  readonly sessionId: string;
  readonly agentId: string;
  readonly modelId: string;
  readonly conversationContext: readonly HubMessage[];
  readonly taskState: HubTaskState;
  readonly requestState: readonly HubRequestRecord[];
  readonly checkpoint?: HubCheckpoint;
  readonly recoveryState: HubRecoveryState;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface HubRecoverySnapshot {
  readonly session: HubSession;
  readonly resumeFromCheckpoint: HubCheckpoint | null;
  readonly interruptedRequests: readonly HubRequestRecord[];
  readonly conversationContext: readonly HubMessage[];
  readonly taskState: HubTaskState;
}

export interface HubStoreFile {
  readonly version: 1;
  readonly savedAt: string;
  readonly sessions: readonly HubSession[];
}
