export type JsonPrimitive = string | number | boolean | null;

export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export type ContractErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNSUPPORTED_VERSION'
  | 'TIMEOUT'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INTERNAL_ERROR'
  | (string & {});

export interface ContractError {
  code: ContractErrorCode;
  message: string;
  retryable: boolean;
  details?: JsonValue;
  causeCode?: string;
  target?: string;
}

export interface SyncApiRequest<TPayload = unknown> {
  requestId: string;
  contractName: string;
  apiVersion: string;
  action: string;
  payload: TPayload;
  timeoutMs?: number;
  callerId?: string;
  meta?: JsonObject;
  trace?: JsonObject;
}

export interface SyncApiSuccess<TData = unknown> {
  requestId: string;
  ok: true;
  data: TData;
  meta?: JsonObject;
}

export interface SyncApiFailure {
  requestId: string;
  ok: false;
  error: ContractError;
}

export type SyncApiResponse<TData = unknown> =
  | SyncApiSuccess<TData>
  | SyncApiFailure;

export interface EventEnvelope<TPayload = unknown> {
  eventId: string;
  eventName: string;
  contractVersion: string;
  timestamp: string;
  sourceModuleId: string;
  payload: TPayload;
  correlationId?: string;
  causationId?: string;
}
