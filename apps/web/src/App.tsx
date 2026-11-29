import { useEffect, useRef, useState } from 'react';
import {
  Compass,
  FileUp,
  FolderPlus,
  Globe2,
  Map as MapIcon,
  Moon,
  PanelLeft,
  PanelRight,
  Settings,
  Share2,
  Star,
  Stethoscope,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AiPinMode,
  ChatMessage,
  Footprint,
  FootprintStats,
  LLMProfile,
  LngLat,
  MapSettings,
  MapViewportContext,
  McpServerConfig,
  Place,
  PlaceCategory,
  RecommendedPlaceCard,
  Trip,
} from '@tuling/shared';
import { api } from './lib/api.ts';
import { loadOfflineSnapshot, saveOfflineSnapshot } from './lib/offlineCache.ts';
import { MapCanvas, type MapCanvasHandle } from './components/map/MapCanvas.tsx';
import { TripPanel } from './components/TripPanel.tsx';
import { FootprintPanel } from './components/FootprintPanel.tsx';
import { AiChatPanel } from './components/AiChatPanel.tsx';
import { PlaceDetailSheet } from './components/PlaceDetailSheet.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { RouteSegmentModal } from './components/RouteSegmentModal.tsx';
import { ImportGuideModal } from './components/ImportGuideModal.tsx';
import { HealthCheckModal } from './components/HealthCheckModal.tsx';
import { ShareModal } from './components/ShareModal.tsx';
import { ShareViewPage } from './components/ShareViewPage.tsx';
import { AiReorganizeModal } from './components/AiReorganizeModal.tsx';
import { PosterModal } from './components/PosterModal.tsx';
import { CheckInModal } from './components/CheckInModal.tsx';
import { ExifImportModal } from './components/ExifImportModal.tsx';

const DEFAULT_SETTINGS: MapSettings = {
  activeEngine: 'maplibre',
  theme: 'apple-light',
  amapJsKey: '',
  amapSecurityJsCode: '',
  amapWebServiceKey: '',
  amapCustomStyleId: '',
  defaultPinMode: 'auto',
};

export default function App() {
  // Dedicated zero-login multi-person share view at /share/:token
  const shareMatch = /^\/share\/([^/]+)\/?$/.exec(window.location.pathname);
  if (shareMatch) {
    return <ShareViewPage token={decodeURIComponent(shareMatch[1])} />;
  }

  return <WorkspaceApp />;
}

