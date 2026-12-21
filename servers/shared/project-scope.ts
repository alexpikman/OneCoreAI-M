import { createHmac, timingSafeEqual } from 'node:crypto';

export interface ProjectScopeClaims {
  version: 1;
  userId: string;
  projectId: string;
  role: 'owner';
  issuedAt: number;
  expiresAt: number;
}

export function signProjectScope(
  scope: Omit<ProjectScopeClaims, 'version' | 'issuedAt' | 'expiresAt'>,
  secret: string,
  now = Date.now(),
): string {
  if (secret.length < 32) throw new Error('ONECORE_INTERNAL_SECRET must contain at least 32 characters');
  const claims: ProjectScopeClaims = {
    version: 1,
    ...scope,
    issuedAt: now,
    expiresAt: now + 60_000,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return payload + '.' + signature;
}

export function verifyProjectScope(
  token: string,
  secret: string,
  now = Date.now(),
): ProjectScopeClaims | undefined {
  if (secret.length < 32 || token.length > 4096) return undefined;
  const separator = token.indexOf('.');
  if (separator <= 0 || separator !== token.lastIndexOf('.')) return undefined;
  const payload = token.slice(0, separator);
  const supplied = Buffer.from(token.slice(separator + 1));
  const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('base64url'));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<ProjectScopeClaims>;
    if (claims.version !== 1 || typeof claims.userId !== 'string' || !claims.userId ||
        typeof claims.projectId !== 'string' || !claims.projectId || claims.role !== 'owner' ||
        typeof claims.issuedAt !== 'number' || typeof claims.expiresAt !== 'number' ||
        claims.issuedAt > now + 5_000 || claims.expiresAt <= now ||
        claims.expiresAt - claims.issuedAt > 60_000) return undefined;
    return claims as ProjectScopeClaims;
  } catch {
    return undefined;
  }
}
