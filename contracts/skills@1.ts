export type SkillTrustLevel = 'builtin' | 'verified' | 'community' | 'untrusted';

export interface SkillRecord {
  skillId: string;
  name: string;
  description: string;
  version: string;
  instructions: string;
  trust: SkillTrustLevel;
  provenance: string;
  enabled: boolean;
  dependencies: string[];
  advisoryPermissions: string[];
  assignedAgents: string[];
  assignedRoles: string[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SkillImportMarkdownInput {
  markdown: string;
  provenance?: string;
  trust?: SkillTrustLevel;
  enabled?: boolean;
}
