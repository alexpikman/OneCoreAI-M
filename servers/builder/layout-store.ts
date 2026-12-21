import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface BuilderLayout {
  leftWidth: number;
  rightWidth: number;
  topHeight: number;
  bottomHeight: number;
}

export const DEFAULT_BUILDER_LAYOUT: Readonly<BuilderLayout> = Object.freeze({
  leftWidth: 240,
  rightWidth: 240,
  topHeight: 80,
  bottomHeight: 160,
});

const LIMITS = {
  leftWidth: { min: 160, max: 640 },
  rightWidth: { min: 160, max: 640 },
  topHeight: { min: 60, max: 400 },
  bottomHeight: { min: 60, max: 400 },
} as const;

export function validateBuilderLayout(value: unknown): BuilderLayout {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Layout must be an object');
  }
  const input = value as Record<string, unknown>;
  const result = {} as BuilderLayout;
  for (const key of Object.keys(LIMITS) as Array<keyof BuilderLayout>) {
    const candidate = input[key];
    const { min, max } = LIMITS[key];
    if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < min || candidate > max) {
      throw new TypeError(`${key} must be an integer between ${min} and ${max}`);
    }
    result[key] = candidate;
  }
  return result;
}

/**
 * Builder's persistent workspace preferences.
 * The file is owned by the Builder process and protected by an exclusive lock.
 */
export class BuilderLayoutStore {
  private layout: BuilderLayout = { ...DEFAULT_BUILDER_LAYOUT };
  private readonly lockPath: string | undefined;
  private lockAcquired = false;

  constructor(private readonly storagePath?: string) {
    this.lockPath = storagePath === undefined ? undefined : `${storagePath}.lock`;
    if (storagePath !== undefined) {
      this.acquireLock(storagePath);
      try {
        this.load(storagePath);
      } catch (error) {
        this.releaseLock();
        throw error;
      }
    }
  }

  get(): BuilderLayout {
    return { ...this.layout };
  }

  save(value: unknown): BuilderLayout {
    const next = validateBuilderLayout(value);
    if (this.storagePath !== undefined) {
      mkdirSync(dirname(this.storagePath), { recursive: true });
      const payload = {
        version: 1,
        savedAt: new Date().toISOString(),
        layout: next,
      };
      const temporary = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
      writeFileSync(temporary, JSON.stringify(payload, null, 2) + '\n', 'utf8');
      renameSync(temporary, this.storagePath);
    }
    this.layout = next;
    return this.get();
  }

  close(): void {
    this.releaseLock();
  }

  private load(path: string): void {
    if (!existsSync(path)) return;
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown; layout?: unknown };
    if (parsed?.version !== 1) throw new Error(`Unsupported Builder layout format at ${path}`);
    this.layout = validateBuilderLayout(parsed.layout);
  }

  private acquireLock(storagePath: string): void {
    const lockPath = this.lockPath;
    if (lockPath === undefined) return;
    mkdirSync(dirname(storagePath), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let descriptor: number | undefined;
      try {
        descriptor = openSync(lockPath, 'wx');
        writeFileSync(descriptor, String(process.pid), 'utf8');
        this.lockAcquired = true;
        return;
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (code !== 'EEXIST') throw error;
        let lockPid = 'unknown';
        try { lockPid = readFileSync(lockPath, 'utf8').trim() || 'unknown'; } catch {}
        if (/^\d+$/.test(lockPid) && !isPidAlive(Number(lockPid))) {
          try { unlinkSync(lockPath); } catch {}
          continue;
        }
        throw new Error(`Builder layout storage is already locked by PID ${lockPid}: ${storagePath}`);
      } finally {
        if (descriptor !== undefined) {
          try { closeSync(descriptor); } catch {}
        }
      }
    }
    throw new Error(`Unable to acquire Builder layout lock: ${lockPath}`);
  }

  private releaseLock(): void {
    if (!this.lockAcquired || this.lockPath === undefined) return;
    this.lockAcquired = false;
    try { unlinkSync(this.lockPath); } catch {}
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return code !== 'ESRCH';
  }
}
