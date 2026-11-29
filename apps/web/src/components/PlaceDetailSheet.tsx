import { CheckCircle2, Clock, ExternalLink, MapPin, Navigation, Star, Trash2, X } from 'lucide-react';
import { convertCoord, type Place } from '@tuling/shared';

interface PlaceDetailSheetProps {
  place: Place | null;
  dark: boolean;
  onClose: () => void;
  onCheckIn: (place: Place) => void;
  onDelete: (placeId: string) => void;
}

export function PlaceDetailSheet({ place, dark, onClose, onCheckIn, onDelete }: PlaceDetailSheetProps) {
  if (!place) return null;

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const gcj = convertCoord({ lng: place.lngWgs84, lat: place.latWgs84 }, 'wgs84', 'gcj02');

  const amapNavUrl = `https://uri.amap.com/marker?position=${gcj.lng.toFixed(6)},${gcj.lat.toFixed(
    6,
  )}&name=${encodeURIComponent(place.name)}&coordinate=gaode&callnative=1`;

  return (
    <div
      className={`fixed bottom-5 left-1/2 z-30 w-[420px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-[26px] ${glass}`}
    >
      {place.photos.length > 0 && (
        <div className="relative flex h-40 gap-1 overflow-x-auto bg-zinc-200 dark:bg-zinc-800">
          {place.photos.map((p, idx) => (
            <img
              key={idx}
              src={p.url}
              alt={p.title || place.name}
              className="h-full min-w-[75%] flex-1 object-cover"
            />
          ))}
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 rounded-full bg-black/50 p-1.5 text-white backdrop-blur hover:bg-black/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold leading-snug">{place.name}</h3>
            {place.address && (
              <p className={`mt-1 flex items-center gap-1 text-xs ${muted}`}>
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{place.address}</span>
              </p>
            )}
          </div>
          {place.photos.length === 0 && (
            <button
              type="button"
              onClick={onClose}
              className={`rounded-full p-1.5 ${dark ? 'hover:bg-white/10' : 'hover:bg-black/6'}`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
          {place.rating && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-600 dark:text-amber-400">
              <Star className="h-3 w-3 fill-current" />
              {place.rating}
            </span>
          )}
          {place.cost && (
            <span
              className={`rounded-full px-2.5 py-0.5 ${dark ? 'bg-white/10' : 'bg-black/5'}`}
            >
              {place.cost}
            </span>
          )}
          {place.openTime && (
            <span className={`inline-flex items-center gap-1 ${muted}`}>
              <Clock className="h-3 w-3" />
              {place.openTime}
            </span>
          )}
        </div>

        {place.notes && (
          <p className={`mt-2.5 text-xs leading-relaxed ${dark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            {place.notes}
          </p>
        )}

        <div className={`mt-3 rounded-xl px-2.5 py-1.5 text-[10px] ${dark ? 'bg-white/5' : 'bg-black/4'} ${muted}`}>
          已自动纠偏 · WGS-84 ({place.lngWgs84.toFixed(5)}, {place.latWgs84.toFixed(5)}) · 高德 GCJ-02 ({gcj.lng.toFixed(5)}, {gcj.lat.toFixed(5)})
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onCheckIn(place)}
            className={`flex items-center justify-center gap-1 rounded-2xl px-3.5 py-2 text-xs font-medium shadow-sm transition ${
              place.status === 'visited'
                ? 'bg-emerald-500/18 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                : 'bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{place.status === 'visited' ? '已打卡 ✓' : '打卡'}</span>
          </button>
          <a
            href={amapNavUrl}
            target="_blank"
            rel="noreferrer"
            className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-blue-600 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
          >
            <Navigation className="h-3.5 w-3.5" />
            <span>高德导航</span>
            <ExternalLink className="h-3 w-3 opacity-80" />
          </a>
          <button
            type="button"
            onClick={() => {
              onDelete(place.id);
              onClose();
            }}
            className="flex items-center gap-1 rounded-2xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>移除</span>
          </button>
        </div>
      </div>
    </div>
  );
}
