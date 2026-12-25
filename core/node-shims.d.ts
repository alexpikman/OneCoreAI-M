declare module 'node:fs/promises' { export function readFile(path: string | URL, encoding: string): Promise<string>; export function readdir(path: string): Promise<string[]>; export function stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean }>; export function mkdtemp(prefix: string): Promise<string>; export function mkdir(path: string, options?: unknown): Promise<void>; export function writeFile(path: string, data: string | Uint8Array): Promise<void>; export function rm(path: string, options?: unknown): Promise<void>; }
declare module 'node:fs' { export interface Dirent { name: string; isFile(): boolean; isDirectory(): boolean; } export interface FSWatcher { close(): void; on(event: string, listener: (...args: unknown[]) => void): this; } export function closeSync(fd: number): void; export function existsSync(path: string): boolean; export function mkdirSync(path: string, options?: unknown): void; export function openSync(path: string, flags: string, mode?: number): number; export function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number; export function readdirSync(path: string): string[]; export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[]; export function readFileSync(path: string, encoding: string): string; export function readFileSync(path: string): Uint8Array; export function renameSync(oldPath: string, newPath: string): void; export function statSync(path: string): { isFile(): boolean; isDirectory(): boolean; size: number; mtime: Date }; export function unlinkSync(path: string): void; export function watch(filename: string, options?: { persistent?: boolean; recursive?: boolean }, listener?: (eventType: string, filename: string | null) => void): FSWatcher; export function writeFileSync(path: string | number, data: string | Uint8Array, encoding?: string): void; }
declare module 'node:crypto' {
  export interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: 'hex' | 'base64url'): string;
  }
  export function randomUUID(): string;
  export function randomBytes(size: number): Buffer;
  export function scryptSync(password: string, salt: string, keylen: number): Buffer;
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
  export function createHash(algorithm: string): Hash;
  export function createHmac(algorithm: string, key: string | Uint8Array): Hash;
}
declare module 'node:path' { export function basename(path: string, suffix?: string): string; export function dirname(path: string): string; export function extname(path: string): string; export function join(...parts: string[]): string; export function resolve(...parts: string[]): string; export const sep: string; }
declare module 'node:url' { export function fileURLToPath(url: string | URL): string; export function pathToFileURL(path: string): URL; }
declare module 'node:os' { export function arch(): string; export function cpus(): Array<{ model: string }>; export function freemem(): number; export function platform(): string; export function tmpdir(): string; export function totalmem(): number; }
declare module 'node:worker_threads' {
  export interface WorkerResourceLimits {
    maxOldGenerationSizeMb?: number;
    maxYoungGenerationSizeMb?: number;
  }
  export interface WorkerOptions {
    eval?: boolean;
    workerData?: unknown;
    resourceLimits?: WorkerResourceLimits;
  }
  export class Worker {
    constructor(filename: string | URL, options?: WorkerOptions);
    readonly threadId: number;
    postMessage(value: unknown): void;
    terminate(): Promise<number>;
    on(event: 'message', listener: (value: unknown) => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    on(event: 'exit', listener: (code: number) => void): this;
  }
}
declare module 'node:child_process' {
  export interface ChildProcess {
    readonly pid?: number;
    readonly exitCode?: number | null;
    readonly signalCode?: string | null;
    send(message: unknown): boolean;
    kill(signal?: number | string): boolean;
    on(event: 'message', listener: (message: unknown) => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    on(event: 'exit', listener: (code: number | null, signal: string | null) => void): this;
    once(event: 'exit', listener: (code: number | null, signal: string | null) => void): this;
    removeListener(event: 'exit', listener: (code: number | null, signal: string | null) => void): this;
  }
  export function fork(modulePath: string, args?: readonly string[], options?: { execArgv?: string[]; silent?: boolean }): ChildProcess;
  export function execFile(file: string, args: readonly string[], options: { timeout?: number }, callback: (error: Error | null, stdout: string, stderr: string) => void): ChildProcess;
}
declare module 'node:http' {
  export interface IncomingMessage {
    method?: string;
    url?: string;
    headers?: Record<string, string | string[] | undefined>;
    socket?: { remoteAddress?: string; encrypted?: boolean };
    on(event: 'data', listener: (chunk: { toString(): string }) => void): this;
    on(event: 'end' | 'close', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
  }
  export interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    write(chunk: string): boolean;
    end(data?: string | Uint8Array): void;
    on(event: 'close', listener: () => void): this;
  }
  export interface AddressInfo { address: string; family: string; port: number }
  export interface Server {
    listen(port: number, host: string, callback?: () => void): this;
    close(callback: (error?: Error) => void): this;
    closeIdleConnections(): void;
    closeAllConnections(): void;
    address(): AddressInfo | string | null;
    once(event: 'error', listener: (error: Error) => void): this;
    once(event: 'listening', listener: () => void): this;
    removeListener(event: 'error', listener: (error: Error) => void): this;
    removeListener(event: 'listening', listener: () => void): this;
  }
  export function createServer(listener: (request: IncomingMessage, response: ServerResponse) => void): Server;
}
declare module 'node:test' { const test: (name: string, fn: () => void | Promise<void>) => void; export default test; }
declare module 'node:assert/strict' { const assert: any; export default assert; }
declare const process: {
  pid: number;
  env: Record<string, string | undefined>;
  exitCode?: number;
  kill(pid: number, signal?: number | string): boolean;
  once(event: 'SIGINT' | 'SIGTERM', listener: () => void): void;
};
interface ImportMeta { url: string }

interface Buffer extends Uint8Array {
  toString(encoding?: string): string;
  subarray(start?: number, end?: number): Buffer;
  readUInt32LE(offset?: number): number;
  readInt32LE(offset?: number): number;
  readBigUInt64LE(offset?: number): bigint;
  write(value: string, offset?: number, encoding?: string): number;
  writeUInt32LE(value: number, offset?: number): number;
  writeBigUInt64LE(value: bigint, offset?: number): number;
}
declare const Buffer: {
  alloc(size: number): Buffer;
  allocUnsafe(size: number): Buffer;
  from(value: string | Uint8Array, encoding?: string): Buffer;
  concat(values: readonly Uint8Array[]): Buffer;
  isBuffer(value: unknown): value is Buffer;
};
