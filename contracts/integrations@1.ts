export type McpTransport = 'http' | 'sse' | 'stdio';

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerRecord {
  serverId: string;
  name: string;
  description: string;
  transport: McpTransport;
  endpoint?: string;
  command?: string;
  secretEnvVars: string[];
  enabled: boolean;
  healthStatus: 'unknown' | 'healthy' | 'degraded' | 'offline';
  lastCheckedAt?: string;
  lastError?: string;
  discoveredTools: McpToolSchema[];
  createdAt: string;
  updatedAt: string;
}

export interface McpServerRegisterInput {
  serverId?: string;
  name: string;
  description?: string;
  transport: McpTransport;
  endpoint?: string;
  command?: string;
  secretEnvVars?: string[];
  enabled?: boolean;
  discoveredTools?: McpToolSchema[];
}
