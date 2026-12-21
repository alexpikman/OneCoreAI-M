export interface Dependency { id: string; version: string; optional?: boolean }
export interface ContractReference { name: string; version: string }
export interface EventReference { name: string }
export interface ModuleResources { memoryMb: number; worker: boolean; isolation: 'shared' | 'worker' | 'process' }
export interface ModuleManifest { id: string; version: string; apiVersion: string; name: string; description: string; dependencies: Dependency[]; provides: ContractReference[]; consumes: ContractReference[]; publishes: EventReference[]; subscribes: EventReference[]; permissions: string[]; requiresPersistence?: boolean; resources: ModuleResources }
export type ModuleStatus = 'registered' | 'starting' | 'running' | 'degraded' | 'stopped' | 'failed';
export interface RegisteredModule { manifest: ModuleManifest; status: ModuleStatus; registeredAt: string; updatedAt: string }
export interface ServicePorts { hub: number; mainServer: number; builder: number; runtime: number }
export interface BootstrapConfig { manifestsDirectory: string; additionalManifestDirectories?: string[]; autoStart: boolean; ports: ServicePorts; moduleConfigs?: Record<string, Record<string, unknown>> }
export interface ModuleAdapter { start(): Promise<void> | void; stop(): Promise<void> | void }
