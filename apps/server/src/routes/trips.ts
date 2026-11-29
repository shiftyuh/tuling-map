import { Hono } from 'hono';
import {
  convertCoord,
  type CoordSystem,
  type PlaceCategory,
  type TransportMode,
} from '@tuling/shared';
import {
  addPlaceToTrip,
  createTrip,
  deletePlace,
  deleteTrip,
  deleteTripDay,
  ensureTripDay,
  getTripById,
  listTrips,
  reorderPlacesInDay,
  reorderTripPlaces,
  updateTripTitle,
  upsertRouteSegment,
} from '../db.ts';
import {
  autoCalculateMissingSegments,
  calculateRouteMetrics,
  enrichPlaceViaAmap,
  resolveAmapWebServiceKey,
} from '../amap-enricher.ts';
import { extractPlacesFromGuide } from '../guide-importer.ts';
import { runRouteHealthCheck } from '../route-doctor.ts';
import { runAiReorganizeTrip } from '../ai-reorganizer.ts';
import { broadcastTripUpdate } from '../realtime-bus.ts';

export const tripsRoutes = new Hono();

tripsRoutes.get('/', (c) => {
  return c.json({ trips: listTrips() });
});

tripsRoutes.post('/', async (c) => {
  const body = await c.req.json<{
    title: string;
    destinationCity: string;
    centerLngWgs84?: number;
    centerLatWgs84?: number;
    dayCount?: number;
  }>();
  if (!body.title?.trim() || !body.destinationCity?.trim()) {
    return c.json({ error: '请填写行程标题和目的地城市' }, 400);
  }

  let lng = body.centerLngWgs84;
  let lat = body.centerLatWgs84;
  if (lng == null || lat == null) {
    const cityGeo = await enrichPlaceViaAmap(body.destinationCity, body.destinationCity);
    if (cityGeo) {
      lng = cityGeo.lngWgs84;
      lat = cityGeo.latWgs84;
    }
  }

  const trip = createTrip({
    title: body.title.trim(),
    destinationCity: body.destinationCity.trim(),
    centerLngWgs84: lng,
    centerLatWgs84: lat,
    dayCount: body.dayCount ?? 2,
  });
  return c.json({ trip }, 201);
});

tripsRoutes.get('/:id', (c) => {
  const trip = getTripById(c.req.param('id'));
  if (!trip) return c.json({ error: 'Trip not found' }, 404);
  return c.json({ trip });
});

tripsRoutes.patch('/:id', async (c) => {
  const tripId = c.req.param('id');
  const body = await c.req.json<{ title?: string }>();
  if (!body.title?.trim()) {
    return c.json({ error: '请填写行程标题' }, 400);
  }
  const trip = updateTripTitle(tripId, body.title);
  if (!trip) return c.json({ error: 'Trip not found' }, 404);
  broadcastTripUpdate(tripId, 'trip_updated');
  return c.json({ trip });
});

tripsRoutes.delete('/:id', (c) => {
  deleteTrip(c.req.param('id'));
  return c.json({ ok: true });
});

tripsRoutes.post('/:id/days', async (c) => {
  const tripId = c.req.param('id');
  const trip = getTripById(tripId);
  if (!trip) return c.json({ error: 'Trip not found' }, 404);
  const nextIndex = (trip.days[trip.days.length - 1]?.dayIndex ?? 0) + 1;
  ensureTripDay(tripId, nextIndex);
  broadcastTripUpdate(tripId, 'day_added');
  return c.json({ trip: getTripById(tripId) }, 201);
});

