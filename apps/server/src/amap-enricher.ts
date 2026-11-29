import {
  convertCoord,
  estimateRouteMetrics,
  type CoordSystem,
  type LngLat,
  type PlacePhoto,
  type TransportMode,
} from '@tuling/shared';
import {
  getMapSettings,
  getTripById,
  listMcpServers,
  upsertRouteSegment,
} from './db.ts';

export interface EnrichedPoiResult {
  name: string;
  address?: string;
  city?: string;
  lngWgs84: number;
  latWgs84: number;
  sourceCoordSystem: CoordSystem;
  photos: PlacePhoto[];
  rating?: string;
  cost?: string;
  openTime?: string;
}

/**
 * Find an Amap Web Service key from either MapSettings or an enabled Amap Official MCP server.
 */
export function resolveAmapWebServiceKey(): string | undefined {
  const settings = getMapSettings();
  if (settings.amapWebServiceKey.trim()) return settings.amapWebServiceKey.trim();

  const servers = listMcpServers();
  for (const s of servers) {
    const keyFromFields = s.fieldValues?.AMAP_WEB_KEY?.trim();
    if (keyFromFields) return keyFromFields;
    if (s.url && s.url.includes('mcp.amap.com')) {
      try {
        const u = new URL(s.url);
        const k = u.searchParams.get('key')?.trim();
        if (k) return k;
      } catch {
        // ignore invalid url
      }
    }
  }
  return undefined;
}

/**
 * Query Amap Web Service POI v5 API to verify exact GCJ-02 coordinates, auto-convert to WGS-84,
 * and attach authentic business photos/rating/cost/openTime so LLM never hallucinates image URLs.
 */
