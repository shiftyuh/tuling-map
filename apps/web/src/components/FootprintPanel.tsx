import {
  Camera,
  Globe2,
  MapPin,
  MapPinPlus,
  Maximize2,
  Star,
  Trash2,
} from 'lucide-react';
import type { Footprint, FootprintStats } from '@tuling/shared';
import { api } from '../lib/api.ts';

interface FootprintPanelProps {
  footprints: Footprint[];
  stats: FootprintStats | null;
  selectedCity: string | 'all';
  selectedFootprintId: string | null;
  showTraceLine: boolean;
  manualCheckInMode: boolean;
  dark: boolean;
  onSelectCity: (city: string | 'all') => void;
  onSelectFootprint: (fp: Footprint) => void;
  onDeleteFootprint: (id: string) => void;
  onToggleTraceLine: () => void;
  onToggleManualCheckIn: () => void;
  onOpenExifImport: () => void;
  onFitFootprints: () => void;
}

export function FootprintPanel({
  footprints,
  stats,
  selectedCity,
  selectedFootprintId,
  showTraceLine,
  manualCheckInMode,
  dark,
  onSelectCity,
  onSelectFootprint,
  onDeleteFootprint,
  onToggleTraceLine,
  onToggleManualCheckIn,
  onOpenExifImport,
  onFitFootprints,
}: FootprintPanelProps) {
  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';

  const visible =
    selectedCity === 'all' ? footprints : footprints.filter((f) => f.city === selectedCity);

  return (
    <aside
      className={`flex max-h-[calc(100vh-104px)] w-[356px] flex-col rounded-[26px] p-4 ${glass}`}
    >
      {/* Header */}
      <div className="shrink-0 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-sm">
              <Globe2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold leading-tight">我的足迹地图</h2>
              <p className={`text-[11px] ${muted}`}>点亮去过的城市与旅行照片墙</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onFitFootprints}
            title="缩放查看全部足迹"
            className={`rounded-full p-2 transition ${
              dark ? 'hover:bg-white/10' : 'hover:bg-black/5'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Hero Stats Grid */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { label: '点亮城市', value: stats?.totalCities ?? 0, color: 'text-emerald-600 dark:text-emerald-400' },
            { label: '打卡足迹', value: stats?.totalFootprints ?? footprints.length, color: 'text-blue-600 dark:text-blue-400' },
            { label: '旅行照片', value: stats?.totalPhotos ?? 0, color: 'text-amber-600 dark:text-amber-400' },
          ].map((s) => (
            <div
              key={s.label}
              className={`rounded-2xl border px-2.5 py-2 text-center ${
                dark ? 'border-white/10 bg-white/6' : 'border-black/5 bg-white/80'
              }`}
            >
              <div className={`text-lg font-bold tabular-nums leading-tight ${s.color}`}>
                {s.value}
              </div>
              <div className={`mt-0.5 text-[10px] ${muted}`}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenExifImport}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-2 text-xs font-medium text-white shadow-sm transition hover:opacity-95"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>照片 EXIF 还原</span>
          </button>
          <button
            type="button"
            onClick={onToggleManualCheckIn}
            className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition ${
              manualCheckInMode
                ? 'border-blue-500 bg-blue-600 text-white'
                : dark
                  ? 'border-white/12 bg-white/8 hover:bg-white/14'
                  : 'border-black/8 bg-white hover:bg-zinc-50'
            }`}
          >
            <MapPinPlus className="h-3.5 w-3.5" />
            <span>{manualCheckInMode ? '点图中…' : '点图手动打卡'}</span>
          </button>
        </div>

        {/* City Filters + Trace toggle */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="thin-scroll flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => onSelectCity('all')}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                selectedCity === 'all'
                  ? 'bg-emerald-600 text-white'
                  : dark
                    ? 'bg-white/10 text-zinc-300'
                    : 'bg-black/5 text-zinc-700'
              }`}
            >
              全部 ({footprints.length})
            </button>
            {(stats?.cities ?? []).map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => onSelectCity(c.name)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  selectedCity === c.name
                    ? 'bg-emerald-600 text-white'
                    : dark
                      ? 'bg-white/10 text-zinc-300'
                      : 'bg-black/5 text-zinc-700'
                }`}
              >
                {c.name} · {c.count}
              </button>
            ))}
          </div>
          <label className={`flex shrink-0 cursor-pointer items-center gap-1 text-[11px] ${muted}`}>
            <input
              type="checkbox"
              checked={showTraceLine}
              onChange={onToggleTraceLine}
              className="rounded accent-emerald-600"
            />
            <span>轨迹线</span>
          </label>
        </div>
      </div>

      {/* Timeline / Photo Wall List */}
      <div className="thin-scroll flex-1 space-y-2.5 overflow-y-auto pr-1 pt-1">
        {visible.length === 0 ? (
          <div
            className={`rounded-2xl border border-dashed px-4 py-8 text-center text-xs ${
              dark ? 'border-white/12 text-zinc-400' : 'border-black/10 text-zinc-500'
            }`}
          >
            <p className="font-medium">还没有点亮足迹</p>
            <p className="mt-1 text-[11px] opacity-80">
              可以拖入手机原图用「照片 EXIF 还原」，或在行程里点击任意地点「打卡 ✓」
            </p>
          </div>
        ) : (
          visible.map((fp) => {
            const thumb = fp.photos[0]?.url ? api.resolveAssetUrl(fp.photos[0].url) : null;
            const active = fp.id === selectedFootprintId;
            return (
              <div
                key={fp.id}
                onClick={() => onSelectFootprint(fp)}
                className={`group cursor-pointer overflow-hidden rounded-2xl border transition ${
                  active
                    ? dark
                      ? 'border-emerald-400/70 bg-emerald-500/20 ring-2 ring-emerald-500/30'
                      : 'border-emerald-500/60 bg-emerald-50/90 ring-2 ring-emerald-500/25'
                    : dark
                      ? 'border-white/10 bg-white/6 hover:bg-white/10'
                      : 'border-black/6 bg-white/80 hover:bg-white'
                }`}
              >
                {thumb && (
                  <div className="relative h-28 w-full overflow-hidden">
                    <img
                      src={thumb}
                      alt={fp.name}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                    <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                      {fp.visitedAt.slice(0, 10)}
                    </span>
                    {fp.photos.length > 1 && (
                      <span className="absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white backdrop-blur">
                        {fp.photos.length} 图
                      </span>
                    )}
                  </div>
                )}

                <div className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold">{fp.name}</div>
                      <div className={`mt-0.5 flex items-center gap-2 text-[11px] ${muted}`}>
                        <span className="inline-flex items-center gap-0.5">
                          <MapPin className="h-3 w-3" />
                          {fp.city || '旅行足迹'}
                        </span>
                        {!thumb && <span>{fp.visitedAt.slice(0, 10)}</span>}
                        <span className="inline-flex items-center gap-0.5 text-amber-500">
                          <Star className="h-3 w-3 fill-current" />
                          {fp.rating}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFootprint(fp.id);
                      }}
                      title="删除这条足迹"
                      className="rounded-lg p-1 text-red-500 opacity-0 transition hover:bg-red-500/10 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {fp.note && (
                    <p className={`mt-1.5 line-clamp-2 text-[11px] leading-relaxed ${muted}`}>
                      {fp.note}
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
