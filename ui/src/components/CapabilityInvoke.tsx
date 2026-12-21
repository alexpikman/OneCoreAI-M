import { useEffect, useState, type ReactNode } from 'react';
import { Play, Trash2 } from 'lucide-react';
import {
  invokeCapability,
  type CapabilityEntry,
  type InvokeCapabilityResponse,
} from '../api/capabilities';
import { StatusDot } from './StatusDot';

export interface InvokeHistoryItem {
  id: string;
  timestamp: string;
  address: string;
  payloadText: string;
  ok: boolean;
  latencyMs?: number;
  response: InvokeCapabilityResponse;
}

const HISTORY_KEY = 'onecore-capability-history';
const MAX_HISTORY = 20;

function loadHistory(): InvokeHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as InvokeHistoryItem[]) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: InvokeHistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    // Ignore storage errors.
  }
}

function templateForAddress(address: string): string {
  if (address === 'journal.record@1') {
    return JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        moduleId: 'ui-console',
        action: 'manual.check',
        severity: 'info',
        correlationId: `ui-${Date.now()}`,
        payload: { note: 'Проверка из веб-интерфейса' },
      },
      null,
      2,
    );
  }
  if (address === 'journal.query@1') {
    return JSON.stringify({ limit: 20, offset: 0 }, null, 2);
  }
  return 'null';
}

interface CapabilityInvokeProps {
  capabilities: CapabilityEntry[];
  selectedAddress: string;
  onAddressChange: (address: string) => void;
  onAfterInvoke?: (address: string) => void;
}

export function CapabilityInvoke({
  capabilities,
  selectedAddress,
  onAddressChange,
  onAfterInvoke,
}: CapabilityInvokeProps): ReactNode {
  const [payloadText, setPayloadText] = useState<string>(() => templateForAddress(selectedAddress));
  const [correlationId, setCorrelationId] = useState('');
  const [running, setRunning] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [result, setResult] = useState<InvokeCapabilityResponse | null>(null);
  const [history, setHistory] = useState<InvokeHistoryItem[]>(() => loadHistory());

  useEffect(() => {
    setPayloadText(templateForAddress(selectedAddress));
    setParseError(null);
    setRequestError(null);
    setResult(null);
  }, [selectedAddress]);

  const handleInvoke = async () => {
    if (!selectedAddress.trim()) {
      setParseError('Выберите адрес возможности.');
      return;
    }
    let parsedPayload: unknown = null;
    try {
      const trimmed = payloadText.trim();
      parsedPayload = trimmed.length === 0 ? null : JSON.parse(trimmed);
      setParseError(null);
    } catch (error) {
      setParseError(`Некорректный JSON payload: ${error instanceof Error ? error.message : 'ошибка разбора'}`);
      return;
    }

    setRunning(true);
    setRequestError(null);
    try {
      const response = await invokeCapability(selectedAddress, parsedPayload, {
        ...(correlationId.trim() ? { correlationId: correlationId.trim() } : {}),
      });
      setResult(response);
      const entry: InvokeHistoryItem = {
        id: response.requestId,
        timestamp: new Date().toISOString(),
        address: selectedAddress,
        payloadText,
        ok: response.ok,
        ...(response.latencyMs !== undefined ? { latencyMs: response.latencyMs } : {}),
        response,
      };
      const next = [entry, ...history].slice(0, MAX_HISTORY);
      setHistory(next);
      saveHistory(next);
      onAfterInvoke?.(selectedAddress);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Ошибка вызова возможности');
    } finally {
      setRunning(false);
    }
  };

  const handleClearHistory = () => {
    setHistory([]);
    saveHistory([]);
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3.5">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_220px] gap-3">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">Адрес возможности</span>
            <select
              value={selectedAddress}
              onChange={(e) => onAddressChange(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs font-mono-tabular text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              {capabilities.length === 0 ? (
                <option value="">Нет доступных возможностей</option>
              ) : (
                capabilities.map((cap) => (
                  <option key={cap.address} value={cap.address}>
                    {cap.address} ({cap.status})
                  </option>
                ))
              )}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">correlationId (необяз.)</span>
            <input
              type="text"
              value={correlationId}
              onChange={(e) => setCorrelationId(e.target.value)}
              placeholder="ui-corr-1"
              className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs font-mono-tabular text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">JSON payload</span>
            <button
              type="button"
              onClick={() => setPayloadText(templateForAddress(selectedAddress))}
              className="text-[11px] text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
            >
              Подставить шаблон
            </button>
          </div>
          <textarea
            rows={8}
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            spellCheck={false}
            className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md p-3 text-xs font-mono-tabular text-[var(--text)] focus:outline-none focus:border-[var(--accent)] resize-y"
          />
        </label>

        {parseError && <div className="text-xs text-[var(--err)]">{parseError}</div>}
        {requestError && <div className="text-xs text-[var(--err)]">{requestError}</div>}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
            POST /api/capabilities/invoke
          </span>
          <button
            type="button"
            disabled={running || !selectedAddress}
            onClick={() => void handleInvoke()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Выполняется…' : 'Вызвать'}
          </button>
        </div>
      </div>

      {result && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-[var(--text)]">Результат</span>
              <StatusDot tone={result.ok ? 'ok' : 'err'} label={result.ok ? 'ok' : 'error'} mono />
            </div>
            <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
              {result.latencyMs !== undefined ? `${Math.round(result.latencyMs)} мс · ` : ''}
              {result.requestId}
            </div>
          </div>
          <pre className="m-0 p-4 text-xs font-mono-tabular text-[var(--text-secondary)] overflow-x-auto max-h-80 whitespace-pre-wrap break-words bg-[var(--bg)]">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}

      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text)]">
            История вызовов <span className="text-[var(--text-muted)] font-mono-tabular font-normal">({history.length})</span>
          </span>
          {history.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--err)] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Очистить
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <div className="px-4 py-6 text-xs text-[var(--text-muted)] text-center">
            История пуста. Выполненные вызовы сохраняются локально в браузере.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] max-h-64 overflow-y-auto">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onAddressChange(item.address);
                  setPayloadText(item.payloadText);
                  setResult(item.response);
                }}
                className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/70 transition-colors cursor-pointer"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <StatusDot tone={item.ok ? 'ok' : 'err'} label={item.ok ? 'ok' : 'err'} mono />
                  <span className="text-xs font-mono-tabular text-[var(--text)] truncate">{item.address}</span>
                </div>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  {item.latencyMs !== undefined ? `${Math.round(item.latencyMs)} мс · ` : ''}
                  {new Date(item.timestamp).toLocaleTimeString('ru-RU', { hour12: false })}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
