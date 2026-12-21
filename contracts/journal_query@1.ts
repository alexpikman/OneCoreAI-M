import type { JournalSeverity, StoredJournalEntry } from './journal_record@1.js';

export interface JournalFilter {
  moduleId?: string;
  action?: string;
  correlationId?: string;
  from?: string;
  to?: string;
  severity?: JournalSeverity;
  limit?: number;
  offset?: number;
}

export interface JournalQueryResult {
  entries: StoredJournalEntry[];
  total: number;
}

export interface JournalQueryV1 {
  query(filter: JournalFilter): Promise<JournalQueryResult>;
}
