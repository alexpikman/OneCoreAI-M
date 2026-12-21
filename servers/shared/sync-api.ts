import { SyncApi } from '../../core/sync-api/sync-api.js';

export function createServiceSyncApi(service: 'hub' | 'main' | 'builder' | 'runtime'): SyncApi {
  const api = new SyncApi();
  api.register({
    contractName: 'onecore.system',
    action: 'health',
    apiVersion: '1.0.0',
    handle: () => ({ service, status: 'online' }),
  });
  return api;
}