export async function enrichPlaceViaAmap(
  name: string,
  city?: string,
): Promise<EnrichedPoiResult | null> {
  const apiKey = resolveAmapWebServiceKey();
  if (!apiKey) return null;

  try {
    const params = new URLSearchParams({
      key: apiKey,
      keywords: name,
      page_size: '3',
      page_num: '1',
      show_fields: 'business,photos',
    });
    if (city && city.trim()) {
      params.set('region', city.trim());
    }

    const res = await fetch(`https://restapi.amap.com/v5/place/text?${params.toString()}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      status?: string;
      pois?: Array<{
        name?: string;
        address?: string;
        cityname?: string;
        location?: string;
        business?: {
          rating?: string;
          cost?: string;
          opentime_today?: string;
          opentime_week?: string;
        };
        photos?: Array<{ url?: string; title?: string }>;
      }>;
    };

    if (data.status !== '1' || !data.pois || data.pois.length === 0) {
      return null;
    }

    const poi = data.pois[0];
    if (!poi.location || !poi.location.includes(',')) return null;
    const [lngStr, latStr] = poi.location.split(',');
    const gcjLng = Number(lngStr);
    const gcjLat = Number(latStr);
    if (!Number.isFinite(gcjLng) || !Number.isFinite(gcjLat)) return null;

    // Auto-correct GCJ-02 -> canonical WGS-84
    const wgs = convertCoord({ lng: gcjLng, lat: gcjLat }, 'gcj02', 'wgs84');

    const photos: PlacePhoto[] = (poi.photos ?? [])
      .filter((p) => typeof p.url === 'string' && p.url.startsWith('http'))
      .slice(0, 4)
      .map((p) => ({
        url: p.url!.replace(/^http:\/\//i, 'https://'),
        title: p.title || poi.name || name,
      }));

    const costRaw = poi.business?.cost;
    const cost = costRaw && costRaw !== '[]' ? `¥${costRaw}/人` : undefined;
    const openTime = poi.business?.opentime_today || poi.business?.opentime_week || undefined;
    const rating = poi.business?.rating && poi.business.rating !== '[]' ? poi.business.rating : undefined;

    return {
      name: poi.name || name,
      address: typeof poi.address === 'string' ? poi.address : undefined,
      city: poi.cityname || city,
      lngWgs84: wgs.lng,
      latWgs84: wgs.lat,
      sourceCoordSystem: 'gcj02',
      photos,
      rating,
      cost,
      openTime,
    };
  } catch {
    return null;
  }
}

function parseGcjPolylineToWgs84(polylines: string[]): Array<[number, number]> {
  const raw: Array<[number, number]> = [];
  for (const poly of polylines) {
    if (!poly) continue;
    for (const pair of poly.split(';')) {
      const [lngStr, latStr] = pair.split(',');
      const lng = Number(lngStr);
      const lat = Number(latStr);
      if (Number.isFinite(lng) && Number.isFinite(lat)) {
        const wgs = convertCoord({ lng, lat }, 'gcj02', 'wgs84');
        const prev = raw[raw.length - 1];
        if (!prev || Math.abs(prev[0] - wgs.lng) > 1e-6 || Math.abs(prev[1] - wgs.lat) > 1e-6) {
          raw.push([Number(wgs.lng.toFixed(6)), Number(wgs.lat.toFixed(6))]);
        }
      }
    }
  }
  if (raw.length <= 120) return raw;
  // Uniformly downsample very long routes while keeping exact start & end
  const step = (raw.length - 1) / 119;
  const sampled: Array<[number, number]> = [];
  for (let i = 0; i < 120; i++) {
    sampled.push(raw[Math.round(i * step)]);
  }
  return sampled;
}

/**
 * Calculate real road distance, travel time & street-following polyline via Amap Direction API (GCJ-02),
 * gracefully falling back to realistic urban estimation if unavailable.
 */
export async function calculateRouteMetrics(
  fromWgs84: LngLat,
  toWgs84: LngLat,
  mode: TransportMode,
  city?: string,
): Promise<{
  distanceMeters: number;
  durationMinutes: number;
  polylineWgs84?: Array<[number, number]>;
  source: 'amap' | 'estimate';
}> {
  const apiKey = resolveAmapWebServiceKey();
  if (!apiKey || mode === 'custom') {
    const est = estimateRouteMetrics(fromWgs84, toWgs84, mode);
    return {
      distanceMeters: est.distanceMeters,
      durationMinutes: est.durationMinutes,
      source: 'estimate',
    };
  }

  const o = convertCoord(fromWgs84, 'wgs84', 'gcj02');
  const d = convertCoord(toWgs84, 'wgs84', 'gcj02');
  const origin = `${o.lng.toFixed(6)},${o.lat.toFixed(6)}`;
  const destination = `${d.lng.toFixed(6)},${d.lat.toFixed(6)}`;

  try {
    let url = '';
    if (mode === 'driving') {
      url = `https://restapi.amap.com/v5/direction/driving?key=${encodeURIComponent(apiKey)}&origin=${origin}&destination=${destination}&show_fields=cost,polyline`;
    } else if (mode === 'walking') {
      url = `https://restapi.amap.com/v5/direction/walking?key=${encodeURIComponent(apiKey)}&origin=${origin}&destination=${destination}&show_fields=cost,polyline`;
    } else if (mode === 'riding') {
      url = `https://restapi.amap.com/v5/direction/bicycling?key=${encodeURIComponent(apiKey)}&origin=${origin}&destination=${destination}&show_fields=cost,polyline`;
    } else {
      const params = new URLSearchParams({
        key: apiKey,
        origin,
        destination,
        city: city?.trim() || '成都',
      });
      url = `https://restapi.amap.com/v3/direction/transit/integrated?${params.toString()}`;
    }

    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as any;
    if (data.status !== '1') throw new Error(data.info || 'Amap direction failed');

    if (mode === 'transit') {
      const first = data.route?.transits?.[0];
      const dist = Number(first?.distance || data.route?.distance);
      const sec = Number(first?.duration);
      const polyParts: string[] = [];
      for (const seg of first?.segments ?? []) {
        for (const ws of seg?.walking?.steps ?? []) {
          if (ws?.polyline) polyParts.push(ws.polyline);
        }
        const busline = seg?.bus?.buslines?.[0];
        if (busline?.polyline) polyParts.push(busline.polyline);
      }
      const polylineWgs84 = parseGcjPolylineToWgs84(polyParts);
      if (Number.isFinite(dist) && dist > 0 && Number.isFinite(sec) && sec > 0) {
        return {
          distanceMeters: Math.round(dist),
          durationMinutes: Math.max(1, Math.round(sec / 60)),
          polylineWgs84: polylineWgs84.length >= 2 ? polylineWgs84 : undefined,
          source: 'amap',
        };
      }
    } else {
      const first = data.route?.paths?.[0];
      const dist = Number(first?.distance);
      const sec = Number(first?.cost?.duration ?? first?.duration);
      const polyParts: string[] = (first?.steps ?? [])
        .map((s: any) => s?.polyline)
        .filter((p: unknown): p is string => typeof p === 'string' && p.length > 0);
      const polylineWgs84 = parseGcjPolylineToWgs84(polyParts);
      if (Number.isFinite(dist) && dist > 0 && Number.isFinite(sec) && sec > 0) {
        return {
          distanceMeters: Math.round(dist),
          durationMinutes: Math.max(1, Math.round(sec / 60)),
          polylineWgs84: polylineWgs84.length >= 2 ? polylineWgs84 : undefined,
          source: 'amap',
        };
      }
    }
  } catch {
    // Fallback cleanly to smart estimation
  }

  const est = estimateRouteMetrics(fromWgs84, toWgs84, mode);
  return {
    distanceMeters: est.distanceMeters,
    durationMinutes: est.durationMinutes,
    source: 'estimate',
  };
}

