import { apiRequest, makeRequestId } from './client';

export type CapabilityStatus = 'active' | 'degraded' | 'unavailable';

export interface CapabilityEntry {
  address: string;
  contract: string;
  providerModule: string;
  status: CapabilityStatus;
  reason?: string;
  version?: string;
}

export interface CapabilitiesListResponse {
  capabilities: CapabilityEntry[];
  count: number;
  policyEnforced?: boolean;
  policyConfigured?: boolean;
}

export interface InvokeCapabilityResponse<T = unknown> {
  requestId: string;
  ok: boolean;
  data?: T;
  latencyMs?: number;
  error?: {
    code: string;
    message: string;
    retryable?: boolean;
    target?: string;
    details?: unknown;
  };
}

export type JournalSeverity = 'info' | 'warning' | 'error';

export interface JournalEntryRecord {
  recordId: string;
  timestamp: string;
  moduleId: string;
  action: string;
  severity: JournalSeverity;
  correlationId?: string;
  causationId?: string;
  payload: unknown;
}

export interface JournalFilterParams {
  moduleId?: string;
  action?: string;
  severity?: JournalSeverity;
  correlationId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface JournalQueryResponse {
  entries: JournalEntryRecord[];
  total: number;
}

export interface JournalRecordInput {
  timestamp?: string;
  moduleId: string;
  action: string;
  severity: JournalSeverity;
  correlationId?: string;
  causationId?: string;
  payload: unknown;
}

export interface JournalRecordResult {
  recordId: string;
  stored: boolean;
}

export function fetchCapabilities(filters?: {
  status?: CapabilityStatus;
  provider?: string;
  prefix?: string;
}): Promise<CapabilitiesListResponse> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.provider) params.set('provider', filters.provider);
  if (filters?.prefix) params.set('prefix', filters.prefix);
  const query = params.toString();
  return apiRequest<CapabilitiesListResponse>(`/api/capabilities${query ? `?${query}` : ''}`);
}

export function invokeCapability<T = unknown>(
  address: string,
  payload: unknown,
  options?: { correlationId?: string; timeoutMs?: number },
): Promise<InvokeCapabilityResponse<T>> {
  return apiRequest<InvokeCapabilityResponse<T>>('/api/capabilities/invoke', {
    method: 'POST',
    body: {
      requestId: makeRequestId('cap'),
      address,
      payload,
      ...(options?.correlationId ? { correlationId: options.correlationId } : {}),
      ...(options?.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    },
  });
}

export async function queryJournal(filter: JournalFilterParams): Promise<JournalQueryResponse> {
  const cleanFilter: Record<string, unknown> = {};
  if (filter.moduleId?.trim()) cleanFilter.moduleId = filter.moduleId.trim();
  if (filter.action?.trim()) cleanFilter.action = filter.action.trim();
  if (filter.severity) cleanFilter.severity = filter.severity;
  if (filter.correlationId?.trim()) cleanFilter.correlationId = filter.correlationId.trim();
  if (filter.from?.trim()) cleanFilter.from = filter.from.trim();
  if (filter.to?.trim()) cleanFilter.to = filter.to.trim();
  if (filter.limit !== undefined) cleanFilter.limit = filter.limit;
  if (filter.offset !== undefined) cleanFilter.offset = filter.offset;

  const response = await invokeCapability<JournalQueryResponse>('journal.query@1', cleanFilter);
  if (!response.ok || !response.data) {
    throw new Error(response.error?.message ?? 'Не удалось выполнить journal.query@1');
  }
  return response.data;
}

export async function recordJournalEntry(input: JournalRecordInput): Promise<JournalRecordResult> {
  const response = await invokeCapability<JournalRecordResult>('journal.record@1', {
    ...input,
    timestamp: input.timestamp ?? new Date().toISOString(),
  });
  if (!response.ok || !response.data) {
    throw new Error(response.error?.message ?? 'Не удалось выполнить journal.record@1');
  }
  return response.data;
}
