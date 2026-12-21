import type { ContractError, EventEnvelope } from '../contracts/types.js';

export type EventHandler<TPayload = unknown> = (
  event: EventEnvelope<TPayload>,
) => void | Promise<void>;

export interface EventTransport {
  publish(event: EventEnvelope): Promise<void> | void;
}

export interface EventBusOptions {
  handlerTimeoutMs?: number;
  transport?: EventTransport;
}

export interface PublishOptions {
  skipTransport?: boolean;
}

export interface SubscriptionOptions {
  timeoutMs?: number;
}

export type Unsubscribe = () => void;

export interface EventDeliveryError {
  subscriptionId: number;
  eventName: string;
  error: ContractError;
}

export interface PublishResult {
  eventId: string;
  delivered: number;
  failed: number;
  errors: EventDeliveryError[];
}
