export type MemoryScope = 'global' | 'agent' | 'role' | 'project' | 'session' | 'task';
export type MemoryPrivacy = 'private' | 'team' | 'global';

export interface MemoryEntry {
  memoryId: string;
  scope: MemoryScope;
  ownerId?: string;
  projectId?: string;
  sessionId?: string;
  taskId?: string;
  role?: string;
  agentId?: string;
  key: string;
  content: string;
  tags: string[];
  source: string;
  privacy: MemoryPrivacy;
  confidence: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  promotedFrom?: MemoryScope;
}

export interface MemorySaveInput {
  scope: MemoryScope;
  ownerId?: string;
  projectId?: string;
  sessionId?: string;
  taskId?: string;
  role?: string;
  agentId?: string;
  key: string;
  content: string;
  tags?: string[];
  source?: string;
  privacy?: MemoryPrivacy;
  confidence?: number;
  ttlSeconds?: number;
}

export interface MemorySearchInput {
  query?: string;
  scopes?: MemoryScope[];
  projectId?: string;
  sessionId?: string;
  taskId?: string;
  agentId?: string;
  role?: string;
  includeArchived?: boolean;
  limit?: number;
}
