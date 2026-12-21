import type { ModuleManifest } from '../types.js';
import { DependencyError } from '../errors.js';
interface Version { major: number; minor: number; patch: number }
function parseVersion(value: string): Version | undefined { const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)/.exec(value); return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) } : undefined; }
function compare(a: Version, b: Version): number { return a.major-b.major || a.minor-b.minor || a.patch-b.patch; }
export function satisfiesVersion(version: string, range: string): boolean {
 const actual = parseVersion(version); if (!actual) return false; if (range === '*' || range === 'x') return true;
 const alternatives = range.split('||').map(s => s.trim());
 return alternatives.some(part => { if (!part) return false; const terms = part.split(/\s+/); return terms.every(term => { const match = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(term); if (!match) return false; const op = match[1] ?? '='; const expected = parseVersion(match[2]!); if (!expected) return false; const cmp = compare(actual, expected);
 if (op === '^') return cmp >= 0 && (expected.major > 0 ? actual.major === expected.major : expected.minor > 0 ? actual.major === 0 && actual.minor === expected.minor : actual.major === 0 && actual.minor === 0 && actual.patch === expected.patch);
 if (op === '~') return cmp >= 0 && actual.major === expected.major && actual.minor === expected.minor;
 if (op === '>=') return cmp >= 0; if (op === '<=') return cmp <= 0; if (op === '>') return cmp > 0; if (op === '<') return cmp < 0; return cmp === 0; }); });
}
/**
 * @deprecated Use `planModuleLaunch` from `./dependency-plan.js` for new launch planning
 * (it supports optional dependencies, degradation states, and failure propagation).
 * `satisfiesVersion` remains the shared version-range helper.
 */
export function resolveDependencyOrder(manifests: ModuleManifest[]): ModuleManifest[] {
 const byId = new Map<string, ModuleManifest>(); for (const manifest of manifests) { if (byId.has(manifest.id)) throw new DependencyError(`Duplicate module id: ${manifest.id}`); byId.set(manifest.id, manifest); }
 const indegree = new Map<string, number>(); const dependents = new Map<string, string[]>();
 for (const manifest of manifests) { indegree.set(manifest.id, 0); dependents.set(manifest.id, []); }
 for (const manifest of manifests) for (const dependency of manifest.dependencies ?? []) { const target = byId.get(dependency.id); if (!target) throw new DependencyError(`Module ${manifest.id} requires missing dependency ${dependency.id}`); if (!satisfiesVersion(target.version, dependency.version)) throw new DependencyError(`Module ${manifest.id} requires ${dependency.id}@${dependency.version}, found ${target.version}`); indegree.set(manifest.id, indegree.get(manifest.id)! + 1); dependents.get(dependency.id)!.push(manifest.id); }
 const ready = manifests.filter(m => indegree.get(m.id) === 0).map(m => m.id); const ordered: ModuleManifest[] = [];
 while (ready.length) { const id = ready.shift()!; ordered.push(byId.get(id)!); for (const dependent of dependents.get(id)!) { const next = indegree.get(dependent)! - 1; indegree.set(dependent, next); if (next === 0) ready.push(dependent); } }
 if (ordered.length !== manifests.length) throw new DependencyError('Module dependency cycle detected'); return ordered;
}
