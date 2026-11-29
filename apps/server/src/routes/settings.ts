import { Hono } from 'hono';
import OpenAI from 'openai';
import {
  LLM_PRESETS,
  MCP_PRESET_TEMPLATES,
  renderUrlTemplate,
  type LLMProfile,
  type MapSettings,
  type McpServerConfig,
} from '@tuling/shared';
import {
  deleteLlmProfile,
  deleteMcpServer,
  getMapSettings,
  listLlmProfiles,
  listMcpServers,
  saveMapSettings,
  upsertLlmProfile,
  upsertMcpServer,
} from '../db.ts';
import { disconnectMcpServer, testMcpConnection } from '../mcp-hub.ts';

export const settingsRoutes = new Hono();

settingsRoutes.get('/presets', (c) => {
  return c.json({
    llmPresets: LLM_PRESETS,
    mcpPresets: MCP_PRESET_TEMPLATES,
  });
});

settingsRoutes.get('/map', (c) => {
  return c.json({ settings: getMapSettings() });
});

settingsRoutes.put('/map', async (c) => {
  const body = await c.req.json<Partial<MapSettings>>();
  const settings = saveMapSettings(body);
  return c.json({ settings });
});

// LLM Profiles
settingsRoutes.get('/llm', (c) => {
  return c.json({ profiles: listLlmProfiles() });
});

settingsRoutes.post('/llm', async (c) => {
  const body = await c.req.json<Omit<LLMProfile, 'id' | 'createdAt'> & { id?: string }>();
  if (!body.name?.trim() || !body.baseUrl?.trim() || !body.apiKey?.trim() || !body.modelName?.trim()) {
    return c.json({ error: '请填写完整的名称、API 地址、API Key 与模型名称' }, 400);
  }
  const profile = upsertLlmProfile({
    id: body.id,
    name: body.name.trim(),
    baseUrl: body.baseUrl.trim().replace(/\/+$/, ''),
    apiKey: body.apiKey.trim(),
    modelName: body.modelName.trim(),
    isDefault: Boolean(body.isDefault),
  });
  return c.json({ profile, profiles: listLlmProfiles() });
});

settingsRoutes.post('/llm/test', async (c) => {
  const body = await c.req.json<{ baseUrl: string; apiKey: string; modelName: string }>();
  try {
    const client = new OpenAI({
      apiKey: body.apiKey.trim(),
      baseURL: body.baseUrl.trim().replace(/\/+$/, ''),
    });
    const res = await client.chat.completions.create({
      model: body.modelName.trim(),
      messages: [{ role: 'user', content: '请只回复 OK' }],
      max_tokens: 10,
    });
    const reply = res.choices[0]?.message?.content ?? 'OK';
    return c.json({ ok: true, reply });
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      400,
    );
  }
});

settingsRoutes.delete('/llm/:id', (c) => {
  deleteLlmProfile(c.req.param('id'));
  return c.json({ ok: true, profiles: listLlmProfiles() });
});

// MCP Servers
settingsRoutes.get('/mcp', (c) => {
  return c.json({ servers: listMcpServers() });
});

settingsRoutes.post('/mcp', async (c) => {
  const body = await c.req.json<Omit<McpServerConfig, 'id' | 'createdAt'> & { id?: string }>();
  if (!body.name?.trim()) {
    return c.json({ error: '请填写 MCP 名称' }, 400);
  }

  const preset = MCP_PRESET_TEMPLATES.find((p) => p.id === body.presetId);
  const cleanedFields: Record<string, string> = {};
  for (const [k, v] of Object.entries(body.fieldValues ?? {})) {
    cleanedFields[k] = typeof v === 'string' ? v.trim() : '';
  }

  if (preset) {
    for (const f of preset.fields) {
      if (f.required && !cleanedFields[f.key]) {
        return c.json({ error: `请填写必填项：${f.label}` }, 400);
      }
    }
  }

  let resolvedUrl = body.url?.trim() || '';
  if (preset?.urlTemplate && Object.keys(cleanedFields).length > 0) {
    resolvedUrl = renderUrlTemplate(preset.urlTemplate, cleanedFields);
  }

  if (body.transport !== 'stdio') {
    try {
      const parsed = new URL(resolvedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return c.json({ error: `无效的 MCP URL 协议：${resolvedUrl}` }, 400);
      }
    } catch {
      return c.json({ error: `无效的 MCP URL，请检查填写内容：${resolvedUrl || '(空)'}` }, 400);
    }
  }

  console.log(`[MCP Save] name="${body.name.trim()}" preset="${body.presetId}" url="${resolvedUrl}"`);

  const server = upsertMcpServer({
    id: body.id,
    name: body.name.trim(),
    presetId: body.presetId || 'custom-http',
    transport: body.transport || preset?.transport || 'streamable-http',
    url: resolvedUrl,
    headers: body.headers ?? {},
    command: body.command?.trim() || '',
    args: body.args ?? [],
    env: body.env ?? {},
    fieldValues: cleanedFields,
    enabled: body.enabled ?? true,
    coordSystem: body.coordSystem || preset?.coordSystem,
  });

  await disconnectMcpServer(server.id);
  return c.json({ server, servers: listMcpServers() });
});

settingsRoutes.post('/mcp/:id/test', async (c) => {
  const server = listMcpServers().find((s) => s.id === c.req.param('id'));
  if (!server) return c.json({ ok: false, error: 'MCP 配置不存在' }, 404);
  const result = await testMcpConnection(server);
  // Always return 200 with structured { ok, error, debug } so frontend always receives full debug details
  return c.json(result, 200);
});

settingsRoutes.delete('/mcp/:id', async (c) => {
  const id = c.req.param('id');
  await disconnectMcpServer(id);
  deleteMcpServer(id);
  return c.json({ ok: true, servers: listMcpServers() });
});
