import type { ModuleManifest } from '../types.js';
import { ManifestValidationError } from '../errors.js';
import { loadDirectionRoutesFromConfig } from '../direction-registry/direction-registry.js';

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const idPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const capabilityAddressPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*@(?:0|[1-9]\d*)$/;
const validLifecycleHooks = new Set(['init', 'start', 'stop', 'health', 'recover']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';

export function validateManifest(input: unknown): asserts input is ModuleManifest {
  const issues: string[] = [];
  if (!isRecord(input)) throw new ManifestValidationError(['root must be an object']);

  const required = ['id', 'version', 'apiVersion', 'name', 'description', 'provides', 'permissions', 'resources'];
  const allowed = [
    ...required,
    'dependencies',
    'consumes',
    'publishes',
    'subscribes',
    'requiresPersistence',
    'direction',
    'lifecycle',
    'requires',
  ];

  for (const key of required) {
    if (!(key in input)) issues.push(`${key} is required`);
  }
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) issues.push(`${key} is not allowed`);
  }

  if ('requiresPersistence' in input && typeof input.requiresPersistence !== 'boolean') {
    issues.push('requiresPersistence must be a boolean');
  }

  if ('direction' in input) {
    if (!isString(input.direction) || !idPattern.test(input.direction)) {
      issues.push('direction must be a valid non-empty identifier');
    } else {
      const configuredDirections = Object.keys(loadDirectionRoutesFromConfig());
      if (configuredDirections.length > 0 && !configuredDirections.includes(input.direction)) {
        issues.push(`direction must be one of configured directions (${configuredDirections.join(', ')})`);
      }
    }
  }

  if ('lifecycle' in input) {
    if (
      !Array.isArray(input.lifecycle) ||
      input.lifecycle.some((item) => !isString(item) || !validLifecycleHooks.has(item)) ||
      new Set(input.lifecycle).size !== input.lifecycle.length
    ) {
      issues.push('lifecycle must be an array of unique hook names (init, start, stop, health, recover)');
    }
  }

  if (isString(input.id)) {
    if (!idPattern.test(input.id) || input.id.length < 2) {
      issues.push('id must be a valid module identifier');
    }
  } else {
    issues.push('id must be a string');
  }

  for (const key of ['version', 'apiVersion']) {
    if (!isString(input[key]) || !semver.test(input[key])) {
      issues.push(`${key} must be a SemVer version`);
    }
  }

  if (!isString(input.name) || input.name.length < 1 || input.name.length > 120) {
    issues.push('name must be a string of 1..120 characters');
  }
  if (!isString(input.description) || input.description.length > 2000) {
    issues.push('description must be a string of at most 2000 characters');
  }

  if ('dependencies' in input) {
    if (!Array.isArray(input.dependencies)) {
      issues.push('dependencies must be an array');
    } else {
      input.dependencies.forEach((item, i) => {
        if (
          !isRecord(item) ||
          Object.keys(item).some((k) => !['id', 'version', 'optional'].includes(k)) ||
          !isString(item.id) ||
          item.id.length < 2 ||
          !isString(item.version) ||
          item.version.length < 1 ||
          ('optional' in item && typeof item.optional !== 'boolean')
        ) {
          issues.push(`dependencies[${i}] must contain string id, version, and optional boolean only`);
        }
      });
    }
  }

  if (!Array.isArray(input.provides)) {
    issues.push('provides must be an array');
  } else {
    input.provides.forEach((item, i) => {
      if (!isRecord(item)) {
        issues.push(`provides[${i}] must be an object`);
        return;
      }
      const keys = Object.keys(item);
      const isLegacy = keys.every((k) => k === 'name' || k === 'version') && 'name' in item && 'version' in item;
      const isAddressForm = keys.every((k) => k === 'address' || k === 'contract') && 'address' in item && 'contract' in item;
      if (isLegacy) {
        if (!isString(item.name) || !item.name || !isString(item.version) || !semver.test(item.version)) {
          issues.push(`provides[${i}] must contain a non-empty name and SemVer version only`);
        }
      } else if (isAddressForm) {
        if (!isString(item.address) || !capabilityAddressPattern.test(item.address) || !isString(item.contract) || !item.contract) {
          issues.push(`provides[${i}] must contain a valid capability address and non-empty contract path`);
        }
      } else {
        issues.push(`provides[${i}] must contain either (name, version) or (address, contract)`);
      }
    });
  }

  if ('consumes' in input) {
    const value = input.consumes;
    if (!Array.isArray(value)) {
      issues.push('consumes must be an array');
    } else {
      value.forEach((item, i) => {
        if (
          !isRecord(item) ||
          Object.keys(item).some((k) => !['name', 'version'].includes(k)) ||
          !isString(item.name) ||
          !item.name ||
          !isString(item.version) ||
          !semver.test(item.version)
        ) {
          issues.push(`consumes[${i}] must contain a non-empty name and SemVer version only`);
        }
      });
    }
  }

  if ('requires' in input) {
    const value = input.requires;
    if (!Array.isArray(value)) {
      issues.push('requires must be an array');
    } else {
      value.forEach((item, i) => {
        if (
          !isRecord(item) ||
          Object.keys(item).some((k) => !['address', 'optional'].includes(k)) ||
          !isString(item.address) ||
          !capabilityAddressPattern.test(item.address) ||
          ('optional' in item && typeof item.optional !== 'boolean')
        ) {
          issues.push(`requires[${i}] must contain valid capability address and optional boolean only`);
        }
      });
    }
  }

  for (const key of ['publishes', 'subscribes']) {
    if (!(key in input)) continue;
    const value = input[key];
    if (!Array.isArray(value)) {
      issues.push(`${key} must be an array`);
    } else {
      value.forEach((item, i) => {
        if (!isRecord(item) || Object.keys(item).some((k) => k !== 'name') || !isString(item.name) || !item.name) {
          issues.push(`${key}[${i}] must contain a non-empty name only`);
        }
      });
    }
  }

  if (
    !Array.isArray(input.permissions) ||
    input.permissions.some((v) => !isString(v) || !v) ||
    new Set(input.permissions).size !== input.permissions.length
  ) {
    issues.push('permissions must be an array of unique non-empty strings');
  }

  const resources = input.resources;
  if (!isRecord(resources)) {
    issues.push('resources must be an object');
  } else {
    for (const key of Object.keys(resources)) {
      if (!['memoryMb', 'worker', 'isolation'].includes(key)) {
        issues.push(`resources.${key} is not allowed`);
      }
    }
    if (!Number.isInteger(resources.memoryMb) || (resources.memoryMb as number) < 1) {
      issues.push('resources.memoryMb must be a positive integer');
    }
    if ('worker' in resources && typeof resources.worker !== 'boolean') {
      issues.push('resources.worker must be a boolean');
    }
    if (!['shared', 'worker', 'process'].includes(String(resources.isolation))) {
      issues.push('resources.isolation must be shared, worker, or process');
    }
    for (const key of ['memoryMb', 'isolation']) {
      if (!(key in resources)) issues.push(`resources.${key} is required`);
    }
  }

  if (issues.length) throw new ManifestValidationError(issues);

  if (isRecord(resources) && resources.isolation === 'process' && typeof resources.memoryMb === 'number') {
    console.warn(
      `[manifest] Module "${String(input.id)}": resources.memoryMb (${resources.memoryMb}) is not enforced for isolation="process"; it applies only to isolation="worker".`,
    );
  }
}
