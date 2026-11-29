import { useEffect, useRef, useState } from 'react';
import {
  Coffee,
  Compass,
  GripVertical,
  Hotel,
  Loader2,
  MapPin,
  MapPinPlus,
  Maximize2,
  Pencil,
  Plus,
  Route,
  ShoppingBag,
  Trash2,
  Utensils,
  Wand2,
} from 'lucide-react';
import {
  formatDistance,
  formatDuration,
  type Place,
  type PlaceCategory,
  type RouteSegment,
  type Trip,
} from '@tuling/shared';
import { getTransportDisplay } from './RouteSegmentModal.tsx';

interface TripPanelProps {
  trip: Trip | null;
  selectedDayId: string | 'all';
  selectedPlaceId: string | null;
  dark: boolean;
  manualPinMode: boolean;
  recalculatingRoutes: boolean;
  onSelectDay: (dayId: string | 'all') => void;
  onAddDay: () => void;
  onDeleteDay: (dayId: string) => void;
  onRenameTrip: (title: string) => Promise<void>;
  onSelectPlace: (place: Place) => void;
  onSelectSegment: (fromPlace: Place, toPlace: Place, segment: RouteSegment) => void;
  onRecalculateRoutes: () => void;
  onOpenAiReorganize: () => void;
  onDeletePlace: (placeId: string) => void;
  onReorderPlaces: (dayOrders: Array<{ dayId: string; placeIds: string[] }>) => void;
  onToggleManualPin: () => void;
  onFitBounds: () => void;
}

const CATEGORY_META: Record<PlaceCategory, { label: string; icon: typeof MapPin }> = {
  food: { label: '美食', icon: Utensils },
  scenic: { label: '景点', icon: Compass },
  cafe: { label: '茶咖', icon: Coffee },
  hotel: { label: '住宿', icon: Hotel },
  shopping: { label: '逛街', icon: ShoppingBag },
  transport: { label: '交通', icon: MapPin },
  other: { label: '地点', icon: MapPin },
};

interface ActiveDragState {
  dayId: string;
  placeId: string;
  placeName: string;
  colorHex: string;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  isDragging: boolean;
}

interface DropIndicator {
  dayId: string;
  targetPlaceId?: string;
  position: 'before' | 'after' | 'end';
}

