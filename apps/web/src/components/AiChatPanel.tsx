import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type {
  AiPinMode,
  ChatMessage,
  LLMProfile,
  RecommendedPlaceCard,
} from '@tuling/shared';

interface AiChatPanelProps {
  dark: boolean;
  messages: ChatMessage[];
  sending: boolean;
  llmProfiles: LLMProfile[];
  selectedLlmId: string;
  pinMode: AiPinMode;
  destinationCity: string;
  onSelectLlm: (id: string) => void;
  onChangePinMode: (mode: AiPinMode) => void;
  onSend: (text: string) => void;
  onAddCardToMap: (card: RecommendedPlaceCard) => Promise<void>;
  onFocusCard: (card: RecommendedPlaceCard) => void;
  onOpenSettings: () => void;
}

export function AiChatPanel({
  dark,
  messages,
  sending,
  llmProfiles,
  selectedLlmId,
  pinMode,
  destinationCity,
  onSelectLlm,
  onChangePinMode,
  onSend,
  onAddCardToMap,
  onFocusCard,
  onOpenSettings,
}: AiChatPanelProps) {
  const [input, setInput] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';

  const quickPrompts = [
    `${destinationCity}当地人最火热的食物是什么？推荐3家名店`,
    `帮我规划${destinationCity}2天不走回头路的慢游路线`,
    `我当前地图屏幕附近有什么好吃好逛的？`,
  ];

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    onSend(trimmed);
  };

  return (
    <aside
      className={`flex max-h-[calc(100vh-104px)] w-[392px] flex-col rounded-[26px] p-4 ${glass}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[14px] font-semibold leading-tight">图灵 AI 规划师</div>
            <div className={`text-[11px] ${muted}`}>接入 MCP 工具 · 自动实景图与纠偏</div>
          </div>
        </div>

        {/* Auto vs Manual Confirm Pin Mode Switch */}
        <div
          className={`flex items-center rounded-full p-0.5 text-[11px] font-medium ${
            dark ? 'bg-white/10' : 'bg-black/6'
          }`}
          title="控制 AI 是否自动在地图上标点"
        >
          <button
            type="button"
            onClick={() => onChangePinMode('auto')}
            className={`rounded-full px-2.5 py-1 transition ${
              pinMode === 'auto'
                ? 'bg-blue-600 text-white shadow-sm'
                : muted
            }`}
          >
            自动标点
          </button>
          <button
            type="button"
            onClick={() => onChangePinMode('confirm')}
            className={`rounded-full px-2.5 py-1 transition ${
              pinMode === 'confirm'
                ? 'bg-blue-600 text-white shadow-sm'
                : muted
            }`}
          >
            手动确认
          </button>
        </div>
      </div>

      {/* Active LLM Bar */}
      <div
        className={`mb-3 flex items-center justify-between gap-2 rounded-2xl px-3 py-1.5 text-xs ${
          dark ? 'bg-white/6' : 'bg-black/4'
        }`}
      >
        {llmProfiles.length > 0 ? (
          <select
            value={selectedLlmId}
            onChange={(e) => onSelectLlm(e.target.value)}
            className="min-w-0 flex-1 bg-transparent font-medium outline-none"
          >
            {llmProfiles.map((p) => (
              <option key={p.id} value={p.id} className="text-zinc-900">
                {p.name} ({p.modelName})
              </option>
            ))}
          </select>
        ) : (
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex flex-1 items-center gap-1.5 text-left font-medium text-amber-600 hover:underline dark:text-amber-400"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>点击配置 DeepSeek / 大模型 Key 开始对话</span>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className={`shrink-0 text-[11px] hover:underline ${muted}`}
        >
          配置沙盒
        </button>
      </div>

      {/* Chat Messages */}
      <div ref={scrollRef} className="thin-scroll flex-1 space-y-3 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="space-y-3 py-2">
            <div
              className={`rounded-2xl p-3.5 text-xs leading-relaxed ${
                dark ? 'bg-white/6 text-zinc-300' : 'bg-white/75 text-zinc-600'
              }`}
            >
              你好，我是<strong>图灵</strong>。告诉我你想去哪儿、爱吃什么，我会结合你接入的高德/百度等 MCP 工具，为你查真实位置、挂实景图并顺路画在地图上。
            </div>
            <div className="space-y-1.5">
              <div className={`px-1 text-[11px] font-medium ${muted}`}>试试直接问我：</div>
              {quickPrompts.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onSend(q)}
                  disabled={sending}
                  className={`block w-full rounded-2xl border px-3 py-2 text-left text-xs transition ${
                    dark
                      ? 'border-white/10 bg-white/5 hover:bg-white/10'
                      : 'border-black/5 bg-white/75 hover:bg-white'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {/* MCP Tool Traces (auto-collapsed when > 3 so chat stays clean) */}
              {m.toolTraces && m.toolTraces.length > 0 && (
                <div className="mb-1.5 w-full">
                  {m.toolTraces.length > 3 && !expandedTraces[m.id] ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTraces((prev) => ({ ...prev, [m.id]: true }))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-medium transition ${
                        dark
                          ? 'bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20'
                      }`}
                    >
                      <Wrench className="h-3 w-3" />
                      <span>已调用 {m.toolTraces.length} 次 MCP / 地图工具（点击展开）</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {m.toolTraces.map((t, i) => (
                        <span
                          key={i}
                          title={t.summary}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            t.status === 'ok'
                              ? dark
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-emerald-500/12 text-emerald-700'
                              : 'bg-red-500/15 text-red-600'
                          }`}
                        >
                          <Wrench className="h-2.5 w-2.5" />
                          {t.serverName} · {t.toolName}
                        </span>
                      ))}
                      {m.toolTraces.length > 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTraces((prev) => ({ ...prev, [m.id]: false }))
                          }
                          className="text-[10px] text-zinc-400 hover:underline"
                        >
                          收起
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Message Bubble */}
              <div
                className={`max-w-[92%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : dark
                      ? 'bg-white/8 text-zinc-100'
                      : 'bg-white/85 text-zinc-800 shadow-xs'
                }`}
              >
                {m.content}
              </div>

              {/* Photo Place Cards */}
              {m.cards && m.cards.length > 0 && (
                <div className="mt-2 w-full space-y-2">
                  {m.cards.map((card) => {
                    const isAdded = Boolean(card.addedPlaceId);
                    const photo = card.photos[0]?.url;
                    return (
                      <div
                        key={card.tempId}
                        onClick={() => onFocusCard(card)}
                        className={`cursor-pointer overflow-hidden rounded-2xl border transition ${
                          dark
                            ? 'border-white/10 bg-white/8 hover:bg-white/12'
                            : 'border-black/6 bg-white/90 hover:bg-white shadow-xs'
                        }`}
                      >
                        {photo ? (
                          <div className="relative h-28 w-full overflow-hidden bg-zinc-200 dark:bg-zinc-800">
                            <img
                              src={photo}
                              alt={card.name}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                            <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                              Day {card.dayIndex}
                            </span>
                            {card.rating && (
                              <span className="absolute right-2 top-2 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                                ★ {card.rating}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div
                            className={`flex items-center justify-between px-3 pt-2.5 text-[10px] ${muted}`}
                          >
                            <span className="inline-flex items-center gap-1">
                              <ImageIcon className="h-3 w-3" />
                              配置高德 Web 服务 Key 后可自动展示实景图
                            </span>
                            <span>Day {card.dayIndex}</span>
                          </div>
                        )}

                        <div className="p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold">{card.name}</div>
                              <div className={`mt-0.5 flex items-center gap-1.5 text-[11px] ${muted}`}>
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span className="truncate">{card.address || card.city || '已自动纠偏坐标'}</span>
                                {card.cost && <span className="shrink-0">· {card.cost}</span>}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isAdded || addingId === card.tempId}
                              onClick={async (e) => {
                                e.stopPropagation();
                                setAddingId(card.tempId);
                                try {
                                  await onAddCardToMap(card);
                                } finally {
                                  setAddingId(null);
                                }
                              }}
                              className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                                isAdded
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-blue-600 text-white hover:bg-blue-700'
                              }`}
                            >
                              {isAdded ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  <span>已标点</span>
                                </>
                              ) : addingId === card.tempId ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <>
                                  <Plus className="h-3 w-3" />
                                  <span>标到地图</span>
                                </>
                              )}
                            </button>
                          </div>

                          {card.reason && (
                            <p className={`mt-1.5 text-[11px] leading-relaxed ${muted}`}>
                              {card.reason}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className={`flex items-center gap-2 px-2 py-1 text-xs ${muted}`}>
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
            <span>图灵正在调用大模型与 MCP 工具查询真实地点…</span>
          </div>
        )}
      </div>

      {/* Input Box */}
      <div
        className={`mt-3 flex items-end gap-2 rounded-2xl border p-2 ${
          dark ? 'border-white/12 bg-white/6' : 'border-black/8 bg-white/85'
        }`}
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder="问图灵：当地最火的美食是什么 / 帮我排3天顺路路线…"
          className="max-h-24 flex-1 resize-none bg-transparent px-1.5 py-1 text-[13px] outline-none placeholder:text-zinc-400"
        />
        <button
          type="button"
          onClick={handleSubmit}
          disabled={sending || !input.trim()}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-40"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}
