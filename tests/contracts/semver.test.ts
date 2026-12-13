import test from 'node:test';
import assert from 'node:assert/strict';
import { checkContractCompatibility, compareSemVer, parseSemVer } from '../../core/contracts/semver.js';

test('rejects MAJOR mismatches', () => {
  const result = checkContractCompatibility('2.0.0', '1.9.9');
  assert.equal(result.compatible, false);
  if (!result.compatible) assert.equal(result.code, 'MAJOR_MISMATCH');
});

test('rejects a required MINOR above the provided MINOR', () => {
  const result = checkContractCompatibility('1.4.0', '1.3.9');
  assert.equal(result.compatible, false);
  if (!result.compatible) assert.equal(result.code, 'REQUIRED_MINOR_UNAVAILABLE');
});

test('accepts lower or equal required MINOR and ignores PATCH differences', () => {
  assert.deepEqual(checkContractCompatibility('1.2.99', '1.3.0'), { compatible: true });
  assert.deepEqual(checkContractCompatibility('1.3.0', '1.3.1'), { compatible: true });
  assert.deepEqual(checkContractCompatibility('1.3.1', '1.3.0'), { compatible: true });
});

test('requires prerelease and stable versions to match their release class', () => {
  const stableToPrerelease = checkContractCompatibility('1.2.0', '1.2.0-beta.1');
  const prereleaseToStable = checkContractCompatibility('1.2.0-alpha', '1.2.0');
  assert.equal(stableToPrerelease.compatible, false);
  assert.equal(prereleaseToStable.compatible, false);
  if (!stableToPrerelease.compatible) assert.equal(stableToPrerelease.code, 'PRERELEASE_MISMATCH');
  if (!prereleaseToStable.compatible) assert.equal(prereleaseToStable.code, 'PRERELEASE_MISMATCH');
  assert.deepEqual(checkContractCompatibility('1.2.0-alpha.1', '1.2.9-beta.2'), { compatible: true });
});

test('parses SemVer prerelease and build metadata and compares precedence', () => {
  assert.equal(compareSemVer(parseSemVer('1.0.0-alpha.2'), parseSemVer('1.0.0-alpha.10')), -1);
  assert.equal(compareSemVer(parseSemVer('1.0.0+build.1'), parseSemVer('1.0.0+build.2')), 0);
  assert.equal(compareSemVer(parseSemVer('1.0.0-alpha'), parseSemVer('1.0.0')), -1);
});

test('rejects malformed SemVer strings', () => {
  for (const version of ['1', '1.2', '01.2.3', '1.02.3', '1.2.03', '1.2.3-01', 'v1.2.3', '1.2.3-']) {
    assert.throws(() => parseSemVer(version), TypeError);
  }
  const result = checkContractCompatibility('not-semver', '1.0.0');
  assert.equal(result.compatible, false);
  if (!result.compatible) assert.equal(result.code, 'INVALID_VERSION');
});
