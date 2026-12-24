import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const PASSWORD_BYTES = 64;
const MAX_BODY_BYTES = 1024 * 1024;

interface UserRecord {
  id: string;
  username: string;
  passwordSalt: string;
  passwordHash: string;
  roles: string[];
  createdAt: string;
}
interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}
interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}
interface EntityRecord {
  id: string;
  type: string;
  data: unknown;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
interface PlacementRecord {
  id: string;
  entityId: string;
  parentId: string | null;
  region: string;
  position: number;
  overrides: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
interface ProjectData {
  project: ProjectRecord;
  entities: EntityRecord[];
  placements: PlacementRecord[];
}
interface PlatformDatabase {
  version: 1;
  users: UserRecord[];
  sessions: SessionRecord[];
  projects: ProjectData[];
}
interface AuthenticatedUser {
  id: string;
  username: string;
  roles: readonly string[];
}
export interface ProjectScope {
  readonly userId: string;
  readonly projectId: string;
  readonly role: 'owner';
  readonly issuedAt: number;
}

const EMPTY_DATABASE: PlatformDatabase = { version: 1, users: [], sessions: [], projects: [] };
const LOCAL_WORKSPACE_USER: AuthenticatedUser = { id: 'local-workspace', username: 'workspace', roles: ['admin'] };

function send(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.end(JSON.stringify(body));
}
function headerString(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers?.[name];
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
}
function readCookie(request: IncomingMessage, name: string): string | undefined {
  const header = headerString(request, 'cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) { try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return undefined; } }
  }
  return undefined;
}
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let body = '';
    let settled = false;
    request.on('data', chunk => {
      if (settled) return;
      body += chunk.toString();
      if (body.length > MAX_BODY_BYTES) {
        settled = true;
        reject(new TypeError('Request body is too large'));
      }
    });
    request.on('error', error => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    request.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new TypeError('Request body must be an object');
        resolve(parsed as Record<string, unknown>);
      } catch (error) {
        reject(error);
      }
    });
  });
}
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
function verifyPassword(password: string, salt: string, expected: string): boolean {
  const actual = scryptSync(password, salt, PASSWORD_BYTES);
  const stored = Buffer.from(expected, 'hex');
  return stored.length === actual.length && timingSafeEqual(actual, stored);
}
function safeEqualText(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
function validName(value: unknown, field: string, max = 120): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    throw new TypeError(field + ' must be a non-empty string of at most ' + max + ' characters');
  }
  return value.trim();
}
function plainObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError(field + ' must be an object');
  return value as Record<string, unknown>;
}
function wouldCreatePlacementCycle(placements: readonly PlacementRecord[], placementId: string, parentId: string | null): boolean {
  const visited = new Set<string>();
  let current = parentId;
  while (current !== null) {
    if (current === placementId || visited.has(current)) return true;
    visited.add(current);
    current = placements.find(item => item.id === current)?.parentId ?? null;
  }
  return false;
}

function isSafeOrigin(request: IncomingMessage, trustedOrigins: ReadonlySet<string>, trustedBuilderPort?: number): boolean {
  const origin = headerString(request, 'origin');
  if (origin === undefined) return true;
  const host = headerString(request, 'host');
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.host.toLowerCase() === host.toLowerCase() || trustedOrigins.has(parsed.origin)) return true;
    if (trustedBuilderPort === undefined || parsed.protocol !== 'http:') return false;
    const requestHost = new URL('http://' + host).hostname.toLowerCase();
    return parsed.hostname.toLowerCase() === requestHost && parsed.port === String(trustedBuilderPort);
  } catch {
    return false;
  }
}

/** Main-owned identity, project data, and placement store. Builder never receives browser credentials. */
export class MainProjectPlatform {
  private database: PlatformDatabase = { ...EMPTY_DATABASE, users: [], sessions: [], projects: [] };
  private readonly lockPath: string | undefined;
  private locked = false;
  private readonly loginFailures = new Map<string, { count: number; resetAt: number }>();
  private readonly trustedOrigins: ReadonlySet<string>;

