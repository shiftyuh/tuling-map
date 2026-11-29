import { useState } from 'react';
import {
  CheckSquare,
  FileText,
  Link2,
  Loader2,
  MapPin,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { RecommendedPlaceCard, Trip } from '@tuling/shared';
import { api } from '../lib/api.ts';

interface ImportGuideModalProps {
  open: boolean;
  dark: boolean;
  trip: Trip | null;
  selectedLlmId: string;
  onClose: () => void;
  onImported: (updatedTrip: Trip) => void;
}

export function ImportGuideModal({
  open,
  dark,
  trip,
  selectedLlmId,
  onClose,
  onImported,
}: ImportGuideModalProps) {
  const [mode, setMode] = useState<'text' | 'url'>('text');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [autoCluster, setAutoCluster] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [cards, setCards] = useState<RecommendedPlaceCard[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  if (!open || !trip) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const inputCls = dark
    ? 'w-full rounded-2xl border border-white/12 bg-white/6 px-3.5 py-2.5 text-xs text-white outline-none focus:border-blue-500'
    : 'w-full rounded-2xl border border-black/10 bg-white px-3.5 py-2.5 text-xs text-zinc-900 outline-none focus:border-blue-500';

  const handleExtract = async () => {
    setError(null);
    setWarning(null);
    setExtracting(true);
    try {
      const res = await api.importGuide(trip.id, {
        text: mode === 'text' ? text : undefined,
        url: mode === 'url' ? url : undefined,
        dayCount: trip.days.length,
        llmProfileId: selectedLlmId || undefined,
        autoClusterDays: autoCluster,
      });
      setCards(res.cards);
      setSelectedIds(new Set(res.cards.map((c) => c.tempId)));
      if (res.warning) setWarning(res.warning);
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析失败');
    } finally {
      setExtracting(false);
    }
  };

  const handleImportSelected = async () => {
    const chosen = cards.filter((c) => selectedIds.has(c.tempId));
    if (chosen.length === 0) return;
    setImporting(true);
    try {
      const res = await api.addPlacesBatch(
        trip.id,
        chosen.map((c) => ({
          dayIndex: c.dayIndex,
          name: c.name,
          address: c.address,
          city: c.city || trip.destinationCity,
          category: c.category,
          lngWgs84: c.lngWgs84,
          latWgs84: c.latWgs84,
          sourceCoordSystem: c.sourceCoordSystem,
          photos: c.photos,
          rating: c.rating,
          cost: c.cost,
          openTime: c.openTime,
          notes: c.reason,
        })),
      );
      onImported(res.trip);
      setCards([]);
      setText('');
      setUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '落图失败');
    } finally {
      setImporting(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const updateCardDay = (id: string, dayIndex: number) => {
    setCards((prev) => prev.map((c) => (c.tempId === id ? { ...c, dayIndex } : c)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm">
      <div className={`flex max-h-[86vh] w-[680px] max-w-full flex-col overflow-hidden rounded-[28px] ${glass}`}>
        <div className="flex items-center justify-between border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-pink-500 text-white shadow-sm">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">文字 / 链接一键落图</h2>
              <p className={`text-xs ${muted}`}>
                贴入小红书、公众号或游记攻略，AI 自动提取地点、核实高德坐标并配齐实景图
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
          {/* Mode Switch */}
          <div className="flex items-center justify-between gap-3">
            <div
              className={`flex rounded-full p-1 text-xs font-medium ${
                dark ? 'bg-white/10' : 'bg-black/5'
              }`}
            >
              <button
                type="button"
                onClick={() => setMode('text')}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
                  mode === 'text' ? 'bg-blue-600 text-white shadow-sm' : muted
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>粘贴攻略文字</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('url')}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
                  mode === 'url' ? 'bg-blue-600 text-white shadow-sm' : muted
                }`}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>粘贴网页链接</span>
              </button>
            </div>

            <label className={`flex cursor-pointer items-center gap-1.5 text-xs ${muted}`}>
              <input
                type="checkbox"
                checked={autoCluster}
                onChange={(e) => setAutoCluster(e.target.checked)}
                className="rounded accent-blue-600"
              />
              <span>按地理片区自动分天</span>
            </label>
          </div>

          {mode === 'text' ? (
            <textarea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="把整段小红书笔记、公众号文章或朋友发的攻略直接粘贴到这里，例如：&#10;“来成都必去玉林路逛小酒馆，中午吃陈麻婆豆腐总店，下午去武侯祠和锦里，晚上去九眼桥看夜景…”"
              className={`${inputCls} resize-none leading-relaxed`}
            />
          ) : (
            <div className="space-y-2">
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://...（支持公众号文章、旅游博客、游记网页；遇登录墙可切回粘贴文字）"
                className={inputCls}
              />
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleExtract}
              disabled={extracting || (mode === 'text' ? !text.trim() : !url.trim())}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              {extracting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在提取地点并核验高德坐标与实景图…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>开始智能解析</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="rounded-2xl bg-red-500/12 px-4 py-2.5 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}
          {warning && (
            <div className="rounded-2xl bg-amber-500/12 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              {warning}
            </div>
          )}

          {/* Extracted Preview List */}
          {cards.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  解析成功！共核实 {cards.length} 个真实地点（已勾选 {selectedIds.size} 个）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === cards.length
                        ? new Set()
                        : new Set(cards.map((c) => c.tempId)),
                    )
                  }
                  className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  {selectedIds.size === cards.length ? '取消全选' : '全选'}
                </button>
              </div>

              <div className="space-y-2">
                {cards.map((c) => {
                  const checked = selectedIds.has(c.tempId);
                  const photo = c.photos[0]?.url;
                  return (
                    <div
                      key={c.tempId}
                      onClick={() => toggleSelect(c.tempId)}
                      className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-2.5 transition ${
                        checked
                          ? dark
                            ? 'border-blue-400/60 bg-blue-500/15'
                            : 'border-blue-500/50 bg-blue-50/80'
                          : dark
                            ? 'border-white/10 bg-white/5 opacity-60'
                            : 'border-black/6 bg-white/70 opacity-60'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-blue-600" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-zinc-400" />
                      )}

                      {photo && (
                        <img
                          src={photo}
                          alt={c.name}
                          className="h-12 w-12 shrink-0 rounded-xl object-cover"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold">{c.name}</span>
                          {c.rating && (
                            <span className="text-[11px] text-amber-600">★ {c.rating}</span>
                          )}
                          {c.cost && <span className={`text-[11px] ${muted}`}>{c.cost}</span>}
                        </div>
                        <div className={`mt-0.5 flex items-center gap-1 text-[11px] ${muted}`}>
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{c.address || c.city}</span>
                        </div>
                        {c.reason && (
                          <p className={`mt-0.5 line-clamp-1 text-[11px] ${muted}`}>{c.reason}</p>
                        )}
                      </div>

                      <select
                        value={c.dayIndex}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateCardDay(c.tempId, Number(e.target.value))}
                        className={`shrink-0 rounded-xl border px-2 py-1 text-[11px] outline-none ${
                          dark
                            ? 'border-white/15 bg-zinc-800 text-white'
                            : 'border-black/10 bg-white text-zinc-900'
                        }`}
                      >
                        {Array.from({ length: Math.max(trip.days.length, c.dayIndex) }, (_, i) => i + 1).map(
                          (d) => (
                            <option key={d} value={d}>
                              Day {d}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {cards.length > 0 && (
          <div className="flex items-center justify-end gap-2 border-t border-black/6 px-6 py-3.5 dark:border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleImportSelected}
              disabled={importing || selectedIds.size === 0}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>一键落图 ({selectedIds.size} 个地点)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
