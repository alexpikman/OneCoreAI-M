import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerResponse } from 'node:http';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export function resolveUiStaticDir(explicitDir?: string): string {
  if (explicitDir !== undefined && explicitDir.trim().length > 0) {
    return resolve(explicitDir);
  }
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve('servers/main/static'),
    resolve(moduleDir, 'static'),
    resolve(moduleDir, '..', 'servers', 'main', 'static'),
    resolve(moduleDir, '..', '..', 'servers', 'main', 'static'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return resolve('servers/main/static');
}

function sendText(response: ServerResponse, statusCode: number, text: string): void {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'text/plain; charset=utf-8');
  response.end(text);
}

/**
 * Handles GET/HEAD requests under /ui. Returns true if the request was handled.
 */
export function tryServeUiStatic(
  method: string | undefined,
  pathname: string,
  response: ServerResponse,
  staticDir: string,
): boolean {
  if (method !== 'GET' && method !== 'HEAD') {
    return false;
  }
  if (pathname === '/ui') {
    response.statusCode = 302;
    response.setHeader('location', '/ui/');
    response.end();
    return true;
  }
  if (!pathname.startsWith('/ui/')) {
    return false;
  }

  let decodedRel: string;
  try {
    decodedRel = decodeURIComponent(pathname.slice('/ui/'.length));
  } catch {
    sendText(response, 400, 'Invalid path encoding');
    return true;
  }

  if (decodedRel.includes('\0') || decodedRel.includes('\\')) {
    sendText(response, 400, 'Invalid path');
    return true;
  }
  const segments = decodedRel.split('/');
  if (segments.some(segment => segment === '..')) {
    sendText(response, 400, 'Invalid path');
    return true;
  }

  const root = resolve(staticDir);
  const relativePath = decodedRel.length === 0 ? 'index.html' : decodedRel;
  const resolvedTarget = resolve(root, relativePath);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (resolvedTarget !== root && !resolvedTarget.startsWith(prefix)) {
    sendText(response, 400, 'Invalid path');
    return true;
  }

  let fileToServe = resolvedTarget;
  let isFile = false;
  if (existsSync(fileToServe)) {
    try {
      isFile = statSync(fileToServe).isFile();
    } catch {
      isFile = false;
    }
  }

  // SPA fallback only for extensionless routes under /ui/ (missing assets return 404).
  if (!isFile && extname(relativePath) === '') {
    const indexCandidate = join(root, 'index.html');
    if (existsSync(indexCandidate)) {
      fileToServe = indexCandidate;
      isFile = true;
    }
  }

  if (!isFile) {
    sendText(response, 404, 'UI asset not found');
    return true;
  }

  const ext = extname(fileToServe).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  response.statusCode = 200;
  response.setHeader('content-type', contentType);
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('cache-control', ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable');
  if (method === 'HEAD') {
    response.end();
    return true;
  }
  response.end(readFileSync(fileToServe));
  return true;
}
