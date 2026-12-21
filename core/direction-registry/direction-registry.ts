import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DirectionEntry, DirectionRouteMap, TargetService } from './types.js';

const VALID_SERVICES: readonly TargetService[] = ['main', 'hub', 'builder', 'runtime'];

function isValidTargetService(value: unknown): value is TargetService {
  return typeof value === 'string' && VALID_SERVICES.includes(value as TargetService);
}

export function loadDirectionRoutesFromConfig(configPath = 'config/directions.json'): DirectionRouteMap {
  const candidates = [resolve(configPath), resolve('..', configPath)];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed: unknown = JSON.parse(readFileSync(candidate, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
      const result: Record<string, TargetService> = {};
      for (const [direction, service] of Object.entries(parsed)) {
        if (direction.trim().length > 0 && isValidTargetService(service)) {
          result[direction] = service;
        }
      }
      return result;
    } catch {
      continue;
    }
  }
  return {};
}

export class DirectionRegistry {
  private readonly routes = new Map<string, TargetService>();

  constructor(routes?: DirectionRouteMap) {
    const initial = routes ?? loadDirectionRoutesFromConfig();
    for (const [direction, service] of Object.entries(initial)) {
      if (direction.trim().length > 0 && isValidTargetService(service)) {
        this.routes.set(direction, service);
      }
    }
  }

  register(direction: string, targetService: TargetService): void {
    const key = direction.trim();
    if (key.length === 0) {
      throw new TypeError('Direction name must be a non-empty string');
    }
    if (!isValidTargetService(targetService)) {
      throw new TypeError(`Invalid target service for direction ${key}: ${String(targetService)}`);
    }
    this.routes.set(key, targetService);
  }

  isKnownDirection(direction: string): boolean {
    return this.routes.has(direction);
  }

  getTargetService(direction: string): TargetService | undefined {
    return this.routes.get(direction);
  }

  resolveTargetService(direction: string | undefined, fallback: TargetService = 'main'): TargetService {
    if (direction === undefined || direction.trim().length === 0) {
      return fallback;
    }
    return this.routes.get(direction) ?? fallback;
  }

  list(): DirectionEntry[] {
    return [...this.routes.entries()].map(([direction, targetService]) => ({
      direction,
      targetService,
    }));
  }

  toRecord(): Record<string, TargetService> {
    return Object.fromEntries(this.routes.entries());
  }
}
