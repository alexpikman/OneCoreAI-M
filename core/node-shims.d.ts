declare module 'node:fs/promises' { export function readFile(path: string | URL, encoding: string): Promise<string>; export function readdir(path: string): Promise<string[]>; export function mkdtemp(prefix: string): Promise<string>; export function mkdir(path: string, options?: unknown): Promise<void>; export function writeFile(path: string, data: string): Promise<void>; export function rm(path: string, options?: unknown): Promise<void>; }
declare module 'node:path' { export function join(...parts: string[]): string; export function resolve(path: string): string; }
declare module 'node:os' { export function tmpdir(): string; }
declare module 'node:test' { const test: (name: string, fn: () => void | Promise<void>) => void; export default test; }
declare module 'node:assert/strict' { const assert: any; export default assert; }
declare const process: { env: Record<string, string | undefined> };
interface ImportMeta { url: string }
