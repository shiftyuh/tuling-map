import { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Globe,
  Loader2,
  Plug,
  Plus,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  LLM_PRESETS,
  MCP_PRESET_TEMPLATES,
  type LLMProfile,
  type MapSettings,
  type McpServerConfig,
} from '@tuling/shared';
import { api } from '../lib/api.ts';

interface SettingsModalProps {
  open: boolean;
  dark: boolean;
  mapSettings: MapSettings;
  llmProfiles: LLMProfile[];
  mcpServers: McpServerConfig[];
  onClose: () => void;
  onMapSettingsUpdated: (s: MapSettings) => void;
  onLlmProfilesUpdated: (list: LLMProfile[]) => void;
  onMcpServersUpdated: (list: McpServerConfig[]) => void;
}

type TabKey = 'llm' | 'mcp' | 'map';

export function SettingsModal({
  open,
  dark,
  mapSettings,
  llmProfiles,
  mcpServers,
  onClose,
  onMapSettingsUpdated,
  onLlmProfilesUpdated,
  onMcpServersUpdated,
}: SettingsModalProps) {
  const [tab, setTab] = useState<TabKey>('llm');

  // LLM Form
  const [llmName, setLlmName] = useState('DeepSeek');
  const [llmBaseUrl, setLlmBaseUrl] = useState('https://api.deepseek.com/v1');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmModel, setLlmModel] = useState('deepseek-chat');
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmStatus, setLlmStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // MCP Form
  const [selectedPresetId, setSelectedPresetId] = useState(MCP_PRESET_TEMPLATES[0].id);
  const [mcpName, setMcpName] = useState(MCP_PRESET_TEMPLATES[0].name);
  const [mcpFieldValues, setMcpFieldValues] = useState<Record<string, string>>({});
  const [mcpSaveError, setMcpSaveError] = useState<string | null>(null);
  const [mcpTestingId, setMcpTestingId] = useState<string | null>(null);
  const [mcpTestResult, setMcpTestResult] = useState<
    Record<
      string,
      {
        ok: boolean;
        msg: string;
        requestUrl?: string;
        httpStatus?: number;
        rawResponse?: string;
      }
    >
  >({});

  // Map Settings draft
  const [draftMap, setDraftMap] = useState<MapSettings>(mapSettings);
  const [mapSavedTip, setMapSavedTip] = useState(false);

  if (!open) return null;

  const activePreset =
    MCP_PRESET_TEMPLATES.find((p) => p.id === selectedPresetId) ?? MCP_PRESET_TEMPLATES[0];

  const inputCls = dark
    ? 'w-full rounded-xl border border-white/12 bg-white/6 px-3 py-2 text-xs text-white outline-none focus:border-blue-500'
    : 'w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500';

  const handleSaveLlm = async () => {
    setLlmStatus(null);
    try {
      const res = await api.saveLlmProfile({
        name: llmName,
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        modelName: llmModel,
        isDefault: llmProfiles.length === 0,
      });
      onLlmProfilesUpdated(res.profiles);
      setLlmApiKey('');
      setLlmStatus({ ok: true, msg: `已保存模型「${res.profile.name}」` });
    } catch (err) {
      setLlmStatus({ ok: false, msg: err instanceof Error ? err.message : '保存失败' });
    }
  };

  const handleTestLlm = async () => {
    setLlmTesting(true);
    setLlmStatus(null);
    try {
      const res = await api.testLlmProfile({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        modelName: llmModel,
      });
      setLlmStatus({ ok: true, msg: `连接成功！模型返回：${res.reply}` });
    } catch (err) {
      setLlmStatus({ ok: false, msg: err instanceof Error ? err.message : '连接失败' });
    } finally {
      setLlmTesting(false);
    }
  };

  const handleSaveMcp = async () => {
    setMcpSaveError(null);
    for (const f of activePreset.fields) {
      if (f.required && !(mcpFieldValues[f.key] ?? '').trim()) {
        setMcpSaveError(`请先填写：${f.label}`);
        return;
      }
    }
    try {
      const res = await api.saveMcpServer({
        name: mcpName.trim() || activePreset.name,
        presetId: activePreset.id,
        transport: activePreset.transport,
        fieldValues: mcpFieldValues,
        enabled: true,
        coordSystem: activePreset.coordSystem,
      });
      onMcpServersUpdated(res.servers);
      setMcpFieldValues({});
    } catch (err) {
      setMcpSaveError(err instanceof Error ? err.message : '保存 MCP 失败');
    }
  };

  const handleTestMcp = async (id: string) => {
    setMcpTestingId(id);
    try {
      const res = await api.testMcpServer(id);
      setMcpTestResult((prev) => ({
        ...prev,
        [id]: {
          ok: res.ok,
          msg: res.ok
            ? `连接成功！发现 ${res.toolCount} 个工具：${res.tools.slice(0, 5).join('、')}${
                res.tools.length > 5 ? '…' : ''
              }`
            : res.error || '连接失败',
          requestUrl: res.debug?.requestUrl,
          httpStatus: res.debug?.httpStatus,
          rawResponse: res.debug?.rawResponse,
        },
      }));
    } catch (err) {
      setMcpTestResult((prev) => ({
        ...prev,
        [id]: { ok: false, msg: err instanceof Error ? err.message : '连接失败' },
      }));
    } finally {
      setMcpTestingId(null);
    }
  };

  const handleSaveMap = async () => {
    const res = await api.saveMapSettings(draftMap);
    onMapSettingsUpdated(res.settings);
    setMapSavedTip(true);
    setTimeout(() => setMapSavedTip(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm">
      <div
        className={`flex max-h-[86vh] w-[720px] max-w-full flex-col overflow-hidden rounded-[28px] ${
          dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900'
        }`}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div>
            <h2 className="text-[17px] font-semibold">图灵 · 万能接口与外观配置中心</h2>
            <p className="text-xs text-zinc-500">
              自由配置大模型 Key、大厂 MCP 模板与地图底图，所有配置保存在你的个人服务端
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 hover:bg-black/6 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-black/6 px-6 py-2.5 dark:border-white/10">
          {[
            { key: 'llm' as const, label: '大模型接口 (DeepSeek / 通用)', icon: Cpu },
            { key: 'mcp' as const, label: '万能 MCP 沙盒模板', icon: Plug },
            { key: 'map' as const, label: '地图底图与苹果风样式', icon: Globe },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key);
                  if (item.key === 'map') setDraftMap(mapSettings);
                }}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : dark
                      ? 'text-zinc-300 hover:bg-white/10'
                      : 'text-zinc-600 hover:bg-black/5'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="thin-scroll flex-1 overflow-y-auto p-6">
          {/* TAB 1: LLM */}
          {tab === 'llm' && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 text-xs font-semibold">快速填入预设模板</div>
                <div className="flex flex-wrap gap-1.5">
                  {LLM_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setLlmName(p.name);
                        setLlmBaseUrl(p.baseUrl);
                        setLlmModel(p.defaultModel);
                      }}
                      className={`rounded-full border px-3 py-1 text-xs transition ${
                        dark
                          ? 'border-white/12 bg-white/6 hover:bg-white/12'
                          : 'border-black/8 bg-white hover:bg-blue-50'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">配置名称</label>
                  <input
                    value={llmName}
                    onChange={(e) => setLlmName(e.target.value)}
                    placeholder="例如：DeepSeek 主力"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">模型名称 (Model Name)</label>
                  <input
                    value={llmModel}
                    onChange={(e) => setLlmModel(e.target.value)}
                    placeholder="deepseek-chat"
                    className={inputCls}
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-medium">API 地址 (Base URL)</label>
                  <input
                    value={llmBaseUrl}
                    onChange={(e) => setLlmBaseUrl(e.target.value)}
                    placeholder="https://api.deepseek.com/v1"
                    className={inputCls}
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-medium">API Key</label>
                  <input
                    type="password"
                    value={llmApiKey}
                    onChange={(e) => setLlmApiKey(e.target.value)}
                    placeholder="sk-..."
                    className={inputCls}
                  />
                </div>
              </div>

              {llmStatus && (
                <div
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                    llmStatus.ok
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/12 text-red-600 dark:text-red-400'
                  }`}
                >
                  {llmStatus.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{llmStatus.msg}</span>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleTestLlm}
                  disabled={llmTesting || !llmApiKey.trim()}
                  className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium transition disabled:opacity-40 ${
                    dark
                      ? 'border-white/15 bg-white/8 hover:bg-white/15'
                      : 'border-black/10 bg-white hover:bg-zinc-50'
                  }`}
                >
                  {llmTesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>测试连通性</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveLlm}
                  disabled={!llmApiKey.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>保存并添加到列表</span>
                </button>
              </div>

              {/* Saved LLM List */}
              <div className="pt-2">
                <div className="mb-2 text-xs font-semibold">
                  已保存的大模型 ({llmProfiles.length})
                </div>
                {llmProfiles.length === 0 ? (
                  <p className="text-xs text-zinc-500">尚未添加模型，填入你的 DeepSeek Key 保存即可。</p>
                ) : (
                  <div className="space-y-2">
                    {llmProfiles.map((p) => (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 ${
                          dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/80'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2 text-xs font-semibold">
                            <span>{p.name}</span>
                            <span className="rounded-full bg-blue-500/12 px-2 py-0.5 text-[10px] text-blue-600 dark:text-blue-400">
                              {p.modelName}
                            </span>
                            {p.isDefault && (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-600">
                                默认
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500">{p.baseUrl}</div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.deleteLlmProfile(p.id);
                            onLlmProfilesUpdated(res.profiles);
                          }}
                          className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: MCP HUB */}
          {tab === 'mcp' && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 text-xs font-semibold">选择大厂 MCP 预设模板（填 Key 即用）</div>
                <div className="grid grid-cols-2 gap-2.5">
                  {MCP_PRESET_TEMPLATES.map((tpl) => {
                    const active = tpl.id === selectedPresetId;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setSelectedPresetId(tpl.id);
                          setMcpName(tpl.name);
                          setMcpFieldValues({});
                        }}
                        className={`rounded-2xl border p-3 text-left transition ${
                          active
                            ? 'border-blue-500 bg-blue-500/10'
                            : dark
                              ? 'border-white/10 bg-white/5 hover:bg-white/10'
                              : 'border-black/8 bg-white/80 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{tpl.name}</span>
                          <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                            {tpl.badge}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-zinc-500">
                          {tpl.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`space-y-3 rounded-2xl border p-4 ${
                  dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/75'
                }`}
              >
                <div>
                  <label className="mb-1 block text-xs font-medium">工具名称</label>
                  <input
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    className={inputCls}
                  />
                </div>
                {activePreset.fields.map((f) => (
                  <div key={f.key}>
                    <label className="mb-1 block text-xs font-medium">{f.label}</label>
                    <input
                      type={f.secret ? 'password' : 'text'}
                      value={mcpFieldValues[f.key] ?? ''}
                      onChange={(e) =>
                        setMcpFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      placeholder={f.placeholder}
                      className={inputCls}
                    />
                    {f.helpText && <p className="mt-1 text-[11px] text-zinc-500">{f.helpText}</p>}
                  </div>
                ))}
                {mcpSaveError && (
                  <p className="rounded-xl bg-red-500/12 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                    {mcpSaveError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleSaveMcp}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>接入到万能 MCP 沙盒</span>
                </button>
              </div>

              {/* Saved MCP list */}
              <div>
                <div className="mb-2 text-xs font-semibold">
                  已接入的 MCP 工具 ({mcpServers.length})
                </div>
                {mcpServers.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    尚未接入 MCP。建议优先接入「高德地图官方 MCP」，大模型即可实时查询真实 POI、路线和天气。
                  </p>
                ) : (
                  <div className="space-y-2">
                    {mcpServers.map((s) => {
                      const testRes = mcpTestResult[s.id];
                      return (
                        <div
                          key={s.id}
                          className={`rounded-2xl border p-3 ${
                            dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-xs font-semibold">
                                <span>{s.name}</span>
                                <span className="rounded-full bg-zinc-500/15 px-2 py-0.5 text-[10px]">
                                  {s.transport}
                                </span>
                                {s.coordSystem && (
                                  <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-600 dark:text-indigo-300">
                                    自动纠偏 {s.coordSystem.toUpperCase()}
                                  </span>
                                )}
                              </div>
                              {s.url && (
                                <div className="mt-1 truncate font-mono text-[10px] text-zinc-500">
                                  {s.url}
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleTestMcp(s.id)}
                                disabled={mcpTestingId === s.id}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                                  dark
                                    ? 'border-white/15 hover:bg-white/10'
                                    : 'border-black/10 hover:bg-black/5'
                                }`}
                              >
                                {mcpTestingId === s.id ? '测试中…' : '测试工具'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await api.deleteMcpServer(s.id);
                                  onMcpServersUpdated(res.servers);
                                }}
                                className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {testRes && (
                            <div
                              className={`mt-2 space-y-1.5 rounded-xl px-3 py-2 text-[11px] ${
                                testRes.ok
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-red-500/12 text-red-600 dark:text-red-400'
                              }`}
                            >
                              <div className="font-medium">{testRes.msg}</div>
                              {testRes.requestUrl && (
                                <div className="break-all font-mono text-[10px] opacity-90">
                                  实际请求 URL：{testRes.requestUrl}
                                  {testRes.httpStatus ? ` (HTTP ${testRes.httpStatus})` : ''}
                                </div>
                              )}
                              {testRes.rawResponse && !testRes.ok && (
                                <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/10 p-2 font-mono text-[10px] dark:bg-black/30">
                                  原始返回：{testRes.rawResponse}
                                </pre>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: MAP */}
          {tab === 'map' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">当前地图引擎（支持随时切换）</label>
                  <select
                    value={draftMap.activeEngine}
                    onChange={(e) =>
                      setDraftMap({
                        ...draftMap,
                        activeEngine: e.target.value as MapSettings['activeEngine'],
                      })
                    }
                    className={inputCls}
                  >
                    <option value="amap" className="text-zinc-900">
                      高德地图 3D 苹果风（国内首选，需 JS Key）
                    </option>
                    <option value="maplibre" className="text-zinc-900">
                      MapLibre 苹果风矢量（免 Key / 国际通用）
                    </option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium">外观主题</label>
                  <select
                    value={draftMap.theme}
                    onChange={(e) =>
                      setDraftMap({
                        ...draftMap,
                        theme: e.target.value as MapSettings['theme'],
                      })
                    }
                    className={inputCls}
                  >
                    <option value="apple-light" className="text-zinc-900">
                      苹果浅色（清淡高雅）
                    </option>
                    <option value="apple-dark" className="text-zinc-900">
                      苹果深色（夜间护眼）
                    </option>
                  </select>
                </div>
              </div>

              <div
                className={`space-y-3 rounded-2xl border p-4 ${
                  dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/75'
                }`}
              >
                <div className="text-xs font-semibold">高德地图配置（自动完成 WGS-84 ↔ GCJ-02 纠偏）</div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    高德 Web 端 (JS API) Key（用于前端 3D 地图渲染）
                  </label>
                  <input
                    value={draftMap.amapJsKey}
                    onChange={(e) => setDraftMap({ ...draftMap, amapJsKey: e.target.value })}
                    placeholder="填入高德开放平台「Web端(JS API)」Key"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    高德安全密钥 (securityJsCode)
                  </label>
                  <input
                    type="password"
                    value={draftMap.amapSecurityJsCode}
                    onChange={(e) =>
                      setDraftMap({ ...draftMap, amapSecurityJsCode: e.target.value })
                    }
                    placeholder="高德 JS API 2.0 配套安全密钥"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    高德 Web 服务 Key（用于自动抓取美食/景点真实实景图）
                  </label>
                  <input
                    type="password"
                    value={draftMap.amapWebServiceKey}
                    onChange={(e) =>
                      setDraftMap({ ...draftMap, amapWebServiceKey: e.target.value })
                    }
                    placeholder="若已在 MCP 沙盒填过高德 Web 服务 Key，此处可留空自动复用"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    自定义高德样式 ID（可选，默认内置苹果浅/深风格）
                  </label>
                  <input
                    value={draftMap.amapCustomStyleId}
                    onChange={(e) =>
                      setDraftMap({ ...draftMap, amapCustomStyleId: e.target.value })
                    }
                    placeholder="例如 amap://styles/xxxxxxxx（留空即使用内置苹果风）"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSaveMap}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700"
                >
                  保存并立即生效
                </button>
                {mapSavedTip && (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    ✓ 已保存并切换！
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
