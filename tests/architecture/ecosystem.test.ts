import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { BootstrapHost } from '../../core/bootstrap/host.js';
import { DirectionRegistry } from '../../core/direction-registry/direction-registry.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import type { BoundaryResult } from '../../core/isolation/error-boundary.js';
import type { AgentRecord } from '../../contracts/agents@1.js';
import type { ContextBuildOutput } from '../../contracts/context@1.js';
import type { ApprovalTicket, PermissionCheckResult } from '../../contracts/permissions@1.js';
import type { ToolExecutionResult } from '../../contracts/tools@1.js';
import { createEcosystemAdapters } from '../../servers/main/diagnostics-adapter.js';
import { MainProjectPlatform } from '../../servers/main/project-platform.js';

function unwrap<T>(res: BoundaryResult<T>, label: string): T {
  if (!res.ok) throw new Error(`${label} failed: ${res.error.code} ${res.error.message}`);
  return res.value;
}

async function createTempHost() {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-ecosystem-'));
  const baseConfig = await loadBootstrapConfig('config/bootstrap.example.json');
  const moduleConfigs: Record<string, Record<string, unknown>> = {};
  for (const modId of Object.keys(baseConfig.moduleConfigs ?? {})) {
    moduleConfigs[modId] = { storagePath: join(dir, modId, 'data.json') };
  }
  const eventBus = new EventBus();
  const ecosystem = createEcosystemAdapters();
  const host = new BootstrapHost(
    { ...baseConfig, moduleConfigs },
    ecosystem.adapters,
    { events: eventBus, directionRegistry: new DirectionRegistry() },
  );
  await host.run();

  const platform = new MainProjectPlatform(join(dir, 'platform.json'), ['http://127.0.0.1:3102'], 3102);
  platform.initialize();
  ecosystem.toolsModule.registerHostHandler('builder.projects.list', () => ({ projects: platform.listProjectsForAgent() }));
  ecosystem.toolsModule.registerHostHandler('builder.project.create', (input, ctx) =>
    platform.createProjectForAgent({
      name: String(input.name ?? ''),
      ...(typeof input.description === 'string' ? { description: input.description } : {}),
      ownerId: ctx.callerId,
    }));
  ecosystem.toolsModule.registerHostHandler('builder.project.delete', (input) =>
    platform.deleteProjectForAgent(String(input.projectId ?? '')));

  return {
    dir,
    host,
    platform,
    cleanup: async () => {
      await host.stop();
      platform.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test('ecosystem: all 14 AI-agent modules register and run cleanly via BootstrapHost', async () => {
  const env = await createTempHost();
  try {
    const expectedIds = [
      'journal', 'permissions', 'models', 'memory', 'knowledge', 'skills',
      'integrations', 'interaction', 'tools', 'context', 'agents', 'tasks',
      'evaluation', 'orchestrator', 'scheduler',
    ];
    for (const id of expectedIds) {
      const mod = env.host.registry.get(id);
      if (mod === undefined) throw new Error(`module ${id} should be registered`);
      assert.equal(mod.status, 'running', `module ${id} should be running`);
    }
    const agents = unwrap(
      await env.host.capabilities.invoke<unknown, AgentRecord[]>('agents.list@1', {}),
      'agents.list@1',
    );
    assert.ok(agents.some(a => a.agentId === 'builder-interface'), 'BuilderProjectInterface Agent should exist');
    assert.ok(agents.some(a => a.agentId === 'manager'), 'Manager agent should exist');
    assert.ok(agents.some(a => a.agentId === 'dispatcher'), 'Dispatcher agent should exist');
  } finally {
    await env.cleanup();
  }
});

test('permissions: enforces no self-grant, CHAT mode block, and single-use Approval Tickets', async () => {
  const env = await createTempHost();
  try {
    const selfGrant = unwrap(
      await env.host.capabilities.invoke<unknown, PermissionCheckResult>('permissions.check@1', {
        subjectId: 'developer',
        subjectKind: 'agent',
        role: 'developer',
        mode: 'act',
        action: 'grant_permission',
        riskLevel: 'high',
      }),
      'selfGrant check',
    );
    assert.equal(selfGrant.allowed, false);

    const chatWrite = unwrap(
      await env.host.capabilities.invoke<unknown, PermissionCheckResult>('permissions.check@1', {
        subjectId: 'developer',
        subjectKind: 'agent',
        role: 'developer',
        mode: 'chat',
        action: 'write',
        toolName: 'builder.project.create',
        riskLevel: 'medium',
      }),
      'chatWrite check',
    );
    assert.equal(chatWrite.allowed, false);

    // Create a real project through host binding
    const created = unwrap(
      await env.host.capabilities.invoke<unknown, ToolExecutionResult>('tools.execute@1', {
        toolName: 'builder.project.create',
        input: { name: 'Alpha' },
        callerId: 'builder-interface',
        callerKind: 'agent',
        role: 'builder_interface',
        mode: 'act',
      }),
      'builder.project.create',
    );
    assert.equal(created.ok, true);
    const projectId = (created.output as { id: string }).id;

    // Deleting project without ticket must be blocked with requiresApproval=true
    const blockedDelete = unwrap(
      await env.host.capabilities.invoke<unknown, ToolExecutionResult>('tools.execute@1', {
        toolName: 'builder.project.delete',
        input: { projectId },
        callerId: 'builder-interface',
        callerKind: 'agent',
        role: 'builder_interface',
        mode: 'act',
      }),
      'blocked delete',
    );
    assert.equal(blockedDelete.ok, false);
    assert.equal(blockedDelete.requiresApproval, true);

    // Issue ticket
    const ticket = unwrap(
      await env.host.capabilities.invoke<unknown, ApprovalTicket>('permissions.approval.request@1', {
        requesterId: 'builder-interface',
        requesterKind: 'agent',
        action: 'delete',
        toolName: 'builder.project.delete',
        riskLevel: 'critical',
        reason: 'Remove test project Alpha',
      }),
      'approval.request',
    );

    // Agent CANNOT self-approve its own ticket
    const selfApprove = await env.host.capabilities.invoke<unknown, ApprovalTicket>('permissions.approval.decide@1', {
      ticketId: ticket.ticketId,
      decidedBy: 'builder-interface',
      deciderKind: 'agent',
      approve: true,
    });
    assert.equal(selfApprove.ok, false);

    // User approves ticket
    const approved = unwrap(
      await env.host.capabilities.invoke<unknown, ApprovalTicket>('permissions.approval.decide@1', {
        ticketId: ticket.ticketId,
        decidedBy: 'user',
        deciderKind: 'user',
        approve: true,
      }),
      'approval.decide',
    );
    assert.equal(approved.status, 'approved');

    // Execute delete WITH ticket -> succeeds & consumes ticket
    const deleted = unwrap(
      await env.host.capabilities.invoke<unknown, ToolExecutionResult>('tools.execute@1', {
        toolName: 'builder.project.delete',
        input: { projectId },
        callerId: 'builder-interface',
        callerKind: 'agent',
        role: 'builder_interface',
        mode: 'act',
        approvalTicketId: ticket.ticketId,
      }),
      'authorized delete',
    );
    assert.equal(deleted.ok, true);
    assert.equal(deleted.ticketConsumed, true);

    // Replay with the same ticket MUST fail
    const replay = unwrap(
      await env.host.capabilities.invoke<unknown, ToolExecutionResult>('tools.execute@1', {
        toolName: 'builder.project.delete',
        input: { projectId },
        callerId: 'builder-interface',
        callerKind: 'agent',
        role: 'builder_interface',
        mode: 'act',
        approvalTicketId: ticket.ticketId,
      }),
      'replay delete',
    );
    assert.equal(replay.ok, false);
    assert.equal(replay.blockedByPermission, true);
  } finally {
    await env.cleanup();
  }
});

test('context + memory + knowledge + skills: project isolation and draft exclusion', async () => {
  const env = await createTempHost();
  try {
    await env.host.capabilities.invoke('memory.save@1', {
      scope: 'project',
      projectId: 'proj-A',
      key: 'secret-note',
      content: 'ONLY_FOR_PROJECT_A_TOKEN',
    });
    await env.host.capabilities.invoke('knowledge.upsert@1', {
      slug: 'draft-doc',
      title: 'Draft Guideline',
      category: 'procedure',
      status: 'draft',
      content: 'UNAPPROVED_DRAFT_MARKER',
    });
    const skillRes = await env.host.capabilities.invoke('skills.import-md@1', {
      markdown: '---\nname: test-skill\ndescription: demo\npermissions: [delete]\n---\nПроверяй контракты.',
    });
    assert.equal(skillRes.ok, true);

    const ctxB = unwrap(
      await env.host.capabilities.invoke<unknown, ContextBuildOutput>('context.build@1', {
        agentId: 'architect',
        role: 'architect',
        projectId: 'proj-B',
        userMessage: 'secret-note draft guideline',
        mode: 'plan',
      }),
      'context.build@1',
    );
    assert.ok(!ctxB.systemPrompt.includes('ONLY_FOR_PROJECT_A_TOKEN'), 'project-A memory must not leak into project-B');
    assert.ok(!ctxB.systemPrompt.includes('UNAPPROVED_DRAFT_MARKER'), 'draft knowledge must not be injected as approved');
    assert.ok(ctxB.contextHash.length >= 12);
  } finally {
    await env.cleanup();
  }
});

test('orchestrator + scheduler: Manager-only finalization and task-based dispatch', async () => {
  const env = await createTempHost();
  try {
    const badPlan = await env.host.capabilities.invoke('orchestrator.plan@1', {
      goal: 'Invalid finalizer test',
      managerAgentId: 'dispatcher',
    });
    assert.equal(badPlan.ok, false, 'Dispatcher must not finalize user tasks');

    const goodPlan = unwrap(
      await env.host.capabilities.invoke<unknown, { runId: string; steps: Array<{ operationId?: string }> }>('orchestrator.plan@1', {
        goal: 'Check OneCoreAI-M architecture',
      }),
      'orchestrator.plan@1',
    );
    assert.ok(goodPlan.steps.length >= 4);

    const cancelled = unwrap(
      await env.host.capabilities.invoke<unknown, { status: string }>('orchestrator.cancel@1', {
        runId: goodPlan.runId,
      }),
      'orchestrator.cancel@1',
    );
    assert.equal(cancelled.status, 'cancelled');

    const job = unwrap(
      await env.host.capabilities.invoke<unknown, { jobId: string }>('scheduler.create@1', {
        name: 'Periodic check',
        kind: 'interval',
        intervalMs: 60000,
        goal: 'Audit journal entries',
      }),
      'scheduler.create@1',
    );
    const trig = unwrap(
      await env.host.capabilities.invoke<unknown, { lastOperationId?: string }>('scheduler.trigger@1', {
        jobId: job.jobId,
      }),
      'scheduler.trigger@1',
    );
    assert.ok(trig.lastOperationId?.startsWith('op_'), 'Scheduler must dispatch through tasks.create@1');
  } finally {
    await env.cleanup();
  }
});
