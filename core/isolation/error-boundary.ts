import { createContractError, normalizeContractError } from '../contracts/errors.js';
import type { ContractError } from '../contracts/types.js';

export type BoundaryResult<T> =
  | { ok: true; value: T; latencyMs: number }
  | { ok: false; error: ContractError; latencyMs: number };

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetTimeoutMs?: number;
  halfOpenMaxInFlight?: number;
}

export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly halfOpenMaxInFlight: number;
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenInFlight = 0;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.resetTimeoutMs = options.resetTimeoutMs ?? 10_000;
    this.halfOpenMaxInFlight = options.halfOpenMaxInFlight ?? 1;
    if (!Number.isInteger(this.failureThreshold) || this.failureThreshold <= 0) {
      throw new TypeError('failureThreshold must be a positive integer');
    }
    if (!Number.isInteger(this.resetTimeoutMs) || this.resetTimeoutMs <= 0) {
      throw new TypeError('resetTimeoutMs must be a positive integer');
    }
    if (!Number.isInteger(this.halfOpenMaxInFlight) || this.halfOpenMaxInFlight <= 0) {
      throw new TypeError('halfOpenMaxInFlight must be a positive integer');
    }
  }

  getState(now = Date.now()): CircuitState {
    if (this.state === 'open' && now - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'half-open';
      this.halfOpenInFlight = 0;
    }
    return this.state;
  }

  allowRequest(now = Date.now()): boolean {
    const current = this.getState(now);
    if (current === 'open') return false;
    if (current === 'half-open') {
      return this.halfOpenInFlight < this.halfOpenMaxInFlight;
    }
    return true;
  }

  acquire(now = Date.now()): boolean {
    if (!this.allowRequest(now)) return false;
    if (this.state === 'half-open') {
      this.halfOpenInFlight += 1;
    }
    return true;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.halfOpenInFlight = 0;
    this.state = 'closed';
  }

  recordFailure(now = Date.now()): void {
    this.consecutiveFailures += 1;
    if (this.state === 'half-open') {
      this.halfOpenInFlight = Math.max(0, this.halfOpenInFlight - 1);
      this.state = 'open';
      this.openedAt = now;
      return;
    }
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = now;
    }
  }

  reset(): void {
    this.consecutiveFailures = 0;
    this.halfOpenInFlight = 0;
    this.state = 'closed';
    this.openedAt = 0;
  }
}

export interface ErrorBoundaryOptions {
  target: string;
  timeoutMs?: number;
  breaker?: CircuitBreaker;
  signal?: AbortSignal;
}

export async function runWithBoundary<T>(
  operation: (signal: AbortSignal) => Promise<T> | T,
  options: ErrorBoundaryOptions,
): Promise<BoundaryResult<T>> {
  const started = performance.now();
  const breaker = options.breaker;

  if (breaker !== undefined && !breaker.acquire()) {
    return {
      ok: false,
      latencyMs: performance.now() - started,
      error: createContractError('CAPABILITY_UNAVAILABLE', `Circuit breaker is open for ${options.target}`, {
        retryable: true,
        target: options.target,
      }),
    };
  }

  const controller = new AbortController();
  const onExternalAbort = (): void => {
    controller.abort(options.signal?.reason);
  };
  if (options.signal !== undefined) {
    if (options.signal.aborted) {
      controller.abort(options.signal.reason);
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timeoutMs = options.timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const task = Promise.resolve().then(() => operation(controller.signal));
    const value = timeoutMs === undefined
      ? await task
      : await Promise.race([
          task,
          new Promise<T>((_resolve, reject) => {
            timer = setTimeout(() => {
              const timeoutError = createContractError('TIMEOUT', `Boundary call timed out after ${timeoutMs}ms`, {
                retryable: true,
                target: options.target,
              });
              controller.abort(timeoutError);
              reject(timeoutError);
            }, timeoutMs);
          }),
        ]);
    breaker?.recordSuccess();
    return { ok: true, value, latencyMs: performance.now() - started };
  } catch (error) {
    breaker?.recordFailure();
    return {
      ok: false,
      latencyMs: performance.now() - started,
      error: normalizeContractError(error, { target: options.target }),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (options.signal !== undefined) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
