import type { JsonObject, SyncApiRequest } from '../contracts/types.js';

export interface SyncApiContext {
  requestId: string;
  contractName: string;
  action: string;
  apiVersion: string;
  callerId?: string;
  meta?: JsonObject;
  trace?: JsonObject;
}

export interface SyncApiHandler<TPayload = unknown, TResult = unknown> {
  contractName: string;
  action: string;
  apiVersion: string;
  handle(
    payload: TPayload,
    context: SyncApiContext,
  ): TResult | Promise<TResult>;
}

export type RegisteredSyncApiHandler = (
  payload: unknown,
  context: SyncApiContext,
) => unknown | Promise<unknown>;

export interface SyncApiRegistration {
  contractName: string;
  action: string;
  apiVersion: string;
  handle: RegisteredSyncApiHandler;
}

export type SyncApiRequestContext = SyncApiRequest<unknown>;
