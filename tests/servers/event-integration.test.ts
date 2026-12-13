import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';

test('POST /api/events validates envelopes, delivers subscribers and isolates handler failures', async () => {
  const events = new EventBus({ handlerTimeoutMs: 100 });
  let successfulDelivery = false;
  events.subscribe('integration.event', async () => { successfulDelivery = true; });
  events.subscribe('integration.event', async () => { throw new Error('subscriber failure'); });
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1, registry: new ModuleRegistry(),
    syncApi: new SyncApi(), eventBus: events,
  });
  try {
    const valid = await fetch(`http://127.0.0.1:${main.port}/api/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventId: 'event-valid', eventName: 'integration.event', contractVersion: '1.0.0',
        timestamp: new Date().toISOString(), sourceModuleId: 'integration-test', payload: { value: 5 },
      }),
    });
    const result = await valid.json() as { eventId: string; delivered: number; failed: number; errors: Array<{ error: { code: string } }> };
    assert.equal(valid.status, 200);
    assert.equal(result.eventId, 'event-valid');
    assert.equal(result.delivered, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.errors[0]?.error.code, 'INTERNAL_ERROR');
    assert.equal(successfulDelivery, true);

    const invalid = await fetch(`http://127.0.0.1:${main.port}/api/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: 'bad-event', eventName: '', contractVersion: 'not-semver', timestamp: 'yesterday', sourceModuleId: '', payload: null }),
    });
    const failure = await invalid.json() as { requestId: string; ok: boolean; error: { code: string } };
    assert.equal(invalid.status, 400);
    assert.equal(failure.requestId, 'unknown');
    assert.equal(failure.ok, false);
    assert.equal(failure.error.code, 'VALIDATION_ERROR');
  } finally { await main.close(); }
});
