import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CapabilityRegistry } from '../../../core/capabilities/capability-registry.js';
import { EventBus } from '../../../core/event-bus/event-bus.js';
import { PolicyGate } from '../../../core/policy/contract.js';
import { StateStore } from '../../../core/storage/isolated-stores.js';
import { JournalModule } from '../index.js';

test('JournalModule lifecycle, record/query filtering, event emission, and persistence across restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-journal-'));
  const filePath = join(dir, 'journal.json');
  try {
    const events = new EventBus();
    const published: string[] = [];
    events.subscribe('journal.entry.recorded', (event) => {
      published.push(event.correlationId ?? 'none');
    });

    const caps = new CapabilityRegistry();
    caps.register({ address: 'journal.record@1', contract: 'contracts/journal.record@1.0.0', providerModule: 'journal', status: 'unavailable' });
    caps.register({ address: 'journal.query@1', contract: 'contracts/journal.query@1.0.0', providerModule: 'journal', status: 'unavailable' });

    const mod1 = new JournalModule({ storagePath: filePath, maxEntries: 10, rotateKeepEntries: 5 });
    const ctx = {
      moduleId: 'journal',
      state: new StateStore().forModule('journal'),
      capabilities: caps,
      events,
      policy: new PolicyGate(),
    };
    assert.equal(mod1.init(ctx).ok, true);
    assert.equal(mod1.start().ok, true);
    assert.equal(mod1.health().state, 'healthy');

    const r1 = await mod1.record({
      timestamp: '2026-12-20T10:00:00.000Z',
      moduleId: 'mod.a',
      action: 'create',
      correlationId: 'corr-1',
      severity: 'info',
      payload: { id: 1 },
    });
    assert.equal(r1.stored, true);

    await mod1.record({
      timestamp: '2026-12-20T11:00:00.000Z',
      moduleId: 'mod.b',
      action: 'delete',
      correlationId: 'corr-2',
      severity: 'warning',
      payload: { id: 2 },
    });

    await mod1.record({
      timestamp: '2026-12-20T12:00:00.000Z',
      moduleId: 'mod.a',
      action: 'fail',
      correlationId: 'corr-1',
      severity: 'error',
      payload: { reason: 'boom' },
    });

    assert.deepEqual(published, ['corr-1', 'corr-2', 'corr-1']);

    const byModule = await mod1.query({ moduleId: 'mod.a' });
    assert.equal(byModule.total, 2);
    assert.equal(byModule.entries[0]?.action, 'fail');

    const byAction = await mod1.query({ action: 'delete' });
    assert.equal(byAction.total, 1);

    const byCorr = await mod1.query({ correlationId: 'corr-1' });
    assert.equal(byCorr.total, 2);

    const bySeverity = await mod1.query({ severity: 'error' });
    assert.equal(bySeverity.total, 1);

    assert.equal(mod1.stop().ok, true);
    assert.equal(mod1.health().state, 'unavailable');
    assert.equal(caps.get('journal.record@1')?.status, 'unavailable');
    assert.equal(caps.get('journal.query@1')?.status, 'unavailable');

    // Restart with a fresh JournalModule instance reading from the same file.
    const mod2 = new JournalModule({ storagePath: filePath, maxEntries: 10, rotateKeepEntries: 5 });
    assert.equal(mod2.init(ctx).ok, true);
    assert.equal(mod2.start().ok, true);
    const restored = await mod2.query({ limit: 10 });
    assert.equal(restored.total, 3);
    assert.equal(mod2.stop().ok, true);

    const files = await readdir(dir);
    assert.ok(!files.some(name => name.endsWith('.tmp')), `stray temp files found: ${files.join(', ')}`);
    assert.ok(!files.some(name => name.endsWith('.lock')), `stray lockfile found: ${files.join(', ')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
