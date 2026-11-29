import { useEffect, useState } from 'react';
import { Camera, Loader2, Star, Trash2, X } from 'lucide-react';
import type { Footprint, FootprintStats, Place, PlacePhoto } from '@tuling/shared';
import { api } from '../lib/api.ts';
import { compressImageFileToDataUrl } from '../lib/imageUtils.ts';

interface CheckInModalProps {
  open: boolean;
  dark: boolean;
  initialPlace?: Place | null;
  initialCoord?: { lng: number; lat: number } | null;
  defaultCity?: string;
  onClose: () => void;
  onSaved: (footprints: Footprint[], stats: FootprintStats) => void;
}

export function CheckInModal({
  open,
  dark,
  initialPlace,
  initialCoord,
  defaultCity,
  onClose,
  onSaved,
}: CheckInModalProps) {
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [visitedDate, setVisitedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rating, setRating] = useState(5);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initialPlace?.name || '');
    setCity(initialPlace?.city || defaultCity || '');
    setVisitedDate(new Date().toISOString().slice(0, 10));
    setRating(5);
    setNote(initialPlace?.notes || '');
    setPhotos(initialPlace?.photos?.slice(0, 2) ?? []);

    // If checking in from a raw map click, auto-fill place & city via Amap regeo
    if (!initialPlace && initialCoord) {
      api
        .regeoCoord(initialCoord.lng, initialCoord.lat)
        .then((res) => {
          if (res.geo) {
            setName((prev) => prev || res.geo!.name);
            setCity((prev) => prev || res.geo!.city);
          }
        })
        .catch(() => {});
    }
  }, [open, initialPlace, initialCoord, defaultCity]);

  if (!open) return null;

  const coord = initialPlace
    ? { lng: initialPlace.lngWgs84, lat: initialPlace.latWgs84 }
    : initialCoord;
  if (!coord) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const inputCls = dark
    ? 'w-full rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs text-white outline-none focus:border-blue-500'
    : 'w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500';

  const handlePhotoSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, 6)) {
        const dataUrl = await compressImageFileToDataUrl(file);
        const uploaded = await api.uploadPhoto(dataUrl, file.name);
        setPhotos((prev) => [...prev, { url: uploaded.url, title: uploaded.title }]);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : '照片上传失败');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await api.createFootprint({
        placeId: initialPlace?.id,
        tripId: initialPlace?.tripId,
        name: name.trim(),
        city: city.trim(),
        address: initialPlace?.address,
        category: initialPlace?.category ?? 'scenic',
        lngWgs84: coord.lng,
        latWgs84: coord.lat,
        visitedAt: new Date(`${visitedDate}T12:00:00`).toISOString(),
        rating,
        note,
        photos,
      });
      onSaved(res.footprints, res.stats);
      onClose();
    } catch (err) {
      alert(err instanceof Error ? err.message : '保存打卡失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm">
      <div className={`w-[460px] max-w-full rounded-[28px] p-5 ${glass}`}>
        <div className="flex items-center justify-between pb-3">
          <div>
            <h3 className="text-[16px] font-semibold">记录足迹打卡</h3>
            <p className={`text-[11px] ${muted}`}>保存这次旅行的真实评分、心得与实拍照片</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 hover:bg-black/6 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-medium">打卡地点</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：宽窄巷子、茶颜悦色"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">城市</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="自动识别"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium">打卡日期</label>
              <input
                type="date"
                value={visitedDate}
                onChange={(e) => setVisitedDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">我的评分</label>
              <div className="flex items-center gap-1 pt-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className="transition hover:scale-110"
                  >
                    <Star
                      className={`h-5 w-5 ${
                        n <= rating ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">打卡心得 / 踩雷提醒</label>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="写下这一刻的感受、必点菜品或拍照机位…"
              className={`${inputCls} resize-none`}
            />
          </div>

          {/* Photos */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium">实拍照片 ({photos.length})</label>
              <label className="flex cursor-pointer items-center gap-1 rounded-full bg-blue-500/12 px-2.5 py-1 text-[11px] font-medium text-blue-600 hover:bg-blue-500/20 dark:text-blue-400">
                {uploading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Camera className="h-3 w-3" />
                )}
                <span>{uploading ? '上传中…' : '上传照片'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handlePhotoSelect(e.target.files)}
                />
              </label>
            </div>
            {photos.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {photos.map((p, idx) => (
                  <div key={idx} className="group relative h-16 w-16 shrink-0">
                    <img
                      src={api.resolveAssetUrl(p.url)}
                      alt={p.title || name}
                      className="h-full w-full rounded-xl object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white opacity-0 transition group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={`flex-1 rounded-xl border py-2 text-xs font-medium ${
                dark ? 'border-white/15 hover:bg-white/10' : 'border-black/10 hover:bg-black/5'
              }`}
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving || uploading || !name.trim()}
              onClick={handleSubmit}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>点亮这个足迹 ✓</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
