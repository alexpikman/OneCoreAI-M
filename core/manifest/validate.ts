import type { ModuleManifest } from '../types.js';
import { ManifestValidationError } from '../errors.js';
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const idPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === 'string';
export function validateManifest(input: unknown): asserts input is ModuleManifest {
 const issues: string[] = [];
 if (!isRecord(input)) throw new ManifestValidationError(['root must be an object']);
 const required = ['id','version','apiVersion','name','description','dependencies','provides','consumes','publishes','subscribes','permissions','resources'];
 const allowed = [...required, 'requiresPersistence'];
 for (const key of required) if (!(key in input)) issues.push(`${key} is required`);
 for (const key of Object.keys(input)) if (!allowed.includes(key)) issues.push(`${key} is not allowed`);
 if ('requiresPersistence' in input && typeof input.requiresPersistence !== 'boolean') issues.push('requiresPersistence must be a boolean');
 if (string(input.id)) { if (!idPattern.test(input.id) || input.id.length < 2) issues.push('id must be a valid module identifier'); } else issues.push('id must be a string');
 for (const key of ['version','apiVersion']) if (!string(input[key]) || !semver.test(input[key])) issues.push(`${key} must be a SemVer version`);
 if (!string(input.name) || input.name.length < 1 || input.name.length > 120) issues.push('name must be a string of 1..120 characters');
 if (!string(input.description) || input.description.length > 2000) issues.push('description must be a string of at most 2000 characters');
 if (!Array.isArray(input.dependencies)) issues.push('dependencies must be an array');
 else input.dependencies.forEach((item, i) => { if (!isRecord(item) || Object.keys(item).some(k => !['id','version','optional'].includes(k)) || !string(item.id) || item.id.length < 2 || !string(item.version) || item.version.length < 1 || ('optional' in item && typeof item.optional !== 'boolean')) issues.push(`dependencies[${i}] must contain string id, version, and optional boolean only`); });
 for (const key of ['provides','consumes']) { const value = input[key]; if (!Array.isArray(value)) issues.push(`${key} must be an array`); else value.forEach((item, i) => { if (!isRecord(item) || Object.keys(item).some(k => !['name','version'].includes(k)) || !string(item.name) || !item.name || !string(item.version) || !semver.test(item.version)) issues.push(`${key}[${i}] must contain a non-empty name and SemVer version only`); }); }
 for (const key of ['publishes','subscribes']) { const value = input[key]; if (!Array.isArray(value)) issues.push(`${key} must be an array`); else value.forEach((item, i) => { if (!isRecord(item) || Object.keys(item).some(k => k !== 'name') || !string(item.name) || !item.name) issues.push(`${key}[${i}] must contain a non-empty name only`); }); }
 if (!Array.isArray(input.permissions) || input.permissions.some(v => !string(v) || !v) || new Set(input.permissions).size !== input.permissions.length) issues.push('permissions must be an array of unique non-empty strings');
 const resources = input.resources;
 if (!isRecord(resources)) issues.push('resources must be an object');
 else { for (const key of Object.keys(resources)) if (!['memoryMb','worker','isolation'].includes(key)) issues.push(`resources.${key} is not allowed`); if (!Number.isInteger(resources.memoryMb) || (resources.memoryMb as number) < 1) issues.push('resources.memoryMb must be a positive integer'); if (typeof resources.worker !== 'boolean') issues.push('resources.worker must be a boolean'); if (!['shared','worker','process'].includes(String(resources.isolation))) issues.push('resources.isolation must be shared, worker, or process'); for (const key of ['memoryMb','worker','isolation']) if (!(key in resources)) issues.push(`resources.${key} is required`); }
 if (issues.length) throw new ManifestValidationError(issues);
 if (isRecord(resources) && resources.isolation === 'process' && typeof resources.memoryMb === 'number') {
  console.warn(`[manifest] Module "${String(input.id)}": resources.memoryMb (${resources.memoryMb}) is not enforced for isolation="process"; it applies only to isolation="worker".`);
 }
}
