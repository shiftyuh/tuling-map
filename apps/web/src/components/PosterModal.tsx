import { useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  ArrowLeft,
  Compass,
  Download,
  Eye,
  Image as ImageIcon,
  Loader2,
  X,
} from 'lucide-react';
import { formatDistance, formatDuration, type Trip } from '@tuling/shared';
import { api } from '../lib/api.ts';
import { getTransportDisplay } from './RouteSegmentModal.tsx';

type PosterTheme = 'apple' | 'sunset' | 'midnight';

interface PosterModalProps {
  open: boolean;
  dark: boolean;
  trip: Trip | null;
  onClose: () => void;
}

const THEME_STYLES: Record<
  PosterTheme,
  {
    name: string;
    pageBg: string;
    headerGrad: string;
    textMain: string;
    textMuted: string;
    cardBg: string;
    cardBorder: string;
    mapBg: string;
    gridColor: string;
    segColor: string;
  }
> = {
  apple: {
    name: '🍎 苹果极简白',
    pageBg: '#ffffff',
    headerGrad: 'linear-gradient(135deg, #007AFF 0%, #38BDF8 55%, #6366F1 100%)',
    textMain: '#111827',
    textMuted: '#6b7280',
    cardBg: '#f8fafc',
    cardBorder: '#e2e8f0',
    mapBg: '#f1f5f9',
    gridColor: '#e2e8f0',
    segColor: '#007AFF',
  },
  sunset: {
    name: '🌅 日落暖阳手账',
    pageBg: '#fdf8f2',
    headerGrad: 'linear-gradient(135deg, #ea580c 0%, #f59e0b 55%, #ec4899 100%)',
    textMain: '#292524',
    textMuted: '#78716c',
    cardBg: '#fffbf5',
    cardBorder: '#fed7aa',
    mapBg: '#fff4e6',
    gridColor: '#fde68a',
    segColor: '#ea580c',
  },
  midnight: {
    name: '🌌 午夜电影大片',
    pageBg: '#0b1120',
    headerGrad: 'linear-gradient(135deg, #1d4ed8 0%, #6d28d9 52%, #0ea5e9 100%)',
    textMain: '#f8fafc',
    textMuted: '#94a3b8',
    cardBg: '#131c31',
    cardBorder: '#1e293b',
    mapBg: '#0f172a',
    gridColor: '#1e293b',
    segColor: '#38bdf8',
  },
};

