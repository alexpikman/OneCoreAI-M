import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { OneCoreError } from '../errors.js';

export type ConfigValidator<T> = (value: unknown) => T;

export interface StatePersistenceBackend {
  load(): Record<string, Record<string, unknown>>;
  save(data: Record<string, Record<string, unknown>>): void;
}

/**
 * File-backed persistence backend for operational core module state.
 * Intentionally separate from any external session store; uses unique
 * temporary filenames and atomic rename on write.
 */
export class FileStatePersistence implements StatePersistenceBackend {
  private readonly filePath: string;

  constructor(filePath: string) {
    if (filePath.trim().length === 0) {
      throw new OneCoreError('State persistence path must not be blank', 'STATE_PATH_INVALID');
    }
    this.filePath = filePath;
  }

  load(): Record<string, Record<string, unknown>> {
    if (!existsSync(this.filePath)) return {};
    const raw = readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown; namespaces?: unknown };
    if (!parsed || parsed.version !== 1 || typeof parsed.namespaces !== 'object' || parsed.namespaces === null) {
      throw new OneCoreError(`Unsupported state persistence format at ${this.filePath}`, 'STATE_FORMAT_INVALID');
    }
    return parsed.namespaces as Record<string, Record<string, unknown>>;
  }

  save(data: Record<string, Record<string, unknown>>): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(temp, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), namespaces: data }, null, 2) + '\n', 'utf8');
    renameSync(temp, this.filePath);
  }
}

export interface StateStoreOptions {
  persistence?: StatePersistenceBackend;
}

export interface ScopedStateStore {
  readonly namespace: string;
  get<T = unknown>(key: string): T | undefined;
  set<T = unknown>(key: string, value: T): void;
  delete(key: string): boolean;
  keys(): string[];
  clear(): void;
}

export class StateStore {
  private readonly namespaces = new Map<string, Map<string, unknown>>();
  private readonly persistence: StatePersistenceBackend | undefined;

  constructor(options: StateStoreOptions = {}) {
    this.persistence = options.persistence;
    if (this.persistence !== undefined) {
      const loaded = this.persistence.load();
      for (const [namespace, entries] of Object.entries(loaded)) {
        if (entries !== null && typeof entries === 'object') {
          this.namespaces.set(namespace, new Map(Object.entries(entries)));
        }
      }
    }
  }

  forModule(moduleId: string): ScopedStateStore {
    const namespace = assertNamespace(moduleId);
    const bucket = this.ensureBucket(namespace);
    return {
      namespace,
      get: <T = unknown>(key: string): T | undefined => bucket.get(key) as T | undefined,
      set: <T = unknown>(key: string, value: T): void => {
        bucket.set(key, value);
        this.flush();
      },
      delete: (key: string): boolean => {
        const deleted = bucket.delete(key);
        if (deleted) this.flush();
        return deleted;
      },
      keys: (): string[] => [...bucket.keys()],
      clear: (): void => {
        bucket.clear();
        this.flush();
      },
    };
  }

  get<T = unknown>(moduleId: string, key: string): T | undefined {
    return this.namespaces.get(assertNamespace(moduleId))?.get(key) as T | undefined;
  }

  set<T = unknown>(moduleId: string, key: string, value: T): void {
    this.ensureBucket(assertNamespace(moduleId)).set(key, value);
    this.flush();
  }

  listNamespaces(): string[] {
    return [...this.namespaces.keys()];
  }

  snapshot(moduleId: string): Record<string, unknown> {
    const bucket = this.namespaces.get(assertNamespace(moduleId));
    if (bucket === undefined) return {};
    return Object.fromEntries(bucket.entries());
  }

  private flush(): void {
    if (this.persistence === undefined) return;
    const data: Record<string, Record<string, unknown>> = {};
    for (const [namespace, bucket] of this.namespaces.entries()) {
      data[namespace] = Object.fromEntries(bucket.entries());
    }
    this.persistence.save(data);
  }

  private ensureBucket(namespace: string): Map<string, unknown> {
    let bucket = this.namespaces.get(namespace);
    if (bucket === undefined) {
      bucket = new Map<string, unknown>();
      this.namespaces.set(namespace, bucket);
    }
    return bucket;
  }
}

export class ConfigProvider {
  private readonly configs = new Map<string, Readonly<Record<string, unknown>>>();
  private readonly secrets = new Map<string, Map<string, string>>();

  set<T extends Record<string, unknown>>(
    moduleId: string,
    rawConfig: unknown,
    validator?: ConfigValidator<T>,
  ): Readonly<T> {
    const namespace = assertNamespace(moduleId);
    const validated = validator !== undefined
      ? validator(rawConfig)
      : assertConfigObject(rawConfig) as T;
    const frozen = Object.freeze(structuredClone(validated));
    this.configs.set(namespace, frozen);
    return frozen;
  }

  get<T extends Record<string, unknown> = Record<string, unknown>>(moduleId: string): Readonly<T> | undefined {
    const namespace = assertNamespace(moduleId);
    const stored = this.configs.get(namespace);
    return stored === undefined ? undefined : structuredClone(stored) as Readonly<T>;
  }

  setSecret(moduleId: string, key: string, value: string): void {
    const namespace = assertNamespace(moduleId);
    if (key.trim().length === 0) throw new OneCoreError('Secret key must not be blank', 'CONFIG_INVALID');
    let bucket = this.secrets.get(namespace);
    if (bucket === undefined) {
      bucket = new Map<string, string>();
      this.secrets.set(namespace, bucket);
    }
    bucket.set(key, value);
  }

  getSecret(moduleId: string, key: string): string | undefined {
    return this.secrets.get(assertNamespace(moduleId))?.get(key);
  }

  listConfiguredModules(): string[] {
    return [...this.configs.keys()];
  }
}

function assertNamespace(moduleId: string): string {
  const normalized = moduleId.trim();
  if (normalized.length === 0) {
    throw new OneCoreError('Module namespace must not be blank', 'NAMESPACE_INVALID');
  }
  return normalized;
}

function assertConfigObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new OneCoreError('Module config must be a plain object', 'CONFIG_INVALID');
  }
  return value as Record<string, unknown>;
}
