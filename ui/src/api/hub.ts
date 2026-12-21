import { apiRequest } from './client';

export type HubMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface HubMessage {
  id: string;
  role: HubMessageRole;
  content: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export type HubTaskStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed';

export interface HubTaskState {
  goal: string;
  status: HubTaskStatus;
  step?: string;
  intermediateResults: unknown[];
  updatedAt: string;
  metadata?: Record<string, unknown>;
}

export type HubRequestStatus = 'pending' | 'completed' | 'failed' | 'interrupted';

export interface HubRequestRecord {
  requestId: string;
  modelId: string;
  status: HubRequestStatus;
  input: unknown;
  partialOutput?: string;
  result?: unknown;
  error?: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HubCheckpoint {
  checkpointId: string;
  sequence: number;
  createdAt: string;
  summary?: string;
  conversationLength: number;
  taskState: HubTaskState;
  lastRequestId?: string;
}

export type HubRecoveryStatus = 'active' | 'recoverable' | 'recovering' | 'recovered' | 'failed';

export interface HubRecoveryState {
  status: HubRecoveryStatus;
  lastHeartbeatAt: string;
  interruptedRequestIds: string[];
  lastError?: string;
  recoveredAt?: string;
  resumeCursor: number;
}

export interface HubSession {
  sessionId: string;
  agentId: string;
  modelId: string;
  conversationContext: HubMessage[];
  taskState: HubTaskState;
  requestState: HubRequestRecord[];
  checkpoint?: HubCheckpoint;
  recoveryState: HubRecoveryState;
  createdAt: string;
  updatedAt: string;
}

export interface HubSessionsResponse {
  sessions: HubSession[];
  count: number;
  recoverableCount: number;
}

export interface HubRecoverySnapshot {
  session: HubSession;
  resumeFromCheckpoint: HubCheckpoint | null;
  interruptedRequests: HubRequestRecord[];
  conversationContext: HubMessage[];
  taskState: HubTaskState;
}

export function fetchHubSessions(filters?: {
  agentId?: string;
  status?: string;
}): Promise<HubSessionsResponse> {
  const params = new URLSearchParams();
  if (filters?.agentId) params.set('agentId', filters.agentId);
  if (filters?.status) params.set('status', filters.status);
  const qs = params.toString();
  return apiRequest<HubSessionsResponse>(`/api/hub/sessions${qs ? `?${qs}` : ''}`);
}

export function fetchHubSession(sessionId: string): Promise<{ session: HubSession }> {
  return apiRequest<{ session: HubSession }>(`/api/hub/sessions/${encodeURIComponent(sessionId)}`);
}

export function createHubCheckpoint(
  sessionId: string,
  summary?: string,
): Promise<{ session: HubSession; checkpoint: HubCheckpoint }> {
  return apiRequest<{ session: HubSession; checkpoint: HubCheckpoint }>(
    `/api/hub/sessions/${encodeURIComponent(sessionId)}/checkpoint`,
    {
      method: 'POST',
      body: summary ? { summary } : {},
    },
  );
}

export function recoverHubSession(sessionId: string): Promise<HubRecoverySnapshot> {
  return apiRequest<HubRecoverySnapshot>(
    `/api/hub/sessions/${encodeURIComponent(sessionId)}/recover`,
    {
      method: 'POST',
      body: {},
    },
  );
}
