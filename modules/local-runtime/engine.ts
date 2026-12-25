import { execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { arch, cpus, freemem, platform, totalmem } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type {
  DiscoveredGgufModel,
  GpuDeviceInfo,
  HardwareSnapshot,
  ResourceEstimateRequest,
  ResourceEstimateResult,
  RuntimeFitVerdict,
  RuntimeProfileDescriptor,
  RuntimeProfileId,
} from '../../contracts/local-runtime@1.js';

const GGUF_MAGIC = 0x46554747; // 'GGUF' little-endian
const GGUF_MAX_HEADER_BYTES = 131072;

const QUANT_PATTERN = /\b(IQ[1-4]_[A-Z0-9_]+|Q[2-8]_[0-9A-Z_]+|F16|F32|BF16)\b/i;
const PARAM_PATTERN = /\b(\d+(?:\.\d+)?[BM])\b/i;

function execFileAsync(bin: string, args: string[], timeoutMs = 2500): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(bin, args, { timeout: timeoutMs }, (err, stdout) => {
      if (err) rejectPromise(err);
      else resolvePromise(String(stdout ?? ''));
    });
  });
}

async function detectExecutable(name: string): Promise<string | null> {
  const custom = name === 'llama-server' ? process.env.LLAMA_SERVER_BIN?.trim() : undefined;
  if (custom && existsSync(custom)) return custom;
  try {
    const out = await execFileAsync('which', [name], 1500);
    const line = out.trim().split('\n')[0]?.trim();
    return line ? line : null;
  } catch {
    return null;
  }
}

async function detectGpus(): Promise<GpuDeviceInfo[]> {
  try {
    const out = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=index,name,memory.total,memory.free,driver_version', '--format=csv,noheader,nounits'],
      2500,
    );
    const devices: GpuDeviceInfo[] = [];
    for (const rawLine of out.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(',').map(s => s.trim());
      if (parts.length < 4) continue;
      const index = Number(parts[0]);
      const totalVramMb = Number(parts[2]);
      const freeVramMb = Number(parts[3]);
      if (!Number.isFinite(index) || !Number.isFinite(totalVramMb)) continue;
      devices.push({
        index,
        name: parts[1] || `NVIDIA GPU ${index}`,
        vendor: 'nvidia',
        totalVramMb: Math.max(0, Math.round(totalVramMb)),
        freeVramMb: Number.isFinite(freeVramMb) ? Math.max(0, Math.round(freeVramMb)) : 0,
        ...(parts[4] ? { driverVersion: parts[4] } : {}),
      });
    }
    if (devices.length > 0) return devices;
  } catch {
    // nvidia-smi not available.
  }

  try {
    if (existsSync('/dev/dri')) {
      const entries = readdirSync('/dev/dri').filter(e => e.startsWith('renderD'));
      if (entries.length > 0) {
        return entries.map((entry, idx) => ({
          index: idx,
          name: `DRI Render Device (${entry})`,
          vendor: 'unknown',
          totalVramMb: 0,
          freeVramMb: 0,
        }));
      }
    }
  } catch {
    // No DRI devices readable.
  }

  return [];
}

export function defaultRamReserveMb(totalRamMb: number): number {
  const envVal = Number(process.env.LOCAL_RUNTIME_RAM_RESERVE_MB);
  if (Number.isFinite(envVal) && envVal >= 256) return Math.round(envVal);
  return Math.max(1024, Math.round(totalRamMb * 0.2));
}