function WorkspaceApp() {
  const mapRef = useRef<MapCanvasHandle | null>(null);

  const [appMode, setAppMode] = useState<'planner' | 'footprints'>('planner');
  const [offlineMode, setOfflineMode] = useState(false);

  const [trips, setTrips] = useState<Trip[]>([]);
  const [activeTripId, setActiveTripId] = useState<string>('');
  const [selectedDayId, setSelectedDayId] = useState<string | 'all'>('all');
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);

  // Phase 3: Footprints state
  const [footprints, setFootprints] = useState<Footprint[]>([]);
  const [footprintStats, setFootprintStats] = useState<FootprintStats | null>(null);
  const [selectedFootprintCity, setSelectedFootprintCity] = useState<string | 'all'>('all');
  const [selectedFootprint, setSelectedFootprint] = useState<Footprint | null>(null);
  const [showFootprintTrace, setShowFootprintTrace] = useState(true);
  const [checkInTarget, setCheckInTarget] = useState<{
    place?: Place | null;
    coord?: LngLat | null;
  } | null>(null);
  const [exifImportOpen, setExifImportOpen] = useState(false);

  const [mapSettings, setMapSettings] = useState<MapSettings>(DEFAULT_SETTINGS);
  const [llmProfiles, setLlmProfiles] = useState<LLMProfile[]>([]);
  const [selectedLlmId, setSelectedLlmId] = useState<string>('');
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);

  const [pinMode, setPinMode] = useState<AiPinMode>('auto');
  const [manualPinMode, setManualPinMode] = useState(false);
  const [pendingManualCoord, setPendingManualCoord] = useState<LngLat | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualCategory, setManualCategory] = useState<PlaceCategory>('scenic');
  const [manualDayIndex, setManualDayIndex] = useState(1);

  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reorganizeOpen, setReorganizeOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);

  const [newTripOpen, setNewTripOpen] = useState(false);
  const [newTripTitle, setNewTripTitle] = useState('');
  const [newTripCity, setNewTripCity] = useState('');
  const [newTripDays, setNewTripDays] = useState(2);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [recalculatingRoutes, setRecalculatingRoutes] = useState(false);
  const [editingSegmentIds, setEditingSegmentIds] = useState<{
    fromPlaceId: string;
    toPlaceId: string;
  } | null>(null);
  const viewportRef = useRef<MapViewportContext | undefined>(undefined);

  const activeTrip = trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null;
  const dark = mapSettings.theme === 'apple-dark';

  const activeEditingSegment = (() => {
    if (!activeTrip || !editingSegmentIds) return null;
    const allPlaces = activeTrip.days.flatMap((d) => d.places);
    const fromPlace = allPlaces.find((p) => p.id === editingSegmentIds.fromPlaceId) ?? null;
    const toPlace = allPlaces.find((p) => p.id === editingSegmentIds.toPlaceId) ?? null;
    const segment =
      activeTrip.days
        .flatMap((d) => d.segments ?? [])
        .find(
          (s) =>
            s.fromPlaceId === editingSegmentIds.fromPlaceId &&
            s.toPlaceId === editingSegmentIds.toPlaceId,
        ) ?? null;
    if (!fromPlace || !toPlace || !segment) return null;
    return { fromPlace, toPlace, segment };
  })();

  // Bootstrap initial state from server (with automatic offline local cache fallback)
  useEffect(() => {
    Promise.all([
      api.listTrips(),
      api.getMapSettings(),
      api.listLlmProfiles(),
      api.listMcpServers(),
      api.listFootprints(),
    ])
      .then(([tripsRes, mapRes, llmRes, mcpRes, fpRes]) => {
        setOfflineMode(false);
        setTrips(tripsRes.trips);
        if (tripsRes.trips[0]) setActiveTripId(tripsRes.trips[0].id);
        setMapSettings(mapRes.settings);
        setPinMode(mapRes.settings.defaultPinMode || 'auto');
        setLlmProfiles(llmRes.profiles);
        const defLlm = llmRes.profiles.find((p) => p.isDefault) ?? llmRes.profiles[0];
        if (defLlm) setSelectedLlmId(defLlm.id);
        setMcpServers(mcpRes.servers);
        setFootprints(fpRes.footprints);
        setFootprintStats(fpRes.stats);
        saveOfflineSnapshot({
          trips: tripsRes.trips,
          footprints: fpRes.footprints,
          footprintStats: fpRes.stats,
          mapSettings: mapRes.settings,
        });
      })
      .catch((err) => {
        console.warn('服务端暂不可达，尝试加载本地离线缓存:', err);
        const cached = loadOfflineSnapshot();
        if (cached) {
          setOfflineMode(true);
          setTrips(cached.trips);
          if (cached.trips[0]) setActiveTripId(cached.trips[0].id);
          setFootprints(cached.footprints);
          setFootprintStats(cached.footprintStats);
          if (cached.mapSettings) setMapSettings(cached.mapSettings);
        }
      });
  }, []);

  const replaceTrip = (updated: Trip) => {
    setTrips((prev) => {
      const next = prev.map((t) => (t.id === updated.id ? updated : t));
      saveOfflineSnapshot({ trips: next });
      return next;
    });
  };

  const updateFootprintState = (list: Footprint[], stats: FootprintStats) => {
    setFootprints(list);
    setFootprintStats(stats);
    saveOfflineSnapshot({ footprints: list, footprintStats: stats });
  };

  const handleCreateTrip = async () => {
    if (!newTripTitle.trim() || !newTripCity.trim()) return;
    const res = await api.createTrip({
      title: newTripTitle.trim(),
      destinationCity: newTripCity.trim(),
      dayCount: newTripDays,
    });
    setTrips((prev) => [res.trip, ...prev]);
    setActiveTripId(res.trip.id);
    setSelectedDayId('all');
    setMessages([]);
    setNewTripOpen(false);
    setNewTripTitle('');
    setNewTripCity('');
    setTimeout(() => {
      mapRef.current?.flyTo(res.trip.centerLngWgs84, res.trip.centerLatWgs84, 12.2, 38);
    }, 150);
  };

  const handleAddDay = async () => {
    if (!activeTrip) return;
    const res = await api.addTripDay(activeTrip.id);
    replaceTrip(res.trip);
  };

  const handleDeleteDay = async (dayId: string) => {
    if (!activeTrip) return;
    const res = await api.deleteTripDay(activeTrip.id, dayId);
    replaceTrip(res.trip);
    if (selectedDayId === dayId) {
      setSelectedDayId('all');
    }
  };

  const handleDeletePlace = async (placeId: string) => {
    if (!activeTrip) return;
    const res = await api.deletePlace(activeTrip.id, placeId);
    replaceTrip(res.trip);
    if (selectedPlace?.id === placeId) setSelectedPlace(null);
  };

  const handleReorderPlaces = async (
    dayOrders: Array<{ dayId: string; placeIds: string[]; title?: string; summary?: string }>,
  ) => {
    if (!activeTrip) return;
    // Optimistically update local order for instant silky feedback
    const placeMap = new Map(activeTrip.days.flatMap((d) => d.places).map((p) => [p.id, p]));
    const optimisticTrip: Trip = {
      ...activeTrip,
      days: activeTrip.days.map((d) => {
        const order = dayOrders.find((o) => o.dayId === d.id);
        if (!order) return d;
        return {
          ...d,
          title: order.title ?? d.title,
          summary: order.summary ?? d.summary,
          places: order.placeIds
            .map((pid, idx) => {
              const p = placeMap.get(pid);
              return p ? { ...p, dayId: d.id, sortOrder: idx } : null;
            })
            .filter((p): p is Place => Boolean(p)),
        };
      }),
    };
    replaceTrip(optimisticTrip);

    const res = await api.reorderTripPlaces(activeTrip.id, dayOrders);
    replaceTrip(res.trip);
  };

  const handleRecalculateRoutes = async () => {
    if (!activeTrip) return;
    setRecalculatingRoutes(true);
    try {
      const res = await api.recalculateTripSegments(activeTrip.id);
      replaceTrip(res.trip);
    } finally {
      setRecalculatingRoutes(false);
    }
  };

  const handleConfirmManualPin = async () => {
    if (!activeTrip || !pendingManualCoord || !manualName.trim()) return;
    const res = await api.addPlace(activeTrip.id, {
      dayIndex: manualDayIndex,
      name: manualName.trim(),
      city: activeTrip.destinationCity,
      category: manualCategory,
      lngWgs84: pendingManualCoord.lng,
      latWgs84: pendingManualCoord.lat,
      coordSystem: 'wgs84',
    });
    replaceTrip(res.trip);
    setPendingManualCoord(null);
    setManualName('');
    setManualPinMode(false);
  };

  const handleSendChat = async (text: string) => {
    if (!activeTrip) return;
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setSending(true);

    try {
      const res = await api.sendChat({
        tripId: activeTrip.id,
        message: text,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        llmProfileId: selectedLlmId || undefined,
        pinMode,
        viewport: viewportRef.current,
      });

      const assistantMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        cards: res.cards,
        toolTraces: res.toolTraces,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (res.updatedTrip) {
        replaceTrip(res.updatedTrip);
      }
      for (const act of res.actions) {
        if (act.type === 'fly_to') {
          mapRef.current?.flyTo(act.lngWgs84, act.latWgs84, act.zoom, act.pitch);
        }
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `⚠️ ${err instanceof Error ? err.message : '请求失败，请检查模型配置或服务端状态'}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleAddCardToMap = async (card: RecommendedPlaceCard) => {
    if (!activeTrip) return;
    const res = await api.addPlace(activeTrip.id, {
      dayIndex: card.dayIndex,
      name: card.name,
      address: card.address,
      city: card.city || activeTrip.destinationCity,
      category: card.category,
      lngWgs84: card.lngWgs84,
      latWgs84: card.latWgs84,
      coordSystem: card.sourceCoordSystem,
      photos: card.photos,
      rating: card.rating,
      cost: card.cost,
      openTime: card.openTime,
      notes: card.reason,
    });
    replaceTrip(res.trip);
    setMessages((prev) =>
      prev.map((m) =>
        m.cards
          ? {
              ...m,
              cards: m.cards.map((c) =>
                c.tempId === card.tempId ? { ...c, addedPlaceId: res.place.id } : c,
              ),
            }
          : m,
      ),
    );
    mapRef.current?.flyTo(res.place.lngWgs84, res.place.latWgs84, 14.5, 45);
  };

  const toggleTheme = async () => {
    const nextTheme = dark ? 'apple-light' : 'apple-dark';
    const res = await api.saveMapSettings({ theme: nextTheme });
    setMapSettings(res.settings);
  };

  const glass = dark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-900';
  const activeEngineLabel =
    mapSettings.activeEngine === 'amap' && mapSettings.amapJsKey.trim()
      ? '高德 3D 苹果风'
      : 'MapLibre 苹果风';

  const visibleFootprints =
    selectedFootprintCity === 'all'
      ? footprints
      : footprints.filter((f) => f.city === selectedFootprintCity);

  return (
    <div className={`relative h-screen w-screen overflow-hidden ${dark ? 'dark bg-zinc-950' : ''}`}>
      {/* Full-bleed Map Canvas */}
      <MapCanvas
        ref={mapRef}
        mode={appMode}
        trip={activeTrip}
        selectedDayId={selectedDayId}
        selectedPlaceId={selectedPlace?.id ?? null}
        footprints={visibleFootprints}
        selectedFootprintId={selectedFootprint?.id ?? null}
        showFootprintTrace={showFootprintTrace}
        settings={mapSettings}
        manualPinMode={manualPinMode}
        controlsRightClass={appMode === 'planner' && showRightPanel ? 'right-[418px]' : 'right-5'}
        onSelectPlace={(place) => {
          setSelectedPlace(place);
          mapRef.current?.flyTo(place.lngWgs84, place.latWgs84, 15.5, 46);
        }}
        onSelectFootprint={(fp) => {
          setSelectedFootprint(fp);
          mapRef.current?.flyTo(fp.lngWgs84, fp.latWgs84, 14.5, 42);
        }}
        onSelectSegment={(fromP, toP) => {
          setEditingSegmentIds({ fromPlaceId: fromP.id, toPlaceId: toP.id });
        }}
        onMapClick={(coord) => {
          if (appMode === 'footprints') {
            setManualPinMode(false);
            setCheckInTarget({ coord });
            return;
          }
          setPendingManualCoord(coord);
          setManualDayIndex(
            selectedDayId === 'all'
              ? 1
              : activeTrip?.days.find((d) => d.id === selectedDayId)?.dayIndex ?? 1,
          );
        }}
        onViewportChange={(vp) => {
          viewportRef.current = vp;
        }}
      />

      {/* Top Floating Apple Capsule Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-4 z-20 flex justify-center px-4">
        <div
          className={`pointer-events-auto flex items-center gap-2 rounded-full px-3 py-1.5 ${glass}`}
        >
          {/* Toggle Left */}
          <button
            type="button"
            onClick={() => setShowLeftPanel((v) => !v)}
            title="显示/隐藏行程面板"
            className={`rounded-full p-2 transition ${
              showLeftPanel
                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : 'hover:bg-black/6 dark:hover:bg-white/10'
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          {/* Brand */}
          <div className="flex items-center gap-2 pl-1 pr-1">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-sm">
              <Compass className="h-4 w-4" />
            </div>
            <span className="text-[14px] font-bold tracking-tight">图灵</span>
          </div>

          {/* Mode Switcher: Planner vs Footprints */}
          <div
            className={`flex items-center rounded-full p-0.5 text-[11px] font-semibold ${
              dark ? 'bg-white/10' : 'bg-black/6'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setAppMode('planner');
                setManualPinMode(false);
                setSelectedFootprint(null);
                setTimeout(() => mapRef.current?.fitTripBounds(), 120);
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 transition ${
                appMode === 'planner'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-300'
              }`}
            >
              <MapIcon className="h-3 w-3" />
              <span>规划</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAppMode('footprints');
                setManualPinMode(false);
                setSelectedPlace(null);
                setTimeout(() => mapRef.current?.fitFootprintBounds(), 120);
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 transition ${
                appMode === 'footprints'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-300'
              }`}
            >
              <Globe2 className="h-3 w-3" />
              <span>足迹</span>
            </button>
          </div>

          {offlineMode && (
            <span
              title="当前服务端离线，已自动展示本地离线缓存数据"
              className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
            >
              <WifiOff className="h-3 w-3" />
              离线缓存
            </span>
          )}

          {appMode === 'planner' && (
            <>
              <div className="h-4 w-px bg-black/10 dark:bg-white/15" />

              {/* Trip Selector */}
              <select
                value={activeTrip?.id || ''}
                onChange={(e) => {
                  const id = e.target.value;
                  setActiveTripId(id);
                  setSelectedDayId('all');
                  setSelectedPlace(null);
                  const next = trips.find((t) => t.id === id);
                  if (next) {
                    mapRef.current?.flyTo(next.centerLngWgs84, next.centerLatWgs84, 12.2, 38);
                  }
                }}
                className="max-w-[165px] truncate bg-transparent text-xs font-medium outline-none"
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id} className="text-zinc-900">
                    {t.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setNewTripOpen(true)}
                title="新建旅行行程"
                className="flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm hover:bg-blue-700"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>新建</span>
              </button>

              <button
                type="button"
                onClick={() => setImportOpen(true)}
                title="粘贴小红书/公众号文字或链接一键落图"
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-black/6 dark:hover:bg-white/10"
              >
                <FileUp className="h-3.5 w-3.5 text-orange-500" />
                <span>导入</span>
              </button>

              <button
                type="button"
                onClick={() => setHealthOpen(true)}
                title="行程动线体检官：检测绕路、特种兵与闭馆风险"
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-black/6 dark:hover:bg-white/10"
              >
                <Stethoscope className="h-3.5 w-3.5 text-emerald-500" />
                <span>体检</span>
              </button>

              <button
                type="button"
                onClick={() => setShareOpen(true)}
                title="多人免登录分享、海报工坊与行程导出"
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-black/6 dark:hover:bg-white/10"
              >
                <Share2 className="h-3.5 w-3.5 text-blue-500" />
                <span>分享</span>
              </button>
            </>
          )}

          <div className="h-4 w-px bg-black/10 dark:bg-white/15" />

          {/* Active Engine Pill */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:flex ${
              dark ? 'bg-white/8 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>{activeEngineLabel}</span>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            title="切换浅色/深色苹果外观"
            className="rounded-full p-2 hover:bg-black/6 dark:hover:bg-white/10"
          >
            {dark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Settings Button */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="大模型、MCP 沙盒与地图配置"
            className="relative flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium hover:bg-black/6 dark:hover:bg-white/10"
          >
            <Settings className="h-4 w-4" />
            <span>设置</span>
            {llmProfiles.length === 0 && (
              <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-amber-500" />
            )}
          </button>

          {/* Toggle Right */}
          <button
            type="button"
            onClick={() => setShowRightPanel((v) => !v)}
            title="显示/隐藏图灵 AI 面板"
            className={`rounded-full p-2 transition ${
              showRightPanel
                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : 'hover:bg-black/6 dark:hover:bg-white/10'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Left Floating Panel (Itinerary Planner OR Personal Footprints) */}
      {showLeftPanel && (
        <div className="fixed left-4 top-[76px] z-20">
          {appMode === 'planner' ? (
            <TripPanel
              trip={activeTrip}
              selectedDayId={selectedDayId}
              selectedPlaceId={selectedPlace?.id ?? null}
              dark={dark}
              manualPinMode={manualPinMode}
              recalculatingRoutes={recalculatingRoutes}
              onSelectDay={setSelectedDayId}
              onAddDay={handleAddDay}
              onDeleteDay={handleDeleteDay}
              onRenameTrip={async (newTitle) => {
                if (!activeTrip) return;
                const res = await api.updateTripTitle(activeTrip.id, newTitle);
                replaceTrip(res.trip);
              }}
              onSelectPlace={(p) => {
                setSelectedPlace(p);
                mapRef.current?.flyTo(p.lngWgs84, p.latWgs84, 15.5, 46);
              }}
              onSelectSegment={(fromP, toP) => {
                setEditingSegmentIds({ fromPlaceId: fromP.id, toPlaceId: toP.id });
              }}
              onRecalculateRoutes={handleRecalculateRoutes}
              onOpenAiReorganize={() => setReorganizeOpen(true)}
              onDeletePlace={handleDeletePlace}
              onReorderPlaces={handleReorderPlaces}
              onToggleManualPin={() => setManualPinMode((v) => !v)}
              onFitBounds={() => mapRef.current?.fitTripBounds()}
            />
          ) : (
            <FootprintPanel
              footprints={footprints}
              stats={footprintStats}
              selectedCity={selectedFootprintCity}
              selectedFootprintId={selectedFootprint?.id ?? null}
              showTraceLine={showFootprintTrace}
              manualCheckInMode={manualPinMode}
              dark={dark}
              onSelectCity={setSelectedFootprintCity}
              onSelectFootprint={(fp) => {
                setSelectedFootprint(fp);
                mapRef.current?.flyTo(fp.lngWgs84, fp.latWgs84, 14.5, 42);
              }}
              onDeleteFootprint={async (id) => {
                const res = await api.deleteFootprint(id);
                updateFootprintState(res.footprints, res.stats);
                if (selectedFootprint?.id === id) setSelectedFootprint(null);
              }}
              onToggleTraceLine={() => setShowFootprintTrace((v) => !v)}
              onToggleManualCheckIn={() => setManualPinMode((v) => !v)}
              onOpenExifImport={() => setExifImportOpen(true)}
              onFitFootprints={() => mapRef.current?.fitFootprintBounds()}
            />
          )}
        </div>
      )}

      {/* Right Floating AI Planner Panel (Planner mode only) */}
      {appMode === 'planner' && showRightPanel && (
        <div className="fixed right-4 top-[76px] z-20">
          <AiChatPanel
            dark={dark}
            messages={messages}
            sending={sending}
            llmProfiles={llmProfiles}
            selectedLlmId={selectedLlmId}
            pinMode={pinMode}
            destinationCity={activeTrip?.destinationCity || '成都'}
            onSelectLlm={setSelectedLlmId}
            onChangePinMode={setPinMode}
            onSend={handleSendChat}
            onAddCardToMap={handleAddCardToMap}
            onFocusCard={(card) => {
              mapRef.current?.flyTo(card.lngWgs84, card.latWgs84, 15, 48);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>
      )}

      {/* Place Detail Sheet (Planner mode) */}
      {appMode === 'planner' && (
        <PlaceDetailSheet
          place={selectedPlace}
          dark={dark}
          onClose={() => setSelectedPlace(null)}
          onCheckIn={(place) => setCheckInTarget({ place })}
          onDelete={handleDeletePlace}
        />
      )}

      {/* Footprint Memory Card (Footprint mode) */}
      {appMode === 'footprints' && selectedFootprint && (
        <div
          className={`fixed bottom-5 left-1/2 z-30 w-[440px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-[26px] ${glass}`}
        >
          {selectedFootprint.photos.length > 0 && (
            <div className="relative flex h-44 gap-1 overflow-x-auto bg-zinc-200 dark:bg-zinc-800">
              {selectedFootprint.photos.map((p, idx) => (
                <img
                  key={idx}
                  src={api.resolveAssetUrl(p.url)}
                  alt={p.title || selectedFootprint.name}
                  className="h-full min-w-[75%] flex-1 object-cover"
                />
              ))}
              <button
                type="button"
                onClick={() => setSelectedFootprint(null)}
                className="absolute right-3 top-3 rounded-full bg-black/50 p-1.5 text-white backdrop-blur hover:bg-black/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-semibold">{selectedFootprint.name}</h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {selectedFootprint.city} · 打卡于 {selectedFootprint.visitedAt.slice(0, 10)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-600">
                  <Star className="h-3 w-3 fill-current" />
                  {selectedFootprint.rating}
                </span>
                {selectedFootprint.photos.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedFootprint(null)}
                    className="rounded-full p-1 hover:bg-black/6 dark:hover:bg-white/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            {selectedFootprint.note && (
              <p className="mt-2 text-xs leading-relaxed opacity-85">{selectedFootprint.note}</p>
            )}
          </div>
        </div>
      )}

      {/* Route Segment Transport & Duration Modal */}
      <RouteSegmentModal
        open={Boolean(activeEditingSegment)}
        dark={dark}
        fromPlace={activeEditingSegment?.fromPlace ?? null}
        toPlace={activeEditingSegment?.toPlace ?? null}
        segment={activeEditingSegment?.segment ?? null}
        onClose={() => setEditingSegmentIds(null)}
        onSave={async (payload) => {
          if (!activeTrip) return;
          const res = await api.updateRouteSegment(activeTrip.id, payload);
          replaceTrip(res.trip);
        }}
      />

      {/* Manual Pin Quick Modal */}
      {pendingManualCoord && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/25 p-4 backdrop-blur-xs">
          <div className={`w-[360px] rounded-[24px] p-5 ${glass}`}>
            <div className="flex items-center justify-between pb-3">
              <h3 className="text-sm font-semibold">在此位置添加标点</h3>
              <button
                type="button"
                onClick={() => setPendingManualCoord(null)}
                className="rounded-full p-1 hover:bg-black/6 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-[11px] text-zinc-500">
              已自动转换为标准 WGS-84：{pendingManualCoord.lng.toFixed(5)},{' '}
              {pendingManualCoord.lat.toFixed(5)}
            </p>
            <div className="space-y-3">
              <input
                autoFocus
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="输入地点或美食店名（配置高德 Key 可自动配图）"
                className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${
                  dark
                    ? 'border-white/15 bg-white/8 text-white'
                    : 'border-black/10 bg-white text-zinc-900'
                }`}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={manualDayIndex}
                  onChange={(e) => setManualDayIndex(Number(e.target.value))}
                  className={`rounded-xl border px-2.5 py-2 text-xs outline-none ${
                    dark
                      ? 'border-white/15 bg-white/8 text-white'
                      : 'border-black/10 bg-white text-zinc-900'
                  }`}
                >
                  {(activeTrip?.days ?? []).map((d) => (
                    <option key={d.id} value={d.dayIndex} className="text-zinc-900">
                      Day {d.dayIndex}
                    </option>
                  ))}
                </select>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as PlaceCategory)}
                  className={`rounded-xl border px-2.5 py-2 text-xs outline-none ${
                    dark
                      ? 'border-white/15 bg-white/8 text-white'
                      : 'border-black/10 bg-white text-zinc-900'
                  }`}
                >
                  <option value="food" className="text-zinc-900">
                    美食
                  </option>
                  <option value="scenic" className="text-zinc-900">
                    景点
                  </option>
                  <option value="cafe" className="text-zinc-900">
                    茶咖
                  </option>
                  <option value="hotel" className="text-zinc-900">
                    住宿
                  </option>
                  <option value="shopping" className="text-zinc-900">
                    逛街
                  </option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleConfirmManualPin}
                disabled={!manualName.trim()}
                className="w-full rounded-xl bg-blue-600 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
              >
                确认标点
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Trip Modal */}
      {newTripOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4 backdrop-blur-xs">
          <div className={`w-[380px] rounded-[24px] p-5 ${glass}`}>
            <div className="flex items-center justify-between pb-3">
              <h3 className="text-sm font-semibold">新建旅行行程</h3>
              <button
                type="button"
                onClick={() => setNewTripOpen(false)}
                className="rounded-full p-1 hover:bg-black/6 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium">目的地城市</label>
                <input
                  autoFocus
                  value={newTripCity}
                  onChange={(e) => {
                    setNewTripCity(e.target.value);
                    if (!newTripTitle) setNewTripTitle(`${e.target.value} 自由行`);
                  }}
                  placeholder="例如：重庆、杭州、京都"
                  className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${
                    dark
                      ? 'border-white/15 bg-white/8 text-white'
                      : 'border-black/10 bg-white text-zinc-900'
                  }`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">行程标题</label>
                <input
                  value={newTripTitle}
                  onChange={(e) => setNewTripTitle(e.target.value)}
                  placeholder="例如：重庆山城火锅 3 日游"
                  className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${
                    dark
                      ? 'border-white/15 bg-white/8 text-white'
                      : 'border-black/10 bg-white text-zinc-900'
                  }`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">计划天数</label>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={newTripDays}
                  onChange={(e) => setNewTripDays(Number(e.target.value))}
                  className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${
                    dark
                      ? 'border-white/15 bg-white/8 text-white'
                      : 'border-black/10 bg-white text-zinc-900'
                  }`}
                />
              </div>
              <button
                type="button"
                onClick={handleCreateTrip}
                disabled={!newTripCity.trim() || !newTripTitle.trim()}
                className="w-full rounded-xl bg-blue-600 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
              >
                创建行程并开始规划
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        dark={dark}
        mapSettings={mapSettings}
        llmProfiles={llmProfiles}
        mcpServers={mcpServers}
        onClose={() => setSettingsOpen(false)}
        onMapSettingsUpdated={(next) => {
          setMapSettings(next);
          setPinMode(next.defaultPinMode || pinMode);
        }}
        onLlmProfilesUpdated={(list) => {
          setLlmProfiles(list);
          if (!selectedLlmId && list[0]) setSelectedLlmId(list[0].id);
        }}
        onMcpServersUpdated={setMcpServers}
      />

      {/* Phase 2: Guide Import Modal */}
      <ImportGuideModal
        open={importOpen}
        dark={dark}
        trip={activeTrip}
        selectedLlmId={selectedLlmId}
        onClose={() => setImportOpen(false)}
        onImported={(updated) => {
          replaceTrip(updated);
          setTimeout(() => mapRef.current?.fitTripBounds(), 250);
        }}
      />

      {/* Phase 2: Route Doctor Health Check Modal */}
      <HealthCheckModal
        open={healthOpen}
        dark={dark}
        trip={activeTrip}
        onClose={() => setHealthOpen(false)}
        onApplyOptimize={async (dayOrders) => {
          await handleReorderPlaces(dayOrders);
        }}
      />

      {/* Phase 2: Multi-person Share & Export Modal */}
      <ShareModal
        open={shareOpen}
        dark={dark}
        trip={activeTrip}
        onClose={() => setShareOpen(false)}
        onOpenPoster={() => setPosterOpen(true)}
      />

      {/* AI Multi-Day Reorganize & Evaluation Modal */}
      <AiReorganizeModal
        open={reorganizeOpen}
        dark={dark}
        trip={activeTrip}
        selectedLlmId={selectedLlmId}
        onClose={() => setReorganizeOpen(false)}
        onApplyPlan={async (dayOrders) => {
          await handleReorderPlaces(dayOrders);
          setTimeout(() => mapRef.current?.fitTripBounds(), 200);
        }}
      />

      {/* HD Editorial Travel Poster Studio */}
      <PosterModal
        open={posterOpen}
        dark={dark}
        trip={activeTrip}
        onClose={() => setPosterOpen(false)}
      />

      {/* Phase 3: Check-in Modal */}
      <CheckInModal
        open={Boolean(checkInTarget)}
        dark={dark}
        initialPlace={checkInTarget?.place}
        initialCoord={checkInTarget?.coord}
        defaultCity={activeTrip?.destinationCity}
        onClose={() => setCheckInTarget(null)}
        onSaved={async (list, stats) => {
          updateFootprintState(list, stats);
          // Refresh trips so checked-in place immediately shows '已打卡' badge
          try {
            const tripsRes = await api.listTrips();
            setTrips(tripsRes.trips);
            saveOfflineSnapshot({ trips: tripsRes.trips });
          } catch {
            // ignore
          }
        }}
      />

      {/* Phase 3: Photo EXIF GPS Auto-Footprint Importer */}
      <ExifImportModal
        open={exifImportOpen}
        dark={dark}
        onClose={() => setExifImportOpen(false)}
        onImported={(list, stats) => {
          updateFootprintState(list, stats);
          setTimeout(() => mapRef.current?.fitFootprintBounds(), 200);
        }}
      />
    </div>
  );
}