  constructor(
    private readonly storagePath?: string,
    trustedOrigins: readonly string[] = [],
    private readonly trustedBuilderPort?: number,
  ) {
    this.trustedOrigins = new Set(trustedOrigins);
    this.lockPath = storagePath === undefined ? undefined : storagePath + '.lock';
    if (storagePath !== undefined) {
      mkdirSync(dirname(storagePath), { recursive: true });
      this.acquireLock();
      try {
        if (existsSync(storagePath)) {
          const parsed = JSON.parse(readFileSync(storagePath, 'utf8')) as PlatformDatabase;
          if (parsed?.version !== 1 || !Array.isArray(parsed.users) || !Array.isArray(parsed.sessions) || !Array.isArray(parsed.projects)) {
            throw new Error('Unsupported or invalid Main project platform database');
          }
          this.database = parsed;
        }
        this.pruneSessions();
      } catch (error) {
        this.close();
        throw error;
      }
    }
  }

  initialize(): void {
    if (this.database.users.length > 0) return;
    const username = process.env.ONECORE_ADMIN_USERNAME?.trim();
    const password = process.env.ONECORE_ADMIN_PASSWORD;
    if (!username && !password) return;
    if (!username || username.length > 80 || !password || password.length < 12 || password.length > 256) {
      throw new Error('ONECORE_ADMIN_USERNAME and ONECORE_ADMIN_PASSWORD (username up to 80 characters, password 12-256 characters) must both be configured');
    }
    const salt = randomBytes(16).toString('hex');
    this.database.users.push({
      id: randomUUID(), username, passwordSalt: salt,
      passwordHash: scryptSync(password, salt, PASSWORD_BYTES).toString('hex'),
      roles: ['admin'], createdAt: new Date().toISOString(),
    });
    this.persist();
  }

  close(): void {
    if (!this.locked || this.lockPath === undefined) return;
    this.locked = false;
    try { unlinkSync(this.lockPath); } catch {}
  }

  isOpenWorkspaceMode(): boolean {
    if (this.database.users.length > 0) return false;
    if (process.env.ONECORE_REQUIRE_AUTH === 'true') return false;
    if (process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN?.trim()) return false;
    if (process.env.ONECORE_ADMIN_USERNAME?.trim() || process.env.ONECORE_ADMIN_PASSWORD) return false;
    return true;
  }

  getAuthenticatedUser(request: IncomingMessage): AuthenticatedUser | undefined {
    const user = this.authenticate(request);
    if (user !== undefined) return user;
    return this.isOpenWorkspaceMode() ? LOCAL_WORKSPACE_USER : undefined;
  }

  isTrustedBrowserRequest(request: IncomingMessage): boolean {
    return isSafeOrigin(request, this.trustedOrigins, this.trustedBuilderPort);
  }

