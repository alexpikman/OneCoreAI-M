import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/index.js';
import { ContractValidationError } from '../../core/contracts/errors.js';
import type { EventEnvelope } from '../../core/contracts/types.js';

function createEvent(eventName = 'storage.file.created'): EventEnvelope<{ fileId: string }> {
  return {
    eventId: 'event-1',
    eventName,
    contractVersion: '1.0.0',
    timestamp: '2026-12-13T14:30:00.000Z',
    sourceModuleId: 'storage',
    payload: { fileId: 'file-1' },
  };
}

test('delivers an event to all matching subscribers', async () => {
  const bus = new EventBus();
  const received: string[] = [];
  bus.subscribe<{ fileId: string }>('storage.file.created', (event) => {
    received.push(`first:${event.payload.fileId}`);
  });
  bus.on<{ fileId: string }>('storage.file.created', async (event) => {
    await Promise.resolve();
    received.push(`second:${event.payload.fileId}`);
  });

  const result = await bus.publish(createEvent());

  assert.equal(result.delivered, 2);
  assert.equal(result.failed, 0);
  assert.deepEqual(received.sort(), ['first:file-1', 'second:file-1']);
});

test('unsubscribe prevents subsequent delivery', async () => {
  const bus = new EventBus();
  let calls = 0;
  const unsubscribe = bus.subscribe('storage.file.created', () => {
    calls += 1;
  });

  unsubscribe();
  const result = await bus.publish(createEvent());

  assert.equal(calls, 0);
  assert.equal(result.delivered, 0);
});

test('once subscription is invoked only once', async () => {
  const bus = new EventBus();
  let calls = 0;
  bus.once('storage.file.created', () => {
    calls += 1;
  });

  await bus.publish(createEvent());
  await bus.publish(createEvent());

  assert.equal(calls, 1);
});

test('isolates subscriber failures and preserves event context', async () => {
  const bus = new EventBus();
  bus.subscribe('storage.file.created', () => {
    throw new Error('subscriber crashed');
  });
  bus.subscribe('storage.file.created', () => undefined);

  const result = await bus.publish(createEvent());

  assert.equal(result.delivered, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.errors[0]?.error.message, 'subscriber crashed');
  assert.equal(result.errors[0]?.error.target, 'storage.file.created');
  assert.deepEqual(result.errors[0]?.error.details, {
    eventId: 'event-1',
    subscriptionId: 1,
    sourceErrorName: 'Error',
  });
});

test('isolates rejected subscriber promises', async () => {
  const bus = new EventBus();
  bus.subscribe('storage.file.created', async () => {
    await Promise.resolve();
    throw new Error('async subscriber rejected');
  });
  bus.subscribe('storage.file.created', () => undefined);

  const result = await bus.publish(createEvent());

  assert.equal(result.delivered, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.errors[0]?.error.message, 'async subscriber rejected');
  assert.equal(result.errors[0]?.error.details !== undefined, true);
});

test('times out a subscriber without blocking other subscribers', async () => {
  const bus = new EventBus({ handlerTimeoutMs: 15 });
  bus.subscribe('storage.file.created', () => new Promise<void>(() => undefined));
  let delivered = false;
  bus.subscribe('storage.file.created', () => {
    delivered = true;
  });

  const result = await bus.publish(createEvent());

  assert.equal(delivered, true);
  assert.equal(result.delivered, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.errors[0]?.error.code, 'TIMEOUT');
});

test('rejects invalid EventEnvelope values before dispatch', async () => {
  const bus = new EventBus();
  await assert.rejects(
    bus.publish({ ...createEvent(), eventName: ' ' }),
    ContractValidationError,
  );
});

test('rejects invalid timeout configuration', () => {
  assert.throws(() => new EventBus({ handlerTimeoutMs: 0 }), TypeError);
  const bus = new EventBus();
  assert.throws(
    () => bus.subscribe('event.name', () => undefined, { timeoutMs: -1 }),
    TypeError,
  );
});
