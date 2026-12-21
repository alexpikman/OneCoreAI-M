import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { BootstrapConfig, ServicePorts } from '../types.js';
import { BootstrapError } from '../errors.js';

const DEFAULT_PORTS: ServicePorts = { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 };
const ENV_PORTS = {
  hub: 'HUB_PORT',
  mainServer: 'MAIN_SERVER_PORT',
  builder: 'BUILDER_PORT',
  runtime: 'RUNTIME_PORT'
} as const;

function parsePort(value: unknown, name: string): number {
  const port = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new BootstrapError(`${name} must be an integer between 1 and 65535`);
  }
  return port;
}

function resolvePorts(value: unknown): ServicePorts {
  if (value !== undefined && (typeof value !== 'object' || value === null || Array.isArray(value))) {
    throw new BootstrapError('ports must be an object');
  }
  const configured = (value ?? {}) as Record<string, unknown>;
  if (Object.keys(configured).some(key => !['hub', 'mainServer', 'builder', 'runtime'].includes(key))) {
    throw new BootstrapError('ports contains unknown properties');
  }

  return {
    hub: parsePort(process.env[ENV_PORTS.hub] ?? configured.hub ?? DEFAULT_PORTS.hub, ENV_PORTS.hub),
    mainServer: parsePort(process.env[ENV_PORTS.mainServer] ?? configured.mainServer ?? DEFAULT_PORTS.mainServer, ENV_PORTS.mainServer),
    builder: parsePort(process.env[ENV_PORTS.builder] ?? configured.builder ?? DEFAULT_PORTS.builder, ENV_PORTS.builder),
    runtime: parsePort(process.env[ENV_PORTS.runtime] ?? configured.runtime ?? DEFAULT_PORTS.runtime, ENV_PORTS.runtime)
  };
}

export async function loadBootstrapConfig(path: string): Promise<BootstrapConfig> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new BootstrapError(`Cannot read bootstrap config at ${path}`, { cause: error });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new BootstrapError('Bootstrap config must be an object');
  }

  const value = parsed as Record<string, unknown>;
  if (typeof value.manifestsDirectory !== 'string' || !value.manifestsDirectory) {
    throw new BootstrapError('manifestsDirectory must be a non-empty string');
  }
  if (typeof value.autoStart !== 'boolean') throw new BootstrapError('autoStart must be a boolean');
  if (Object.keys(value).some(key => !['manifestsDirectory', 'additionalManifestDirectories', 'pluginsDirectory', 'autoStart', 'ports', 'moduleConfigs'].includes(key))) {
    throw new BootstrapError('Bootstrap config contains unknown properties');
  }

  let additionalManifestDirectories: string[] | undefined;
  if (value.additionalManifestDirectories !== undefined) {
    if (!Array.isArray(value.additionalManifestDirectories) || value.additionalManifestDirectories.some(dir => typeof dir !== 'string' || !dir)) {
      throw new BootstrapError('additionalManifestDirectories must be an array of non-empty strings');
    }
    additionalManifestDirectories = value.additionalManifestDirectories.map(dir => resolve(dir));
  }

  let pluginsDirectory: string | undefined;
  if (value.pluginsDirectory !== undefined) {
    if (typeof value.pluginsDirectory !== 'string' || !value.pluginsDirectory) {
      throw new BootstrapError('pluginsDirectory must be a non-empty string');
    }
    pluginsDirectory = resolve(value.pluginsDirectory);
  }

  let moduleConfigs: Record<string, Record<string, unknown>> | undefined;
  if (value.moduleConfigs !== undefined) {
    if (typeof value.moduleConfigs !== 'object' || value.moduleConfigs === null || Array.isArray(value.moduleConfigs)) {
      throw new BootstrapError('moduleConfigs must be an object');
    }
    moduleConfigs = value.moduleConfigs as Record<string, Record<string, unknown>>;
  }

  return {
    manifestsDirectory: resolve(value.manifestsDirectory),
    ...(additionalManifestDirectories !== undefined ? { additionalManifestDirectories } : {}),
    ...(pluginsDirectory !== undefined ? { pluginsDirectory } : {}),
    autoStart: value.autoStart,
    ports: resolvePorts(value.ports),
    ...(moduleConfigs !== undefined ? { moduleConfigs } : {}),
  };
}
