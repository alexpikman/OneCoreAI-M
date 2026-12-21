import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerResponse } from 'node:http';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export function resolveBuilderUiStaticDir(explicitDir?: string): string {
  if (explicitDir !== undefined && explicitDir.trim().length > 0) return resolve(explicitDir);
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve('servers/builder/static'),
    resolve(moduleDir, 'static'),
    resolve(moduleDir, '..', '..', '..', 'servers', 'builder', 'static'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'index.html'))) return candidate;
  }
  return candidates[0]!;
}

function sendText(response: ServerResponse, statusCode: number, value: string): void {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'text/plain; charset=utf-8');
  response.end(value);
}

/** Serves only the Builder shell and its known static assets. */
export function tryServeBuilderUiStatic(
  method: string | undefined,
  pathname: string,
  response: ServerResponse,
  staticDir: string,
  mainPort = 3101,
): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  const allowedRootFiles = new Set(['/', '/builder.js', '/builder.css']);
  if (!allowedRootFiles.has(pathname) && !pathname.startsWith('/assets/')) return false;

  let relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  try { relativePath = decodeURIComponent(relativePath); }
  catch {
    sendText(response, 400, 'Invalid path encoding');
    return true;
  }
  if (relativePath.includes('\0') || relativePath.includes('\\') || relativePath.split('/').some(part => part === '..')) {
    sendText(response, 400, 'Invalid path');
    return true;
  }

  const root = resolve(staticDir);
  const target = resolve(root, relativePath);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (target !== root && !target.startsWith(prefix)) {
    sendText(response, 400, 'Invalid path');
    return true;
  }
  let isFile = false;
  try { isFile = existsSync(target) && statSync(target).isFile(); }
  catch { isFile = false; }
  if (!isFile) {
    sendText(response, 404, 'Builder UI asset not found');
    return true;
  }

  const extension = extname(target).toLowerCase();
  response.statusCode = 200;
  response.setHeader('content-type', MIME_TYPES[extension] ?? 'application/octet-stream');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('cache-control', extension === '.html' ? 'no-store' : 'public, max-age=3600');
  if (method === 'HEAD') response.end();
  else if (relativePath === 'index.html') response.end(readFileSync(target, 'utf8').replaceAll('__ONECORE_MAIN_PORT__', String(mainPort)));
  else response.end(readFileSync(target));
  return true;
}
