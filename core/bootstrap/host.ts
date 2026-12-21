import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CapabilityRegistry } from '../capabilities/capability-registry.js';
import { HealthAggregator } from '../observability/health-aggregator.js';
import { ModuleRegistry } from '../registry/module-registry.js';
import { resolveDependencyOrder } from '../lifecycle/dependency-order.js';
import { validateManifest } from '../manifest/validate.js';
import type { BootstrapConfig, ModuleAdapter, ModuleManifest } from '../types.js';
import { BootstrapError } from '../errors.js';
export class BootstrapHost {
 readonly registry = new ModuleRegistry();
 readonly capabilities = new CapabilityRegistry();
 readonly healthAggregator = new HealthAggregator(this.capabilities);
 private order: ModuleManifest[] = []; private readonly adapters = new Map<string, ModuleAdapter>(); private readonly config: BootstrapConfig;
 constructor(config: BootstrapConfig, adapters: Record<string, ModuleAdapter> = {}) { this.config = config; for (const [id, adapter] of Object.entries(adapters)) this.adapters.set(id, adapter); }
 async load(): Promise<ModuleManifest[]> {
  let files: string[]; try { files = (await readdir(this.config.manifestsDirectory)).filter(file => file.endsWith('.json')).sort(); } catch (error) { throw new BootstrapError(`Cannot read manifests directory: ${this.config.manifestsDirectory}`, { cause: error }); }
  const manifests: ModuleManifest[] = []; for (const file of files) { try { const value: unknown = JSON.parse(await readFile(join(this.config.manifestsDirectory, file), 'utf8')); validateManifest(value); manifests.push(value); } catch (error) { throw new BootstrapError(`Failed to load manifest ${file}`, { cause: error }); } }
  this.order = resolveDependencyOrder(manifests); if (this.registry.list().length) throw new BootstrapError('Host has already loaded its manifests'); for (const manifest of this.order) { this.registry.register(manifest); this.capabilities.registerFromManifest(manifest, 'unavailable'); } return [...this.order];
 }
 async start(): Promise<void> { if (!this.order.length) await this.load(); for (const manifest of this.order) { this.registry.updateStatus(manifest.id, 'starting'); try { await this.adapters.get(manifest.id)?.start(); this.registry.updateStatus(manifest.id, 'running'); this.healthAggregator.recordHealth(manifest.id, { state: 'healthy', checkedAt: new Date().toISOString() }); } catch (error) { this.registry.updateStatus(manifest.id, 'failed'); this.healthAggregator.recordHealth(manifest.id, { state: 'unavailable', checkedAt: new Date().toISOString(), detail: error instanceof Error ? error.message : 'start failed' }); throw new BootstrapError(`Failed to start module ${manifest.id}`, { cause: error }); } } }
 async stop(): Promise<void> { for (const manifest of [...this.order].reverse()) { const current = this.registry.get(manifest.id); if (!current || current.status === 'stopped' || current.status === 'registered') continue; try { await this.adapters.get(manifest.id)?.stop(); this.registry.updateStatus(manifest.id, 'stopped'); this.healthAggregator.recordHealth(manifest.id, { state: 'unavailable', checkedAt: new Date().toISOString(), detail: 'module stopped' }); } catch (error) { this.registry.updateStatus(manifest.id, 'failed'); this.healthAggregator.recordHealth(manifest.id, { state: 'unhealthy', checkedAt: new Date().toISOString(), detail: error instanceof Error ? error.message : 'stop failed' }); throw new BootstrapError(`Failed to stop module ${manifest.id}`, { cause: error }); } } }
 async run(): Promise<void> { if (!this.order.length) await this.load(); if (this.config.autoStart) await this.start(); }
}
