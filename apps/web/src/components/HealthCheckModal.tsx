import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Sparkles,
  Stethoscope,
  X,
} from 'lucide-react';
import type { HealthCheckReport, Trip } from '@tuling/shared';
import { api } from '../lib/api.ts';

interface HealthCheckModalProps {
  open: boolean;
  dark: boolean;
  trip: Trip | null;
  onClose: () => void;
  onApplyOptimize: (dayOrders: Array<{ dayId: string; placeIds: string[] }>) => Promise<void>;
}

export function HealthCheckModal({
  open,
  dark,
  trip,
  onClose,
  onApplyOptimize,
}: HealthCheckModalProps) {
  const [report, setReport] = useState<HealthCheckReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (!open || !trip) return;
    setLoading(true);
    api
      .getHealthCheck(trip.id)
      .then((res) => setReport(res.report))
      .finally(() => setLoading(false));
  }, [open, trip]);

  if (!open || !trip) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';

  const scoreColor =
    (report?.score ?? 100) >= 90
      ? 'text-emerald-600 dark:text-emerald-400'
      : (report?.score ?? 100) >= 75
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-amber-600 dark:text-amber-400';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm">
      <div className={`flex max-h-[84vh] w-[560px] max-w-full flex-col overflow-hidden rounded-[28px] ${glass}`}>
        <div className="flex items-center justify-between border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
              <Stethoscope className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">行程动线体检官</h2>
              <p className={`text-xs ${muted}`}>自动排查折返绕路、单日超负荷与周一闭馆风险</p>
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
          {loading || !report ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
              <span>正在分析各天路线几何顺路度与节奏…</span>
            </div>
          ) : (
            <>
              {/* Score Banner */}
              <div
                className={`flex items-center justify-between rounded-2xl border p-4 ${
                  dark ? 'border-white/10 bg-white/6' : 'border-black/6 bg-white/80'
                }`}
              >
                <div>
                  <div className={`text-[11px] font-medium ${muted}`}>动线健康评分</div>
                  <div className="mt-1 text-xs leading-relaxed">{report.summary}</div>
                </div>
                <div className={`pl-4 text-right text-3xl font-bold tabular-nums ${scoreColor}`}>
                  {report.score}
                  <span className="ml-0.5 text-xs font-medium opacity-70">分</span>
                </div>
              </div>

              {/* Issues */}
              <div className="space-y-2.5">
                {report.issues.map((issue) => {
                  const style =
                    issue.severity === 'warning'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                      : issue.severity === 'good'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                        : 'border-blue-500/25 bg-blue-500/8 text-blue-800 dark:text-blue-200';
                  const Icon =
                    issue.severity === 'warning'
                      ? AlertTriangle
                      : issue.severity === 'good'
                        ? CheckCircle2
                        : Info;

                  return (
                    <div key={issue.id} className={`flex items-start gap-2.5 rounded-2xl border p-3.5 ${style}`}>
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                      <div className="space-y-1">
                        <div className="text-xs font-semibold">{issue.title}</div>
                        <p className="text-[11px] leading-relaxed opacity-90">{issue.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-black/6 px-6 py-3.5 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
          >
            关闭
          </button>
          {report?.canAutoOptimize && (
            <button
              type="button"
              disabled={applying}
              onClick={async () => {
                setApplying(true);
                try {
                  await onApplyOptimize(report.optimizedDayOrders);
                  onClose();
                } finally {
                  setApplying(false);
                }
              }}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>一键顺路重排（少走约 {report.savedKmEstimate} km）</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
