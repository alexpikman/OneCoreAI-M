export type KnowledgeStatus = 'draft' | 'approved' | 'deprecated';
export type KnowledgeCategory = 'policy' | 'architecture' | 'procedure' | 'protocol' | 'role_instruction' | 'reference';

export interface KnowledgeDocument {
  docId: string;
  slug: string;
  title: string;
  category: KnowledgeCategory;
  content: string;
  version: number;
  status: KnowledgeStatus;
  tags: string[];
  roles: string[];
  projectId?: string;
  provenance: string;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeUpsertInput {
  docId?: string;
  slug: string;
  title: string;
  category: KnowledgeCategory;
  content: string;
  tags?: string[];
  roles?: string[];
  projectId?: string;
  provenance?: string;
  status?: KnowledgeStatus;
}

export interface KnowledgeSearchInput {
  query?: string;
  category?: KnowledgeCategory;
  status?: KnowledgeStatus;
  role?: string;
  projectId?: string;
  limit?: number;
}