  resolveProjectScope(request: IncomingMessage, projectId: string): ProjectScope | undefined {
    const user = this.getAuthenticatedUser(request);
    if (!user) return undefined;
    const project = this.database.projects.find(item => item.project.id === projectId && item.project.ownerId === user.id);
    if (!project) return undefined;
    return { userId: user.id, projectId, role: 'owner', issuedAt: Date.now() };
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const method = request.method ?? 'GET';
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (!pathname.startsWith('/api/auth/') && pathname !== '/api/auth' && !pathname.startsWith('/api/projects')) return false;

    if (pathname === '/api/auth/status' && method === 'GET') {
      const openAccess = this.isOpenWorkspaceMode();
      const authenticated = this.getAuthenticatedUser(request) !== undefined;
      send(response, 200, { configured: this.database.users.length > 0 || openAccess, session: authenticated, openAccess });
      return true;
    }
    if (pathname === '/api/auth/bootstrap' && method === 'POST') {
      if (this.database.users.length > 0) { send(response, 409, { error: 'Initial administrator already exists' }); return true; }
      const bootstrapToken = process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN;
      if (!bootstrapToken) { send(response, 503, { error: 'Administrator bootstrap is not configured' }); return true; }
      if (!isSafeOrigin(request, this.trustedOrigins, this.trustedBuilderPort)) { await readBody(request).catch(() => undefined); send(response, 403, { error: 'Origin check failed' }); return true; }
      try {
        const body = await readBody(request);
        const supplied = typeof body.bootstrapToken === 'string' ? body.bootstrapToken : '';
        if (!safeEqualText(supplied, bootstrapToken)) { send(response, 401, { error: 'Invalid bootstrap token' }); return true; }
        const username = validName(body.username, 'username', 80);
        const password = typeof body.password === 'string' ? body.password : '';
        if (password.length < 12 || password.length > 256) throw new TypeError('password must contain at least 12 characters');
        const salt = randomBytes(16).toString('hex');
        const user: UserRecord = {
          id: randomUUID(), username, passwordSalt: salt,
          passwordHash: scryptSync(password, salt, PASSWORD_BYTES).toString('hex'),
          roles: ['admin'], createdAt: new Date().toISOString(),
        };
        this.database.users.push(user);
        this.persist();
        this.createSession(user, request, response);
        send(response, 201, { user: this.publicUser(user) });
      } catch (error) { send(response, 400, { error: error instanceof Error ? error.message : 'Invalid bootstrap request' }); }
      return true;
    }
    if (pathname === '/api/auth/login' && method === 'POST') {
      if (!isSafeOrigin(request, this.trustedOrigins, this.trustedBuilderPort)) { send(response, 403, { error: 'Origin check failed' }); return true; }
      const clientKey = request.socket?.remoteAddress ?? 'unknown';
      const attempts = this.loginFailures.get(clientKey);
      if (attempts && attempts.resetAt > Date.now() && attempts.count >= 8) {
        send(response, 429, { error: 'Too many login attempts. Try again later.' });
        return true;
      }
      try {
        const body = await readBody(request);
        const username = validName(body.username, 'username', 80);
        const password = typeof body.password === 'string' ? body.password : '';
        if (password.length > 256) throw new TypeError('password must be at most 256 characters');
        const user = this.database.users.find(item => item.username.toLowerCase() === username.toLowerCase());
        const passwordValid = user
          ? verifyPassword(password, user.passwordSalt, user.passwordHash)
          : verifyPassword(password, '00000000000000000000000000000000', '00'.repeat(PASSWORD_BYTES));
        if (!user || !passwordValid) {
          const current = this.loginFailures.get(clientKey);
          const next = !current || current.resetAt <= Date.now()
            ? { count: 1, resetAt: Date.now() + 15 * 60 * 1000 }
            : { count: current.count + 1, resetAt: current.resetAt };
          this.loginFailures.set(clientKey, next);
          send(response, 401, { error: 'Invalid username or password' }); return true;
        }
        this.loginFailures.delete(clientKey);
        this.createSession(user, request, response);
        send(response, 200, { user: this.publicUser(user) });
      } catch (error) { send(response, 400, { error: error instanceof Error ? error.message : 'Invalid login request' }); }
      return true;
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      if (!isSafeOrigin(request, this.trustedOrigins, this.trustedBuilderPort)) { send(response, 403, { error: 'Origin check failed' }); return true; }
      const token = readCookie(request, 'onecore_session');
      if (token) this.database.sessions = this.database.sessions.filter(session => session.tokenHash !== hashToken(token));
      this.persist();
      this.clearCookie(response, request);
      send(response, 200, { ok: true });
      return true;
    }
    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = this.getAuthenticatedUser(request);
      if (!user) { send(response, 401, { error: 'Authentication required' }); return true; }
      send(response, 200, { user, openAccess: this.isOpenWorkspaceMode() });
      return true;
    }
    if (pathname.startsWith('/api/auth/')) { send(response, 404, { error: 'Not found' }); return true; }

