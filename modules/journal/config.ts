export interface JournalConfig {
  readonly storagePath?: string;
  readonly maxEntries: number;
  readonly rotateKeepEntries: number;
}

export const DEFAULT_JOURNAL_CONFIG: JournalConfig = {
  maxEntries: 5_000,
  rotateKeepEntries: 2_500,
};

export function resolveJournalConfig(raw: unknown): JournalConfig {
  if (raw === undefined || raw === null) {
    return DEFAULT_JOURNAL_CONFIG;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('Journal config must be a plain object');
  }
  const record = raw as Record<string, unknown>;
  const storagePath = typeof record.storagePath === 'string' && record.storagePath.trim().length > 0
    ? record.storagePath.trim()
    : undefined;
  const rawMax = record.maxEntries ?? DEFAULT_JOURNAL_CONFIG.maxEntries;
  if (typeof rawMax !== 'number' || !Number.isInteger(rawMax) || rawMax < 1) {
    throw new RangeError('journal.maxEntries must be a positive integer');
  }
  const rawKeep = record.rotateKeepEntries ?? Math.max(1, Math.min(rawMax, Math.floor(rawMax / 2)));
  if (typeof rawKeep !== 'number' || !Number.isInteger(rawKeep) || rawKeep < 1 || rawKeep > rawMax) {
    throw new RangeError('journal.rotateKeepEntries must be an integer between 1 and maxEntries');
  }
  return {
    ...(storagePath !== undefined ? { storagePath } : {}),
    maxEntries: rawMax,
    rotateKeepEntries: rawKeep,
  };
}
