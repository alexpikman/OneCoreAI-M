import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import { invalidRequestError, readJsonBody, sendFailure, sendJson } from '../shared/http-server.js';
import type { MainProjectPlatform } from './project-platform.js';

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function readBodyObject(request: IncomingMessage): Promise<Record<string, unknown>> {
  const parsed = await readJsonBody(request);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError('Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

export async function handleEcosystemRoute(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  capabilities: CapabilityRegistry,
  projectPlatform: MainProjectPlatform,
): Promise<boolean> {
  if (!path.startsWith('/api/ecosystem/')) return false;
  const method = request.method ?? 'GET';

  const invoke = async <T = unknown>(address: string, payload: unknown = {}, timeoutMs = 45000): Promise<T> => {
    const res = await capabilities.invoke<unknown, T>(address, payload, { timeoutMs });
    if (!res.ok) throw new Error(`${res.error.code}: ${res.error.message}`);
    return res.value;
  };

  const requireTrusted = async (): Promise<boolean> => {
    if (!projectPlatform.isTrustedBrowserRequest(request)) {
      await readJsonBody(request).catch(() => undefined);
      sendJson(response, 403, { error: 'Origin check failed' });
      return false;
    }
    return true;
  };

  try {
    if (method === 'GET' && path === '/api/ecosystem/overview') {
      const safe = async <T>(address: string, payload: unknown = {}, fallback: T): Promise<T> => {
        try { return await invoke<T>(address, payload, 4000); } catch { return fallback; }
      };
      const [
        agents,
        modelsInfo,
        tools,
        tickets,
        policy,
        audit,
        memory,
        knowledge,
        skills,
        tasks,
        runs,
        integrations,
        scheduler,
        evaluation,
        notifications,
        voice,
        prompts,
      ] = await Promise.all([
        safe('agents.list@1', {}, []),
        safe('models.providers.list@1', {}, { providers: [], config: null }),
        safe('tools.list@1', {}, []),
        safe('permissions.approval.list@1', {}, []),
        safe('permissions.policy.get@1', {}, null),
        safe('permissions.audit@1', { limit: 60 }, []),
        safe('memory.list@1', {}, []),
        safe('knowledge.list@1', {}, []),
        safe('skills.list@1', {}, []),
        safe('tasks.list@1', {}, []),
        safe('orchestrator.runs@1', {}, []),
        safe('integrations.list@1', {}, []),
        safe('scheduler.list@1', {}, []),
        safe('evaluation.summary@1', {}, null),
        safe('interaction.notifications@1', {}, []),
        safe('interaction.voice.get@1', {}, null),
        safe('interaction.prompts@1', {}, []),
      ]);
      sendJson(response, 200, {
        generatedAt: new Date().toISOString(),
        agents,
        models: modelsInfo,
        tools,
        permissions: { policy, tickets, audit },
        memory,
        knowledge,
        skills,
        tasks,
        orchestrator: { runs },
        integrations,
        scheduler,
        evaluation,
        interaction: { notifications, voice, prompts },
      });
      return true;
    }

    if (method === 'POST' && path === '/api/ecosystem/agents/create') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { agent: await invoke('agents.create@1', { ...body, creatorKind: 'user', createdBy: 'user' }) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/agents/lifecycle') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { agent: await invoke('agents.lifecycle@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/agents/execute') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { result: await invoke('agents.execute@1', { ...body, callerId: 'user' }, 60000) });
      return true;
    }
    if (method === 'GET' && path === '/api/ecosystem/models/registry') {
      sendJson(response, 200, await invoke('models.registry.list@1', {}));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/provider/upsert') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('models.provider.upsert@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/provider/delete') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('models.provider.delete@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/model/upsert') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('models.model.upsert@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/model/delete') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('models.model.delete@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/model/toggle') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('models.model.toggle@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/test') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('models.test@1', body, 15000));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/models/route') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { decision: await invoke('models.route@1', body) });
      return true;
    }
    if (method === 'GET' && path === '/api/ecosystem/runtime/status') {
      sendJson(response, 200, await invoke('local-runtime.status@1', {}, 15000));
      return true;
    }
    if (method === 'GET' && path === '/api/ecosystem/runtime/hardware') {
      sendJson(response, 200, { hardware: await invoke('local-runtime.hardware@1', {}, 10000) });
      return true;
    }
    if (method === 'GET' && path === '/api/ecosystem/runtime/folders') {
      sendJson(response, 200, await invoke('local-runtime.folders.list@1', {}));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/folders') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('local-runtime.folders.set@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/scan') {
      if (!(await requireTrusted())) return true;
      sendJson(response, 200, await invoke('local-runtime.models.scan@1', {}, 30000));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/estimate') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { estimate: await invoke('local-runtime.models.estimate@1', body, 15000) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/load') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('local-runtime.models.load@1', body, 30000));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/unload') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('local-runtime.models.unload@1', body));
      return true;
    }
    if (method === 'GET' && path === '/api/ecosystem/runtime/runtimes') {
      sendJson(response, 200, await invoke('local-runtime.runtimes.list@1', {}, 10000));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/select') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('local-runtime.runtimes.select@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/runtime/configure') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('local-runtime.runtimes.configure@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/tools/execute') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { result: await invoke('tools.execute@1', { ...body, callerKind: 'user', callerId: typeof body.callerId === 'string' ? body.callerId : 'user' }) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/permissions/approval/request') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { ticket: await invoke('permissions.approval.request@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/permissions/approval/decide') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { ticket: await invoke('permissions.approval.decide@1', { ...body, deciderKind: 'user', decidedBy: 'user' }) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/permissions/policy') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { policy: await invoke('permissions.policy.set@1', { ...body, callerKind: 'user', updatedBy: 'user' }) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/context/build') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { context: await invoke('context.build@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/orchestrator/plan') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { run: await invoke('orchestrator.plan@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/orchestrator/run') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { run: await invoke('orchestrator.run@1', body, 120000) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/orchestrator/cancel') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { run: await invoke('orchestrator.cancel@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/tasks/create') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { task: await invoke('tasks.create@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/tasks/cancel') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { task: await invoke('tasks.cancel@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/memory/save') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { entry: await invoke('memory.save@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/memory/promote') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { entry: await invoke('memory.promote@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/memory/delete') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, await invoke('memory.delete@1', body));
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/knowledge/upsert') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { doc: await invoke('knowledge.upsert@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/knowledge/approve') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { doc: await invoke('knowledge.approve@1', { ...body, callerKind: 'user', approvedBy: 'user' }) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/skills/import') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { skill: await invoke('skills.import-md@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/skills/toggle') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { skill: await invoke('skills.toggle@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/integrations/register') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { server: await invoke('integrations.register@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/integrations/toggle') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { server: await invoke('integrations.toggle@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/integrations/inspect') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { server: await invoke('integrations.inspect@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/scheduler/create') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 201, { job: await invoke('scheduler.create@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/scheduler/toggle') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      const cap = body.action === 'resume' ? 'scheduler.resume@1' : 'scheduler.pause@1';
      sendJson(response, 200, { job: await invoke(cap, body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/scheduler/trigger') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { job: await invoke('scheduler.trigger@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/evaluation/run') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { report: await invoke('evaluation.run@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/interaction/voice') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { voice: await invoke('interaction.voice.update@1', body) });
      return true;
    }
    if (method === 'POST' && path === '/api/ecosystem/interaction/ack') {
      if (!(await requireTrusted())) return true;
      const body = await readBodyObject(request);
      sendJson(response, 200, { notification: await invoke('interaction.ack@1', body) });
      return true;
    }

    sendJson(response, 404, { error: `Unknown ecosystem endpoint: ${path}` });
    return true;
  } catch (error) {
    sendFailure(response, 'unknown', invalidRequestError(errMsg(error)), 400);
    return true;
  }
}
