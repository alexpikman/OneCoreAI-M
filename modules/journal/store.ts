import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { JournalFilter, JournalQueryResult } from '../../contracts/journal_query@1.js';
import type { JournalEntry, StoredJournalEntry } from '../../contracts/journal_record@1.js';

interface PersistedJournalFile {
  version: 1;
  savedAt: string;
  entries: StoredJournalEntry[];
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: unknown } | null)?.code === 'EPERM';
  }
}

export interface JournalStoreOptions {
  readonly storagePath?: string;
  readonly maxEntries: number;
  readonly rotateKeepEntries: number;
}

/**
 * File-backed journal store using atomic unique temp-file writes and an
 * exclusive PID lockfile (matching HubSessionStore safety semantics).
 * When storagePath is omitted, operates purely in memory for tests.
 */
export class JournalStore {
  private readonly storagePath: string | undefined;
  private readonly lockPath: string | undefined;
  private readonly maxEntries: number;
  private readonly rotateKeepEntries: number;
  private entries: StoredJournalEntry[] = [];
  private closed = false;

  constructor(options: JournalStoreOptions) {
    this.storagePath = options.storagePath;
    this.lockPath = options.storagePath !== undefined ? `${options.storagePath}.lock` : undefined;
    this.maxEntries = options.maxEntries;
    this.rotateKeepEntries = options.rotateKeepEntries;

    if (this.storagePath !== undefined && this.lockPath !== undefined) {
      mkdirSync(dirname(this.storagePath), { recursive: true });
      this.acquireLock(this.lockPath);
      this.loadFromDisk();
    }
  }

  getStoragePath(): string | undefined {
    return this.storagePath;
  }

  append(entry: JournalEntry): StoredJournalEntry {
    if (this.closed) {
      throw new Error('JournalStore is closed');
    }
    const stored: StoredJournalEntry = {
      recordId: randomUUID(),
      timestamp: entry.timestamp || new Date().toISOString(),
      moduleId: entry.moduleId,
      action: entry.action,
      ...(entry.correlationId !== undefined ? { correlationId: entry.correlationId } : {}),
      ...(entry.causationId !== undefined ? { causationId: entry.causationId } : {}),
      payload: entry.payload,
      severity: entry.severity,
    };
    this.entries.push(stored);
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.rotateKeepEntries);
    }
    this.persistToDisk();
    return stored;
  }

  query(filter: JournalFilter = {}): JournalQueryResult {
    const fromMs = filter.from !== undefined ? Date.parse(filter.from) : Number.NaN;
    const toMs = filter.to !== undefined ? Date.parse(filter.to) : Number.NaN;
    const hasFrom = !Number.isNaN(fromMs);
    const hasTo = !Number.isNaN(toMs);

    const matched = this.entries.filter((entry) => {
      if (filter.moduleId !== undefined && entry.moduleId !== filter.moduleId) return false;
      if (filter.action !== undefined && entry.action !== filter.action) return false;
      if (filter.correlationId !== undefined && entry.correlationId !== filter.correlationId) return false;
      if (filter.severity !== undefined && entry.severity !== filter.severity) return false;
      if (hasFrom || hasTo) {
        const entryMs = Date.parse(entry.timestamp);
        if (hasFrom && (Number.isNaN(entryMs) || entryMs < fromMs)) return false;
        if (hasTo && (Number.isNaN(entryMs) || entryMs > toMs)) return false;
      }
      return true;
    });

    // Return newest first for convenient operational inspection.
    const ordered = [...matched].reverse();
    const offset = typeof filter.offset === 'number' && Number.isInteger(filter.offset) && filter.offset > 0
      ? filter.offset
      : 0;
    const limit = typeof filter.limit === 'number' && Number.isInteger(filter.limit) && filter.limit > 0
      ? Math.min(500, filter.limit)
      : 100;

    return {
      entries: ordered.slice(offset, offset + limit),
      total: matched.length,
    };
  }

  count(): number {
    return this.entries.length;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.lockPath !== undefined && existsSync(this.lockPath)) {
      try {
        unlinkSync(this.lockPath);
      } catch {
        // Ignore cleanup race if lockfile was already removed.
      }
    }
  }

  private acquireLock(lockPath: string): void {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const fd = openSync(lockPath, 'wx');
        try {
          writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');
        } finally {
          closeSync(fd);
        }
        return;
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (code !== 'EEXIST') throw error;
        let ownerPid = Number.NaN;
        try {
          const parsed = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid?: unknown };
          ownerPid = typeof parsed.pid === 'number' ? parsed.pid : Number.NaN;
        } catch {
          ownerPid = Number.NaN;
        }
        if (isProcessAlive(ownerPid)) {
          throw new Error(`JournalStore at ${this.storagePath} is already locked by live PID ${ownerPid}`);
        }
        try {
          unlinkSync(lockPath);
        } catch {
          // Retry once.
        }
      }
    }
    throw new Error(`Unable to acquire JournalStore lock at ${lockPath}`);
  }

  private loadFromDisk(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    const raw = readFileSync(this.storagePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedJournalFile> | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.entries)) {
      throw new Error(`Unsupported journal file format at ${this.storagePath}`);
    }
    this.entries = parsed.entries;
  }

  private persistToDisk(): void {
    if (this.storagePath === undefined) return;
    const tempPath = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    const payload: PersistedJournalFile = {
      version: 1,
      savedAt: new Date().toISOString(),
      entries: this.entries,
    };
    writeFileSync(tempPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    renameSync(tempPath, this.storagePath);
  }
}