export async function probeHardware(customRamReserveMb?: number): Promise<HardwareSnapshot> {
  const cpuList = cpus();
  const totalRamMb = Math.round(totalmem() / (1024 * 1024));
  const freeRamMb = Math.round(freemem() / (1024 * 1024));
  const ramReserveMb = typeof customRamReserveMb === 'number' && Number.isFinite(customRamReserveMb) && customRamReserveMb >= 256
    ? Math.round(customRamReserveMb)
    : defaultRamReserveMb(totalRamMb);
  const safeUsableRamMb = Math.max(0, freeRamMb - ramReserveMb);

  const [gpus, llamaServerBin, ollamaBin] = await Promise.all([
    detectGpus(),
    detectExecutable('llama-server'),
    detectExecutable('ollama'),
  ]);

  const totalVramMb = gpus.reduce((sum, g) => sum + g.totalVramMb, 0);
  const freeVramMb = gpus.reduce((sum, g) => sum + g.freeVramMb, 0);
  const gpuAvailable = gpus.length > 0 && totalVramMb > 0;
  const gpuSummary = gpuAvailable
    ? gpus.map(g => `${g.name} (${g.freeVramMb}/${g.totalVramMb} МБ VRAM)`).join(', ')
    : gpus.length > 0
      ? `Обнаружено устройство ${gpus[0]!.name} (объём VRAM недоступен — CPU fallback)`
      : 'GPU не обнаружен (режим CPU-only)';

  return {
    capturedAt: new Date().toISOString(),
    platform: platform(),
    arch: arch(),
    cpuModel: cpuList[0]?.model || 'unknown',
    cpuCores: Math.max(1, cpuList.length),
    totalRamMb,
    freeRamMb,
    ramReserveMb,
    safeUsableRamMb,
    gpuAvailable,
    gpuSummary,
    gpus,
    totalVramMb,
    freeVramMb,
    llamaServerAvailable: llamaServerBin !== null,
    llamaServerBin,
    ollamaAvailable: ollamaBin !== null,
  };
}

interface ParsedGgufMetadata {
  ggufValid: boolean;
  ggufVersion?: number;
  architecture?: string;
  name?: string;
  nativeContextLength?: number;
  layerCount?: number;
}

const GGUF_TYPE_SCALAR_SIZES: Record<number, number> = {
  0: 1, // UINT8
  1: 1, // INT8
  2: 2, // UINT16
  3: 2, // INT16
  4: 4, // UINT32
  5: 4, // INT32
  6: 4, // FLOAT32
  7: 1, // BOOL
  10: 8, // UINT64
  11: 8, // INT64
  12: 8, // FLOAT64
};

export function parseGgufHeader(filePath: string): ParsedGgufMetadata {
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(GGUF_MAX_HEADER_BYTES);
    const bytesRead = readSync(fd, buf, 0, GGUF_MAX_HEADER_BYTES, 0);
    if (bytesRead < 24) return { ggufValid: false };
    const magic = buf.readUInt32LE(0);
    if (magic !== GGUF_MAGIC) return { ggufValid: false };
    const version = buf.readUInt32LE(4);
    const meta: ParsedGgufMetadata = { ggufValid: true, ggufVersion: version };
    if (version < 2 || version > 4) return meta;

    const kvCount = Number(buf.readBigUInt64LE(16));
    let offset = 24;

    const readStr = (): string | null => {
      if (offset + 8 > bytesRead) return null;
      const len = Number(buf.readBigUInt64LE(offset));
      offset += 8;
      if (!Number.isFinite(len) || len < 0 || offset + len > bytesRead) return null;
      const s = buf.subarray(offset, offset + len).toString('utf8');
      offset += len;
      return s;
    };

    const maxKvs = Math.min(kvCount, 128);
    for (let i = 0; i < maxKvs; i++) {
      const key = readStr();
      if (key === null || offset + 4 > bytesRead) break;
      const valType = buf.readUInt32LE(offset);
      offset += 4;

      if (valType === 8) {
        const strVal = readStr();
        if (strVal === null) break;
        if (key === 'general.architecture') meta.architecture = strVal;
        if (key === 'general.name') meta.name = strVal;
      } else if (valType === 9) {
        if (offset + 12 > bytesRead) break;
        const elemType = buf.readUInt32LE(offset);
        const arrLen = Number(buf.readBigUInt64LE(offset + 4));
        offset += 12;
        if (elemType === 8) {
          for (let j = 0; j < arrLen; j++) {
            if (readStr() === null) { offset = bytesRead + 1; break; }
          }
        } else {
          const sz = GGUF_TYPE_SCALAR_SIZES[elemType];
          if (!sz || offset + arrLen * sz > bytesRead) break;
          offset += arrLen * sz;
        }
      } else {
        const sz = GGUF_TYPE_SCALAR_SIZES[valType];
        if (!sz || offset + sz > bytesRead) break;
        if (valType === 4) {
          const v = buf.readUInt32LE(offset);
          if (key.endsWith('.context_length')) meta.nativeContextLength = v;
          if (key.endsWith('.block_count')) meta.layerCount = v;
        } else if (valType === 5) {
          const v = buf.readInt32LE(offset);
          if (key.endsWith('.context_length') && v > 0) meta.nativeContextLength = v;
          if (key.endsWith('.block_count') && v > 0) meta.layerCount = v;
        } else if (valType === 10) {
          const v = Number(buf.readBigUInt64LE(offset));
          if (key.endsWith('.context_length') && Number.isFinite(v) && v > 0) meta.nativeContextLength = v;
          if (key.endsWith('.block_count') && Number.isFinite(v) && v > 0) meta.layerCount = v;
        }
        offset += sz;
      }
      if (offset >= bytesRead) break;
    }
    return meta;
  } catch {
    return { ggufValid: false };
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch {}
    }
  }
}

