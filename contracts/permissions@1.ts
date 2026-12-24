export type ExecutionMode = 'chat' | 'plan' | 'act';
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type PermissionSubjectKind = 'user' | 'agent' | 'role' | 'system';

export interface PermissionCheckRequest {
  subjectId: string;
  subjectKind: PermissionSubjectKind;
  role?: string;
  projectId?: string;
  mode: ExecutionMode;
  action: string;
  resource?: string;
  toolName?: string;
  riskLevel?: RiskLevel;
  approvalTicketId?: string;
  requestedPermissions?: readonly string[];
}

export interface PermissionCheckResult {
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
  matchedRule?: string;
  ticketConsumed?: boolean;
  riskLevel: RiskLevel;
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'consumed' | 'expired';

export interface ApprovalTicket {
  ticketId: string;
  requesterId: string;
  requesterKind: PermissionSubjectKind;
  action: string;
  toolName?: string;
  resource?: string;
  projectId?: string;
  riskLevel: RiskLevel;
  reason: string;
  status: ApprovalStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
  consumedAt?: string;
  singleUse: true;
}

export interface PermissionPolicy {
  version: 1;
  defaultMode: ExecutionMode;
  allowSelfGrant: false;
  requireApprovalForRisk: RiskLevel[];
  blockedActionsInChatMode: string[];
  blockedActionsInPlanMode: string[];
  roleDenylist: Record<string, string[]>;
  projectOverrides: Record<string, { allowedTools?: string[]; deniedTools?: string[]; maxRiskWithoutApproval?: RiskLevel }>;
  updatedAt: string;
}

export interface PermissionAuditEntry {
  auditId: string;
  timestamp: string;
  subjectId: string;
  subjectKind: PermissionSubjectKind;
  role?: string;
  projectId?: string;
  mode: ExecutionMode;
  action: string;
  toolName?: string;
  resource?: string;
  riskLevel: RiskLevel;
  decision: 'allow' | 'deny' | 'approval_required' | 'ticket_issued' | 'ticket_approved' | 'ticket_rejected' | 'ticket_consumed' | 'policy_updated';
  reason: string;
  ticketId?: string;
}
