import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  MCP_PRESET_TEMPLATES,
  renderUrlTemplate,
  type McpServerConfig,
} from '@tuling/shared';

export interface DiscoveredMcpTool {
  /** Namespaced tool name passed to LLM: mcp__<serverId>__<toolName> */
  qualifiedName: string;
  serverId: string;
  serverName: string;
  toolName: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpHttpDebugInfo {
  requestUrl: string;
  method?: string;
  httpStatus?: number;
  contentType?: string;
  rawResponse?: string;
}

interface ActiveConnection {
  client: Client;
  configHash: string;
  tools: DiscoveredMcpTool[];
}

const connections = new Map<string, ActiveConnection>();

export function resolveMcpUrl(config: McpServerConfig): string | undefined {
  // Always re-render from preset template when fieldValues are present so URL normalization fixes apply
  const preset = MCP_PRESET_TEMPLATES.find((p) => p.id === config.presetId);
  if (preset?.urlTemplate && config.fieldValues && Object.keys(config.fieldValues).length > 0) {
    return renderUrlTemplate(preset.urlTemplate, config.fieldValues);
  }
  if (config.url && !config.url.includes('{{')) return config.url.trim();
  const template = config.url || preset?.urlTemplate;
  if (!template) return undefined;
  return renderUrlTemplate(template, config.fieldValues ?? {});
}

function hashConfig(config: McpServerConfig): string {
  return JSON.stringify({
    transport: config.transport,
    url: resolveMcpUrl(config),
    headers: config.headers,
    command: config.command,
    args: config.args,
    env: config.env,
  });
}

function explainAmapError(rawResponse?: string): string | null {
  if (!rawResponse) return null;
  try {
    const parsed = JSON.parse(rawResponse) as {
      status?: string;
      info?: string;
      infocode?: string;
    };
    if (parsed && typeof parsed === 'object' && 'infocode' in parsed) {
      const hints: Record<string, string> = {
        '10001': 'Key 无效或不存在（请检查是否多复制了空格、字符缺失，或使用了无效 Key）',
        '10002': '没有权限使用相应服务，请在高德控制台确认已开通 MCP / Web 服务能力',
        '10003': '访问已超出日限额',
        '10004': '单位时间内访问过于频繁',
        '10005': 'IP 白名单校验失败（请在控制台将本机/服务器出口 IP 加入白名单，或留空白名单）',
        '10009': 'Key 类型不匹配（高德 MCP 必须使用「Web服务」类型 Key，不能用「Web端(JS API)」Key）',
        '10010': 'IP 访问超限',
      };
      const code = String(parsed.infocode ?? '');
      const hint = hints[code] ? `（${hints[code]}）` : '';
      return `高德网关返回错误：status=${parsed.status}, info=${parsed.info}, infocode=${code}${hint}`;
    }
  } catch {
    // not JSON
  }
  return null;
}

function createDiagnosticFetch(debugBox: McpHttpDebugInfo): typeof fetch {
  return async (input, init) => {
    const reqUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = init?.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET');

    debugBox.requestUrl = reqUrl;
    debugBox.method = method;

    console.log(`[MCP HTTP Request] ${method} ${reqUrl}`);

    const response = await fetch(input, init);
    const contentType = response.headers.get('content-type') || '';
    debugBox.httpStatus = response.status;
    debugBox.contentType = contentType;

    // Safely inspect non-SSE response bodies (JSON / text) without consuming the real response stream
    if (!contentType.toLowerCase().includes('text/event-stream')) {
      try {
        const text = await response.clone().text();
        debugBox.rawResponse = text;
        console.log(
          `[MCP HTTP Response] ${response.status} ${contentType} | URL=${reqUrl}\n  Body: ${text.slice(0, 1000)}`,
        );
      } catch {
        // ignore clone read errors
      }
    } else {
      console.log(`[MCP HTTP Response] ${response.status} ${contentType} (SSE stream) | URL=${reqUrl}`);
    }

    return response;
  };
}

async function createClient(
  config: McpServerConfig,
  debugBox: McpHttpDebugInfo,
): Promise<Client> {
  const client = new Client(
    { name: 'tuling-map-server', version: '0.1.0' },
    { capabilities: {} },
  );

  if (config.transport === 'stdio') {
    if (!config.command) throw new Error(`MCP "${config.name}" 缺少 stdio command`);
    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args ?? [],
      env: { ...process.env, ...(config.env ?? {}) } as Record<string, string>,
    });
    await client.connect(transport);
    return client;
  }

  const resolvedUrl = resolveMcpUrl(config);
  if (!resolvedUrl) throw new Error(`MCP "${config.name}" 缺少 URL`);
  debugBox.requestUrl = resolvedUrl;
  const parsedUrl = new URL(resolvedUrl);

  const requestInit: RequestInit | undefined =
    config.headers && Object.keys(config.headers).length > 0
      ? { headers: config.headers }
      : undefined;

  const diagFetch = createDiagnosticFetch(debugBox);

  if (config.transport === 'sse') {
    const transport = new SSEClientTransport(parsedUrl, { requestInit, fetch: diagFetch });
    await client.connect(transport);
    return client;
  }

  // Default: streamable-http with graceful fallback to SSE
  try {
    const transport = new StreamableHTTPClientTransport(parsedUrl, {
      requestInit,
      fetch: diagFetch,
    });
    await client.connect(transport);
    return client;
  } catch (streamErr) {
    // If gateway already returned a structured error JSON (like Amap status/info/infocode), do not mask it with SSE fallback
    const amapExplain = explainAmapError(debugBox.rawResponse);
    if (amapExplain) {
      throw new Error(amapExplain);
    }

    console.warn(
      `[MCP StreamableHTTP Failed] URL=${debugBox.requestUrl} | Error=${
        streamErr instanceof Error ? streamErr.message : String(streamErr)
      } | Trying SSE fallback...`,
    );

    const sseDebug: McpHttpDebugInfo = { requestUrl: resolvedUrl };
    const fallback = new SSEClientTransport(parsedUrl, {
      requestInit,
      fetch: createDiagnosticFetch(sseDebug),
    });
    try {
      await client.connect(fallback);
      return client;
    } catch {
      // Preserve the primary StreamableHTTP debugBox and error
      throw streamErr;
    }
  }
}