export function extractQuantization(fileName: string): string {
  const m = QUANT_PATTERN.exec(fileName);
  return m?.[1] ? m[1].toUpperCase() : 'UNKNOWN';
}

export function extractParamHint(fileName: string): string | undefined {
  const m = PARAM_PATTERN.exec(fileName);
  return m?.[1]?.toUpperCase();
}

function defaultLayerCountForSize(sizeMb: number): number {
  if (sizeMb <= 1500) return 24;
  if (sizeMb <= 4800) return 32;
  if (sizeMb <= 9500) return 36;
  if (sizeMb <= 20000) return 48;
  return 64;
}

export function validateFolderPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) throw new Error('Путь к папке не может быть пустым');
  if (trimmed.includes('\0')) throw new Error('Недопустимый символ в пути');
  const resolved = resolve(trimmed);
  if (resolved === '/proc' || resolved === '/sys' || resolved === '/dev') {
    throw new Error(`Системный каталог ${resolved} недоступен для сканирования моделей`);
  }
  return resolved;
}

export function scanGgufFolder(folderPath: string, maxDepth = 3): {
  exists: boolean;
  readable: boolean;
  models: DiscoveredGgufModel[];
  error?: string;
} {
  const resolved = validateFolderPath(folderPath);
  if (!existsSync(resolved)) {
    return { exists: false, readable: false, models: [], error: 'Папка не найдена на диске' };
  }
  const models: DiscoveredGgufModel[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > maxDepth || models.length >= 200) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      if (depth === 0) throw err;
      return;
    }
    for (const entry of entries) {
      if (models.length >= 200) break;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.gguf')) {
        try {
          const st = statSync(fullPath);
          const header = parseGgufHeader(fullPath);
          const sizeMb = Math.max(1, Math.round(st.size / (1024 * 1024)));
          const quant = extractQuantization(entry.name);
          const paramHint = extractParamHint(entry.name);
          const baseName = basename(entry.name, '.gguf');
          const id = `gguf:${baseName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 72)}`;
          const recommendedProfile: RuntimeProfileId = sizeMb > 8192 ? 'isolated-cluster' : 'embedded-local';
          models.push({
            id,
            name: header.name?.trim() || baseName,
            fileName: entry.name,
            filePath: fullPath,
            folder: resolved,
            sizeBytes: st.size,
            sizeMb,
            ggufValid: header.ggufValid,
            ...(header.ggufVersion !== undefined ? { ggufVersion: header.ggufVersion } : {}),
            ...(header.architecture ? { architecture: header.architecture } : {}),
            quantization: quant,
            ...(paramHint ? { parameterCountHint: paramHint } : {}),
            ...(header.nativeContextLength ? { nativeContextLength: header.nativeContextLength } : {}),
            layerCount: header.layerCount ?? defaultLayerCountForSize(sizeMb),
            recommendedProfile,
            lastModifiedAt: st.mtime.toISOString(),
          });
        } catch {
          // Skip unreadable file.
        }
      }
    }
  };
  try {
    walk(resolved, 0);
    return { exists: true, readable: true, models };
  } catch (err) {
    return { exists: true, readable: false, models: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export function estimateModelResources(
  req: ResourceEstimateRequest,
  hardware: HardwareSnapshot,
  defaultProfile: RuntimeProfileId = 'embedded-local',
): ResourceEstimateResult {
  const runtimeProfile: RuntimeProfileId = req.runtimeProfile ?? defaultProfile;
  let modelSizeMb = typeof req.modelSizeMb === 'number' && Number.isFinite(req.modelSizeMb) && req.modelSizeMb > 0
    ? req.modelSizeMb
    : 0;
  let layerCount = typeof req.layerCount === 'number' && Number.isFinite(req.layerCount) && req.layerCount > 0
    ? Math.round(req.layerCount)
    : 0;
  let quantization = req.quantization?.trim().toUpperCase() || 'Q4_K_M';

  if (modelSizeMb <= 0 && req.modelPath && existsSync(req.modelPath)) {
    try {
      const st = statSync(req.modelPath);
      modelSizeMb = Math.max(1, Math.round(st.size / (1024 * 1024)));
      const header = parseGgufHeader(req.modelPath);
      if (layerCount <= 0 && header.layerCount) layerCount = header.layerCount;
      if (!req.quantization) quantization = extractQuantization(basename(req.modelPath));
    } catch {
      // Fallback below.
    }
  }
  if (modelSizeMb <= 0) modelSizeMb = 2048;
  if (layerCount <= 0) layerCount = defaultLayerCountForSize(modelSizeMb);

  const contextLength = Math.round(
    typeof req.contextLength === 'number' && Number.isFinite(req.contextLength)
      ? Math.max(512, Math.min(131072, req.contextLength))
      : 4096,
  );
  const ramReserveMb = typeof req.ramReserveMb === 'number' && Number.isFinite(req.ramReserveMb) && req.ramReserveMb >= 256
    ? Math.round(req.ramReserveMb)
    : hardware.ramReserveMb;
  const vramReserveMb = typeof req.vramReserveMb === 'number' && Number.isFinite(req.vramReserveMb) && req.vramReserveMb >= 128
    ? Math.round(req.vramReserveMb)
    : 512;

  // Realistic weights footprint (GGUF mmap + small tensor unpack overhead)
  const modelWeightsMb = Math.round(modelSizeMb * 1.06);
  // KV cache approximation scaled by context length, layer count, and model size
  const kvPer1kTokensMb = Math.max(24, Math.round(layerCount * (modelSizeMb <= 2500 ? 1.8 : modelSizeMb <= 8000 ? 3.2 : 5.5)));
  const kvCacheMb = Math.round((contextLength / 1024) * kvPer1kTokensMb);
  const runtimeOverheadMb = runtimeProfile === 'isolated-cluster' ? 512 : 320;
  const totalRequiredMb = modelWeightsMb + kvCacheMb + runtimeOverheadMb;

  const requestedGpuLayers = hardware.gpuAvailable
    ? Math.round(Math.max(0, Math.min(layerCount, req.gpuLayers ?? layerCount)))
    : 0;
  const offloadRatio = layerCount > 0 ? requestedGpuLayers / layerCount : 0;

  const estimatedVramRequiredMb = hardware.gpuAvailable && requestedGpuLayers > 0
    ? Math.round((modelWeightsMb + kvCacheMb) * offloadRatio + 180)
    : 0;
  const estimatedRamRequiredMb = Math.round(
    (modelWeightsMb + kvCacheMb) * (1 - offloadRatio) + runtimeOverheadMb,
  );

  const safeRamBudgetMb = Math.max(0, hardware.freeRamMb - ramReserveMb);
  const safeVramBudgetMb = hardware.gpuAvailable ? Math.max(0, hardware.freeVramMb - vramReserveMb) : 0;

  const ramUtilizationPct = safeRamBudgetMb > 0 ? Math.round((estimatedRamRequiredMb / safeRamBudgetMb) * 100) : 999;
  const vramUtilizationPct = safeVramBudgetMb > 0 ? Math.round((estimatedVramRequiredMb / safeVramBudgetMb) * 100) : (estimatedVramRequiredMb > 0 ? 999 : 0);

  let recommendedGpuLayers = 0;
  if (hardware.gpuAvailable && safeVramBudgetMb > 256) {
    const gpuCapacity = Math.max(0, safeVramBudgetMb - 180);
    const perLayerMb = Math.max(1, (modelWeightsMb + kvCacheMb) / layerCount);
    recommendedGpuLayers = Math.max(0, Math.min(layerCount, Math.floor(gpuCapacity / perLayerMb)));
  }

  // Recommend largest power-of-2-friendly context that fits safely
  const remainingForKv = hardware.gpuAvailable
    ? Math.max(0, (safeVramBudgetMb - 180) + safeRamBudgetMb - modelWeightsMb - runtimeOverheadMb)
    : Math.max(0, safeRamBudgetMb - modelWeightsMb - runtimeOverheadMb);
  const maxCtxRaw = kvPer1kTokensMb > 0 ? Math.floor((remainingForKv / kvPer1kTokensMb) * 1024) : 4096;
  const recommendedMaxContext = [512, 1024, 2048, 4096, 8192, 16384, 32768]
    .filter(v => v <= maxCtxRaw)
    .pop() ?? 512;

  const reasons: string[] = [];
  let verdict: RuntimeFitVerdict;
  let canLaunch = true;

  if (estimatedRamRequiredMb > safeRamBudgetMb) {
    verdict = 'blocked';
    canLaunch = false;
    reasons.push(`Недостаточно свободной RAM: требуется ~${estimatedRamRequiredMb} МБ, безопасный бюджет ${safeRamBudgetMb} МБ (резерв ОС ${ramReserveMb} МБ).`);
    reasons.push('Запуск заблокирован защитой от исчерпания памяти (OOM), чтобы не зависла система.');
  } else if (hardware.gpuAvailable && estimatedVramRequiredMb > safeVramBudgetMb) {
    verdict = 'cpu-offload';
    reasons.push(`VRAM недостаточно для ${requestedGpuLayers}/${layerCount} слоёв (~${estimatedVramRequiredMb} МБ > ${safeVramBudgetMb} МБ).`);
    reasons.push(`Рекомендуется перенос части слоёв на CPU: gpuLayers=${recommendedGpuLayers}.`);
    // Double-check total combined load fits safe RAM if offloaded
    const offloadedRamMb = Math.round(totalRequiredMb - Math.max(0, safeVramBudgetMb - 180));
    if (offloadedRamMb > safeRamBudgetMb) {
      verdict = 'blocked';
      canLaunch = false;
      reasons.push(`Даже с переносом на CPU суммарной RAM недостаточно (~${offloadedRamMb} МБ > ${safeRamBudgetMb} МБ).`);
    }
  } else if (!hardware.gpuAvailable && ramUtilizationPct > 80) {
    verdict = 'tight';
    reasons.push(`Режим CPU-only использует ${ramUtilizationPct}% безопасного бюджета RAM (${estimatedRamRequiredMb}/${safeRamBudgetMb} МБ).`);
    reasons.push(`Рекомендуется контекст ≤ ${recommendedMaxContext} токенов или более лёгкое квантование (Q4_K_M / Q3_K_M).`);
  } else if (ramUtilizationPct > 82 || vramUtilizationPct > 82) {
    verdict = 'tight';
    reasons.push('Модель помещается, но впритык к безопасному лимиту памяти.');
    reasons.push(`Рекомендуемый контекст: ≤ ${recommendedMaxContext} токенов.`);
  } else {
    verdict = 'fit';
    reasons.push(hardware.gpuAvailable
      ? `Оптимальное размещение: GPU ${estimatedVramRequiredMb}/${safeVramBudgetMb} МБ VRAM, RAM ${estimatedRamRequiredMb}/${safeRamBudgetMb} МБ.`
      : `Безопасный CPU-запуск: RAM ${estimatedRamRequiredMb}/${safeRamBudgetMb} МБ (${ramUtilizationPct}%).`);
  }

  const summary = verdict === 'fit'
    ? 'Безопасно: ресурсов достаточно'
    : verdict === 'tight'
      ? 'Впритык: ограничьте контекст'
      : verdict === 'cpu-offload'
        ? 'Частичный перенос на CPU'
        : 'Заблокировано: риск зависания ПК';

  return {
    verdict,
    canLaunch,
    runtimeProfile,
    modelSizeMb,
    quantization,
    contextLength,
    layerCount,
    gpuLayers: requestedGpuLayers,
    modelWeightsMb,
    kvCacheMb,
    runtimeOverheadMb,
    totalRequiredMb,
    estimatedVramRequiredMb,
    estimatedRamRequiredMb,
    availableRamMb: hardware.freeRamMb,
    safeRamBudgetMb,
    availableVramMb: hardware.freeVramMb,
    safeVramBudgetMb,
    ramUtilizationPct,
    vramUtilizationPct,
    recommendedGpuLayers,
    recommendedMaxContext,
    reasons,
    summary,
  };
}

export function buildRuntimeProfiles(params: {
  activeProfile: RuntimeProfileId;
  runtimePort?: number;
  embeddedEndpoint?: string;
  clusterEndpoint?: string;
  embeddedConcurrency?: number;
  clusterConcurrency?: number;
  gpuDeviceIndex?: number;
  hardware: HardwareSnapshot;
}): RuntimeProfileDescriptor[] {
  const embeddedUrl = params.embeddedEndpoint?.trim() || process.env.LOCAL_LLM_BASE_URL?.trim() || 'http://127.0.0.1:8080/v1';
  const clusterUrl = params.clusterEndpoint?.trim() || process.env.RUNTIME_CLUSTER_URL?.trim() || `http://127.0.0.1:${params.runtimePort ?? 3103}`;

  return [
    {
      id: 'embedded-local',
      name: 'Встроенный локальный раннер',
      shortLabel: 'Embedded Local',
      deploymentKind: 'in-host-sidecar',
      description: 'Лёгкая одноузловая структура развёртывания рядом с Main: минимальный оверхед, прямой контроль RAM/VRAM и sidecar llama-server / Ollama.',
      endpointUrl: embeddedUrl,
      isolationLevel: 'process',
      maxConcurrency: Math.max(1, Math.min(4, params.embeddedConcurrency ?? 1)),
      supportsGpuPinning: params.hardware.gpuAvailable,
      supportsAutoUnload: true,
      circuitBreakerEnabled: true,
      defaultRamReserveMb: params.hardware.ramReserveMb,
      defaultVramReserveMb: 512,
      gpuDeviceIndex: params.gpuDeviceIndex ?? 0,
      preferredBackend: params.hardware.llamaServerAvailable ? 'llama-server' : params.hardware.ollamaAvailable ? 'ollama' : 'openai-compat',
      status: params.hardware.llamaServerAvailable || params.hardware.ollamaAvailable || Boolean(process.env.LOCAL_LLM_BASE_URL?.trim()) ? 'ready' : 'degraded',
      active: params.activeProfile === 'embedded-local',
      topology: [
        'OneCore Main (:3101) → modules/local-runtime → Resource Guard',
        'Single-node sidecar (llama-server / Ollama / OpenAI-compat)',
        'Прямой CPU/GPU offload с резервом RAM ОС',
      ],
    },
    {
      id: 'isolated-cluster',
      name: 'Изолированный кластерный раннер',
      shortLabel: 'Isolated Cluster',
      deploymentKind: 'isolated-worker-node',
      description: 'Выделенная распределённая структура: отдельный сервис Runtime (:3103 или удалённый GPU-узел), очередь запросов, GPU pinning и circuit-breaker изоляция.',
      endpointUrl: clusterUrl,
      isolationLevel: 'node-service',
      maxConcurrency: Math.max(1, Math.min(16, params.clusterConcurrency ?? 4)),
      supportsGpuPinning: true,
      supportsAutoUnload: true,
      circuitBreakerEnabled: true,
      defaultRamReserveMb: Math.max(1536, params.hardware.ramReserveMb),
      defaultVramReserveMb: 768,
      gpuDeviceIndex: params.gpuDeviceIndex ?? 0,
      preferredBackend: 'openai-compat',
      status: 'ready',
      active: params.activeProfile === 'isolated-cluster',
      topology: [
        'OneCore Main (:3101) → Circuit Breaker → Runtime Node (:3103)',
        'Изолированная очередь инференса с GPU pinning',
        'Горизонтальное масштабирование на выделенный GPU-хост',
      ],
    },
  ];
}
