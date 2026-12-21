export type JournalSeverity = 'info' | 'warning' | 'error';

export interface JournalEntry {
  timestamp: string;
  moduleId: string;
  action: string;
  correlationId?: string;
  causationId?: string;
  payload: unknown;
  severity: JournalSeverity;
}

export interface StoredJournalEntry extends JournalEntry {
  recordId: string;
}

export interface RecordResult {
  recordId: string;
  stored: boolean;
}

export interface JournalRecordV1 {
  record(entry: JournalEntry): Promise<RecordResult>;
}
