import { createContractError, normalizeContractError } from '../contracts/errors.js';
import type { ContractError } from '../contracts/types.js';

export type BoundaryResult<T> =
  | { ok: true; value: T; latencyMs: number }
  | { ok: false; error: ContractError; latencyMs: number };

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetTimeoutMs?: number;
}

export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.resetTimeoutMs = options.resetTimeoutMs ?? 10_000;
    if (!Number.isInteger(this.failureThreshold) || this.failureThreshold <= 0) {
      throw new TypeError('failureThreshold must be a positive integer');
    }
    if (!Number.isInteger(this.resetTimeoutMs) || this.resetTimeoutMs <= 0) {
      throw new TypeError('resetTimeoutMs must be a positive integer');
    }
  }

  getState(now = Date.now()): CircuitState {
    if (this.state === 'open' && now - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'half-open';
    }
    return this.state;
  }

  allowRequest(now = Date.now()): boolean {
    return this.getState(now) !== 'open';
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.state = 'closed';
  }

  recordFailure(now = Date.now()): void {
    this.consecutiveFailures += 1;
    if (this.state === 'half-open' || this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = now;
    }
  }

  reset(): void {
    this.consecutiveFailures = 0;
    this.state = 'closed';
    this.openedAt = 0;
  }
}

export interface ErrorBoundaryOptions {
  target: string;
  timeoutMs?: number;
  breaker?: CircuitBreaker;
}

export async function runWithBoundary<T>(
  operation: () => Promise<T> | T,
  options: ErrorBoundaryOptions,
): Promise<BoundaryResult<T>> {
  const started = performance.now();
  const breaker = options.breaker;

  if (breaker !== undefined && !breaker.allowRequest()) {
    return {
      ok: false,
      latencyMs: performance.now() - started,
      error: createContractError('CAPABILITY_UNAVAILABLE', `Circuit breaker is open for ${options.target}`, {
        retryable: true,
        target: options.target,
      }),
    };
  }

  const timeoutMs = options.timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const task = Promise.resolve().then(operation);
    const value = timeoutMs === undefined
      ? await task
      : await Promise.race([
          task,
          new Promise<T>((_resolve, reject) => {
            timer = setTimeout(() => {
              reject(createContractError('TIMEOUT', `Boundary call timed out after ${timeoutMs}ms`, {
                retryable: true,
                target: options.target,
              }));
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
  }
}
