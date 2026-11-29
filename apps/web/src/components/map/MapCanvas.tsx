import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Compass, Minus, Plus } from 'lucide-react';
import {
  convertCoord,
  formatDistance,
  formatDuration,
  type Footprint,
  type LngLat,
  type MapSettings,
  type MapViewportContext,
  type Place,
  type RouteSegment,
  type Trip,
} from '@tuling/shared';
import { api } from '../../lib/api.ts';
import { getTransportDisplay } from '../RouteSegmentModal.tsx';

export interface MapCanvasHandle {
  flyTo: (lngWgs84: number, latWgs84: number, zoom?: number, pitch?: number) => void;
  fitTripBounds: () => void;
  fitFootprintBounds: () => void;
  setViewMode: (mode: '2d' | '3d') => void;
}

interface MapCanvasProps {
  mode?: 'planner' | 'footprints';
  trip: Trip | null;
  selectedDayId: string | 'all';
  selectedPlaceId: string | null;
  footprints?: Footprint[];
  selectedFootprintId?: string | null;
  showFootprintTrace?: boolean;
  settings: MapSettings;
  manualPinMode: boolean;
  controlsRightClass?: string;
  onSelectPlace: (place: Place) => void;
  onSelectFootprint?: (fp: Footprint) => void;
  onSelectSegment: (fromPlace: Place, toPlace: Place, segment: RouteSegment) => void;
  onMapClick: (coordWgs84: LngLat) => void;
  onViewportChange: (viewport: MapViewportContext) => void;
}

declare global {
  interface Window {
    _AMapSecurityConfig?: { securityJsCode: string };
    AMap?: any;
  }
}

let amapScriptPromise: Promise<any> | null = null;
let loadedAmapKey = '';

