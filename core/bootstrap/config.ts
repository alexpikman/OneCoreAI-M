import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { BootstrapConfig } from '../types.js';
import { BootstrapError } from '../errors.js';
export async function loadBootstrapConfig(path: string): Promise<BootstrapConfig> {
 let parsed: unknown; try { parsed = JSON.parse(await readFile(path, 'utf8')); } catch (error) { throw new BootstrapError(`Cannot read bootstrap config at ${path}`, { cause: error }); }
 if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new BootstrapError('Bootstrap config must be an object');
 const value = parsed as Record<string, unknown>; if (typeof value.manifestsDirectory !== 'string' || !value.manifestsDirectory) throw new BootstrapError('manifestsDirectory must be a non-empty string'); if (typeof value.autoStart !== 'boolean') throw new BootstrapError('autoStart must be a boolean'); if (Object.keys(value).some(k => !['manifestsDirectory','autoStart'].includes(k))) throw new BootstrapError('Bootstrap config contains unknown properties');
 return { manifestsDirectory: resolve(value.manifestsDirectory), autoStart: value.autoStart };
}
