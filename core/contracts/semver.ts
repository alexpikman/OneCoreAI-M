export interface SemVer {
  major: bigint;
  minor: bigint;
  patch: bigint;
  prerelease: readonly (string | bigint)[];
  build: readonly string[];
}

export type SemVerComparison = -1 | 0 | 1;

export type CompatibilityFailureCode =
  | 'INVALID_VERSION'
  | 'MAJOR_MISMATCH'
  | 'REQUIRED_MINOR_UNAVAILABLE'
  | 'PRERELEASE_MISMATCH';

export type CompatibilityResult =
  | { compatible: true }
  | {
      compatible: false;
      code: CompatibilityFailureCode;
      message: string;
      requiredVersion: string;
      providedVersion: string;
    };

const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export function parseSemVer(version: string): SemVer {
  const match = SEMVER_PATTERN.exec(version);
  if (match === null) throw new TypeError(`Invalid SemVer version: ${version}`);

  const prereleaseText = match[4];
  const buildText = match[5];
  const prerelease = prereleaseText === undefined
    ? []
    : prereleaseText.split('.').map((identifier) => {
        if (/^\d+$/.test(identifier)) {
          if (identifier.length > 1 && identifier.startsWith('0')) {
            throw new TypeError(`Invalid numeric prerelease identifier: ${identifier}`);
          }
          return BigInt(identifier);
        }
        return identifier;
      });

  return {
    major: BigInt(match[1] as string),
    minor: BigInt(match[2] as string),
    patch: BigInt(match[3] as string),
    prerelease,
    build: buildText === undefined ? [] : buildText.split('.'),
  };
}

function compareIdentifier(a: string | bigint, b: string | bigint): SemVerComparison {
  if (typeof a === 'bigint' && typeof b === 'bigint') {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (typeof a === 'bigint') return -1;
  if (typeof b === 'bigint') return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareSemVer(a: SemVer, b: SemVer): SemVerComparison {
  for (const [left, right] of [
    [a.major, b.major],
    [a.minor, b.minor],
    [a.patch, b.patch],
  ] as const) {
    if (left !== right) return left < right ? -1 : 1;
  }

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const commonLength = Math.min(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < commonLength; index += 1) {
    const left = a.prerelease[index];
    const right = b.prerelease[index];
    if (left === undefined || right === undefined) continue;
    const comparison = compareIdentifier(left, right);
    if (comparison !== 0) return comparison;
  }
  if (a.prerelease.length === b.prerelease.length) return 0;
  return a.prerelease.length < b.prerelease.length ? -1 : 1;
}

export function checkContractCompatibility(
  requiredVersion: string,
  providedVersion: string,
): CompatibilityResult {
  let required: SemVer;
  let provided: SemVer;

  try {
    required = parseSemVer(requiredVersion);
    provided = parseSemVer(providedVersion);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Invalid SemVer version';
    return {
      compatible: false,
      code: 'INVALID_VERSION',
      message: reason,
      requiredVersion,
      providedVersion,
    };
  }

  if (required.major !== provided.major) {
    return incompatibility(
      'MAJOR_MISMATCH',
      `Required MAJOR ${required.major} does not match provided MAJOR ${provided.major}`,
      requiredVersion,
      providedVersion,
    );
  }

  const requiredIsPrerelease = required.prerelease.length > 0;
  const providedIsPrerelease = provided.prerelease.length > 0;
  if (requiredIsPrerelease !== providedIsPrerelease) {
    return incompatibility(
      'PRERELEASE_MISMATCH',
      'Prerelease contracts are compatible only with prerelease contracts; stable contracts are compatible only with stable contracts',
      requiredVersion,
      providedVersion,
    );
  }

  if (required.minor > provided.minor) {
    return incompatibility(
      'REQUIRED_MINOR_UNAVAILABLE',
      `Required MINOR ${required.minor} exceeds provided MINOR ${provided.minor}`,
      requiredVersion,
      providedVersion,
    );
  }

  return { compatible: true };
}

function incompatibility(
  code: CompatibilityFailureCode,
  message: string,
  requiredVersion: string,
  providedVersion: string,
): CompatibilityResult {
  return { compatible: false, code, message, requiredVersion, providedVersion };
}
