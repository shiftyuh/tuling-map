import { useState } from 'react';
import exifr from 'exifr';
import { Camera, CheckSquare, Loader2, MapPin, Sparkles, Square, Upload, X } from 'lucide-react';
import type { Footprint, FootprintStats } from '@tuling/shared';
import { api } from '../lib/api.ts';
import { compressImageFileToDataUrl } from '../lib/imageUtils.ts';

interface ParsedPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  lngWgs84: number;
  latWgs84: number;
  visitedAt: string;
  name: string;
  city: string;
  province: string;
  address: string;
  selected: boolean;
}

interface ExifImportModalProps {
  open: boolean;
  dark: boolean;
  onClose: () => void;
  onImported: (footprints: Footprint[], stats: FootprintStats) => void;
}

export function ExifImportModal({ open, dark, onClose, onImported }: ExifImportModalProps) {
  const [items, setItems] = useState<ParsedPhotoItem[]>([]);
  const [skippedNoGps, setSkippedNoGps] = useState(0);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setParsing(true);
    let noGpsCount = 0;
    const parsed: ParsedPhotoItem[] = [];

    try {
      for (const file of Array.from(fileList).slice(0, 25)) {
        try {
          const meta = await exifr.parse(file, {
            gps: true,
            exif: true,
            pick: ['DateTimeOriginal', 'CreateDate', 'latitude', 'longitude'],
          });

          const lat = Number(meta?.latitude);
          const lng = Number(meta?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
            noGpsCount++;
            continue;
          }

          const dtRaw = meta?.DateTimeOriginal || meta?.CreateDate;
          const visitedAt =
            dtRaw instanceof Date && !Number.isNaN(dtRaw.getTime())
              ? dtRaw.toISOString()
              : new Date(file.lastModified).toISOString();

          const previewUrl = await compressImageFileToDataUrl(file, 480, 0.78);
          let name = file.name.replace(/\.[^.]+$/, '');
          let city = '';
          let province = '';
          let address = '';

          // Reverse-geocode via Amap to automatically get real Chinese city/province/landmark!
          try {
            const regeo = await api.regeoCoord(lng, lat);
            if (regeo.geo) {
              name = regeo.geo.name || name;
              city = regeo.geo.city;
              province = regeo.geo.province;
              address = regeo.geo.address;
            }
          } catch {
            // keep coordinates even if offline/no key
          }

          parsed.push({
            id: `exif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file,
            previewUrl,
            lngWgs84: lng,
            latWgs84: lat,
            visitedAt,
            name,
            city,
            province,
            address,
            selected: true,
          });
        } catch {
          noGpsCount++;
        }
      }

      parsed.sort((a, b) => a.visitedAt.localeCompare(b.visitedAt));
      setItems((prev) => [...prev, ...parsed]);
      setSkippedNoGps((prev) => prev + noGpsCount);
    } finally {
      setParsing(false);
    }
  };

  const selectedItems = items.filter((i) => i.selected);

  const handleImportAll = async () => {
    if (selectedItems.length === 0) return;
    setSaving(true);
    try {
      const payloadItems = [];
      for (const item of selectedItems) {
        const compressed = await compressImageFileToDataUrl(item.file, 1400, 0.84);
        const uploaded = await api.uploadPhoto(compressed, item.name);
        payloadItems.push({
          name: item.name,
          city: item.city,
          province: item.province,
          address: item.address,
          lngWgs84: item.lngWgs84,
          latWgs84: item.latWgs84,
          visitedAt: item.visitedAt,
          rating: 5,
          note: `拍摄于 ${item.visitedAt.slice(0, 10)}（照片 EXIF 自动还原）`,
          photos: [{ url: uploaded.url, title: item.name }],
        });
      }

      const res = await api.createFootprintsBatch(payloadItems);
      onImported(res.footprints, res.stats);
      setItems([]);
      setSkippedNoGps(0);
      onClose();
    } catch (err) {
      alert(err instanceof Error ? err.message : '导入足迹失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <div
        className={`flex max-h-[86vh] w-[660px] max-w-full flex-col overflow-hidden rounded-[28px] ${glass}`}
      >
        <div className="flex items-center justify-between border-b border-black/6 px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-white shadow-sm">
              <Camera className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">照片 EXIF 一键还原足迹与照片墙</h2>
              <p className={`text-xs ${muted}`}>
                拖入手机拍摄的旅行原图，自动读取 GPS 坐标与时间、反查城市地名并按时间线点亮地图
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
          {/* Dropzone */}
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFiles(e.dataTransfer.files);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed p-7 text-center transition ${
              dark
                ? 'border-white/15 bg-white/4 hover:border-emerald-400/60 hover:bg-white/8'
                : 'border-black/12 bg-white/70 hover:border-emerald-500/60 hover:bg-white'
            }`}
          >
            {parsing ? (
              <>
                <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
                <div className="text-xs font-medium">正在解析照片 EXIF GPS 并通过高德反查地名…</div>
              </>
            ) : (
              <>
                <Upload className="h-7 w-7 text-emerald-500" />
                <div className="text-xs font-semibold">
                  点击选择或直接拖入多张手机旅行原图（JPEG / PNG）
                </div>
                <div className={`text-[11px] ${muted}`}>
                  提示：微信直接发过的压缩图通常被抹除了定位，请优先选择手机相册原图
                </div>
              </>
            )}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
          </label>

          {skippedNoGps > 0 && (
            <div className="rounded-2xl bg-amber-500/12 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              有 {skippedNoGps} 张照片未包含 GPS 定位信息已自动跳过（可直接在地图上点「点图打卡」手动上传它们）。
            </div>
          )}

          {items.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold">
                已解析出 {items.length} 条带定位的旅行足迹（已勾选 {selectedItems.length} 条）
              </div>
              {items.map((item) => (
                <div
                  key={item.id}
                  onClick={() =>
                    setItems((prev) =>
                      prev.map((x) => (x.id === item.id ? { ...x, selected: !x.selected } : x)),
                    )
                  }
                  className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-2.5 transition ${
                    item.selected
                      ? dark
                        ? 'border-emerald-400/50 bg-emerald-500/12'
                        : 'border-emerald-500/40 bg-emerald-50/75'
                      : dark
                        ? 'border-white/10 bg-white/4 opacity-55'
                        : 'border-black/6 bg-white/60 opacity-55'
                  }`}
                >
                  {item.selected ? (
                    <CheckSquare className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Square className="h-4 w-4 shrink-0 text-zinc-400" />
                  )}
                  <img
                    src={item.previewUrl}
                    alt={item.name}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      value={item.name}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === item.id ? { ...x, name: e.target.value } : x)),
                        )
                      }
                      className={`w-full rounded-lg border px-2 py-0.5 text-xs font-semibold outline-none ${
                        dark
                          ? 'border-white/15 bg-white/8 text-white'
                          : 'border-black/10 bg-white text-zinc-900'
                      }`}
                    />
                    <div className={`flex flex-wrap items-center gap-2 text-[11px] ${muted}`}>
                      <span className="inline-flex items-center gap-0.5">
                        <MapPin className="h-3 w-3" />
                        {item.city || '未知城市'}
                      </span>
                      <span>📅 {item.visitedAt.slice(0, 10)}</span>
                      <span className="font-mono text-[10px]">
                        ({item.lngWgs84.toFixed(4)}, {item.latWgs84.toFixed(4)})
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {items.length > 0 && (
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
              disabled={saving || selectedItems.length === 0}
              onClick={handleImportAll}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>一键点亮 {selectedItems.length} 个足迹</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
