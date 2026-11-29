import { useState } from 'react';
import { CheckCircle2, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import type { AiReorganizeResponse, Place, Trip } from '@tuling/shared';
import { api } from '../lib/api.ts';

interface AiReorganizeModalProps {
  open: boolean;
  dark: boolean;
  trip: Trip | null;
  selectedLlmId: string;
  onClose: () => void;
  onApplyPlan: (
    dayOrders: Array<{ dayId: string; placeIds: string[]; title?: string; summary?: string }>,
  ) => Promise<void>;
}

const PREF_PRESETS = [
  '松弛不累人，每天 2~3 站，绝不走回头路',
  '吃货优先，按午饭晚饭时间顺路穿插美食和景点',
  '上午精力好安排大景点，下午安排茶咖和慢逛',
];

export function AiReorganizeModal({
  open,
  dark,
  trip,
  selectedLlmId,
  onClose,
  onApplyPlan,
}: AiReorganizeModalProps) {
  const [preference, setPreference] = useState(PREF_PRESETS[0]);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<AiReorganizeResponse | null>(null);

  if (!open || !trip) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const allPlaces = trip.days.flatMap((d) => d.places);
  const placeMap = new Map<string, Place>(allPlaces.map((p) => [p.id, p]));
  const emptyDaysCount = trip.days.filter((d) => d.places.length === 0).length;

  const handleGenerate = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.aiReorganizeTrip(trip.id, {
        llmProfileId: selectedLlmId || undefined,
        preference,
      });
      setPlan(res.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 整理失败');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      await onApplyPlan(
        plan.days.map((d) => ({
          dayId: d.dayId,
          placeIds: d.placeIds,
          title: d.title,
          summary: d.summary,
        })),
      );
      setPlan(null);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm">
      <div
        className={`flex max-h-[86vh] w-[640px] max-w-full flex-col overflow-hidden rounded-[28px] ${glass}`}
      >
        <div className="flex items-center justify-between border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-blue-600 text-white shadow-sm">
              <Wand2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">AI 一键整理多日路线 & 舒适度评估</h2>
              <p className={`text-xs ${muted}`}>
                当前共 {trip.days.length} 天（含 {emptyDaysCount} 个空白天）· {allPlaces.length} 个已有地点（100% 保留不丢失）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 hover:bg-black/6 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 space-y-4 overflow-y-auto p-6">
          {/* Preference Input */}
          <div className="space-y-2">
            <div className="text-xs font-medium">告诉图灵你的节奏偏好（可选）</div>
            <div className="flex flex-wrap gap-1.5">
              {PREF_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreference(p)}
                  className={`rounded-full border px-3 py-1 text-[11px] transition ${
                    preference === p
                      ? 'border-blue-500 bg-blue-500/12 text-blue-600 dark:text-blue-400'
                      : dark
                        ? 'border-white/12 bg-white/5 hover:bg-white/10'
                        : 'border-black/8 bg-white hover:bg-zinc-50'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            <input
              value={preference}
              onChange={(e) => setPreference(e.target.value)}
              placeholder="例如：第一天下午才落地，第三天中午要赶高铁…"
              className={`w-full rounded-xl border px-3.5 py-2 text-xs outline-none focus:border-blue-500 ${
                dark
                  ? 'border-white/12 bg-white/6 text-white'
                  : 'border-black/10 bg-white text-zinc-900'
              }`}
            />
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading || allPlaces.length < 2}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-2.5 text-xs font-medium text-white shadow-sm transition hover:opacity-95 disabled:opacity-40"
          >
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>图灵正在按经纬度聚拢片区并评估轻松度…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>{plan ? '重新生成整理方案' : '开始 AI 一键整理与评估'}</span>
              </>
            )}
          </button>

          {error && (
            <div className="rounded-2xl bg-red-500/12 px-4 py-2.5 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {/* Plan Preview */}
          {plan && (
            <div className="space-y-4 pt-1">
              <div
                className={`rounded-2xl border p-4 ${
                  dark
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-emerald-500/25 bg-emerald-50/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>路线合理性与舒适度评估</span>
                  </div>
                  <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                    {plan.comfortScore} 分
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed opacity-90">{plan.evaluation}</p>
                {plan.tips.length > 0 && (
                  <ul className="mt-2 space-y-1 text-[11px] opacity-85">
                    {plan.tips.map((t, i) => (
                      <li key={i}>• {t}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2.5">
                {plan.days.map((d) => {
                  const origDay = trip.days.find((x) => x.id === d.dayId);
                  return (
                    <div
                      key={d.dayId}
                      className={`rounded-2xl border p-3.5 ${
                        dark ? 'border-white/10 bg-white/5' : 'border-black/6 bg-white/85'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: origDay?.colorHex || '#007AFF' }}
                          />
                          <span>{d.title}</span>
                        </div>
                        <span className={`text-[11px] ${muted}`}>{d.placeIds.length} 站</span>
                      </div>
                      {d.summary && <p className={`mt-1 text-[11px] ${muted}`}>{d.summary}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {d.placeIds.length === 0 ? (
                          <span className={`text-[11px] italic ${muted}`}>
                            留白自由活动（后续可手动拖入或让 AI 补充）
                          </span>
                        ) : (
                          d.placeIds.map((pid, idx) => {
                            const p = placeMap.get(pid);
                            if (!p) return null;
                            return (
                              <span
                                key={pid}
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                  dark ? 'bg-white/10 text-zinc-100' : 'bg-black/5 text-zinc-800'
                                }`}
                              >
                                <span
                                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-white"
                                  style={{ backgroundColor: origDay?.colorHex || '#007AFF' }}
                                >
                                  {idx + 1}
                                </span>
                                <span>{p.name}</span>
                              </span>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {plan && (
          <div className="flex items-center justify-end gap-2 border-t border-black/6 px-6 py-3.5 dark:border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
            >
              先不改
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={handleApply}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>应用到行程（之后仍可自由拖拽微调）</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
