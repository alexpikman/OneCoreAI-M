export type RuntimeProfileId = 'embedded-local' | 'isolated-cluster';
export type RuntimeFitVerdict = 'fit' | 'tight' | 'cpu-offload' | 'blocked';
export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'unknown' | 'none';

export interface GpuDeviceInfo {
  index: number;
  name: string;
  vendor: GpuVendor;
  totalVramMb: number;
  freeVramMb: number;
  driverVersion?: string;
}

export interface HardwareSnapshot {
  capturedAt: string;
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalRamMb: number;
  freeRamMb: number;
  ramReserveMb: number;
  safeUsableRamMb: number;
  gpuAvailable: boolean;
  gpuSummary: string;
  gpus: GpuDeviceInfo[];
  totalVramMb: number;
  freeVramMb: number;
  llamaServerAvailable: boolean;
  llamaServerBin: string | null;
  ollamaAvailable: boolean;
}

export interface GgufFolderEntry {
  path: string;
  label: string;
  exists: boolean;
  readable: boolean;
  modelCount: number;
  addedAt: string;
  lastScannedAt?: string;
  error?: string;
}

export interface DiscoveredGgufModel {
  id: string;
  name: string;
  fileName: string;
  filePath: string;
  folder: string;
  sizeBytes: number;
  sizeMb: number;
  ggufValid: boolean;
  ggufVersion?: number;
  architecture?: string;
  quantization: string;
  parameterCountHint?: string;
  nativeContextLength?: number;
  layerCount?: number;
  recommendedProfile: RuntimeProfileId;
  lastModifiedAt: string;
}

export interface ResourceEstimateRequest {
  modelPath?: string;
  modelSizeMb?: number;
  quantization?: string;
  contextLength?: number;
  gpuLayers?: number;
  layerCount?: number;
  ramReserveMb?: number;
  vramReserveMb?: number;
  runtimeProfile?: RuntimeProfileId;
  batchSize?: number;
}

export interface ResourceEstimateResult {
  verdict: RuntimeFitVerdict;
  canLaunch: boolean;
  runtimeProfile: RuntimeProfileId;
  modelSizeMb: number;
  quantization: string;
  contextLength: number;
  layerCount: number;
  gpuLayers: number;
  modelWeightsMb: number;
  kvCacheMb: number;
  runtimeOverheadMb: number;
  totalRequiredMb: number;
  estimatedVramRequiredMb: number;
  estimatedRamRequiredMb: number;
  availableRamMb: number;
  safeRamBudgetMb: number;
  availableVramMb: number;
  safeVramBudgetMb: number;
  ramUtilizationPct: number;
  vramUtilizationPct: number;
  recommendedGpuLayers: number;
  recommendedMaxContext: number;
  reasons: string[];
  summary: string;
}

export interface RuntimeProfileDescriptor {
  id: RuntimeProfileId;
  name: string;
  shortLabel: string;
  deploymentKind: 'in-host-sidecar' | 'isolated-worker-node';
  description: string;
  endpointUrl: string;
  isolationLevel: 'process' | 'node-service';
  maxConcurrency: number;
  supportsGpuPinning: boolean;
  supportsAutoUnload: boolean;
  circuitBreakerEnabled: boolean;
  defaultRamReserveMb: number;
  defaultVramReserveMb: number;
  gpuDeviceIndex: number;
  preferredBackend: 'llama-server' | 'ollama' | 'openai-compat';
  status: 'ready' | 'degraded' | 'offline';
  active: boolean;
  topology: string[];
}

export interface LoadedRuntimeInstance {
  id: string;
  modelId: string;
  modelName: string;
  modelPath: string;
  runtimeProfile: RuntimeProfileId;
  endpointUrl: string;
  backend: 'llama-server' | 'ollama' | 'openai-compat';
  status: 'running' | 'starting' | 'stopping' | 'stopped' | 'error';
  contextLength: number;
  gpuLayers: number;
  pid: number | null;
  startedAt: string;
  estimate: ResourceEstimateResult;
  note?: string;
}

export interface LocalRuntimeStateSnapshot {
  activeRuntimeProfile: RuntimeProfileId;
  ramReserveMb: number;
  vramReserveMb: number;
  autoBlockUnsafeModels: boolean;
  hardware: HardwareSnapshot;
  runtimes: RuntimeProfileDescriptor[];
  folders: GgufFolderEntry[];
  models: DiscoveredGgufModel[];
  instances: LoadedRuntimeInstance[];
  lastScanAt: string | null;
  updatedAt: string;
}

export interface RuntimeLoadRequest {
  modelId?: string;
  modelPath?: string;
  modelName?: string;
  runtimeProfile?: RuntimeProfileId;
  contextLength?: number;
  gpuLayers?: number;
  forceUnsafe?: boolean;
}

export interface RuntimeLoadResponse {
  ok: boolean;
  blocked: boolean;
  reason?: string;
  estimate: ResourceEstimateResult;
  instance?: LoadedRuntimeInstance;
}
