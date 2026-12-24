import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DialoguePromptKind, DialoguePromptRecord, NotificationRecord, NotificationSeverity, VoiceSettingsConfig } from '../../contracts/interaction@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

interface InteractionState {
  notifications: NotificationRecord[];
  prompts: DialoguePromptRecord[];
  voice: VoiceSettingsConfig;
}

const DEFAULT_VOICE: VoiceSettingsConfig = {
  enabled: false,
  language: 'ru-RU',
  sttMode: 'browser_web_speech',
  ttsMode: 'browser_speech_synthesis',
  autoSpeakReplies: false,
  speechRate: 1.0,
  hardwareVerified: false,
  note: 'Голосовые функции выполняются через Web Speech API в браузере (сервер не эмулирует аудио-оборудование).',
  updatedAt: new Date().toISOString(),
};

export class InteractionModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private state: InteractionState = { notifications: [], prompts: [], voice: structuredClone(DEFAULT_VOICE) };

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('interaction.notify@1', ctx.moduleId, (payload) => this.notify(payload));
      caps.registerHandler('interaction.notifications@1', ctx.moduleId, () => this.state.notifications.slice().reverse().slice(0, 100));
      caps.registerHandler('interaction.ack@1', ctx.moduleId, (payload) => this.ack(payload));
      caps.registerHandler('interaction.prompts@1', ctx.moduleId, (payload) => this.handlePrompts(payload));
      caps.registerHandler('interaction.voice.get@1', ctx.moduleId, () => structuredClone(this.state.voice));
      caps.registerHandler('interaction.voice.update@1', ctx.moduleId, (payload) => this.updateVoice(payload));
    }
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'interaction stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    const unread = this.state.notifications.filter(n => !n.acknowledged).length;
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `unread=${unread}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Interaction module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<InteractionState>;
      if (Array.isArray(parsed.notifications)) this.state.notifications = parsed.notifications.slice(-500);
      if (Array.isArray(parsed.prompts)) this.state.prompts = parsed.prompts.slice(-200);
      if (parsed.voice) this.state.voice = { ...structuredClone(DEFAULT_VOICE), ...parsed.voice, hardwareVerified: false };
    } catch {
      // Keep defaults.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private notify(raw: unknown): NotificationRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const title = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim().slice(0, 120) : 'Уведомление';
    const message = typeof rec.message === 'string' ? rec.message.trim().slice(0, 1000) : '';
    const severity: NotificationSeverity = rec.severity === 'warning' || rec.severity === 'error' || rec.severity === 'approval' ? rec.severity : 'info';
    const item: NotificationRecord = {
      notificationId: `ntf_${randomUUID().slice(0, 10)}`,
      title,
      message,
      severity,
      source: typeof rec.source === 'string' && rec.source.trim() ? rec.source.trim() : 'system',
      ...(typeof rec.sessionId === 'string' && rec.sessionId.trim() ? { sessionId: rec.sessionId.trim() } : {}),
      ...(typeof rec.projectId === 'string' && rec.projectId.trim() ? { projectId: rec.projectId.trim() } : {}),
      ...(typeof rec.ticketId === 'string' && rec.ticketId.trim() ? { ticketId: rec.ticketId.trim() } : {}),
      acknowledged: false,
      createdAt: new Date().toISOString(),
    };
    this.state.notifications.push(item);
    if (this.state.notifications.length > 500) this.state.notifications.shift();
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'interaction.notification.created',
      contractVersion: '1.0.0',
      timestamp: item.createdAt,
      sourceModuleId: this.ctx.moduleId,
      payload: item,
    }).catch(() => undefined);
    return structuredClone(item);
  }

  private ack(raw: unknown): NotificationRecord {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { notificationId?: unknown })?.notificationId === 'string' ? String((raw as { notificationId: string }).notificationId).trim() : '';
    const item = this.state.notifications.find(n => n.notificationId === id);
    if (!item) throw new Error(`Notification not found: ${id}`);
    item.acknowledged = true;
    item.acknowledgedAt = new Date().toISOString();
    this.persist();
    return structuredClone(item);
  }

  private handlePrompts(raw: unknown): DialoguePromptRecord[] | DialoguePromptRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (rec.action === 'create' && typeof rec.question === 'string' && rec.question.trim()) {
      const kind: DialoguePromptKind = rec.kind === 'approval' || rec.kind === 'plan_confirmation' || rec.kind === 'info' ? rec.kind : 'clarification';
      const prompt: DialoguePromptRecord = {
        promptId: `prm_${randomUUID().slice(0, 10)}`,
        kind,
        question: rec.question.trim().slice(0, 800),
        options: Array.isArray(rec.options) ? rec.options.filter((x): x is string => typeof x === 'string') : [],
        ...(typeof rec.agentId === 'string' ? { agentId: rec.agentId } : {}),
        ...(typeof rec.sessionId === 'string' ? { sessionId: rec.sessionId } : {}),
        ...(typeof rec.ticketId === 'string' ? { ticketId: rec.ticketId } : {}),
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      this.state.prompts.push(prompt);
      this.persist();
      return structuredClone(prompt);
    }
    if (rec.action === 'answer' && typeof rec.promptId === 'string') {
      const prompt = this.state.prompts.find(p => p.promptId === rec.promptId);
      if (!prompt) throw new Error(`Prompt not found: ${rec.promptId}`);
      prompt.status = 'answered';
      prompt.answer = typeof rec.answer === 'string' ? rec.answer.slice(0, 2000) : '';
      prompt.resolvedAt = new Date().toISOString();
      this.persist();
      return structuredClone(prompt);
    }
    return this.state.prompts.slice().reverse().slice(0, 100);
  }

  private updateVoice(raw: unknown): VoiceSettingsConfig {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof rec.enabled === 'boolean') this.state.voice.enabled = rec.enabled;
    if (typeof rec.language === 'string' && rec.language.trim()) this.state.voice.language = rec.language.trim().slice(0, 16);
    if (rec.sttMode === 'browser_web_speech' || rec.sttMode === 'disabled') this.state.voice.sttMode = rec.sttMode;
    if (rec.ttsMode === 'browser_speech_synthesis' || rec.ttsMode === 'disabled') this.state.voice.ttsMode = rec.ttsMode;
    if (typeof rec.autoSpeakReplies === 'boolean') this.state.voice.autoSpeakReplies = rec.autoSpeakReplies;
    if (typeof rec.speechRate === 'number' && Number.isFinite(rec.speechRate)) {
      this.state.voice.speechRate = Math.max(0.5, Math.min(2, rec.speechRate));
    }
    this.state.voice.hardwareVerified = false;
    this.state.voice.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(this.state.voice);
  }
}

export function createInteractionAdapter(storagePath?: string): InteractionModule {
  return new InteractionModule(storagePath);
}
