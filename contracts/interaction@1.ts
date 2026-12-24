export type NotificationSeverity = 'info' | 'warning' | 'error' | 'approval';
export type DialoguePromptKind = 'clarification' | 'approval' | 'plan_confirmation' | 'info';

export interface NotificationRecord {
  notificationId: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  source: string;
  sessionId?: string;
  projectId?: string;
  ticketId?: string;
  acknowledged: boolean;
  createdAt: string;
  acknowledgedAt?: string;
}

export interface DialoguePromptRecord {
  promptId: string;
  kind: DialoguePromptKind;
  question: string;
  options: string[];
  agentId?: string;
  sessionId?: string;
  ticketId?: string;
  status: 'open' | 'answered' | 'dismissed';
  answer?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface VoiceSettingsConfig {
  enabled: boolean;
  language: string;
  sttMode: 'browser_web_speech' | 'disabled';
  ttsMode: 'browser_speech_synthesis' | 'disabled';
  autoSpeakReplies: boolean;
  speechRate: number;
  hardwareVerified: false;
  note: string;
  updatedAt: string;
}
