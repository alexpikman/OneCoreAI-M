declare module 'node:fs/promises' { export function readFile(path: string | URL, encoding: string): Promise<string>; export function readdir(path: string): Promise<string[]>; export function mkdtemp(prefix: string): Promise<string>; export function mkdir(path: string, options?: unknown): Promise<void>; export function writeFile(path: string, data: string): Promise<void>; export function rm(path: string, options?: unknown): Promise<void>; }
declare module 'node:fs' { export function existsSync(path: string): boolean; export function mkdirSync(path: string, options?: unknown): void; export function readFileSync(path: string, encoding: string): string; export function renameSync(oldPath: string, newPath: string): void; export function writeFileSync(path: string, data: string, encoding: string): void; }
declare module 'node:crypto' { export function randomUUID(): string; }
declare module 'node:path' { export function dirname(path: string): string; export function join(...parts: string[]): string; export function resolve(path: string): string; }
declare module 'node:os' { export function tmpdir(): string; }
declare module 'node:http' {
  export interface IncomingMessage {
    method?: string;
    url?: string;
    on(event: 'data', listener: (chunk: { toString(): string }) => void): this;
    on(event: 'end', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
  }
  export interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(data?: string): void;
  }
  export interface AddressInfo { address: string; family: string; port: number }
  export interface Server {
    listen(port: number, host: string, callback?: () => void): this;
    close(callback: (error?: Error) => void): this;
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
  env: Record<string, string | undefined>;
  exitCode?: number;
  once(event: 'SIGINT' | 'SIGTERM', listener: () => void): void;
};
interface ImportMeta { url: string }