/**
 * Reverse geocode a canonical WGS-84 coordinate via Amap v3 regeo API (auto-converts to GCJ-02).
 * Used for turning raw smartphone photo EXIF GPS into authentic Chinese city, province & landmark names.
 */
export async function reverseGeocodeViaAmap(coordWgs84: LngLat): Promise<{
  name: string;
  city: string;
  province: string;
  address: string;
} | null> {
  const apiKey = resolveAmapWebServiceKey();
  if (!apiKey) return null;

  try {
    const gcj = convertCoord(coordWgs84, 'wgs84', 'gcj02');
    const params = new URLSearchParams({
      key: apiKey,
      location: `${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}`,
      extensions: 'all',
      radius: '300',
    });
    const res = await fetch(`https://restapi.amap.com/v3/geocode/regeo?${params.toString()}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    if (data.status !== '1' || !data.regeocode) return null;

    const comp = data.regeocode.addressComponent ?? {};
    const province = typeof comp.province === 'string' ? comp.province : '';
    const cityRaw = comp.city;
    const city =
      typeof cityRaw === 'string' && cityRaw.length > 0
        ? cityRaw
        : province || (typeof comp.district === 'string' ? comp.district : '');
    const formatted =
      typeof data.regeocode.formatted_address === 'string'
        ? data.regeocode.formatted_address
        : '';
    const nearestPoi = data.regeocode.pois?.[0]?.name;
    const name =
      (typeof nearestPoi === 'string' && nearestPoi.trim()) ||
      (typeof comp.township === 'string' && comp.township.trim()) ||
      city ||
      '旅行足迹';

    return {
      name,
      city: city.replace(/市$/, ''),
      province: province.replace(/(省|市|自治区|特别行政区)$/, ''),
      address: formatted,
    };
  } catch {
    return null;
  }
}

/**
 * Automatically calculate real Amap street-following routes for any uncalculated (dashed estimate)
 * segments in a trip. Respects QPS pacing (~280ms) and smartly upgrades walking -> driving if
 * real road detour around a lake/river exceeds 2.5km!
 */
export async function autoCalculateMissingSegments(
  tripId: string,
  options?: { forceRecalculateNonManual?: boolean },
): Promise<void> {
  if (!resolveAmapWebServiceKey()) return;
  const trip = getTripById(tripId);
  if (!trip) return;

  let reqCount = 0;
  for (const day of trip.days) {
    for (let i = 0; i < day.places.length - 1; i++) {
      const from = day.places[i];
      const to = day.places[i + 1];
      const current = day.segments.find(
        (s) => s.fromPlaceId === from.id && s.toPlaceId === to.id,
      );

      if (current?.source === 'manual') continue;
      if (
        !options?.forceRecalculateNonManual &&
        current?.source === 'amap' &&
        current.polylineWgs84 &&
        current.polylineWgs84.length >= 2
      ) {
        continue;
      }

      if (reqCount > 0) {
        await new Promise((r) => setTimeout(r, 280));
      }
      reqCount++;

      let mode: TransportMode = current?.mode ?? 'driving';
      let calc = await calculateRouteMetrics(
        { lng: from.lngWgs84, lat: from.latWgs84 },
        { lng: to.lngWgs84, lat: to.latWgs84 },
        mode,
        trip.destinationCity,
      );

      // Smart lake/river detour check: if straight-line guess picked walking but real road is > 2.5km,
      // automatically switch default mode to driving so users aren't told to walk 45+ mins around a lake!
      if (!options?.forceRecalculateNonManual && mode === 'walking' && calc.source === 'amap' && calc.distanceMeters > 2500) {
        await new Promise((r) => setTimeout(r, 280));
        reqCount++;
        mode = 'driving';
        calc = await calculateRouteMetrics(
          { lng: from.lngWgs84, lat: from.latWgs84 },
          { lng: to.lngWgs84, lat: to.latWgs84 },
          mode,
          trip.destinationCity,
        );
      }

      if (calc.source === 'amap') {
        upsertRouteSegment({
          tripId,
          fromPlaceId: from.id,
          toPlaceId: to.id,
          mode,
          customModeLabel: current?.customModeLabel,
          distanceMeters: calc.distanceMeters,
          durationMinutes: calc.durationMinutes,
          note: current?.note,
          polylineWgs84: calc.polylineWgs84,
          source: 'amap',
        });
      }
    }
  }
}