export function TripPanel({
  trip,
  selectedDayId,
  selectedPlaceId,
  dark,
  manualPinMode,
  recalculatingRoutes,
  onSelectDay,
  onAddDay,
  onDeleteDay,
  onRenameTrip,
  onSelectPlace,
  onSelectSegment,
  onRecalculateRoutes,
  onOpenAiReorganize,
  onDeletePlace,
  onReorderPlaces,
  onToggleManualPin,
  onFitBounds,
}: TripPanelProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  // Pointer-event drag-and-drop (works seamlessly in Tauri WebView2, browsers & touchscreens!)
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropIndicator | null>(null);
  const dragRef = useRef<ActiveDragState | null>(null);
  const dropRef = useRef<DropIndicator | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const tripRef = useRef(trip);
  tripRef.current = trip;
  const onReorderRef = useRef(onReorderPlaces);
  onReorderRef.current = onReorderPlaces;

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;

      const moved = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const isDragging = cur.isDragging || moved >= 6;
      const next: ActiveDragState = {
        ...cur,
        curX: e.clientX,
        curY: e.clientY,
        isDragging,
      };
      dragRef.current = next;
      if (isDragging) {
        setDragState(next);

        // Auto-scroll the places container when dragging near its top or bottom edge
        const scroller = listScrollRef.current;
        if (scroller) {
          const sRect = scroller.getBoundingClientRect();
          const edge = 48;
          if (e.clientY < sRect.top + edge && e.clientY > sRect.top - 40) {
            scroller.scrollTop -= 14;
          } else if (e.clientY > sRect.bottom - edge && e.clientY < sRect.bottom + 40) {
            scroller.scrollTop += 14;
          }
        }

        // Hit-test cards, day pills & day zones underneath the pointer
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const pillEl = el?.closest('[data-day-pill]') as HTMLElement | null;
        if (pillEl && pillEl.dataset.dayId) {
          const nextDrop: DropIndicator = { dayId: pillEl.dataset.dayId, position: 'end' };
          dropRef.current = nextDrop;
          setDropTarget(nextDrop);
          return;
        }
        const cardEl = el?.closest('[data-place-card]') as HTMLElement | null;
        if (cardEl) {
          const tPlaceId = cardEl.dataset.placeId;
          const tDayId = cardEl.dataset.dayId;
          if (tDayId && tPlaceId && tPlaceId !== cur.placeId) {
            const rect = cardEl.getBoundingClientRect();
            const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
            const nextDrop: DropIndicator = { dayId: tDayId, targetPlaceId: tPlaceId, position };
            dropRef.current = nextDrop;
            setDropTarget(nextDrop);
            return;
          }
        }
        const dayEl = el?.closest('[data-day-zone]') as HTMLElement | null;
        if (dayEl && dayEl.dataset.dayId) {
          const nextDrop: DropIndicator = { dayId: dayEl.dataset.dayId, position: 'end' };
          dropRef.current = nextDrop;
          setDropTarget(nextDrop);
          return;
        }
        dropRef.current = null;
        setDropTarget(null);
      }
    };

    const onPointerUp = () => {
      const cur = dragRef.current;
      const drop = dropRef.current;
      const currentTrip = tripRef.current;

      if (cur?.isDragging) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);

        if (drop && currentTrip) {
          const nextOrders = currentTrip.days.map((d) => ({
            dayId: d.id,
            placeIds: d.places.map((p) => p.id),
          }));
          const sourceOrder = nextOrders.find((o) => o.dayId === cur.dayId);
          const destOrder = nextOrders.find((o) => o.dayId === drop.dayId);
          if (sourceOrder && destOrder) {
            const fromIdx = sourceOrder.placeIds.indexOf(cur.placeId);
            if (fromIdx >= 0) {
              sourceOrder.placeIds.splice(fromIdx, 1);
              if (!drop.targetPlaceId || drop.position === 'end') {
                destOrder.placeIds.push(cur.placeId);
              } else {
                const targetIdx = destOrder.placeIds.indexOf(drop.targetPlaceId);
                if (targetIdx < 0) {
                  destOrder.placeIds.push(cur.placeId);
                } else {
                  const insertIdx = drop.position === 'after' ? targetIdx + 1 : targetIdx;
                  destOrder.placeIds.splice(insertIdx, 0, cur.placeId);
                }
              }
              onReorderRef.current(nextOrders);
            }
          }
        }
      }

      dragRef.current = null;
      dropRef.current = null;
      setDragState(null);
      setDropTarget(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const cardBg = dark
    ? 'bg-white/6 hover:bg-white/10 border-white/10'
    : 'bg-white/70 hover:bg-white/95 border-black/5';

  if (!trip) {
    return (
      <div className={`w-[348px] rounded-[24px] p-5 ${glass}`}>
        <p className={`text-sm ${muted}`}>正在加载行程…</p>
      </div>
    );
  }

  const visibleDays =
    selectedDayId === 'all' ? trip.days : trip.days.filter((d) => d.id === selectedDayId);
  const totalPlaces = trip.days.reduce((sum, d) => sum + d.places.length, 0);
  const hasEmptyDay = trip.days.some((d) => d.places.length === 0) && totalPlaces >= 2;

  return (
    <>
      <aside
        className={`flex max-h-[calc(100vh-104px)] w-[348px] flex-col rounded-[26px] p-4 ${glass} ${
          dragState?.isDragging ? 'select-none' : ''
        }`}
      >
        {/* Header */}
        <div className="shrink-0 pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-blue-500" />
              <span className={`truncate text-[11px] font-medium ${muted}`}>
                {trip.destinationCity} · {trip.days.length} 天 · {totalPlaces} 个地点
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onRecalculateRoutes}
                disabled={recalculatingRoutes}
                title="按高德真实道路轨迹重算全部路线距离与耗时"
                className={`rounded-full p-1.5 transition disabled:opacity-50 ${
                  dark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                }`}
              >
                {recalculatingRoutes ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                ) : (
                  <Route className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onFitBounds}
                title="缩放适配所有标点"
                className={`rounded-full p-1.5 transition ${
                  dark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                }`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleManualPin}
                title="在地图上手动点击标点"
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  manualPinMode
                    ? 'bg-blue-600 text-white shadow-sm'
                    : dark
                      ? 'bg-white/10 text-zinc-100 hover:bg-white/15'
                      : 'bg-black/5 text-zinc-800 hover:bg-black/10'
                }`}
              >
                <MapPinPlus className="h-3.5 w-3.5 shrink-0" />
                <span>{manualPinMode ? '点图中' : '手动标点'}</span>
              </button>
            </div>
          </div>

          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={async () => {
                setEditingTitle(false);
                if (titleDraft.trim() && titleDraft.trim() !== trip.title) {
                  await onRenameTrip(titleDraft.trim());
                }
              }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  setEditingTitle(false);
                  if (titleDraft.trim() && titleDraft.trim() !== trip.title) {
                    await onRenameTrip(titleDraft.trim());
                  }
                } else if (e.key === 'Escape') {
                  setEditingTitle(false);
                }
              }}
              className={`mt-1 w-full rounded-lg border px-2 py-0.5 text-[15px] font-semibold outline-none focus:border-blue-500 ${
                dark
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-black/15 bg-white text-zinc-900'
              }`}
            />
          ) : (
            <div
              onClick={() => {
                setTitleDraft(trip.title);
                setEditingTitle(true);
              }}
              title="点击可自定义修改行程名称"
              className="group mt-1 flex cursor-pointer items-center gap-1.5"
            >
              <h2 className="truncate text-[16px] font-semibold tracking-tight">{trip.title}</h2>
              <Pencil
                className={`h-3.5 w-3.5 shrink-0 opacity-0 transition group-hover:opacity-70 ${muted}`}
              />
            </div>
          )}
        </div>

        {/* Day Pills */}
        <div className="thin-scroll flex shrink-0 items-center gap-1.5 overflow-x-auto pb-2.5 pt-0.5">
          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
              selectedDayId === 'all'
                ? 'bg-blue-600 text-white shadow-sm'
                : dark
                  ? 'bg-white/8 text-zinc-300 hover:bg-white/12'
                  : 'bg-black/5 text-zinc-700 hover:bg-black/10'
            }`}
          >
            全部
          </button>
          {trip.days.map((day) => {
            const active = selectedDayId === day.id;
            const isPillDrop =
              Boolean(dragState?.isDragging) &&
              dropTarget?.dayId === day.id &&
              dropTarget.position === 'end';
            return (
              <button
                key={day.id}
                type="button"
                data-day-pill="true"
                data-day-id={day.id}
                onClick={() => onSelectDay(day.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                  isPillDrop
                    ? 'scale-105 bg-blue-600 text-white ring-2 ring-blue-300 shadow-md'
                    : active
                      ? 'text-white shadow-sm'
                      : dark
                        ? 'bg-white/8 text-zinc-300 hover:bg-white/12'
                        : 'bg-black/5 text-zinc-700 hover:bg-black/10'
                }`}
                style={active && !isPillDrop ? { backgroundColor: day.colorHex } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: active || isPillDrop ? '#fff' : day.colorHex }}
                />
                <span>Day {day.dayIndex}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={onAddDay}
            title="增加一天"
            className={`flex shrink-0 items-center justify-center rounded-full p-1.5 transition ${
              dark ? 'bg-white/8 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* AI One-Click Multi-Day Reorganize Banner */}
        {totalPlaces >= 2 && (
          <button
            type="button"
            onClick={onOpenAiReorganize}
            className={`mb-2.5 flex w-full shrink-0 items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-left text-xs transition ${
              hasEmptyDay
                ? 'border-violet-500/40 bg-gradient-to-r from-violet-500/15 to-blue-500/15 text-violet-700 hover:from-violet-500/22 hover:to-blue-500/22 dark:text-violet-200'
                : dark
                  ? 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10'
                  : 'border-black/6 bg-white/75 text-zinc-700 hover:bg-white'
            }`}
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Wand2 className="h-3.5 w-3.5 shrink-0 text-violet-500" />
              <span>
                {hasEmptyDay
                  ? '检测到空白天数 · AI 一键整理全天路线'
                  : 'AI 一键整理多日路线 & 舒适度评估'}
              </span>
            </span>
            <span className="shrink-0 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
              去整理 →
            </span>
          </button>
        )}

        {/* Places List with Universal Pointer Drag-and-Drop */}
        <div
          ref={listScrollRef}
          className="thin-scroll flex-1 space-y-4 overflow-y-auto pr-1 pt-1"
        >
          {visibleDays.map((day) => {
            const dayMeters = (day.segments ?? []).reduce((s, seg) => s + seg.distanceMeters, 0);
            const dayMins = (day.segments ?? []).reduce((s, seg) => s + seg.durationMinutes, 0);
            const isDayDropEnd =
              dropTarget?.dayId === day.id && dropTarget.position === 'end';

            return (
              <div key={day.id} data-day-zone="true" data-day-id={day.id}>
                <div className="group/day mb-2 flex items-center justify-between gap-2 px-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: day.colorHex }}
                    />
                    <span className="truncate text-xs font-semibold">{day.title}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className={`text-[11px] ${muted}`}>
                      {day.places.length} 站
                      {dayMeters > 0
                        ? ` · ${formatDistance(dayMeters)} · ${formatDuration(dayMins)}`
                        : ''}
                    </span>
                    {trip.days.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (day.places.length > 0) {
                            const ok = window.confirm(
                              `确定删除「${day.title}」吗？里面的 ${day.places.length} 个地点会自动安全移到相邻一天，不会丢失。`,
                            );
                            if (!ok) return;
                          }
                          onDeleteDay(day.id);
                        }}
                        title={`删除第 ${day.dayIndex} 天`}
                        className="rounded-md p-1 text-zinc-400 opacity-60 transition hover:bg-red-500/12 hover:text-red-500 hover:opacity-100 group-hover/day:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {day.places.length === 0 ? (
                  <div
                    className={`rounded-2xl border border-dashed px-3 py-4 text-center text-xs transition ${
                      isDayDropEnd
                        ? 'border-blue-500 bg-blue-500/12 text-blue-600 dark:text-blue-400'
                        : dark
                          ? 'border-white/12 text-zinc-500'
                          : 'border-black/10 text-zinc-400'
                    }`}
                  >
                    {isDayDropEnd
                      ? '松开即可移入这一天'
                      : '按住地点卡片拖到这里，或点上方「AI 一键整理」'}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {day.places.map((place, idx) => {
                      const meta = CATEGORY_META[place.category] ?? CATEGORY_META.other;
                      const Icon = meta.icon;
                      const thumb = place.photos[0]?.url;
                      const isSelected = place.id === selectedPlaceId;
                      const isDraggingThis =
                        dragState?.isDragging && dragState.placeId === place.id;
                      const showLineBefore =
                        dropTarget?.dayId === day.id &&
                        dropTarget.targetPlaceId === place.id &&
                        dropTarget.position === 'before';
                      const showLineAfter =
                        dropTarget?.dayId === day.id &&
                        dropTarget.targetPlaceId === place.id &&
                        dropTarget.position === 'after';

                      const nextPlace = day.places[idx + 1];
                      const nextSeg = nextPlace
                        ? day.segments?.find(
                            (s) => s.fromPlaceId === place.id && s.toPlaceId === nextPlace.id,
                          )
                        : undefined;

                      return (
                        <div key={place.id}>
                          {showLineBefore && (
                            <div className="my-1 h-1 rounded-full bg-blue-500 shadow-xs" />
                          )}

                          <div
                            data-place-card="true"
                            data-place-id={place.id}
                            data-day-id={day.id}
                            onPointerDown={(e) => {
                              // Ignore right-click or clicks on action buttons inside card
                              if (e.button !== 0) return;
                              if ((e.target as HTMLElement).closest('button')) return;
                              // Prevent native text selection from hijacking pointer drag in WebView2
                              e.preventDefault();
                              dragRef.current = {
                                dayId: day.id,
                                placeId: place.id,
                                placeName: place.name,
                                colorHex: day.colorHex,
                                startX: e.clientX,
                                startY: e.clientY,
                                curX: e.clientX,
                                curY: e.clientY,
                                isDragging: false,
                              };
                            }}
                            onClick={() => {
                              if (suppressClickRef.current) return;
                              onSelectPlace(place);
                            }}
                            className={`group flex select-none cursor-grab items-start gap-2 rounded-2xl border p-2.5 transition active:cursor-grabbing ${
                              isDraggingThis ? 'scale-[0.98] opacity-35' : ''
                            } ${
                              isSelected
                                ? dark
                                  ? 'border-blue-400/70 bg-blue-500/20 ring-2 ring-blue-500/35'
                                  : 'border-blue-500/60 bg-blue-50/90 ring-2 ring-blue-500/25'
                                : cardBg
                            }`}
                          >
                            <div className="mt-1 flex shrink-0 items-center gap-1">
                              <GripVertical
                                className={`h-3.5 w-3.5 opacity-40 transition group-hover:opacity-90 ${muted}`}
                              />
                              <div
                                className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-sm"
                                style={{ backgroundColor: day.colorHex }}
                              >
                                {idx + 1}
                              </div>
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] font-semibold">
                                  {place.name}
                                </span>
                                {place.status === 'visited' && (
                                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                    已打卡
                                  </span>
                                )}
                              </div>
                              <div className={`mt-0.5 flex items-center gap-2 text-[11px] ${muted}`}>
                                <span className="inline-flex items-center gap-0.5">
                                  <Icon className="h-3 w-3" />
                                  {meta.label}
                                </span>
                                {place.rating && <span>★ {place.rating}</span>}
                                {place.cost && <span>{place.cost}</span>}
                              </div>
                              {place.notes && (
                                <p
                                  className={`mt-1 line-clamp-2 text-[11px] leading-relaxed ${muted}`}
                                >
                                  {place.notes}
                                </p>
                              )}
                            </div>

                            {thumb && (
                              <img
                                src={thumb}
                                alt={place.name}
                                draggable={false}
                                className="pointer-events-none h-12 w-12 shrink-0 rounded-xl object-cover"
                                loading="lazy"
                              />
                            )}

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeletePlace(place.id);
                              }}
                              title="移除地点"
                              className="shrink-0 rounded-lg p-1 text-red-500 opacity-0 transition hover:bg-red-500/10 group-hover:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {showLineAfter && (
                            <div className="my-1 h-1 rounded-full bg-blue-500 shadow-xs" />
                          )}

                          {/* Interactive Route Segment Connector between stops */}
                          {nextPlace && nextSeg && (
                            <div className="relative flex items-center py-1 pl-6">
                              <div
                                className="mr-3 h-5 w-0.5 rounded-full opacity-45"
                                style={{ backgroundColor: day.colorHex }}
                              />
                              <button
                                type="button"
                                onClick={() => onSelectSegment(place, nextPlace, nextSeg)}
                                title="点击切换交通工具、高德实算耗时或填写自定义时间备注"
                                className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                                  dark
                                    ? 'border-white/10 bg-white/6 text-zinc-300 hover:border-blue-400/60 hover:bg-white/12'
                                    : 'border-black/8 bg-white/80 text-zinc-600 hover:border-blue-500/50 hover:bg-white'
                                }`}
                              >
                                <span>{getTransportDisplay(nextSeg).emoji}</span>
                                <span className="font-medium">
                                  {getTransportDisplay(nextSeg).label}
                                </span>
                                <span className="opacity-40">·</span>
                                <span>{formatDistance(nextSeg.distanceMeters)}</span>
                                <span className="opacity-40">·</span>
                                <span className="font-medium text-blue-600 dark:text-blue-400">
                                  {formatDuration(nextSeg.durationMinutes)}
                                </span>
                                {nextSeg.note && (
                                  <>
                                    <span className="opacity-40">·</span>
                                    <span className="max-w-[78px] truncate opacity-80">
                                      {nextSeg.note}
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Floating Glassmorphic Ghost Pill following cursor while dragging */}
      {dragState?.isDragging && (
        <div
          style={{
            left: dragState.curX + 14,
            top: dragState.curY - 18,
          }}
          className="pointer-events-none fixed z-50 flex items-center gap-2 rounded-full bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xl ring-2 ring-white/80"
        >
          <span
            className="h-2.5 w-2.5 rounded-full ring-2 ring-white/80"
            style={{ backgroundColor: dragState.colorHex }}
          />
          <span className="max-w-[180px] truncate">{dragState.placeName}</span>
        </div>
      )}
    </>
  );
}
