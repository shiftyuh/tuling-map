import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  ExternalLink,
  Heart,
  Lock,
  MessageCircle,
  Navigation,
  Radio,
  Send,
  X,
} from 'lucide-react';
import {
  convertCoord,
  formatDistance,
  formatDuration,
  type MapSettings,
  type Place,
  type PublicSharePayload,
} from '@tuling/shared';
import { api } from '../lib/api.ts';
import { MapCanvas, type MapCanvasHandle } from './map/MapCanvas.tsx';
import { getTransportDisplay } from './RouteSegmentModal.tsx';

interface ShareViewPageProps {
  token: string;
}

export function ShareViewPage({ token }: ShareViewPageProps) {
  const mapRef = useRef<MapCanvasHandle | null>(null);
  const [payload, setPayload] = useState<PublicSharePayload | null>(null);
  const [passcode, setPasscode] = useState('');
  const [needPasscode, setNeedPasscode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedDayId, setSelectedDayId] = useState<string | 'all'>('all');
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [nickname, setNickname] = useState(() => localStorage.getItem('tuling_guest_name') || '同行伙伴');
  const [commentText, setCommentText] = useState('');
  const [liveConnected, setLiveConnected] = useState(false);

  const loadShare = useCallback(
    async (code?: string) => {
      setErrorMsg(null);
      try {
        const data = await api.getPublicShare(token, code);
        setPayload(data);
        setNeedPasscode(false);
      } catch (err) {
        const e = err as Error & { code?: string };
        if (e.code === 'passcode_required' || e.code === 'passcode_invalid') {
          setNeedPasscode(true);
          if (e.code === 'passcode_invalid') setErrorMsg('口令不正确，请重新输入');
        } else if (e.code === 'expired') {
          setErrorMsg('该分享链接已过期');
        } else {
          setErrorMsg('找不到该分享链接或已被行程主人撤回');
        }
      }
    },
    [token],
  );

  useEffect(() => {
    void loadShare();
  }, [loadShare]);

  // Subscribe to SSE real-time updates when share payload is loaded
  useEffect(() => {
    if (!payload) return;
    const url = api.getPublicEventsUrl(token, passcode || undefined);
    const es = new EventSource(url);
    es.addEventListener('connected', () => setLiveConnected(true));
    const refresh = () => {
      void loadShare(passcode || undefined);
    };
    es.addEventListener('trip_updated', refresh);
    es.addEventListener('place_added', refresh);
    es.addEventListener('place_deleted', refresh);
    es.addEventListener('places_imported', refresh);
    es.addEventListener('reordered', refresh);
    es.addEventListener('segment_updated', refresh);
    es.addEventListener('ai_updated', refresh);
    es.addEventListener('vote_updated', refresh);
    es.addEventListener('comment_added', refresh);
    es.onerror = () => setLiveConnected(false);

    return () => {
      es.close();
      setLiveConnected(false);
    };
  }, [payload?.share.token, token, passcode, loadShare]);

  // Passcode Gate
  if (needPasscode) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-indigo-100 p-4">
        <div className="apple-glass w-[360px] rounded-[28px] p-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-base font-semibold">需要访问口令</h1>
          <p className="mt-1 text-xs text-zinc-500">该旅行行程已设置访问保护，请输入行程主人提供的口令</p>
          <input
            type="password"
            autoFocus
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadShare(passcode);
            }}
            placeholder="输入访问口令"
            className="mt-4 w-full rounded-xl border border-black/10 bg-white px-3.5 py-2.5 text-center text-sm outline-none focus:border-blue-500"
          />
          {errorMsg && <p className="mt-2 text-xs text-red-500">{errorMsg}</p>}
          <button
            type="button"
            onClick={() => void loadShare(passcode)}
            className="mt-3 w-full rounded-xl bg-blue-600 py-2.5 text-xs font-medium text-white shadow-sm hover:bg-blue-700"
          >
            进入行程地图
          </button>
        </div>
      </div>
    );
  }

  if (errorMsg && !payload) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-100 p-4">
        <div className="apple-glass w-[360px] rounded-[28px] p-6 text-center">
          <h1 className="text-base font-semibold text-zinc-800">{errorMsg}</h1>
          <p className="mt-2 text-xs text-zinc-500">请联系行程分享人重新获取有效链接</p>
        </div>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-100 text-sm text-zinc-500">
        正在加载共享旅行地图…
      </div>
    );
  }

  const { trip, share, mapPublicConfig, votes, comments } = payload;
  const dark = mapPublicConfig.theme === 'apple-dark';
  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const canCollaborate = share.permission === 'collaborate';

  const mapSettings: MapSettings = {
    activeEngine: mapPublicConfig.activeEngine,
    theme: mapPublicConfig.theme,
    amapJsKey: mapPublicConfig.amapJsKey,
    amapSecurityJsCode: mapPublicConfig.amapSecurityJsCode,
    amapCustomStyleId: mapPublicConfig.amapCustomStyleId,
    amapWebServiceKey: '',
    defaultPinMode: 'confirm',
  };

  const visibleDays =
    selectedDayId === 'all' ? trip.days : trip.days.filter((d) => d.id === selectedDayId);

  const getVote = (placeId: string) => votes.find((v) => v.placeId === placeId);
  const getComments = (placeId: string) => comments.filter((c) => c.placeId === placeId);

  const handleToggleVote = async (placeId: string) => {
    if (!canCollaborate) return;
    localStorage.setItem('tuling_guest_name', nickname);
    const res = await api.togglePublicVote(token, placeId, nickname, passcode || undefined);
    setPayload((prev) => (prev ? { ...prev, votes: res.votes } : prev));
  };

  const handleAddComment = async (placeId: string) => {
    if (!canCollaborate || !commentText.trim()) return;
    localStorage.setItem('tuling_guest_name', nickname);
    const res = await api.addPublicComment(
      token,
      placeId,
      nickname,
      commentText.trim(),
      passcode || undefined,
    );
    setPayload((prev) => (prev ? { ...prev, comments: res.comments } : prev));
    setCommentText('');
  };

  const selectedGcj = selectedPlace
    ? convertCoord({ lng: selectedPlace.lngWgs84, lat: selectedPlace.latWgs84 }, 'wgs84', 'gcj02')
    : null;

  return (
    <div className={`relative h-screen w-screen overflow-hidden ${dark ? 'dark bg-zinc-950' : ''}`}>
      <MapCanvas
        ref={mapRef}
        trip={trip}
        selectedDayId={selectedDayId}
        selectedPlaceId={selectedPlace?.id ?? null}
        settings={mapSettings}
        manualPinMode={false}
        onSelectPlace={(p) => {
          setSelectedPlace(p);
          mapRef.current?.flyTo(p.lngWgs84, p.latWgs84, 15.5, 45);
        }}
        onSelectSegment={() => {}}
        onMapClick={() => {}}
        onViewportChange={() => {}}
      />

      {/* Top Floating Header */}
      <header className="pointer-events-none fixed inset-x-0 top-3 z-20 flex justify-center px-3">
        <div className={`pointer-events-auto flex items-center gap-2.5 rounded-full px-4 py-2 ${glass}`}>
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-white">
            <Compass className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="max-w-[220px] truncate text-xs font-bold sm:max-w-xs sm:text-sm">
              {trip.title}
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
            <Radio className={`h-2.5 w-2.5 ${liveConnected ? 'animate-pulse' : 'opacity-40'}`} />
            {liveConnected ? '实时同步' : '已连接'}
          </span>
          {canCollaborate && (
            <input
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                localStorage.setItem('tuling_guest_name', e.target.value);
              }}
              title="你的同行昵称（点赞和留言时展示）"
              className={`w-20 rounded-full border px-2.5 py-0.5 text-[11px] outline-none ${
                dark ? 'border-white/15 bg-white/10' : 'border-black/10 bg-white/80'
              }`}
            />
          )}
        </div>
      </header>

      {/* Responsive Itinerary Drawer (Left on desktop, bottom drawer on mobile) */}
      <aside
        className={`fixed bottom-3 left-3 right-3 z-20 flex max-h-[42vh] flex-col rounded-[26px] p-4 sm:bottom-auto sm:left-4 sm:right-auto sm:top-[72px] sm:max-h-[calc(100vh-96px)] sm:w-[356px] ${glass}`}
      >
        <div className="thin-scroll flex items-center gap-1.5 overflow-x-auto pb-2.5">
          <button
            type="button"
            onClick={() => setSelectedDayId('all')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
              selectedDayId === 'all'
                ? 'bg-blue-600 text-white'
                : dark
                  ? 'bg-white/10 text-zinc-300'
                  : 'bg-black/5 text-zinc-700'
            }`}
          >
            全部
          </button>
          {trip.days.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDayId(d.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                selectedDayId === d.id
                  ? 'text-white'
                  : dark
                    ? 'bg-white/10 text-zinc-300'
                    : 'bg-black/5 text-zinc-700'
              }`}
              style={selectedDayId === d.id ? { backgroundColor: d.colorHex } : undefined}
            >
              <span>Day {d.dayIndex}</span>
            </button>
          ))}
        </div>

        <div className="thin-scroll flex-1 space-y-3 overflow-y-auto pr-1">
          {visibleDays.map((day) => (
            <div key={day.id}>
              <div className="mb-1.5 flex items-center justify-between px-1 text-xs font-semibold">
                <span>{day.title}</span>
                <span className={`text-[11px] font-normal ${muted}`}>{day.places.length} 站</span>
              </div>
              <div className="space-y-1.5">
                {day.places.map((p, idx) => {
                  const vote = getVote(p.id);
                  const cList = getComments(p.id);
                  const votedByMe = vote?.voters.includes(nickname.trim() || '同行伙伴');
                  const next = day.places[idx + 1];
                  const seg = next
                    ? day.segments?.find((s) => s.fromPlaceId === p.id && s.toPlaceId === next.id)
                    : undefined;

                  return (
                    <div key={p.id}>
                      <div
                        onClick={() => {
                          setSelectedPlace(p);
                          mapRef.current?.flyTo(p.lngWgs84, p.latWgs84, 15.5, 45);
                        }}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-2.5 transition ${
                          selectedPlace?.id === p.id
                            ? 'border-blue-500/60 bg-blue-500/12'
                            : dark
                              ? 'border-white/10 bg-white/6 hover:bg-white/10'
                              : 'border-black/6 bg-white/80 hover:bg-white'
                        }`}
                      >
                        <span
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                          style={{ backgroundColor: day.colorHex }}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold">{p.name}</div>
                          {p.notes && (
                            <p className={`mt-0.5 line-clamp-2 text-[11px] ${muted}`}>{p.notes}</p>
                          )}
                          <div className="mt-1.5 flex items-center gap-2">
                            {canCollaborate ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleVote(p.id);
                                }}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                                  votedByMe
                                    ? 'bg-rose-500 text-white'
                                    : dark
                                      ? 'bg-white/10 text-zinc-300 hover:bg-white/15'
                                      : 'bg-black/5 text-zinc-600 hover:bg-black/10'
                                }`}
                              >
                                <Heart className={`h-3 w-3 ${votedByMe ? 'fill-current' : ''}`} />
                                <span>{vote?.count ? `${vote.count} 想去` : '想去'}</span>
                              </button>
                            ) : (
                              vote &&
                              vote.count > 0 && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-rose-500">
                                  <Heart className="h-3 w-3 fill-current" /> {vote.count}
                                </span>
                              )
                            )}
                            {cList.length > 0 && (
                              <span className={`inline-flex items-center gap-0.5 text-[10px] ${muted}`}>
                                <MessageCircle className="h-3 w-3" /> {cList.length}
                              </span>
                            )}
                          </div>
                        </div>
                        {p.photos[0]?.url && (
                          <img
                            src={p.photos[0].url}
                            alt={p.name}
                            className="h-12 w-12 shrink-0 rounded-xl object-cover"
                          />
                        )}
                      </div>

                      {next && seg && (
                        <div className={`py-1 pl-7 text-[11px] ${muted}`}>
                          {getTransportDisplay(seg).emoji} {getTransportDisplay(seg).label} ·{' '}
                          {formatDistance(seg.distanceMeters)} ·{' '}
                          {formatDuration(seg.durationMinutes)}
                          {seg.note ? ` · ${seg.note}` : ''}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Selected Place Detail + Comments Sheet */}
      {selectedPlace && selectedGcj && (
        <div
          className={`fixed right-4 top-[72px] z-30 w-[360px] max-w-[92vw] overflow-hidden rounded-[26px] ${glass}`}
        >
          {selectedPlace.photos.length > 0 && (
            <div className="relative h-36 w-full overflow-hidden">
              <img
                src={selectedPlace.photos[0].url}
                alt={selectedPlace.name}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => setSelectedPlace(null)}
                className="absolute right-3 top-3 rounded-full bg-black/50 p-1.5 text-white backdrop-blur"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">{selectedPlace.name}</h3>
                {selectedPlace.address && (
                  <p className={`mt-0.5 text-[11px] ${muted}`}>{selectedPlace.address}</p>
                )}
              </div>
              {selectedPlace.photos.length === 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedPlace(null)}
                  className="rounded-full p-1 hover:bg-black/6"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {selectedPlace.notes && (
              <p className={`mt-2 text-xs leading-relaxed ${muted}`}>{selectedPlace.notes}</p>
            )}

            <a
              href={`https://uri.amap.com/marker?position=${selectedGcj.lng.toFixed(6)},${selectedGcj.lat.toFixed(6)}&name=${encodeURIComponent(selectedPlace.name)}&coordinate=gaode&callnative=1`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>唤起高德导航</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>

            {/* Comments Section */}
            <div className="mt-3 border-t border-black/6 pt-3 dark:border-white/10">
              <div className="mb-2 text-[11px] font-semibold">
                同行留言 ({getComments(selectedPlace.id).length})
              </div>
              <div className="thin-scroll max-h-28 space-y-1.5 overflow-y-auto">
                {getComments(selectedPlace.id).map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] ${
                      dark ? 'bg-white/6' : 'bg-black/4'
                    }`}
                  >
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      {c.authorName}：
                    </span>
                    <span>{c.content}</span>
                  </div>
                ))}
              </div>
              {canCollaborate && (
                <div className="mt-2 flex gap-1.5">
                  <input
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleAddComment(selectedPlace.id);
                    }}
                    placeholder="写一句同行备注或建议…"
                    className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs outline-none ${
                      dark
                        ? 'border-white/15 bg-white/8 text-white'
                        : 'border-black/10 bg-white text-zinc-900'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddComment(selectedPlace.id)}
                    className="rounded-xl bg-blue-600 px-3 text-white hover:bg-blue-700"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