function loadAmapSdk(key: string, securityJsCode?: string): Promise<any> {
  if (window.AMap && loadedAmapKey === key) {
    return Promise.resolve(window.AMap);
  }
  if (amapScriptPromise && loadedAmapKey === key) {
    return amapScriptPromise;
  }

  loadedAmapKey = key;
  if (securityJsCode?.trim()) {
    window._AMapSecurityConfig = { securityJsCode: securityJsCode.trim() };
  }

  amapScriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('tuling-amap-sdk');
    if (existing) existing.remove();
    const script = document.createElement('script');
    script.id = 'tuling-amap-sdk';
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=AMap.Scale,AMap.ToolBar`;
    script.async = true;
    script.onload = () => {
      if (window.AMap) resolve(window.AMap);
      else reject(new Error('高德 JS SDK 加载失败'));
    };
    script.onerror = () => reject(new Error('无法加载高德地图脚本，请检查网络或 JS Key'));
    document.head.appendChild(script);
  });

  return amapScriptPromise;
}

function createPinElement(index: number, name: string, colorHex: string, isSelected?: boolean): HTMLElement {
  const root = document.createElement('div');
  root.className = isSelected ? 'tuling-pin tuling-pin-selected' : 'tuling-pin';
  root.style.setProperty('--pin-glow', `${colorHex}55`);
  const label = isSelected
    ? name.length > 16
      ? name.slice(0, 16) + '…'
      : name
    : name.length > 10
      ? name.slice(0, 10) + '…'
      : name;
  root.innerHTML = `
    <div class="tuling-pin-badge" style="background:${colorHex};">
      <span class="tuling-pin-index">${index}</span>
      <span>${label}</span>
    </div>
    <div class="tuling-pin-stem" style="background:${colorHex}"></div>
    <div class="tuling-pin-anchor">
      ${
        isSelected
          ? `<div class="tuling-pin-pulse" style="background:${colorHex}66;border:2px solid ${colorHex};"></div>
             <div class="tuling-pin-pulse-2" style="background:${colorHex}44;border:2px solid ${colorHex};"></div>`
          : ''
      }
      <div class="tuling-pin-dot" style="background:${colorHex}"></div>
    </div>
  `;
  return root;
}

function getPathMidpoint(path: Array<[number, number]>): [number, number] {
  if (path.length === 0) return [0, 0];
  if (path.length === 1) return path[0];
  if (path.length === 2) {
    return [(path[0][0] + path[1][0]) / 2, (path[0][1] + path[1][1]) / 2];
  }
  // Find point closest to half of total polyline length
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const dx = path[i + 1][0] - path[i][0];
    const dy = path[i + 1][1] - path[i][1];
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    total += len;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    if (acc + segLens[i] >= half && segLens[i] > 0) {
      const ratio = (half - acc) / segLens[i];
      return [
        path[i][0] + (path[i + 1][0] - path[i][0]) * ratio,
        path[i][1] + (path[i + 1][1] - path[i][1]) * ratio,
      ];
    }
    acc += segLens[i];
  }
  return path[Math.floor(path.length / 2)];
}

function createRoutePillElement(
  segment: RouteSegment,
  colorHex: string,
  dark: boolean,
): HTMLElement {
  const { emoji, label } = getTransportDisplay(segment);
  const el = document.createElement('div');
  el.className = dark ? 'tuling-route-pill tuling-route-pill-dark' : 'tuling-route-pill';
  el.style.setProperty('--seg-color', colorHex);
  el.title = `点击切换交通方式或编辑耗时（${label} · ${formatDistance(segment.distanceMeters)} · ${formatDuration(segment.durationMinutes)}${
    segment.note ? ` · ${segment.note}` : ''
  }）`;

  const modeText = segment.mode === 'custom' ? `${emoji} ${label}` : emoji;
  const noteHtml = segment.note
    ? `<span class="tuling-route-pill-sep">·</span><span class="tuling-route-pill-note">${segment.note}</span>`
    : '';
  el.innerHTML = `
    <span>${modeText}</span>
    <span>${formatDistance(segment.distanceMeters)}</span>
    <span class="tuling-route-pill-sep">·</span>
    <span>${formatDuration(segment.durationMinutes)}</span>
    ${noteHtml}
  `;
  return el;
}

function createFootprintPinElement(fp: Footprint, isSelected?: boolean): HTMLElement {
  const root = document.createElement('div');
  root.className = isSelected ? 'tuling-fp-pin tuling-fp-selected' : 'tuling-fp-pin';
  const label = fp.name.length > 9 ? fp.name.slice(0, 9) + '…' : fp.name;
  const photoUrl = fp.photos[0]?.url ? api.resolveAssetUrl(fp.photos[0].url) : null;

  if (photoUrl) {
    root.innerHTML = `
      <img class="tuling-fp-photo" src="${photoUrl}" alt="${label}" />
      <div class="tuling-fp-label">${label}</div>
      <div class="tuling-pin-anchor" style="margin-top:2px;">
        ${
          isSelected
            ? `<div class="tuling-pin-pulse" style="background:rgba(16,185,129,0.4);border:2px solid #10b981;"></div>
               <div class="tuling-pin-pulse-2" style="background:rgba(16,185,129,0.28);border:2px solid #10b981;"></div>`
            : ''
        }
        <div class="tuling-pin-dot" style="background:#10b981"></div>
      </div>
    `;
  } else {
    root.innerHTML = `
      <div class="tuling-pin-badge" style="background:#10b981;">
        <span class="tuling-pin-index">★</span>
        <span>${label}</span>
      </div>
      <div class="tuling-pin-stem" style="background:#10b981"></div>
      <div class="tuling-pin-anchor">
        ${
          isSelected
            ? `<div class="tuling-pin-pulse" style="background:rgba(16,185,129,0.4);border:2px solid #10b981;"></div>`
            : ''
        }
        <div class="tuling-pin-dot" style="background:#10b981"></div>
      </div>
    `;
  }
  return root;
}

function buildMapLibreStyle(theme: MapSettings['theme']): maplibregl.StyleSpecification {
  const tileUrl =
    theme === 'apple-dark'
      ? 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'
      : 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png';

  return {
    version: 8,
    sources: {
      'apple-style-tiles': {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        attribution: '© OpenStreetMap · CARTO',
      },
    },
    layers: [
      {
        id: 'base-tiles',
        type: 'raster',
        source: 'apple-style-tiles',
        paint:
          theme === 'apple-dark'
            ? { 'raster-brightness-min': 0.05, 'raster-contrast': 0.06 }
            : { 'raster-saturation': -0.15, 'raster-brightness-max': 0.99 },
      },
    ],
  };
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    mode = 'planner',
    trip,
    selectedDayId,
    selectedPlaceId,
    footprints = [],
    selectedFootprintId = null,
    showFootprintTrace = true,
    settings,
    manualPinMode,
    controlsRightClass = 'right-5',
    onSelectPlace,
    onSelectFootprint,
    onSelectSegment,
    onMapClick,
    onViewportChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const maplibreRef = useRef<maplibregl.Map | null>(null);
  const mlMarkersRef = useRef<maplibregl.Marker[]>([]);
  const amapRef = useRef<any>(null);
  const amapOverlaysRef = useRef<any[]>([]);
  const [amapError, setAmapError] = useState<string | null>(null);
  const [mapReadyTick, setMapReadyTick] = useState(0);
  const [viewMode, setViewModeState] = useState<'3d' | '2d'>('3d');
  const viewModeRef = useRef<'3d' | '2d'>('3d');
  viewModeRef.current = viewMode;

  const manualPinModeRef = useRef(manualPinMode);
  manualPinModeRef.current = manualPinMode;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const onSelectPlaceRef = useRef(onSelectPlace);
  onSelectPlaceRef.current = onSelectPlace;
  const onSelectFootprintRef = useRef(onSelectFootprint);
  onSelectFootprintRef.current = onSelectFootprint;
  const onSelectSegmentRef = useRef(onSelectSegment);
  onSelectSegmentRef.current = onSelectSegment;
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  const useAmap = settings.activeEngine === 'amap' && Boolean(settings.amapJsKey.trim());

  const getVisibleDays = () => {
    if (!trip) return [];
    if (selectedDayId === 'all') return trip.days;
    return trip.days.filter((d) => d.id === selectedDayId);
  };

  const applyViewMode = (mode: '2d' | '3d') => {
    setViewModeState(mode);
    const targetPitch = mode === '3d' ? 48 : 0;
    if (useAmap && amapRef.current) {
      amapRef.current.setPitch(targetPitch, false, 550);
      if (mode === '2d') {
        amapRef.current.setRotation(0, false, 450);
      }
    } else if (maplibreRef.current) {
      maplibreRef.current.easeTo({
        pitch: targetPitch,
        bearing: mode === '2d' ? 0 : maplibreRef.current.getBearing(),
        duration: 550,
      });
    }
  };

  const resetNorth = () => {
    if (useAmap && amapRef.current) {
      amapRef.current.setRotation(0, false, 450);
    } else if (maplibreRef.current) {
      maplibreRef.current.easeTo({ bearing: 0, duration: 450 });
    }
  };

  const adjustZoom = (delta: number) => {
    if (useAmap && amapRef.current) {
      amapRef.current.setZoom(amapRef.current.getZoom() + delta, false, 300);
    } else if (maplibreRef.current) {
      maplibreRef.current.easeTo({ zoom: maplibreRef.current.getZoom() + delta, duration: 300 });
    }
  };

  useImperativeHandle(ref, () => ({
    flyTo(lngWgs84, latWgs84, zoom = 15, pitch) {
      const targetPitch = pitch ?? (viewModeRef.current === '3d' ? 45 : 0);
      const effectivePitch = viewModeRef.current === '2d' ? 0 : targetPitch;
      if (useAmap && amapRef.current) {
        const gcj = convertCoord({ lng: lngWgs84, lat: latWgs84 }, 'wgs84', 'gcj02');
        amapRef.current.setZoomAndCenter(zoom, [gcj.lng, gcj.lat], false, 650);
        amapRef.current.setPitch(effectivePitch, false, 650);
      } else if (maplibreRef.current) {
        maplibreRef.current.flyTo({
          center: [lngWgs84, latWgs84],
          zoom,
          pitch: effectivePitch,
          offset: [0, -70],
          duration: 850,
          essential: true,
        });
      }
    },
    setViewMode: applyViewMode,
    fitTripBounds() {
      const places = getVisibleDays().flatMap((d) => d.places);
      if (places.length === 0) return;

      if (useAmap && amapRef.current && amapOverlaysRef.current.length > 0) {
        amapRef.current.setFitView(amapOverlaysRef.current, false, [100, 340, 80, 360]);
      } else if (maplibreRef.current) {
        if (places.length === 1) {
          maplibreRef.current.flyTo({
            center: [places[0].lngWgs84, places[0].latWgs84],
            zoom: 13.5,
            pitch: 42,
            duration: 800,
          });
          return;
        }
        const bounds = new maplibregl.LngLatBounds();
        places.forEach((p) => bounds.extend([p.lngWgs84, p.latWgs84]));
        maplibreRef.current.fitBounds(bounds, {
          padding: { top: 96, bottom: 80, left: 360, right: 410 },
          maxZoom: 14.5,
          duration: 850,
        });
      }
    },
    fitFootprintBounds() {
      if (footprints.length === 0) return;
      if (useAmap && amapRef.current && amapOverlaysRef.current.length > 0) {
        amapRef.current.setFitView(amapOverlaysRef.current, false, [100, 120, 80, 380]);
      } else if (maplibreRef.current) {
        if (footprints.length === 1) {
          maplibreRef.current.flyTo({
            center: [footprints[0].lngWgs84, footprints[0].latWgs84],
            zoom: 12,
            duration: 800,
          });
          return;
        }
        const bounds = new maplibregl.LngLatBounds();
        footprints.forEach((f) => bounds.extend([f.lngWgs84, f.latWgs84]));
        maplibreRef.current.fitBounds(bounds, {
          padding: { top: 96, bottom: 80, left: 380, right: 80 },
          maxZoom: 13.5,
          duration: 850,
        });
      }
    },
  }));

  // Initialize active map engine (Amap 3D Apple Style OR MapLibre Apple Style)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    setAmapError(null);

    const centerLng = trip?.centerLngWgs84 ?? 104.0668;
    const centerLat = trip?.centerLatWgs84 ?? 30.6598;

    if (useAmap) {
      loadAmapSdk(settings.amapJsKey.trim(), settings.amapSecurityJsCode)
        .then((AMap) => {
          if (cancelled || !containerRef.current) return;
          const gcj = convertCoord({ lng: centerLng, lat: centerLat }, 'wgs84', 'gcj02');

          const mapStyle = settings.amapCustomStyleId.trim()
            ? settings.amapCustomStyleId.trim()
            : settings.theme === 'apple-dark'
              ? 'amap://styles/grey'
              : 'amap://styles/whitesmoke';

          const map = new AMap.Map(containerRef.current, {
            viewMode: '3D',
            pitch: 42,
            zoom: 12.6,
            center: [gcj.lng, gcj.lat],
            mapStyle,
            showBuildingBlock: true,
            features: ['bg', 'road', 'building', 'point'],
          });

          map.on('moveend', () => {
            const c = map.getCenter();
            const wgs = convertCoord({ lng: c.getLng(), lat: c.getLat() }, 'gcj02', 'wgs84');
            onViewportChangeRef.current({
              centerWgs84: wgs,
              zoom: map.getZoom(),
              cityHint: trip?.destinationCity,
            });
          });

          map.on('click', (e: any) => {
            if (!manualPinModeRef.current) return;
            const wgs = convertCoord(
              { lng: e.lnglat.getLng(), lat: e.lnglat.getLat() },
              'gcj02',
              'wgs84',
            );
            onMapClickRef.current(wgs);
          });

          amapRef.current = map;
          // Trigger overlay rendering immediately after async SDK init & again on map complete
          setMapReadyTick((t) => t + 1);
          map.on('complete', () => {
            if (!cancelled) setMapReadyTick((t) => t + 1);
          });
        })
        .catch((err) => {
          if (!cancelled) {
            setAmapError(err instanceof Error ? err.message : '高德地图初始化失败');
          }
        });

      return () => {
        cancelled = true;
        if (amapRef.current) {
          amapRef.current.destroy();
          amapRef.current = null;
          amapOverlaysRef.current = [];
        }
      };
    }

    // Default / Fallback: MapLibre GL Apple-style canvas (zero API key required!)
    const mlMap = new maplibregl.Map({
      container,
      style: buildMapLibreStyle(settings.theme),
      center: [centerLng, centerLat],
      zoom: 12.2,
      pitch: 36,
      bearing: 0,
      attributionControl: false,
    });

    mlMap.on('load', () => {
      if (!cancelled) setMapReadyTick((t) => t + 1);
    });

    mlMap.on('moveend', () => {
      const c = mlMap.getCenter();
      onViewportChangeRef.current({
        centerWgs84: { lng: c.lng, lat: c.lat },
        zoom: mlMap.getZoom(),
        cityHint: trip?.destinationCity,
      });
    });

    mlMap.on('click', (e) => {
      if (!manualPinModeRef.current) return;
      onMapClickRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });

    maplibreRef.current = mlMap;
    setMapReadyTick((t) => t + 1);

    return () => {
      cancelled = true;
      mlMarkersRef.current.forEach((m) => m.remove());
      mlMarkersRef.current = [];
      mlMap.remove();
      maplibreRef.current = null;
    };
  }, [
    useAmap,
    settings.amapJsKey,
    settings.amapSecurityJsCode,
    settings.amapCustomStyleId,
    settings.theme,
  ]);

  // Render trip markers/routes OR footprint photo pins/trace whenever state changes
  useEffect(() => {
    const visibleDays = getVisibleDays();

    // 1. Amap overlays
    if (useAmap && amapRef.current && window.AMap) {
      const map = amapRef.current;
      const AMap = window.AMap;

      if (amapOverlaysRef.current.length > 0) {
        map.remove(amapOverlaysRef.current);
        amapOverlaysRef.current = [];
      }

      const nextOverlays: any[] = [];

      if (mode === 'footprints') {
        const chrono = [...footprints].sort((a, b) => a.visitedAt.localeCompare(b.visitedAt));
        const tracePath: [number, number][] = [];
        for (const fp of chrono) {
          const gcj = convertCoord({ lng: fp.lngWgs84, lat: fp.latWgs84 }, 'wgs84', 'gcj02');
          tracePath.push([gcj.lng, gcj.lat]);
          const isSel = fp.id === selectedFootprintId;
          const el = createFootprintPinElement(fp, isSel);
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            onSelectFootprintRef.current?.(fp);
          });
          nextOverlays.push(
            new AMap.Marker({
              position: [gcj.lng, gcj.lat],
              content: el,
              anchor: 'bottom-center',
              zIndex: isSel ? 300 : 140,
              topWhenClick: true,
            }),
          );
        }
        if (showFootprintTrace && tracePath.length >= 2) {
          nextOverlays.push(
            new AMap.Polyline({
              path: tracePath,
              strokeColor: '#10b981',
              strokeWeight: 3.5,
              strokeOpacity: 0.78,
              strokeStyle: 'dashed',
              strokeDasharray: [10, 8],
              lineJoin: 'round',
              showDir: true,
              zIndex: 75,
            }),
          );
        }
        if (nextOverlays.length > 0) {
          map.add(nextOverlays);
          amapOverlaysRef.current = nextOverlays;
        }
        return;
      }

      for (const day of visibleDays) {
        const linePath: [number, number][] = [];
        day.places.forEach((place, idx) => {
          const gcj = convertCoord({ lng: place.lngWgs84, lat: place.latWgs84 }, 'wgs84', 'gcj02');
          linePath.push([gcj.lng, gcj.lat]);

          const isSelected = place.id === selectedPlaceId;
          const el = createPinElement(idx + 1, place.name, day.colorHex, isSelected);
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            onSelectPlaceRef.current(place);
          });

          const marker = new AMap.Marker({
            position: [gcj.lng, gcj.lat],
            content: el,
            anchor: 'bottom-center',
            zIndex: isSelected ? 300 : 120,
            topWhenClick: true,
          });
          nextOverlays.push(marker);
        });

        if (linePath.length >= 2) {
          // Draw each segment individually using its real street-following polyline when available
          for (let i = 0; i < day.places.length - 1; i++) {
            const fromP = day.places[i];
            const toP = day.places[i + 1];
            const seg = day.segments?.find(
              (s) => s.fromPlaceId === fromP.id && s.toPlaceId === toP.id,
            );

            const hasRealPoly = Boolean(seg?.polylineWgs84 && seg.polylineWgs84.length >= 2);
            const segPathGcj: [number, number][] = hasRealPoly
              ? seg!.polylineWgs84!.map(([lng, lat]) => {
                  const g = convertCoord({ lng, lat }, 'wgs84', 'gcj02');
                  return [g.lng, g.lat];
                })
              : [linePath[i], linePath[i + 1]];

            const polyline = new AMap.Polyline({
              path: segPathGcj,
              strokeColor: day.colorHex,
              strokeWeight: hasRealPoly ? 6 : 5,
              strokeOpacity: 0.92,
              strokeStyle: hasRealPoly ? 'solid' : 'dashed',
              strokeDasharray: hasRealPoly ? undefined : [10, 6],
              isOutline: true,
              outlineColor: '#ffffff',
              borderWeight: 2,
              lineJoin: 'round',
              lineCap: 'round',
              showDir: true,
              zIndex: 80,
            });
            nextOverlays.push(polyline);

            if (!seg) continue;
            const [midLng, midLat] = getPathMidpoint(segPathGcj);
            const pillEl = createRoutePillElement(seg, day.colorHex, settings.theme === 'apple-dark');
            pillEl.addEventListener('click', (ev) => {
              ev.stopPropagation();
              onSelectSegmentRef.current(fromP, toP, seg);
            });
            const pillMarker = new AMap.Marker({
              position: [midLng, midLat],
              content: pillEl,
              anchor: 'center',
              zIndex: 110,
            });
            nextOverlays.push(pillMarker);
          }
        }
      }

      if (nextOverlays.length > 0) {
        map.add(nextOverlays);
        amapOverlaysRef.current = nextOverlays;
      }
      return;
    }

    // 2. MapLibre markers & GeoJSON route lines
    const mlMap = maplibreRef.current;
    if (!mlMap) return;

    const syncMapLibre = () => {
      mlMarkersRef.current.forEach((m) => m.remove());
      mlMarkersRef.current = [];

      const features: Array<{
        type: 'Feature';
        properties: { color: string };
        geometry: { type: 'LineString'; coordinates: [number, number][] };
      }> = [];

      if (mode === 'footprints') {
        const chrono = [...footprints].sort((a, b) => a.visitedAt.localeCompare(b.visitedAt));
        const traceCoords: [number, number][] = [];
        for (const fp of chrono) {
          traceCoords.push([fp.lngWgs84, fp.latWgs84]);
          const isSel = fp.id === selectedFootprintId;
          const el = createFootprintPinElement(fp, isSel);
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            onSelectFootprintRef.current?.(fp);
          });
          const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
            .setLngLat([fp.lngWgs84, fp.latWgs84])
            .addTo(mlMap);
          marker.getElement().style.zIndex = isSel ? '300' : '140';
          mlMarkersRef.current.push(marker);
        }
        if (showFootprintTrace && traceCoords.length >= 2) {
          features.push({
            type: 'Feature',
            properties: { color: '#10b981' },
            geometry: { type: 'LineString', coordinates: traceCoords },
          });
        }
      } else {
        for (const day of visibleDays) {
        const coords: [number, number][] = [];
        day.places.forEach((place, idx) => {
          coords.push([place.lngWgs84, place.latWgs84]);
          const isSelected = place.id === selectedPlaceId;
          const el = createPinElement(idx + 1, place.name, day.colorHex, isSelected);
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            onSelectPlaceRef.current(place);
          });
          const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
            .setLngLat([place.lngWgs84, place.latWgs84])
            .addTo(mlMap);
          marker.getElement().style.zIndex = isSelected ? '300' : '120';
          mlMarkersRef.current.push(marker);
        });

        if (coords.length >= 2) {
          // Draw each segment using real road polyline when available
          for (let i = 0; i < day.places.length - 1; i++) {
            const fromP = day.places[i];
            const toP = day.places[i + 1];
            const seg = day.segments?.find(
              (s) => s.fromPlaceId === fromP.id && s.toPlaceId === toP.id,
            );
            const segCoords: [number, number][] =
              seg?.polylineWgs84 && seg.polylineWgs84.length >= 2
                ? seg.polylineWgs84
                : [
                    [fromP.lngWgs84, fromP.latWgs84],
                    [toP.lngWgs84, toP.latWgs84],
                  ];

            features.push({
              type: 'Feature',
              properties: { color: day.colorHex },
              geometry: { type: 'LineString', coordinates: segCoords },
            });

            if (!seg) continue;
            const [midLng, midLat] = getPathMidpoint(segCoords);
            const pillEl = createRoutePillElement(seg, day.colorHex, settings.theme === 'apple-dark');
            pillEl.addEventListener('click', (ev) => {
              ev.stopPropagation();
              onSelectSegmentRef.current(fromP, toP, seg);
            });
            const pillMarker = new maplibregl.Marker({ element: pillEl, anchor: 'center' })
              .setLngLat([midLng, midLat])
              .addTo(mlMap);
            pillMarker.getElement().style.zIndex = '110';
            mlMarkersRef.current.push(pillMarker);
          }
        }
      }
      }

      const geojson = { type: 'FeatureCollection' as const, features };
      const sourceId = 'tuling-routes';

      if (mlMap.getSource(sourceId)) {
        (mlMap.getSource(sourceId) as maplibregl.GeoJSONSource).setData(geojson);
      } else {
        mlMap.addSource(sourceId, { type: 'geojson', data: geojson });
        mlMap.addLayer({
          id: 'tuling-routes-casing',
          type: 'line',
          source: sourceId,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-width': 7,
            'line-opacity': 0.85,
          },
        });
        mlMap.addLayer({
          id: 'tuling-routes-line',
          type: 'line',
          source: sourceId,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4.5,
            'line-opacity': 0.94,
          },
        });
      }
    };

    if (mlMap.isStyleLoaded()) {
      syncMapLibre();
    } else {
      mlMap.once('load', syncMapLibre);
    }
  }, [
    mode,
    trip,
    selectedDayId,
    selectedPlaceId,
    footprints,
    selectedFootprintId,
    showFootprintTrace,
    useAmap,
    settings.theme,
    mapReadyTick,
  ]);

  const isDark = settings.theme === 'apple-dark';
  const ctrlGlass = isDark ? 'apple-glass-dark text-zinc-100' : 'apple-glass text-zinc-800';

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className={`h-full w-full ${manualPinMode ? 'cursor-crosshair' : ''}`}
      />

      {/* Apple Maps style floating 2D / 3D & Camera Control Capsule */}
      <div
        className={`fixed bottom-5 z-20 flex flex-col items-center gap-1.5 transition-all duration-300 ${controlsRightClass}`}
      >
        <div className={`flex flex-col overflow-hidden rounded-2xl p-1 ${ctrlGlass}`}>
          <button
            type="button"
            onClick={() => applyViewMode(viewMode === '3d' ? '2d' : '3d')}
            title={viewMode === '3d' ? '切换为 2D 平面俯视视角' : '切换为 3D 立体建筑视角'}
            className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold tracking-tight transition ${
              viewMode === '3d'
                ? 'bg-blue-600 text-white shadow-sm'
                : isDark
                  ? 'hover:bg-white/10'
                  : 'hover:bg-black/6'
            }`}
          >
            {viewMode === '3d' ? '3D' : '2D'}
          </button>

          <div className="mx-1.5 my-0.5 h-px bg-black/8 dark:bg-white/12" />

          <button
            type="button"
            onClick={resetNorth}
            title="指南针复位正北朝向"
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/6'
            }`}
          >
            <Compass className="h-4 w-4 text-blue-500" />
          </button>

          <div className="mx-1.5 my-0.5 h-px bg-black/8 dark:bg-white/12" />

          <button
            type="button"
            onClick={() => adjustZoom(1)}
            title="放大地图"
            className={`flex h-8 w-9 items-center justify-center rounded-xl transition ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/6'
            }`}
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(-1)}
            title="缩小地图"
            className={`flex h-8 w-9 items-center justify-center rounded-xl transition ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/6'
            }`}
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {manualPinMode && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-30 -translate-x-1/2 rounded-full bg-blue-600 px-5 py-2 text-sm font-medium text-white shadow-xl">
          正在手动标点模式 · 点击地图任意位置即可新增标点（自动纠偏）
        </div>
      )}

      {amapError && (
        <div className="fixed bottom-6 left-1/2 z-30 -translate-x-1/2 rounded-2xl bg-red-500/90 px-4 py-2.5 text-xs font-medium text-white shadow-lg backdrop-blur">
          高德地图加载提示：{amapError}（请在设置中核对 Web 端 JS Key 与安全密钥，或先切换为 MapLibre 引擎）
        </div>
      )}
    </div>
  );
});
