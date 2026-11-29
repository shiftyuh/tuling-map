import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, RefreshCw, X } from 'lucide-react';
import {
  formatDistance,
  formatDuration,
  type Place,
  type RouteSegment,
  type TransportMode,
} from '@tuling/shared';

export const TRANSPORT_OPTIONS: Array<{
  mode: TransportMode;
  emoji: string;
  label: string;
}> = [
  { mode: 'walking', emoji: '🚶', label: '步行' },
  { mode: 'riding', emoji: '🚲', label: '骑行' },
  { mode: 'transit', emoji: '🚇', label: '公交地铁' },
  { mode: 'driving', emoji: '🚗', label: '驾车/打车' },
  { mode: 'custom', emoji: '🚄', label: '自定义' },
];

export function getTransportDisplay(segment: RouteSegment): { emoji: string; label: string } {
  const found = TRANSPORT_OPTIONS.find((o) => o.mode === segment.mode);
  if (segment.mode === 'custom' && segment.customModeLabel?.trim()) {
    return { emoji: '🚄', label: segment.customModeLabel.trim() };
  }
  return found ?? { emoji: '🚗', label: '驾车' };
}

interface RouteSegmentModalProps {
  open: boolean;
  dark: boolean;
  fromPlace: Place | null;
  toPlace: Place | null;
  segment: RouteSegment | null;
  onClose: () => void;
  onSave: (payload: {
    fromPlaceId: string;
    toPlaceId: string;
    mode: TransportMode;
    customModeLabel?: string;
    distanceMeters?: number;
    durationMinutes?: number;
    note?: string;
    autoCalculate?: boolean;
  }) => Promise<void>;
}

export function RouteSegmentModal({
  open,
  dark,
  fromPlace,
  toPlace,
  segment,
  onClose,
  onSave,
}: RouteSegmentModalProps) {
  const [mode, setMode] = useState<TransportMode>('driving');
  const [customModeLabel, setCustomModeLabel] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [durationMin, setDurationMin] = useState('');
  const [note, setNote] = useState('');
  const [keepDistance, setKeepDistance] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!segment) return;
    setMode(segment.mode);
    setCustomModeLabel(segment.customModeLabel ?? '');
    setDistanceKm((segment.distanceMeters / 1000).toFixed(2));
    setDurationMin(String(segment.durationMinutes));
    setNote(segment.note ?? '');
  }, [segment]);

  if (!open || !fromPlace || !toPlace || !segment) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const inputCls = dark
    ? 'w-full rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs text-white outline-none focus:border-blue-500'
    : 'w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500';

  const handleAutoCalc = async (targetMode: TransportMode) => {
    setMode(targetMode);
    if (targetMode === 'custom') return;
    setSaving(true);
    try {
      if (keepDistance) {
        const meters = Math.max(10, Math.round((Number(distanceKm) || 0) * 1000));
        const speedMap: Record<string, number> = {
          walking: 75,
          riding: 220,
          transit: 300,
          driving: 480,
        };
        const estMin = Math.max(1, Math.round(meters / (speedMap[targetMode] ?? 300)));
        await onSave({
          fromPlaceId: fromPlace.id,
          toPlaceId: toPlace.id,
          mode: targetMode,
          distanceMeters: meters,
          durationMinutes: estMin,
          note,
          autoCalculate: false,
        });
      } else {
        await onSave({
          fromPlaceId: fromPlace.id,
          toPlaceId: toPlace.id,
          mode: targetMode,
          note,
          autoCalculate: true,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleManualSave = async () => {
    setSaving(true);
    try {
      const meters = Math.max(10, Math.round((Number(distanceKm) || 0) * 1000));
      const minutes = Math.max(1, Math.round(Number(durationMin) || 1));
      await onSave({
        fromPlaceId: fromPlace.id,
        toPlaceId: toPlace.id,
        mode,
        customModeLabel: mode === 'custom' ? customModeLabel : undefined,
        distanceMeters: meters,
        durationMinutes: minutes,
        note,
        autoCalculate: false,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-xs">
      <div className={`w-[420px] max-w-full rounded-[26px] p-5 ${glass}`}>
        <div className="flex items-start justify-between gap-2 pb-3">
          <div className="min-w-0">
            <div className={`text-[11px] font-medium ${muted}`}>
              路线交通与耗时设置 ·{' '}
              {segment.source === 'amap'
                ? '高德实算'
                : segment.source === 'manual'
                  ? '手动自定义'
                  : '智能估算'}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
              <span className="truncate">{fromPlace.name}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-blue-500" />
              <span className="truncate">{toPlace.name}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 hover:bg-black/6 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Transport Mode Selector */}
        <div className="mb-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium">选择交通工具</span>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />}
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {TRANSPORT_OPTIONS.map((opt) => {
              const active = mode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  disabled={saving}
                  onClick={() => handleAutoCalc(opt.mode)}
                  className={`flex flex-col items-center gap-1 rounded-2xl border py-2 text-[11px] font-medium transition ${
                    active
                      ? 'border-blue-500 bg-blue-600 text-white shadow-sm'
                      : dark
                        ? 'border-white/10 bg-white/6 hover:bg-white/12'
                        : 'border-black/8 bg-white/80 hover:bg-white'
                  }`}
                >
                  <span className="text-base leading-none">{opt.emoji}</span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
          <label className={`mt-2 flex cursor-pointer items-center gap-1.5 text-[11px] ${muted}`}>
            <input
              type="checkbox"
              checked={keepDistance}
              onChange={(e) => setKeepDistance(e.target.checked)}
              className="rounded accent-blue-600"
            />
            <span>切换交通方式时锁定当前距离（取消勾选则按高德真实道路轨迹重算）</span>
          </label>
        </div>

        {/* Current summary */}
        <div
          className={`mb-4 flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs ${
            dark ? 'bg-white/6' : 'bg-black/4'
          }`}
        >
          <span>
            当前：{getTransportDisplay(segment).emoji} {getTransportDisplay(segment).label} ·{' '}
            <strong>{formatDistance(segment.distanceMeters)}</strong> ·{' '}
            <strong>{formatDuration(segment.durationMinutes)}</strong>
          </span>
          {mode !== 'custom' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAutoCalc(mode)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重新实算</span>
            </button>
          )}
        </div>

        {/* Manual / Custom fields */}
        <div className="space-y-3">
          {mode === 'custom' && (
            <div>
              <label className="mb-1 block text-xs font-medium">自定义交通工具名称</label>
              <input
                value={customModeLabel}
                onChange={(e) => setCustomModeLabel(e.target.value)}
                placeholder="例如：高铁、景区观光车、轮渡、索道"
                className={inputCls}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium">距离（公里 km）</label>
              <input
                type="number"
                step="0.1"
                min="0.05"
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">用时（分钟）</label>
              <input
                type="number"
                min="1"
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">交通备注（可选，会显示在路线上）</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：地铁2号线春熙路站D口 / 打车约15元"
              className={inputCls}
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={`flex-1 rounded-xl border py-2 text-xs font-medium ${
                dark ? 'border-white/15 hover:bg-white/10' : 'border-black/10 hover:bg-black/5'
              }`}
            >
              关闭
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleManualSave}
              className="flex-1 rounded-xl bg-blue-600 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              保存自定义交通与耗时
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