function RouteMiniMapSvg({
  trip,
  theme,
}: {
  trip: Trip;
  theme: (typeof THEME_STYLES)[PosterTheme];
}) {
  const allPoints: Array<[number, number]> = [];
  for (const d of trip.days) {
    for (const p of d.places) {
      allPoints.push([p.lngWgs84, p.latWgs84]);
    }
    for (const s of d.segments ?? []) {
      for (const pt of s.polylineWgs84 ?? []) {
        allPoints.push(pt);
      }
    }
  }

  if (allPoints.length === 0) return null;

  const lngs = allPoints.map((p) => p[0]);
  const lats = allPoints.map((p) => p[1]);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const spanLng = Math.max(maxLng - minLng, 0.015);
  const spanLat = Math.max(maxLat - minLat, 0.015);

  const W = 540;
  const H = 190;
  const padX = 48;
  const padY = 32;

  const project = (lng: number, lat: number): [number, number] => {
    const x = padX + ((lng - minLng) / spanLng) * (W - padX * 2);
    const y = H - padY - ((lat - minLat) / spanLat) * (H - padY * 2);
    return [x, y];
  };

  return (
    <div
      style={{
        background: theme.mapBg,
        borderColor: theme.cardBorder,
      }}
      className="relative overflow-hidden rounded-2xl border"
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-[175px] w-full">
        {/* Subtle map grid */}
        {[40, 80, 120, 160].map((y) => (
          <line
            key={`h-${y}`}
            x1={0}
            y1={y}
            x2={W}
            y2={y}
            stroke={theme.gridColor}
            strokeWidth="1"
            strokeDasharray="4 6"
          />
        ))}
        {[90, 180, 270, 360, 450].map((x) => (
          <line
            key={`v-${x}`}
            x1={x}
            y1={0}
            x2={x}
            y2={H}
            stroke={theme.gridColor}
            strokeWidth="1"
            strokeDasharray="4 6"
          />
        ))}

        {/* Day routes */}
        {trip.days.map((day) => {
          const paths: string[] = [];
          for (let i = 0; i < day.places.length - 1; i++) {
            const from = day.places[i];
            const to = day.places[i + 1];
            const seg = day.segments?.find(
              (s) => s.fromPlaceId === from.id && s.toPlaceId === to.id,
            );
            const pts =
              seg?.polylineWgs84 && seg.polylineWgs84.length >= 2
                ? seg.polylineWgs84
                : [
                    [from.lngWgs84, from.latWgs84] as [number, number],
                    [to.lngWgs84, to.latWgs84] as [number, number],
                  ];
            const dStr = pts
              .map(([lng, lat], idx) => {
                const [x, y] = project(lng, lat);
                return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');
            paths.push(dStr);
          }

          return (
            <g key={day.id}>
              {paths.map((dStr, idx) => (
                <path
                  key={idx}
                  d={dStr}
                  fill="none"
                  stroke={day.colorHex}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.9"
                />
              ))}
              {day.places.map((p, idx) => {
                const [cx, cy] = project(p.lngWgs84, p.latWgs84);
                return (
                  <g key={p.id}>
                    <circle cx={cx} cy={cy} r="10" fill={day.colorHex} stroke="#fff" strokeWidth="2.5" />
                    <text
                      x={cx}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9.5"
                      fontWeight="700"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <div
        style={{ color: theme.textMuted }}
        className="pointer-events-none absolute bottom-2 right-3 text-[10px] font-medium tracking-wider uppercase opacity-75"
      >
        {trip.destinationCity} · ROUTE MAP
      </div>
    </div>
  );
}

export function PosterModal({ open, dark, trip, onClose }: PosterModalProps) {
  const [posterTheme, setPosterTheme] = useState<PosterTheme>('apple');
  const [exporting, setExporting] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [staticMapFailed, setStaticMapFailed] = useState(false);
  const posterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setStaticMapFailed(false);
      setPreviewDataUrl(null);
    }
  }, [open, trip?.id, trip?.updatedAt]);

  if (!open || !trip) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const theme = THEME_STYLES[posterTheme];
  const staticMapUrl = api.getTripStaticMapUrl(trip.id, trip.updatedAt);
  const totalPlaces = trip.days.reduce((s, d) => s + d.places.length, 0);
  const totalMeters = trip.days.reduce(
    (s, d) => s + (d.segments ?? []).reduce((a, b) => a + b.distanceMeters, 0),
    0,
  );
  const totalMins = trip.days.reduce(
    (s, d) => s + (d.segments ?? []).reduce((a, b) => a + b.durationMinutes, 0),
    0,
  );

  const renderPosterDataUrl = async (): Promise<string> => {
    if (!posterRef.current) throw new Error('海报画布尚未就绪');
    const width = posterRef.current.offsetWidth;
    const height = posterRef.current.offsetHeight;
    return toPng(posterRef.current, {
      width,
      height,
      pixelRatio: 2,
      cacheBust: true,
      backgroundColor: theme.pageBg,
      style: {
        margin: '0',
        transform: 'none',
      },
    });
  };

  const triggerDownload = (dataUrl: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${trip.title}-图灵旅行海报.png`;
    a.click();
  };

  const handleGeneratePreview = async () => {
    setExporting(true);
    try {
      const dataUrl = await renderPosterDataUrl();
      setPreviewDataUrl(dataUrl);
    } catch (err) {
      alert(`生成海报预览失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const handleDirectDownloadPng = async () => {
    setExporting(true);
    try {
      const dataUrl = previewDataUrl ?? (await renderPosterDataUrl());
      triggerDownload(dataUrl);
    } catch (err) {
      alert(`导出海报失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div
        className={`flex max-h-[92vh] w-[740px] max-w-full flex-col overflow-hidden rounded-[28px] ${glass}`}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-orange-500 text-white shadow-sm">
              <ImageIcon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">图灵 · 高颜值旅行海报工坊</h2>
              <p className="text-xs text-zinc-500">
                自带真实路线轨迹缩略图与实景照片，支持预览成图或一键下载 2x 超清 PNG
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

        {/* Clean Single-Row Toolbar: Segmented Theme Control (Left) + Preview & Download Actions (Right) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/6 px-6 py-3 dark:border-white/10">
          {previewDataUrl ? (
            <button
              type="button"
              onClick={() => setPreviewDataUrl(null)}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                dark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/6 hover:bg-black/10'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回切换风格</span>
            </button>
          ) : (
            <div
              className={`inline-flex items-center rounded-full p-1 ${
                dark ? 'bg-white/10' : 'bg-black/6'
              }`}
            >
              {(Object.keys(THEME_STYLES) as PosterTheme[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setPosterTheme(key);
                    setPreviewDataUrl(null);
                  }}
                  className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition ${
                    posterTheme === key
                      ? dark
                        ? 'bg-zinc-800 text-white shadow-sm'
                        : 'bg-white text-zinc-900 shadow-sm'
                      : dark
                        ? 'text-zinc-300 hover:text-white'
                        : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {THEME_STYLES[key].name}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            {!previewDataUrl && (
              <button
                type="button"
                disabled={exporting}
                onClick={handleGeneratePreview}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                  dark
                    ? 'border-white/15 bg-white/8 text-zinc-100 hover:bg-white/15'
                    : 'border-black/10 bg-white text-zinc-800 hover:bg-zinc-50'
                }`}
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Eye className="h-3.5 w-3.5 text-blue-500" />
                )}
                <span>预览成图</span>
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={handleDirectDownloadPng}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-blue-600 px-4 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-40"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{previewDataUrl ? '确认下载 PNG' : '直接下载 PNG'}</span>
            </button>
          </div>
        </div>

        {/* Live Poster Preview Canvas OR Rendered Final PNG Preview */}
        <div className="thin-scroll flex-1 overflow-y-auto bg-zinc-200/70 p-6 dark:bg-zinc-950/70">
          {previewDataUrl ? (
            <div className="mx-auto flex w-[580px] max-w-full flex-col items-center gap-3">
              <div className="rounded-full bg-emerald-500/15 px-3.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                ✓ 高清 2x 成图已生成！满意请点右上角「确认下载 PNG」，或返回换风格
              </div>
              <img
                src={previewDataUrl}
                alt="海报成图预览"
                className="w-full rounded-[28px] shadow-2xl"
              />
            </div>
          ) : null}

          <div className={`mx-auto w-[580px] max-w-full ${previewDataUrl ? 'hidden' : ''}`}>
            <div
              ref={posterRef}
              style={{
                background: theme.pageBg,
                color: theme.textMain,
              }}
              className="m-0 w-[580px] max-w-full overflow-hidden rounded-[28px] shadow-2xl"
            >
            {/* Editorial Cover Banner */}
            <div style={{ background: theme.headerGrad }} className="relative px-7 pb-7 pt-8 text-white">
              <div className="flex items-center justify-between text-[11px] font-semibold tracking-widest uppercase opacity-90">
                <span className="inline-flex items-center gap-1.5">
                  <Compass className="h-3.5 w-3.5" />
                  TULING TRAVEL JOURNAL
                </span>
                <span>{trip.destinationCity}</span>
              </div>
              <h1 className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight">
                {trip.title}
              </h1>
              <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
                <span className="rounded-full bg-white/20 px-3 py-1 backdrop-blur">
                  📅 {trip.days.length} 天行程
                </span>
                <span className="rounded-full bg-white/20 px-3 py-1 backdrop-blur">
                  📍 {totalPlaces} 个打卡地
                </span>
                {totalMeters > 0 && (
                  <span className="rounded-full bg-white/20 px-3 py-1 backdrop-blur">
                    🧭 总里程 {formatDistance(totalMeters)} · 约 {formatDuration(totalMins)}
                  </span>
                )}
              </div>
            </div>

            {/* Body */}
            <div className="space-y-6 p-6">
              {/* Real 2x Retina Amap Route Map (falls back gracefully to SVG mini-map if unavailable) */}
              {!staticMapFailed && totalPlaces > 0 ? (
                <div
                  style={{ borderColor: theme.cardBorder, background: theme.mapBg }}
                  className="relative overflow-hidden rounded-2xl border"
                >
                  <img
                    src={staticMapUrl}
                    alt={`${trip.destinationCity}路线地图`}
                    crossOrigin="anonymous"
                    onError={() => setStaticMapFailed(true)}
                    className={`block h-[215px] w-full object-cover ${
                      posterTheme === 'midnight' ? 'brightness-90 contrast-105' : ''
                    }`}
                  />
                  <div className="pointer-events-none absolute bottom-2.5 right-3 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                    {trip.destinationCity} · 真实路网路线图
                  </div>
                </div>
              ) : (
                <RouteMiniMapSvg trip={trip} theme={theme} />
              )}

              {/* Days Timeline */}
              {trip.days.map((day) => {
                const dayMeters = (day.segments ?? []).reduce((s, x) => s + x.distanceMeters, 0);
                const dayMins = (day.segments ?? []).reduce((s, x) => s + x.durationMinutes, 0);

                return (
                  <section key={day.id} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: day.colorHex }}
                        >
                          DAY {day.dayIndex}
                        </span>
                        <h3 className="text-[15px] font-bold">{day.title}</h3>
                      </div>
                      {dayMeters > 0 && (
                        <span style={{ color: theme.textMuted }} className="text-[11px]">
                          {formatDistance(dayMeters)} · {formatDuration(dayMins)}
                        </span>
                      )}
                    </div>

                    {day.summary && (
                      <p style={{ color: theme.textMuted }} className="text-xs italic">
                        {day.summary}
                      </p>
                    )}

                    <div className="space-y-1.5">
                      {day.places.map((p, idx) => {
                        const next = day.places[idx + 1];
                        const seg = next
                          ? day.segments?.find(
                              (s) => s.fromPlaceId === p.id && s.toPlaceId === next.id,
                            )
                          : undefined;
                        const photoUrl = p.photos[0]?.url
                          ? api.getProxiedImageUrl(p.photos[0].url)
                          : null;

                        return (
                          <div key={p.id}>
                            <div
                              style={{
                                background: theme.cardBg,
                                borderColor: theme.cardBorder,
                              }}
                              className="flex items-start gap-3 rounded-2xl border p-3"
                            >
                              <span
                                className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                                style={{ backgroundColor: day.colorHex }}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-[13.5px] font-bold">{p.name}</span>
                                  {p.rating && (
                                    <span className="text-[11px] font-semibold text-amber-500">
                                      ★ {p.rating}
                                    </span>
                                  )}
                                  {p.cost && (
                                    <span style={{ color: theme.textMuted }} className="text-[11px]">
                                      {p.cost}
                                    </span>
                                  )}
                                </div>
                                {p.address && (
                                  <div
                                    style={{ color: theme.textMuted }}
                                    className="mt-0.5 text-[11px]"
                                  >
                                    {p.address}
                                  </div>
                                )}
                                {p.notes && (
                                  <p
                                    style={{ color: theme.textMuted }}
                                    className="mt-1 text-[11.5px] leading-relaxed"
                                  >
                                    {p.notes}
                                  </p>
                                )}
                              </div>
                              {photoUrl && (
                                <img
                                  src={photoUrl}
                                  alt={p.name}
                                  crossOrigin="anonymous"
                                  className="h-16 w-16 shrink-0 rounded-xl object-cover"
                                />
                              )}
                            </div>

                            {next && seg && (
                              <div
                                style={{ color: theme.segColor }}
                                className="flex items-center gap-1.5 py-1 pl-8 text-[11px] font-semibold"
                              >
                                <span>↓</span>
                                <span>
                                  {getTransportDisplay(seg).emoji} {getTransportDisplay(seg).label}
                                </span>
                                <span className="opacity-50">·</span>
                                <span>{formatDistance(seg.distanceMeters)}</span>
                                <span className="opacity-50">·</span>
                                <span>{formatDuration(seg.durationMinutes)}</span>
                                {seg.note && (
                                  <span className="font-normal opacity-80">（{seg.note}）</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              {/* Poster Footer */}
              <div
                style={{ borderColor: theme.cardBorder, color: theme.textMuted }}
                className="flex items-center justify-between border-t pt-4 text-[11px]"
              >
                <span className="font-semibold">图灵 TuLing · AI 地图与旅行沙盒</span>
                <span>出发吧，去见更广阔的世界 ✦</span>
              </div>
            </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
