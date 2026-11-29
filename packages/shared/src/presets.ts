import type { CoordSystem, McpTransport } from './index.ts';

export interface McpPresetField {
  key: string;
  label: string;
  placeholder: string;
  secret?: boolean;
  required?: boolean;
  helpText?: string;
}

export interface McpPresetTemplate {
  id: string;
  name: string;
  badge: string;
  description: string;
  transport: McpTransport;
  coordSystem?: CoordSystem;
  urlTemplate?: string;
  fields: McpPresetField[];
  docsUrl?: string;
}

export interface LlmPresetTemplate {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  note: string;
}

/** Apple Maps inspired day colors */
export const DAY_COLORS = [
  '#007AFF', // Apple Blue
  '#FF6B35', // Warm Coral
  '#34C759', // Apple Green
  '#AF52DE', // Apple Purple
  '#FF2D55', // Apple Pink
  '#FF9500', // Apple Orange
  '#5AC8FA', // Sky Cyan
];

export const LLM_PRESETS: LlmPresetTemplate[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    note: '性价比极高，deepseek-chat 响应快且支持工具调用',
  },
  {
    id: 'openai',
    name: 'OpenAI / 兼容中转',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o'],
    note: '支持任何 OpenAI 协议兼容的第三方中转地址',
  },
  {
    id: 'qwen',
    name: '通义千问 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    note: '阿里云百炼 OpenAI 兼容接口',
  },
  {
    id: 'gemini',
    name: 'Google Gemini (OpenAI 兼容)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    note: 'Gemini 官方 OpenAI 兼容端点',
  },
  {
    id: 'ollama',
    name: '本地 Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    models: ['qwen2.5:14b', 'deepseek-r1:14b'],
    note: '本地免费运行，API Key 可随便填 ollama',
  },
];

export const MCP_PRESET_TEMPLATES: McpPresetTemplate[] = [
  {
    id: 'amap-official',
    name: '高德地图官方 MCP',
    badge: '国内首选',
    description: '接入高德官方远程 MCP：支持 POI 景点/美食搜索、周边查询、步行/公交/驾车路线规划与天气查询。',
    transport: 'streamable-http',
    coordSystem: 'gcj02',
    urlTemplate: 'https://mcp.amap.com/mcp?key={{AMAP_WEB_KEY}}',
    docsUrl: 'https://lbs.amap.com/',
    fields: [
      {
        key: 'AMAP_WEB_KEY',
        label: '高德 Web 服务 Key',
        placeholder: '输入高德开放平台「Web服务」类型的 Key',
        secret: true,
        required: true,
        helpText: '注意：请选择「Web服务」类型 Key（与前端地图 JS API Key 分开）',
      },
    ],
  },
  {
    id: 'baidu-official',
    name: '百度地图官方 MCP',
    badge: '国内备选',
    description: '接入百度地图官方远程 MCP：支持地点检索、逆地理编码、实时路况与路线规划（自动纠偏 BD-09）。',
    transport: 'streamable-http',
    coordSystem: 'bd09',
    urlTemplate: 'https://mcp.map.baidu.com/mcp?ak={{BAIDU_AK}}',
    docsUrl: 'https://lbsyun.baidu.com/',
    fields: [
      {
        key: 'BAIDU_AK',
        label: '百度地图服务端 AK',
        placeholder: '输入百度地图开放平台「服务端」AK',
        secret: true,
        required: true,
      },
    ],
  },
  {
    id: 'tavily-search',
    name: 'Tavily 联网搜索 MCP',
    badge: '攻略补充',
    description: '让大模型实时联网搜索当地最新网红餐厅、避雷贴、营业时间变更等实时信息。',
    transport: 'streamable-http',
    urlTemplate: 'https://mcp.tavily.com/mcp/?tavilyApiKey={{TAVILY_API_KEY}}',
    docsUrl: 'https://tavily.com/',
    fields: [
      {
        key: 'TAVILY_API_KEY',
        label: 'Tavily API Key',
        placeholder: 'tvly-...',
        secret: true,
        required: true,
      },
    ],
  },
  {
    id: 'custom-http',
    name: '自定义远程 MCP (HTTP / SSE)',
    badge: '万能扩展',
    description: '接入任意第三方或自建的远程 MCP 服务器（如飞猪、天气、Notion、小红书搜索代理等）。',
    transport: 'streamable-http',
    urlTemplate: '{{CUSTOM_URL}}',
    fields: [
      {
        key: 'CUSTOM_URL',
        label: 'MCP Server URL',
        placeholder: 'https://example.com/mcp',
        required: true,
      },
    ],
  },
];

function normalizeFieldValue(fieldKey: string, rawValue: string, isFullUrlPlaceholder: boolean): string {
  const trimmed = (rawValue ?? '').trim();
  if (!trimmed) return '';
  if (isFullUrlPlaceholder) return trimmed;

  // If user pasted a full URL (e.g. https://mcp.amap.com/mcp?key=xxx) into a Key field, extract the key/ak param
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const extracted =
        parsed.searchParams.get('key') ||
        parsed.searchParams.get('ak') ||
        parsed.searchParams.get('tavilyApiKey');
      if (extracted) return extracted.trim();
    } catch {
      // fall through
    }
  }

  // If user pasted "key=xxx" or "ak=xxx" into a Key field, strip the prefix
  if (/^(key|ak|tavilyApiKey)=/i.test(trimmed) && /(KEY|AK)$/i.test(fieldKey)) {
    return trimmed.replace(/^(key|ak|tavilyApiKey)=/i, '').trim();
  }

  return trimmed;
}

export function renderUrlTemplate(template: string, fields: Record<string, string>): string {
  const trimmedTemplate = template.trim();
  // Full-URL placeholder like "{{CUSTOM_URL}}" must NOT be percent-encoded
  const fullPlaceholderMatch = /^\{\{(\w+)\}\}$/.exec(trimmedTemplate);
  if (fullPlaceholderMatch) {
    const key = fullPlaceholderMatch[1];
    return normalizeFieldValue(key, fields[key] ?? '', true);
  }

  return trimmedTemplate.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const cleaned = normalizeFieldValue(key, fields[key] ?? '', false);
    return encodeURIComponent(cleaned);
  });
}
