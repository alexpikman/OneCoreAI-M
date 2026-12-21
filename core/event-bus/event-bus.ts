import { normalizeContractError } from '../contracts/errors.js';
import { assertEventEnvelope } from '../contracts/validate.js';
import type { EventEnvelope } from '../contracts/types.js';
import type {
  EventBusOptions,
  EventDeliveryError,
  EventHandler,
  EventTransport,
  PublishOptions,
  PublishResult,
  SubscriptionOptions,
  Unsubscribe,
} from './types.js';

interface SubscriptionRecord {
  id: number;
  handler: EventHandler<unknown>;
  once: boolean;
  timeoutMs: number;
}

const DEFAULT_HANDLER_TIMEOUT_MS = 30_000;

export class EventBus {
  private readonly subscriptions = new Map<string, Map<number, SubscriptionRecord>>();
  private readonly observers = new Set<EventHandler<unknown>>();
  private nextSubscriptionId = 1;
  private readonly handlerTimeoutMs: number;
  private transport: EventTransport | undefined;

  constructor(options: EventBusOptions = {}) {
    this.handlerTimeoutMs = options.handlerTimeoutMs ?? DEFAULT_HANDLER_TIMEOUT_MS;
    this.transport = options.transport;
    assertPositiveTimeout(this.handlerTimeoutMs, 'handlerTimeoutMs');
  }

  setTransport(transport: EventTransport | undefined): void {
    this.transport = transport;
  }

  subscribe<TPayload = unknown>(
    eventName: string,
    handler: EventHandler<TPayload>,
    options: SubscriptionOptions = {},
  ): Unsubscribe {
    return this.addSubscription(eventName, handler, false, options);
  }

  on<TPayload = unknown>(
    eventName: string,
    handler: EventHandler<TPayload>,
    options: SubscriptionOptions = {},
  ): Unsubscribe {
    return this.subscribe(eventName, handler, options);
  }

  once<TPayload = unknown>(
    eventName: string,
    handler: EventHandler<TPayload>,
    options: SubscriptionOptions = {},
  ): Unsubscribe {
    return this.addSubscription(eventName, handler, true, options);
  }

  observe<TPayload = unknown>(handler: EventHandler<TPayload>): Unsubscribe {
    if (typeof handler !== 'function') {
      throw new TypeError('Event observer must be a function');
    }
    const wrapped = handler as unknown as EventHandler<unknown>;
    this.observers.add(wrapped);
    return () => {
      this.observers.delete(wrapped);
    };
  }

  async publish(event: EventEnvelope, options: PublishOptions = {}): Promise<PublishResult> {
    assertEventEnvelope(event);

    const eventSubscriptions = this.subscriptions.get(event.eventName);
    const snapshot = eventSubscriptions === undefined
      ? []
      : [...eventSubscriptions.values()];

    // Remove one-shot subscriptions before dispatch to prevent concurrent publishes
    // from invoking the same once-handler more than once.
    for (const subscription of snapshot) {
      if (subscription.once) this.removeSubscription(event.eventName, subscription.id);
    }

    const results = await Promise.all(snapshot.map(async (subscription) => {
      try {
        await this.runWithTimeout(
          Promise.resolve().then(() => subscription.handler(event)),
          subscription.timeoutMs,
        );
        return { subscriptionId: subscription.id, error: undefined };
      } catch (error) {
        const normalized = normalizeContractError(error, {
          target: event.eventName,
          details: {
            eventId: event.eventId,
            subscriptionId: subscription.id,
          },
        });
        return { subscriptionId: subscription.id, error: normalized };
      }
    }));

    const errors: EventDeliveryError[] = [];
    let delivered = 0;
    for (const result of results) {
      if (result.error === undefined) {
        delivered += 1;
      } else {
        errors.push({
          subscriptionId: result.subscriptionId,
          eventName: event.eventName,
          error: result.error,
        });
      }
    }

    if (this.transport !== undefined && options.skipTransport !== true) {
      try {
        await Promise.resolve(this.transport.publish(event));
      } catch (error) {
        errors.push({
          subscriptionId: 0,
          eventName: event.eventName,
          error: normalizeContractError(error, {
            target: 'event-transport',
            details: { eventId: event.eventId },
          }),
        });
      }
    }

    for (const observer of [...this.observers]) {
      try {
        void Promise.resolve(observer(event)).catch(() => undefined);
      } catch {
        // Observers never affect publish delivery counts or errors.
      }
    }

    return {
      eventId: event.eventId,
      delivered,
      failed: errors.length,
      errors,
    };
  }

  private addSubscription<TPayload>(
    eventName: string,
    handler: EventHandler<TPayload>,
    once: boolean,
    options: SubscriptionOptions,
  ): Unsubscribe {
    if (eventName.trim().length === 0) {
      throw new TypeError('Event name must not be blank');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('Event handler must be a function');
    }

    const timeoutMs = options.timeoutMs ?? this.handlerTimeoutMs;
    assertPositiveTimeout(timeoutMs, 'timeoutMs');

    const id = this.nextSubscriptionId;
    this.nextSubscriptionId += 1;
    const record: SubscriptionRecord = {
      id,
      handler: handler as unknown as EventHandler<unknown>,
      once,
      timeoutMs,
    };

    let eventSubscriptions = this.subscriptions.get(eventName);
    if (eventSubscriptions === undefined) {
      eventSubscriptions = new Map<number, SubscriptionRecord>();
      this.subscriptions.set(eventName, eventSubscriptions);
    }
    eventSubscriptions.set(id, record);

    return () => this.removeSubscription(eventName, id);
  }

  private removeSubscription(eventName: string, subscriptionId: number): void {
    const eventSubscriptions = this.subscriptions.get(eventName);
    if (eventSubscriptions === undefined) return;
    eventSubscriptions.delete(subscriptionId);
    if (eventSubscriptions.size === 0) this.subscriptions.delete(eventName);
  }

  private async runWithTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(() => {
            const error = new Error(`Event handler timed out after ${timeoutMs}ms`);
            Object.assign(error, { code: 'TIMEOUT' });
            reject(error);
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

function assertPositiveTimeout(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
}