export async function disconnectMcpServer(serverId: string): Promise<void> {
  const existing = connections.get(serverId);
  if (existing) {
    connections.delete(serverId);
    try {
      await existing.client.close();
    } catch {
      // Ignore close errors
    }
  }
}

export async function getOrConnectMcp(
  config: McpServerConfig,
  debugBox?: McpHttpDebugInfo,
): Promise<ActiveConnection> {
  const nextHash = hashConfig(config);
  const cached = connections.get(config.id);
  if (cached && cached.configHash === nextHash) {
    return cached;
  }

  if (cached) {
    await disconnectMcpServer(config.id);
  }

  const box: McpHttpDebugInfo = debugBox ?? { requestUrl: resolveMcpUrl(config) ?? '' };
  const client = await createClient(config, box);
  const listed = await client.listTools();

  const safeServerKey = config.id.replace(/[^a-zA-Z0-9_]/g, '_');
  const tools: DiscoveredMcpTool[] = (listed.tools ?? []).map((t) => ({
    qualifiedName: `mcp__${safeServerKey}__${t.name}`.slice(0, 64),
    serverId: config.id,
    serverName: config.name,
    toolName: t.name,
    description: `[${config.name}] ${t.description ?? t.name}`,
    inputSchema: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
  }));

  const conn: ActiveConnection = { client, configHash: nextHash, tools };
  connections.set(config.id, conn);
  return conn;
}

export async function testMcpConnection(config: McpServerConfig): Promise<{
  ok: boolean;
  toolCount: number;
  tools: string[];
  error?: string;
  debug: McpHttpDebugInfo;
}> {
  const debugBox: McpHttpDebugInfo = {
    requestUrl: resolveMcpUrl(config) ?? '',
  };

  console.log(`\n========== [MCP Test Start] "${config.name}" (${config.presetId}) ==========`);
  console.log(`[MCP Test] Resolved URL: ${debugBox.requestUrl}`);

  try {
    await disconnectMcpServer(config.id);
    const conn = await getOrConnectMcp(config, debugBox);
    console.log(
      `[MCP Test OK] Found ${conn.tools.length} tools: ${conn.tools.map((t) => t.toolName).join(', ')}`,
    );
    return {
      ok: true,
      toolCount: conn.tools.length,
      tools: conn.tools.map((t) => t.toolName),
      debug: debugBox,
    };
  } catch (err) {
    const baseErr = err instanceof Error ? err.message : String(err);
    const amapExplain = explainAmapError(debugBox.rawResponse);
    const finalError = amapExplain || baseErr;

    console.error(`[MCP Test FAILED] URL=${debugBox.requestUrl}`);
    console.error(`[MCP Test FAILED] HTTP=${debugBox.httpStatus ?? 'N/A'} RawBody=${debugBox.rawResponse ?? '(empty)'}`);
    console.error(`[MCP Test FAILED] Error=${finalError}`);

    return {
      ok: false,
      toolCount: 0,
      tools: [],
      error: finalError,
      debug: debugBox,
    };
  }
}

export async function collectEnabledMcpTools(servers: McpServerConfig[]): Promise<{
  tools: DiscoveredMcpTool[];
  errors: Array<{ serverName: string; error: string }>;
}> {
  const tools: DiscoveredMcpTool[] = [];
  const errors: Array<{ serverName: string; error: string }> = [];

  for (const s of servers) {
    if (!s.enabled) continue;
    try {
      const conn = await getOrConnectMcp(s);
      tools.push(...conn.tools);
    } catch (err) {
      errors.push({
        serverName: s.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { tools, errors };
}

export async function invokeMcpTool(
  tool: DiscoveredMcpTool,
  args: Record<string, unknown>,
): Promise<string> {
  const conn = connections.get(tool.serverId);
  if (!conn) throw new Error(`MCP server "${tool.serverName}" 未连接`);
  const result = await conn.client.callTool({
    name: tool.toolName,
    arguments: args,
  });
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content;
  if (Array.isArray(content)) {
    return content
      .map((item) => (item.type === 'text' ? item.text ?? '' : JSON.stringify(item)))
      .join('\n');
  }
  return JSON.stringify(result);
}