    const user = this.getAuthenticatedUser(request);
    if (!user) { send(response, 401, { error: 'Authentication required' }); return true; }
    if (method !== 'GET' && !isSafeOrigin(request, this.trustedOrigins, this.trustedBuilderPort)) { await readBody(request).catch(() => undefined); send(response, 403, { error: 'Origin check failed' }); return true; }
    try {
      if (pathname === '/api/projects' && method === 'GET') {
        const projects = this.database.projects.filter(item => item.project.ownerId === user.id).map(item => item.project);
        send(response, 200, { projects }); return true;
      }
      if (pathname === '/api/projects' && method === 'POST') {
        const body = await readBody(request);
        const now = new Date().toISOString();
        const project: ProjectRecord = {
          id: randomUUID(), name: validName(body.name, 'name'),
          description: typeof body.description === 'string' ? body.description.slice(0, 2000) : '',
          ownerId: user.id, createdAt: now, updatedAt: now,
        };
        const projectData: ProjectData = { project, entities: [], placements: [] };
        let scaffolded = false;
        if (body.scaffoldHome === true) {
          this.scaffoldHomeForProject(projectData);
          scaffolded = true;
        }
        this.database.projects.push(projectData);
        this.persist();
        send(response, 201, { project, ...(scaffolded ? { homeScaffolded: true } : {}) }); return true;
      }
      const match = pathname.match(/^\/api\/projects\/([0-9a-f-]{36})(?:\/(scaffold-home|entities|placements)(?:\/([0-9a-f-]{36}))?)?$/i);
      if (!match) { send(response, 404, { error: 'Not found' }); return true; }
      const projectData = this.database.projects.find(item => item.project.id === match[1] && item.project.ownerId === user.id);
      if (!projectData) { send(response, 404, { error: 'Project not found' }); return true; }
      const collection = match[2];
      const recordId = match[3];
      if (!collection && method === 'GET') { send(response, 200, { project: projectData.project }); return true; }
      if (collection === 'scaffold-home' && method === 'POST' && !recordId) {
        const body: Record<string, unknown> = await readBody(request).catch(() => ({}));
        const force = body.force === true;
        if (!force && projectData.placements.length > 0) {
          send(response, 200, {
            created: false,
            entitiesCount: projectData.entities.length,
            placementsCount: projectData.placements.length,
          });
          return true;
        }
        const created = this.scaffoldHomeForProject(projectData);
        this.persist();
        send(response, 201, {
          created: true,
          entitiesCount: projectData.entities.length,
          placementsCount: projectData.placements.length,
          createdEntities: created.entities.length,
          createdPlacements: created.placements.length,
        });
        return true;
      }
      if (!collection && method === 'PATCH') {
        const body = await readBody(request);
        if (body.name !== undefined) projectData.project.name = validName(body.name, 'name');
        if (body.description !== undefined) {
          if (typeof body.description !== 'string') throw new TypeError('description must be a string');
          projectData.project.description = body.description.slice(0, 2000);
        }
        projectData.project.updatedAt = new Date().toISOString();
        this.persist(); send(response, 200, { project: projectData.project }); return true;
      }
      if (!collection && method === 'DELETE') {
        this.database.projects = this.database.projects.filter(item => item !== projectData);
        this.persist(); send(response, 200, { deleted: true }); return true;
      }
      if (collection === 'entities' && method === 'GET' && !recordId) {
        send(response, 200, { entities: projectData.entities }); return true;
      }
      if (collection === 'entities' && method === 'POST' && !recordId) {
        const body = await readBody(request);
        const now = new Date().toISOString();
        const entity: EntityRecord = {
          id: randomUUID(), type: validName(body.type, 'type', 80),
          data: body.data ?? null, configuration: plainObject(body.configuration ?? {}, 'configuration'),
          createdAt: now, updatedAt: now,
        };
        projectData.entities.push(entity); projectData.project.updatedAt = now;
        this.persist(); send(response, 201, { entity }); return true;
      }
      if (collection === 'entities' && method === 'DELETE' && recordId) {
        if (projectData.placements.some(item => item.entityId === recordId)) {
          send(response, 409, { error: 'Entity is still referenced by placements' }); return true;
        }
        const count = projectData.entities.length;
        projectData.entities = projectData.entities.filter(item => item.id !== recordId);
        if (projectData.entities.length === count) { send(response, 404, { error: 'Entity not found' }); return true; }
        projectData.project.updatedAt = new Date().toISOString();
        this.persist(); send(response, 200, { deleted: true }); return true;
      }
      if (collection === 'entities' && method === 'PATCH' && recordId) {
        const entity = projectData.entities.find(item => item.id === recordId);
        if (!entity) { send(response, 404, { error: 'Entity not found' }); return true; }
        const body = await readBody(request);
        if (body.type !== undefined) entity.type = validName(body.type, 'type', 80);
        if (body.data !== undefined) entity.data = body.data;
        if (body.configuration !== undefined) entity.configuration = plainObject(body.configuration, 'configuration');
        entity.updatedAt = new Date().toISOString(); projectData.project.updatedAt = entity.updatedAt;
        this.persist(); send(response, 200, { entity }); return true;
      }
      if (collection === 'placements' && method === 'GET' && !recordId) {
        send(response, 200, { placements: projectData.placements }); return true;
      }
      if (collection === 'placements' && method === 'PATCH' && !recordId) {
        const body = await readBody(request);
        const placementIds = body.placementIds;
        if (!Array.isArray(placementIds) || placementIds.length === 0 || placementIds.length > 500 ||
            placementIds.some(id => typeof id !== 'string') || new Set(placementIds).size !== placementIds.length) {
          throw new TypeError('placementIds must be an array of 1 to 500 unique placement IDs');
        }
        const selected = projectData.placements.filter(item => placementIds.includes(item.id));
        if (selected.length !== placementIds.length) throw new TypeError('Every placement must belong to this project');
        const parentId = body.parentId === undefined ? undefined : body.parentId === null ? null : validName(body.parentId, 'parentId', 80);
        if (parentId !== undefined && parentId !== null &&
            (!projectData.placements.some(item => item.id === parentId) || selected.some(item => item.id === parentId))) {
          throw new TypeError('parentId must reference a placement outside the moved group');
        }
        if (parentId !== undefined && selected.some(item => wouldCreatePlacementCycle(projectData.placements, item.id, parentId))) {
          throw new TypeError('Moving this group would create a placement cycle');
        }
        const positionStart = body.positionStart === undefined ? undefined : body.positionStart;
        if (positionStart !== undefined && (typeof positionStart !== 'number' || !Number.isInteger(positionStart) || positionStart < 0)) {
          throw new TypeError('positionStart must be a non-negative integer');
        }
        const region = body.region === undefined ? undefined : validName(body.region, 'region', 80);
        const now = new Date().toISOString();
        selected.forEach((item, index) => {
          if (parentId !== undefined) item.parentId = parentId;
          if (region !== undefined) item.region = region;
          if (positionStart !== undefined) item.position = positionStart + index;
          item.updatedAt = now;
        });
        projectData.project.updatedAt = now;
        this.persist(); send(response, 200, { placements: selected }); return true;
      }
      if (collection === 'placements' && method === 'POST' && !recordId) {
        const body = await readBody(request);
        const entityId = validName(body.entityId, 'entityId', 80);
        if (!projectData.entities.some(item => item.id === entityId)) throw new TypeError('entityId must reference an entity in this project');
        const parentId = body.parentId === null || body.parentId === undefined ? null : validName(body.parentId, 'parentId', 80);
        if (parentId !== null && !projectData.placements.some(item => item.id === parentId)) throw new TypeError('parentId must reference a placement in this project');
        const position = body.position === undefined ? projectData.placements.length : body.position;
        if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) throw new TypeError('position must be a non-negative integer');
        const now = new Date().toISOString();
        const placement: PlacementRecord = {
          id: randomUUID(), entityId, parentId, region: validName(body.region ?? 'center', 'region', 80),
          position, overrides: plainObject(body.overrides ?? {}, 'overrides'), createdAt: now, updatedAt: now,
        };
        projectData.placements.push(placement); projectData.project.updatedAt = now;
        this.persist(); send(response, 201, { placement }); return true;
      }
      if (collection === 'placements' && method === 'DELETE' && recordId) {
        if (projectData.placements.some(item => item.parentId === recordId)) {
          send(response, 409, { error: 'Placement still contains child placements' }); return true;
        }
        const count = projectData.placements.length;
        projectData.placements = projectData.placements.filter(item => item.id !== recordId);
        if (projectData.placements.length === count) { send(response, 404, { error: 'Placement not found' }); return true; }
        projectData.project.updatedAt = new Date().toISOString();
        this.persist(); send(response, 200, { deleted: true }); return true;
      }
      if (collection === 'placements' && method === 'PATCH' && recordId) {
        const placement = projectData.placements.find(item => item.id === recordId);
        if (!placement) { send(response, 404, { error: 'Placement not found' }); return true; }
        const body = await readBody(request);
        if (body.entityId !== undefined) {
          const entityId = validName(body.entityId, 'entityId', 80);
          if (!projectData.entities.some(item => item.id === entityId)) throw new TypeError('entityId must reference an entity in this project');
          placement.entityId = entityId;
        }
        if (body.parentId !== undefined) {
          const parentId = body.parentId === null ? null : validName(body.parentId, 'parentId', 80);
          if (parentId !== null && (!projectData.placements.some(item => item.id === parentId) || wouldCreatePlacementCycle(projectData.placements, placement.id, parentId))) throw new TypeError('parentId must reference another placement without creating a cycle');
          placement.parentId = parentId;
        }
        if (body.region !== undefined) placement.region = validName(body.region, 'region', 80);
        if (body.position !== undefined) {
          if (typeof body.position !== 'number' || !Number.isInteger(body.position) || body.position < 0) throw new TypeError('position must be a non-negative integer');
          placement.position = body.position;
        }
        if (body.overrides !== undefined) placement.overrides = plainObject(body.overrides, 'overrides');
        placement.updatedAt = new Date().toISOString(); projectData.project.updatedAt = placement.updatedAt;
        this.persist(); send(response, 200, { placement }); return true;
      }
      send(response, 405, { error: 'Method not allowed' }); return true;
    } catch (error) {
      send(response, 400, { error: error instanceof Error ? error.message : 'Invalid project request' });
      return true;
    }
  }

  private authenticate(request: IncomingMessage): AuthenticatedUser | undefined {
    const token = readCookie(request, 'onecore_session');
    if (!token) return undefined;
    const tokenHash = hashToken(token);
    const session = this.database.sessions.find(item => item.tokenHash === tokenHash && item.expiresAt > Date.now());
    if (!session) return undefined;
    const user = this.database.users.find(item => item.id === session.userId);
    return user ? { id: user.id, username: user.username, roles: user.roles } : undefined;
  }

  private publicUser(user: UserRecord): AuthenticatedUser {
    return { id: user.id, username: user.username, roles: user.roles };
  }

  private createSession(user: UserRecord, request: IncomingMessage, response: ServerResponse): void {
    const token = randomBytes(32).toString('base64url');
    this.database.sessions = this.database.sessions.filter(item => item.userId !== user.id && item.expiresAt > Date.now());
    this.database.sessions.push({ tokenHash: hashToken(token), userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
    this.persist();
    const secure = request.socket?.encrypted === true ? '; Secure' : '';
    response.setHeader('set-cookie', 'onecore_session=' + encodeURIComponent(token) + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + Math.floor(SESSION_TTL_MS / 1000) + secure);
  }

  private clearCookie(response: ServerResponse, request: IncomingMessage): void {
    const secure = request.socket?.encrypted === true ? '; Secure' : '';
    response.setHeader('set-cookie', 'onecore_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' + secure);
  }

  private pruneSessions(): void {
    const before = this.database.sessions.length;
    this.database.sessions = this.database.sessions.filter(item => item.expiresAt > Date.now() && this.database.users.some(user => user.id === item.userId));
    if (before !== this.database.sessions.length) this.persist();
  }

  private scaffoldHomeForProject(projectData: ProjectData): { entities: EntityRecord[]; placements: PlacementRecord[] } {
    const now = new Date().toISOString();
    const projectId = projectData.project.id;
    const projectName = projectData.project.name;
    const projectDescription = projectData.project.description;
    const studioHref = '/studio/?projectId=' + encodeURIComponent(projectId);
    const projectHref = '/project/' + encodeURIComponent(projectId);

    const createdEntities: EntityRecord[] = [];
    const createdPlacements: PlacementRecord[] = [];

    const addBlock = (
      type: string,
      region: string,
      position: number,
      data: Record<string, unknown>,
      configuration: Record<string, unknown>,
      parentId: string | null = null,
    ): PlacementRecord => {
      const entity: EntityRecord = {
        id: randomUUID(),
        type,
        data,
        configuration,
        createdAt: now,
        updatedAt: now,
      };
      const placement: PlacementRecord = {
        id: randomUUID(),
        entityId: entity.id,
        parentId,
        region,
        position,
        overrides: {},
        createdAt: now,
        updatedAt: now,
      };
      projectData.entities.push(entity);
      projectData.placements.push(placement);
      createdEntities.push(entity);
      createdPlacements.push(placement);
      return placement;
    };

    const nextPosition = (region: string): number =>
      projectData.placements.filter(item => item.region === region && item.parentId === null).length;

    addBlock(
      'page.home',
      'top',
      nextPosition('top'),
      {
        title: projectName,
        subtitle: projectDescription || 'Главная страница проекта OneCore Studio',
      },
      { role: 'home-header' },
    );

    addBlock(
      'studio.entry',
      'top',
      nextPosition('top'),
      {
        title: 'OneCore Studio',
        actionLabel: 'Перейти в Studio',
        href: studioHref,
      },
      { role: 'studio-transition' },
    );

    addBlock(
      'nav.group',
      'left',
      nextPosition('left'),
      {
        title: 'Навигация',
        items: [
          { label: 'Главная проекта', href: projectHref },
          { label: 'Открыть OneCore Studio', href: studioHref },
          { label: 'Управление системой', href: '/ui/' },
          { label: 'Портал OneCoreAI-M', href: '/' },
        ],
      },
      { role: 'sidebar-nav' },
    );

    addBlock(
      'hero',
      'center',
      nextPosition('center'),
      {
        title: projectName,
        description: projectDescription || 'Главная страница сформирована в OneCore Studio. Вы можете изменять блоки, добавлять сущности и настраивать размещение в пяти областях.',
        actionLabel: 'Редактировать в OneCore Studio',
        href: studioHref,
      },
      { role: 'home-hero' },
    );

    addBlock(
      'section',
      'center',
      nextPosition('center'),
      {
        title: 'Структура главной страницы',
        description: 'Композиция собирается из реальных сущностей и размещений проекта в хранилище Main.',
        items: [
          'Все 5 областей (верхняя, левая, центр, правая, нижняя) редактируются в Studio',
          'Встроенный переход в OneCore Studio сохраняется на странице проекта',
          'Изменения сразу видны при открытии проекта и в Control Center',
        ],
      },
      { role: 'home-section' },
    );

    addBlock(
      'studio.entry',
      'right',
      nextPosition('right'),
      {
        title: 'Переход в OneCore Studio',
        description: 'Откройте конструктор для редактирования сущностей, JSON-параметров и ширины панелей.',
        actionLabel: 'Открыть в Studio',
        href: studioHref,
      },
      { role: 'studio-panel' },
    );

    addBlock(
      'footer.bar',
      'bottom',
      nextPosition('bottom'),
      {
        title: projectName,
        description: 'Главная страница проекта · OneCoreAI-M',
        actionLabel: 'Управление системой',
        href: '/ui/?tab=projects',
      },
      { role: 'home-footer' },
    );

    projectData.project.updatedAt = now;
    return { entities: createdEntities, placements: createdPlacements };
  }

  listProjectsForAgent(): ProjectRecord[] {
    return this.database.projects.map(p => structuredClone(p.project));
  }

  createProjectForAgent(input: { name: string; description?: string; ownerId?: string }): ProjectRecord {
    const name = input.name.trim().slice(0, 120);
    if (!name) throw new TypeError('Project name is required');
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: randomUUID(),
      name,
      description: (input.description ?? '').trim().slice(0, 500),
      ownerId: input.ownerId ?? LOCAL_WORKSPACE_USER.id,
      createdAt: now,
      updatedAt: now,
    };
    const projectData: ProjectData = { project, entities: [], placements: [] };
    this.database.projects.push(projectData);
    this.persist();
    return structuredClone(project);
  }

  deleteProjectForAgent(projectId: string): { deleted: boolean; projectId: string } {
    const idx = this.database.projects.findIndex(p => p.project.id === projectId);
    if (idx < 0) throw new Error(`Project not found: ${projectId}`);
    this.database.projects.splice(idx, 1);
    this.persist();
    return { deleted: true, projectId };
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    const temporary = this.storagePath + '.' + process.pid + '.' + randomUUID() + '.tmp';
    const descriptor = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(descriptor, JSON.stringify(this.database, null, 2) + '\n', 'utf8'); }
    finally { closeSync(descriptor); }
    renameSync(temporary, this.storagePath);
  }

  private acquireLock(): void {
    if (this.lockPath === undefined) return;
    try {
      const descriptor = openSync(this.lockPath, 'wx', 0o600);
      try { writeFileSync(descriptor, String(process.pid), 'utf8'); }
      finally { closeSync(descriptor); }
      this.locked = true;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== 'EEXIST') throw error;
      let lockPid = '';
      try { lockPid = readFileSync(this.lockPath, 'utf8').trim(); } catch {}
      if (/^\d+$/.test(lockPid)) {
        let alive = true;
        try { process.kill(Number(lockPid), 0); }
        catch (probeError) {
          alive = (probeError as { code?: unknown } | null)?.code !== 'ESRCH';
        }
        if (!alive) {
          try { unlinkSync(this.lockPath); } catch {}
          const descriptor = openSync(this.lockPath, 'wx', 0o600);
          try { writeFileSync(descriptor, String(process.pid), 'utf8'); }
          finally { closeSync(descriptor); }
          this.locked = true;
          return;
        }
      }
      throw new Error('Main project platform storage is already locked by another process (PID ' + (lockPid || 'unknown') + ')');
    }
  }
}
