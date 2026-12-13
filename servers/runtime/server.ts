import type { SyncApiResponse } from '../../core/contracts/types.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { invalidRequestError, notFoundError, readJsonBody, sendFailure, sendJson, startHttpServer } from '../shared/http-server.js';
import type { RunningHttpServer } from '../shared/http-types.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';

export interface RuntimeServerOptions {
  port: number;
  syncApi?: SyncApi;
  host?: string;
}

export async function createRuntimeServer(options: RuntimeServerOptions): Promise<RunningHttpServer> {
  const syncApi = options.syncApi ?? createServiceSyncApi('runtime');
  return startHttpServer(async (request, response) => {
    const path = request.url?.split('?')[0] ?? '/';
    if (request.method === 'GET' && path === '/health') {
      sendJson(response, 200, { service: 'runtime', status: 'online' });
      return;
    }
    if (request.method === 'POST' && path === '/api/sync') {
      let body: unknown;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const result: SyncApiResponse = await syncApi.execute(body);
      sendJson(response, 200, result);
      return;
    }
    sendFailure(response, 'unknown', notFoundError(path), 404);
  }, options.port, options.host);
}