tripsRoutes.delete('/:id/days/:dayId', (c) => {
  const tripId = c.req.param('id');
  const dayId = c.req.param('dayId');
  try {
    const trip = deleteTripDay(tripId, dayId);
    if (!trip) return c.json({ error: 'Trip not found' }, 404);
    broadcastTripUpdate(tripId, 'day_deleted');
    return c.json({ trip });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

tripsRoutes.post('/:id/places', async (c) => {
  const tripId = c.req.param('id');
  const body = await c.req.json<{
    dayIndex?: number;
    name: string;
    address?: string;
    city?: string;
    category?: PlaceCategory;
    lng?: number;
    lat?: number;
    lngWgs84?: number;
    latWgs84?: number;
    coordSystem?: CoordSystem;
    photos?: Array<{ url: string; title?: string }>;
    rating?: string;
    cost?: string;
    openTime?: string;
    notes?: string;
  }>();

  if (!body.name?.trim()) {
    return c.json({ error: '请填写地点名称' }, 400);
  }

  let lngWgs84 = body.lngWgs84;
  let latWgs84 = body.latWgs84;
  let sourceCoordSystem: CoordSystem = body.coordSystem ?? 'wgs84';
  let photos = body.photos ?? [];
  let address = body.address;
  let rating = body.rating;
  let cost = body.cost;
  let openTime = body.openTime;

  if ((lngWgs84 == null || latWgs84 == null) && typeof body.lng === 'number' && typeof body.lat === 'number') {
    const converted = convertCoord({ lng: body.lng, lat: body.lat }, sourceCoordSystem, 'wgs84');
    lngWgs84 = converted.lng;
    latWgs84 = converted.lat;
  }

  // Enrich missing coordinates or photos via Amap Web Service if available
  if (lngWgs84 == null || latWgs84 == null || photos.length === 0) {
    const trip = getTripById(tripId);
    const enriched = await enrichPlaceViaAmap(body.name, body.city || trip?.destinationCity);
    if (enriched) {
      if (lngWgs84 == null || latWgs84 == null) {
        lngWgs84 = enriched.lngWgs84;
        latWgs84 = enriched.latWgs84;
        sourceCoordSystem = enriched.sourceCoordSystem;
      }
      if (photos.length === 0) photos = enriched.photos;
      address = address || enriched.address;
      rating = rating || enriched.rating;
      cost = cost || enriched.cost;
      openTime = openTime || enriched.openTime;
    }
  }

  if (lngWgs84 == null || latWgs84 == null) {
    return c.json({ error: '缺少地点坐标，请先在地图上点选或配置高德 Web 服务 Key 自动解析坐标' }, 400);
  }

  const place = addPlaceToTrip({
    tripId,
    dayIndex: body.dayIndex ?? 1,
    name: body.name.trim(),
    address,
    city: body.city,
    category: body.category ?? 'scenic',
    lngWgs84,
    latWgs84,
    sourceCoordSystem,
    photos,
    rating,
    cost,
    openTime,
    notes: body.notes,
  });

  await autoCalculateMissingSegments(tripId);
  broadcastTripUpdate(tripId, 'place_added');
  return c.json({ place, trip: getTripById(tripId) }, 201);
});

tripsRoutes.post('/:id/places/batch', async (c) => {
  const tripId = c.req.param('id');
  const trip = getTripById(tripId);
  if (!trip) return c.json({ error: 'Trip not found' }, 404);

  const body = await c.req.json<{
    places: Array<{
      dayIndex?: number;
      name: string;
      address?: string;
      city?: string;
      category?: PlaceCategory;
      lngWgs84: number;
      latWgs84: number;
      sourceCoordSystem?: CoordSystem;
      photos?: Array<{ url: string; title?: string }>;
      rating?: string;
      cost?: string;
      openTime?: string;
      notes?: string;
    }>;
  }>();

  for (const item of body.places ?? []) {
    if (!item?.name?.trim()) continue;
    addPlaceToTrip({
      tripId,
      dayIndex: item.dayIndex ?? 1,
      name: item.name.trim(),
      address: item.address,
      city: item.city || trip.destinationCity,
      category: item.category ?? 'scenic',
      lngWgs84: item.lngWgs84,
      latWgs84: item.latWgs84,
      sourceCoordSystem: item.sourceCoordSystem ?? 'wgs84',
      photos: item.photos ?? [],
      rating: item.rating,
      cost: item.cost,
      openTime: item.openTime,
      notes: item.notes,
    });
  }

  await autoCalculateMissingSegments(tripId);
  broadcastTripUpdate(tripId, 'places_imported');
  return c.json({ trip: getTripById(tripId) }, 201);
});

tripsRoutes.delete('/:id/places/:placeId', (c) => {
  const tripId = c.req.param('id');
  deletePlace(c.req.param('placeId'));
  broadcastTripUpdate(tripId, 'place_deleted');
  return c.json({ ok: true, trip: getTripById(tripId) });
});

tripsRoutes.put('/:id/days/:dayId/reorder', async (c) => {
  const tripId = c.req.param('id');
  const dayId = c.req.param('dayId');
  const body = await c.req.json<{ placeIds: string[] }>();
  if (Array.isArray(body.placeIds)) {
    reorderPlacesInDay(dayId, body.placeIds);
    broadcastTripUpdate(tripId, 'reordered');
  }
  return c.json({ trip: getTripById(tripId) });
});

tripsRoutes.put('/:id/reorder', async (c) => {
  const tripId = c.req.param('id');
  const body = await c.req.json<{
    dayOrders: Array<{ dayId: string; placeIds: string[]; title?: string; summary?: string }>;
  }>();
  if (Array.isArray(body.dayOrders)) {
    reorderTripPlaces(tripId, body.dayOrders);
    await autoCalculateMissingSegments(tripId);
    broadcastTripUpdate(tripId, 'reordered');
  }
  return c.json({ trip: getTripById(tripId) });
});

tripsRoutes.post('/:id/ai-reorganize', async (c) => {
  const tripId = c.req.param('id');
  const body = await c.req.json<{ llmProfileId?: string; preference?: string }>().catch(() => ({} as { llmProfileId?: string; preference?: string }));
  try {
    const plan = await runAiReorganizeTrip({
      tripId,
      llmProfileId: body.llmProfileId,
      preference: body.preference,
    });
    return c.json({ plan });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

tripsRoutes.post('/:id/import', async (c) => {
  const tripId = c.req.param('id');
  const body = await c.req.json<{
    text?: string;
    url?: string;
    dayCount?: number;
    llmProfileId?: string;
    autoClusterDays?: boolean;
  }>();
  try {
    const result = await extractPlacesFromGuide({
      tripId,
      text: body.text,
      url: body.url,
      dayCount: body.dayCount,
      llmProfileId: body.llmProfileId,
      autoClusterDays: body.autoClusterDays ?? true,
    });
    return c.json(result);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

tripsRoutes.get('/:id/health-check', (c) => {
  const trip = getTripById(c.req.param('id'));
  if (!trip) return c.json({ error: 'Trip not found' }, 404);
  return c.json({ report: runRouteHealthCheck(trip) });
});

/**
 * Generate a real 2x Retina Amap Static Map PNG showing the trip's actual streets, lakes,
 * numbered colored pins and real road-following polylines for the Travel Poster!
 */
tripsRoutes.get('/:id/static-map', async (c) => {
  const trip = getTripById(c.req.param('id'));
  if (!trip) return c.text('Trip not found', 404);
  const key = resolveAmapWebServiceKey();
  if (!key) return c.text('No Amap Web Service Key configured', 404);

  const markers: string[] = [];
  const paths: string[] = [];
  const maxMarkers = 10; // Amap staticmap supports up to 10 marker groups cleanly

  for (const day of trip.days) {
    if (day.places.length === 0) continue;
    const color = '0x' + day.colorHex.replace('#', '');

    // Build day markers
    day.places.forEach((p, idx) => {
      if (markers.length >= maxMarkers) return;
      const g = convertCoord({ lng: p.lngWgs84, lat: p.latWgs84 }, 'wgs84', 'gcj02');
      const labelChar = idx < 9 ? String(idx + 1) : String.fromCharCode(65 + ((idx - 9) % 26));
      markers.push(`mid,${color},${labelChar}:${g.lng.toFixed(5)},${g.lat.toFixed(5)}`);
    });

    // Build day polyline (prefer real road polylines downsampled cleanly)
    const rawPts: Array<[number, number]> = [];
    for (let i = 0; i < day.places.length - 1; i++) {
      const from = day.places[i];
      const to = day.places[i + 1];
      const seg = day.segments?.find((s) => s.fromPlaceId === from.id && s.toPlaceId === to.id);
      const pts =
        seg?.polylineWgs84 && seg.polylineWgs84.length >= 2
          ? seg.polylineWgs84
          : [
              [from.lngWgs84, from.latWgs84] as [number, number],
              [to.lngWgs84, to.latWgs84] as [number, number],
            ];
      for (const pt of pts) {
        const g = convertCoord({ lng: pt[0], lat: pt[1] }, 'wgs84', 'gcj02');
        rawPts.push([g.lng, g.lat]);
      }
    }

    if (rawPts.length >= 2) {
      // Keep max 28 points per day so URL length stays well under Amap's limit
      const maxPts = 28;
      const sampled: Array<[number, number]> = [];
      if (rawPts.length <= maxPts) {
        sampled.push(...rawPts);
      } else {
        const step = (rawPts.length - 1) / (maxPts - 1);
        for (let i = 0; i < maxPts; i++) {
          sampled.push(rawPts[Math.round(i * step)]);
        }
      }
      const pathStr = sampled.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';');
      paths.push(`5,${color},1,,:${pathStr}`);
    }
  }

  if (markers.length === 0) return c.text('No places in trip', 404);

  const params = new URLSearchParams({
    key,
    size: '540*230',
    scale: '2',
    markers: markers.join('|'),
  });
  if (paths.length > 0) {
    params.set('paths', paths.join('|'));
  }

  try {
    const res = await fetch(`https://restapi.amap.com/v3/staticmap?${params.toString()}`, {
      signal: AbortSignal.timeout(8000),
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.startsWith('image/')) {
      return c.text('Static map unavailable', 502);
    }
    const buf = await res.arrayBuffer();
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': ct,
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return c.text('Static map fetch error', 502);
  }
});

/**
 * Update a route segment between two places:
 * - If autoCalculate is true (or distance/duration omitted), queries Amap Direction API for real road distance, time & polyline!
 * - Otherwise saves the user's custom transport mode, distance, duration, and note.
 */
tripsRoutes.put('/:id/segments', async (c) => {
  const tripId = c.req.param('id');
  const trip = getTripById(tripId);
  if (!trip) return c.json({ error: 'Trip not found' }, 404);

  const body = await c.req.json<{
    fromPlaceId: string;
    toPlaceId: string;
    mode: TransportMode;
    customModeLabel?: string;
    distanceMeters?: number;
    durationMinutes?: number;
    note?: string;
    autoCalculate?: boolean;
  }>();

  const allPlaces = trip.days.flatMap((d) => d.places);
  const from = allPlaces.find((p) => p.id === body.fromPlaceId);
  const to = allPlaces.find((p) => p.id === body.toPlaceId);
  if (!from || !to) {
    return c.json({ error: '找不到对应的起止地点' }, 400);
  }

  const existingSeg = trip.days
    .flatMap((d) => d.segments ?? [])
    .find((s) => s.fromPlaceId === from.id && s.toPlaceId === to.id);

  let distanceMeters = body.distanceMeters;
  let durationMinutes = body.durationMinutes;
  let polylineWgs84 = existingSeg?.polylineWgs84;
  let source: 'amap' | 'estimate' | 'manual' = 'manual';

  if (body.autoCalculate || distanceMeters == null || durationMinutes == null) {
    const calc = await calculateRouteMetrics(
      { lng: from.lngWgs84, lat: from.latWgs84 },
      { lng: to.lngWgs84, lat: to.latWgs84 },
      body.mode,
      trip.destinationCity,
    );
    distanceMeters = calc.distanceMeters;
    durationMinutes = calc.durationMinutes;
    polylineWgs84 = calc.polylineWgs84;
    source = calc.source;
  }

  upsertRouteSegment({
    tripId,
    fromPlaceId: from.id,
    toPlaceId: to.id,
    mode: body.mode,
    customModeLabel: body.customModeLabel?.trim() || undefined,
    distanceMeters,
    durationMinutes,
    note: body.note?.trim() || undefined,
    polylineWgs84,
    source,
  });

  broadcastTripUpdate(tripId, 'segment_updated');
  return c.json({ trip: getTripById(tripId) });
});

/**
 * Recalculate all non-manual route segments in a trip using Amap real road routing.
 */
tripsRoutes.post('/:id/segments/recalculate', async (c) => {
  const tripId = c.req.param('id');
  const trip = getTripById(tripId);
  if (!trip) return c.json({ error: 'Trip not found' }, 404);

  await autoCalculateMissingSegments(tripId, { forceRecalculateNonManual: true });
  broadcastTripUpdate(tripId, 'segment_updated');
  return c.json({ trip: getTripById(tripId) });
});
