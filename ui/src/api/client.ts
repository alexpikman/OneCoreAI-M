const TOKEN_STORAGE_KEY = 'onecore-api-token';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getApiToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setApiToken(token: string): void {
  try {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } else {
      localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getApiToken();
  if (token.length > 0) {
    headers.authorization = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    cache: 'no-store',
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
  });

  let parsed: unknown = null;
  try {
    parsed = (await response.json()) as unknown;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const errRecord =
      typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? (parsed as { error?: { message?: unknown; code?: unknown; details?: unknown } }).error
        : undefined;
    const message =
      typeof errRecord?.message === 'string'
        ? errRecord.message
        : response.status === 401
          ? 'Требуется токен доступа ONECORE_API_TOKEN'
          : `Ошибка HTTP ${response.status}`;
    const code = typeof errRecord?.code === 'string' ? errRecord.code : undefined;
    throw new ApiError(message, response.status, code, errRecord?.details);
  }

  return parsed as T;
}

export function makeRequestId(prefix = 'ui'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}
