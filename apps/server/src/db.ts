import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DAY_COLORS,
  estimateRouteMetrics,
  type Footprint,
  type FootprintStats,
  type LLMProfile,
  type MapSettings,
  type McpServerConfig,
  type Place,
  type PlaceCategory,
  type PlaceComment,
  type PlacePhoto,
  type PlaceStatus,
  type PlaceVoteSummary,
  type RouteSegment,
  type ShareLink,
  type SharePermission,
  type TransportMode,
  type Trip,
  type TripDay,
  type CoordSystem,
} from '@tuling/shared';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'tuling.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    destination_city TEXT NOT NULL,
    center_lng_wgs84 REAL NOT NULL,
    center_lat_wgs84 REAL NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trip_days (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    day_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    color_hex TEXT NOT NULL,
    summary TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS places (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    day_id TEXT NOT NULL REFERENCES trip_days(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    address TEXT DEFAULT '',
    city TEXT DEFAULT '',
    category TEXT NOT NULL DEFAULT 'scenic',
    lng_wgs84 REAL NOT NULL,
    lat_wgs84 REAL NOT NULL,
    source_coord_system TEXT NOT NULL DEFAULT 'wgs84',
    photos_json TEXT NOT NULL DEFAULT '[]',
    rating TEXT DEFAULT '',
    cost TEXT DEFAULT '',
    open_time TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'planned',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS llm_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    api_key TEXT NOT NULL,
    model_name TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS mcp_servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    preset_id TEXT NOT NULL DEFAULT 'custom-http',
    transport TEXT NOT NULL DEFAULT 'streamable-http',
    url TEXT DEFAULT '',
    headers_json TEXT NOT NULL DEFAULT '{}',
    command TEXT DEFAULT '',
    args_json TEXT NOT NULL DEFAULT '[]',
    env_json TEXT NOT NULL DEFAULT '{}',
    field_values_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    coord_system TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS route_segments (
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    from_place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    to_place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'driving',
    custom_mode_label TEXT DEFAULT '',
    distance_meters INTEGER NOT NULL DEFAULT 0,
    duration_minutes INTEGER NOT NULL DEFAULT 0,
    note TEXT DEFAULT '',
    polyline_json TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'estimate',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (trip_id, from_place_id, to_place_id)
  );

  CREATE TABLE IF NOT EXISTS share_links (
    token TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    permission TEXT NOT NULL DEFAULT 'read',
    passcode_hash TEXT DEFAULT '',
    expires_at TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS place_votes (
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    voter_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (place_id, voter_name)
  );

  CREATE TABLE IF NOT EXISTS place_comments (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS footprints (
    id TEXT PRIMARY KEY,
    place_id TEXT DEFAULT '',
    trip_id TEXT DEFAULT '',
    name TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    province TEXT DEFAULT '',
    address TEXT DEFAULT '',
    category TEXT NOT NULL DEFAULT 'scenic',
    lng_wgs84 REAL NOT NULL,
    lat_wgs84 REAL NOT NULL,
    visited_at TEXT NOT NULL,
    rating INTEGER NOT NULL DEFAULT 5,
    note TEXT DEFAULT '',
    photos_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
`);

// Safe incremental migration for existing DBs created before polyline_json existed
try {
  db.exec(`ALTER TABLE route_segments ADD COLUMN polyline_json TEXT DEFAULT ''`);
} catch {
  // Column already exists
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

const DEFAULT_MAP_SETTINGS: MapSettings = {
  activeEngine: 'maplibre',
  theme: 'apple-light',
  amapJsKey: '',
  amapSecurityJsCode: '',
  amapWebServiceKey: '',
  amapCustomStyleId: '',
  defaultPinMode: 'auto',
};

export function getMapSettings(): MapSettings {
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('map_settings') as
    | { value_json: string }
    | undefined;
  if (!row) return { ...DEFAULT_MAP_SETTINGS };
  try {
    return { ...DEFAULT_MAP_SETTINGS, ...JSON.parse(row.value_json) };
  } catch {
    return { ...DEFAULT_MAP_SETTINGS };
  }
}

export function saveMapSettings(patch: Partial<MapSettings>): MapSettings {
  const next = { ...getMapSettings(), ...patch };
  db.prepare(
    `INSERT INTO app_settings (key, value_json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
  ).run('map_settings', JSON.stringify(next));
  return next;
}

export function listLlmProfiles(): LLMProfile[] {
  const rows = db.prepare('SELECT * FROM llm_profiles ORDER BY is_default DESC, created_at ASC').all() as Array<
    Record<string, unknown>
  >;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    baseUrl: String(r.base_url),
    apiKey: String(r.api_key),
    modelName: String(r.model_name),
    isDefault: Boolean(r.is_default),
    createdAt: String(r.created_at),
  }));
}

export function getLlmProfile(id?: string): LLMProfile | undefined {
  const all = listLlmProfiles();
  if (id) {
    const exact = all.find((p) => p.id === id);
    if (exact) return exact;
  }
  return all.find((p) => p.isDefault) ?? all[0];
}

export function upsertLlmProfile(input: Omit<LLMProfile, 'id' | 'createdAt'> & { id?: string }): LLMProfile {
  const id = input.id || newId('llm');
  const createdAt = nowIso();
  const existing = db.prepare('SELECT id, created_at FROM llm_profiles WHERE id = ?').get(id) as
    | { id: string; created_at: string }
    | undefined;

  if (input.isDefault) {
    db.prepare('UPDATE llm_profiles SET is_default = 0').run();
  }

  if (existing) {
    db.prepare(
      `UPDATE llm_profiles SET name = ?, base_url = ?, api_key = ?, model_name = ?, is_default = ? WHERE id = ?`,
    ).run(input.name, input.baseUrl, input.apiKey, input.modelName, input.isDefault ? 1 : 0, id);
  } else {
    const countRow = db.prepare('SELECT COUNT(*) as c FROM llm_profiles').get() as { c: number };
    const makeDefault = input.isDefault || countRow.c === 0 ? 1 : 0;
    db.prepare(
      `INSERT INTO llm_profiles (id, name, base_url, api_key, model_name, is_default, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.name, input.baseUrl, input.apiKey, input.modelName, makeDefault, createdAt);
  }
  return getLlmProfile(id)!;
}

export function deleteLlmProfile(id: string): void {
  db.prepare('DELETE FROM llm_profiles WHERE id = ?').run(id);
}

export function listMcpServers(): McpServerConfig[] {
  const rows = db.prepare('SELECT * FROM mcp_servers ORDER BY created_at ASC').all() as Array<
    Record<string, unknown>
  >;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    presetId: String(r.preset_id),
    transport: String(r.transport) as McpServerConfig['transport'],
    url: r.url ? String(r.url) : undefined,
    headers: JSON.parse(String(r.headers_json || '{}')),
    command: r.command ? String(r.command) : undefined,
    args: JSON.parse(String(r.args_json || '[]')),
    env: JSON.parse(String(r.env_json || '{}')),
    fieldValues: JSON.parse(String(r.field_values_json || '{}')),
    enabled: Boolean(r.enabled),
    coordSystem: r.coord_system ? (String(r.coord_system) as CoordSystem) : undefined,
    createdAt: String(r.created_at),
  }));
}

export function upsertMcpServer(input: Omit<McpServerConfig, 'id' | 'createdAt'> & { id?: string }): McpServerConfig {
  const id = input.id || newId('mcp');
  const createdAt = nowIso();
  const existing = db.prepare('SELECT id FROM mcp_servers WHERE id = ?').get(id);
  if (existing) {
    db.prepare(
      `UPDATE mcp_servers
       SET name = ?, preset_id = ?, transport = ?, url = ?, headers_json = ?,
           command = ?, args_json = ?, env_json = ?, field_values_json = ?, enabled = ?, coord_system = ?
       WHERE id = ?`,
    ).run(
      input.name,
      input.presetId,
      input.transport,
      input.url ?? '',
      JSON.stringify(input.headers ?? {}),
      input.command ?? '',
      JSON.stringify(input.args ?? []),
      JSON.stringify(input.env ?? {}),
      JSON.stringify(input.fieldValues ?? {}),
      input.enabled ? 1 : 0,
      input.coordSystem ?? '',
      id,
    );
  } else {
    db.prepare(
      `INSERT INTO mcp_servers
       (id, name, preset_id, transport, url, headers_json, command, args_json, env_json, field_values_json, enabled, coord_system, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.name,
      input.presetId,
      input.transport,
      input.url ?? '',
      JSON.stringify(input.headers ?? {}),
      input.command ?? '',
      JSON.stringify(input.args ?? []),
      JSON.stringify(input.env ?? {}),
      JSON.stringify(input.fieldValues ?? {}),
      input.enabled ? 1 : 0,
      input.coordSystem ?? '',
      createdAt,
    );
  }
  return listMcpServers().find((s) => s.id === id)!;
}

export function deleteMcpServer(id: string): void {
  db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
}

function mapPlace(r: Record<string, unknown>): Place {
  return {
    id: String(r.id),
    tripId: String(r.trip_id),
    dayId: String(r.day_id),
    name: String(r.name),
    address: r.address ? String(r.address) : undefined,
    city: r.city ? String(r.city) : undefined,
    category: (String(r.category) as PlaceCategory) || 'scenic',
    lngWgs84: Number(r.lng_wgs84),
    latWgs84: Number(r.lat_wgs84),
    sourceCoordSystem: (String(r.source_coord_system) as CoordSystem) || 'wgs84',
    photos: JSON.parse(String(r.photos_json || '[]')) as PlacePhoto[],
    rating: r.rating ? String(r.rating) : undefined,
    cost: r.cost ? String(r.cost) : undefined,
    openTime: r.open_time ? String(r.open_time) : undefined,
    notes: r.notes ? String(r.notes) : undefined,
    sortOrder: Number(r.sort_order),
    status: (String(r.status) as PlaceStatus) || 'planned',
    createdAt: String(r.created_at),
  };
}

export function getTripById(tripId: string): Trip | undefined {
  const t = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId) as Record<string, unknown> | undefined;
  if (!t) return undefined;

  const dayRows = db
    .prepare('SELECT * FROM trip_days WHERE trip_id = ? ORDER BY day_index ASC')
    .all(tripId) as Array<Record<string, unknown>>;
  const placeRows = db
    .prepare('SELECT * FROM places WHERE trip_id = ? ORDER BY sort_order ASC, created_at ASC')
    .all(tripId) as Array<Record<string, unknown>>;
  const segRows = db
    .prepare('SELECT * FROM route_segments WHERE trip_id = ?')
    .all(tripId) as Array<Record<string, unknown>>;

  const segMap = new Map<string, RouteSegment>();
  for (const sr of segRows) {
    let polylineWgs84: Array<[number, number]> | undefined;
    if (sr.polyline_json && String(sr.polyline_json).trim()) {
      try {
        const parsed = JSON.parse(String(sr.polyline_json));
        if (Array.isArray(parsed) && parsed.length >= 2) polylineWgs84 = parsed;
      } catch {
        // ignore invalid json
      }
    }
    const seg: RouteSegment = {
      fromPlaceId: String(sr.from_place_id),
      toPlaceId: String(sr.to_place_id),
      mode: (String(sr.mode) as TransportMode) || 'driving',
      customModeLabel: sr.custom_mode_label ? String(sr.custom_mode_label) : undefined,
      distanceMeters: Number(sr.distance_meters),
      durationMinutes: Number(sr.duration_minutes),
      note: sr.note ? String(sr.note) : undefined,
      polylineWgs84,
      source: (String(sr.source) as RouteSegment['source']) || 'estimate',
    };
    segMap.set(`${seg.fromPlaceId}->${seg.toPlaceId}`, seg);
  }

  const placesByDay = new Map<string, Place[]>();
  for (const pr of placeRows) {
    const p = mapPlace(pr);
    const list = placesByDay.get(p.dayId) ?? [];
    list.push(p);
    placesByDay.set(p.dayId, list);
  }

  const days: TripDay[] = dayRows.map((d) => {
    const dayPlaces = placesByDay.get(String(d.id)) ?? [];
    const segments: RouteSegment[] = [];
    for (let i = 0; i < dayPlaces.length - 1; i++) {
      const from = dayPlaces[i];
      const to = dayPlaces[i + 1];
      const saved = segMap.get(`${from.id}->${to.id}`);
      if (saved) {
        segments.push(saved);
      } else {
        const est = estimateRouteMetrics(
          { lng: from.lngWgs84, lat: from.latWgs84 },
          { lng: to.lngWgs84, lat: to.latWgs84 },
        );
        segments.push({
          fromPlaceId: from.id,
          toPlaceId: to.id,
          mode: est.mode,
          distanceMeters: est.distanceMeters,
          durationMinutes: est.durationMinutes,
          source: 'estimate',
        });
      }
    }
    return {
      id: String(d.id),
      tripId: String(d.trip_id),
      dayIndex: Number(d.day_index),
      title: String(d.title),
      colorHex: String(d.color_hex),
      summary: d.summary ? String(d.summary) : undefined,
      places: dayPlaces,
      segments,
    };
  });

  return {
    id: String(t.id),
    title: String(t.title),
    destinationCity: String(t.destination_city),
    centerLngWgs84: Number(t.center_lng_wgs84),
    centerLatWgs84: Number(t.center_lat_wgs84),
    createdAt: String(t.created_at),
    updatedAt: String(t.updated_at),
    days,
  };
}

export function listTrips(): Trip[] {
  const rows = db.prepare('SELECT id FROM trips ORDER BY updated_at DESC').all() as Array<{ id: string }>;
  return rows.map((r) => getTripById(r.id)!).filter(Boolean);
}

export function createTrip(input: {
  title: string;
  destinationCity: string;
  centerLngWgs84?: number;
  centerLatWgs84?: number;
  dayCount?: number;
}): Trip {
  const id = newId('trip');
  const now = nowIso();
  const lng = input.centerLngWgs84 ?? 104.0668;
  const lat = input.centerLatWgs84 ?? 30.6598;
  db.prepare(
    `INSERT INTO trips (id, title, destination_city, center_lng_wgs84, center_lat_wgs84, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.title, input.destinationCity, lng, lat, now, now);

  const count = Math.max(1, Math.min(14, input.dayCount ?? 2));
  for (let i = 1; i <= count; i++) {
    db.prepare(
      `INSERT INTO trip_days (id, trip_id, day_index, title, color_hex, summary)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(newId('day'), id, i, `第 ${i} 天`, DAY_COLORS[(i - 1) % DAY_COLORS.length], '');
  }
  return getTripById(id)!;
}

export function deleteTrip(tripId: string): void {
  db.prepare('DELETE FROM trips WHERE id = ?').run(tripId);
}

/**
 * If a trip title contains a day-count phrase like "2 日" / "3天" / "2日漫游" / "2 Day",
 * keep that number in sync when days are added so the title never looks outdated.
 */
export function syncTitleWithDayCount(title: string, dayCount: number): string {
  const cnDayRegex = /(\d+|[一二两三四五六七八九十]+)(\s*)(日|天)/;
  if (cnDayRegex.test(title)) {
    return title.replace(cnDayRegex, `${dayCount}$2$3`);
  }
  const enDayRegex = /(\d+)(\s*-?\s*)(days?|d\b)/i;
  if (enDayRegex.test(title)) {
    return title.replace(enDayRegex, `${dayCount}$2$3`);
  }
  return title;
}

export function updateTripTitle(tripId: string, title: string): Trip | undefined {
  const clean = title.trim();
  if (!clean) return getTripById(tripId);
  db.prepare('UPDATE trips SET title = ?, updated_at = ? WHERE id = ?').run(clean, nowIso(), tripId);
  return getTripById(tripId);
}

export function ensureTripDay(tripId: string, dayIndex: number): TripDay {
  const trip = getTripById(tripId);
  if (!trip) throw new Error(`Trip not found: ${tripId}`);
  const existing = trip.days.find((d) => d.dayIndex === dayIndex);
  if (existing) return existing;

  const id = newId('day');
  const color = DAY_COLORS[(Math.max(1, dayIndex) - 1) % DAY_COLORS.length];
  db.prepare(
    `INSERT INTO trip_days (id, trip_id, day_index, title, color_hex, summary)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, tripId, dayIndex, `第 ${dayIndex} 天`, color, '');

  const newDayCount = trip.days.length + 1;
  const nextTitle = syncTitleWithDayCount(trip.title, newDayCount);
  db.prepare('UPDATE trips SET title = ?, updated_at = ? WHERE id = ?').run(
    nextTitle,
    nowIso(),
    tripId,
  );
  return getTripById(tripId)!.days.find((d) => d.id === id)!;
}

/**
 * Delete a day from a trip (must keep at least 1 day).
 * Any places inside the deleted day are safely moved to the adjacent remaining day so nothing is lost.
 * Automatically renumbers remaining days (1..N) and syncs the trip's main title day count.
 */
export function deleteTripDay(tripId: string, dayId: string): Trip | undefined {
  const trip = getTripById(tripId);
  if (!trip) return undefined;
  if (trip.days.length <= 1) {
    throw new Error('行程至少需要保留 1 天');
  }
  const idx = trip.days.findIndex((d) => d.id === dayId);
  if (idx < 0) return trip;

  const targetDay = trip.days[idx];
  const fallbackDay = idx > 0 ? trip.days[idx - 1] : trip.days[idx + 1];

  // Safely preserve any places inside the deleted day by appending them to fallbackDay
  if (targetDay.places.length > 0 && fallbackDay) {
    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM places WHERE day_id = ?')
      .get(fallbackDay.id) as { m: number };
    let nextOrder = maxOrderRow.m + 1;
    const moveStmt = db.prepare('UPDATE places SET day_id = ?, sort_order = ? WHERE id = ?');
    for (const p of targetDay.places) {
      moveStmt.run(fallbackDay.id, nextOrder++, p.id);
    }
  }

  db.prepare('DELETE FROM trip_days WHERE id = ? AND trip_id = ?').run(dayId, tripId);

  // Renumber remaining days sequentially 1..N & keep "第 N 天" prefix synchronized
  const remaining = trip.days.filter((d) => d.id !== dayId);
  const updateDayStmt = db.prepare(
    'UPDATE trip_days SET day_index = ?, title = ?, color_hex = ? WHERE id = ?',
  );
  remaining.forEach((d, i) => {
    const newIndex = i + 1;
    const syncedDayTitle = d.title.replace(/^第\s*\d+\s*天/, `第 ${newIndex} 天`);
    const color = DAY_COLORS[i % DAY_COLORS.length];
    updateDayStmt.run(newIndex, syncedDayTitle, color, d.id);
  });

  const nextTripTitle = syncTitleWithDayCount(trip.title, remaining.length);
  db.prepare('UPDATE trips SET title = ?, updated_at = ? WHERE id = ?').run(
    nextTripTitle,
    nowIso(),
    tripId,
  );

  return getTripById(tripId);
}

export function addPlaceToTrip(input: {
  tripId: string;
  dayIndex: number;
  name: string;
  address?: string;
  city?: string;
  category?: PlaceCategory;
  lngWgs84: number;
  latWgs84: number;
  sourceCoordSystem?: CoordSystem;
  photos?: PlacePhoto[];
  rating?: string;
  cost?: string;
  openTime?: string;
  notes?: string;
  status?: PlaceStatus;
}): Place {
  const day = ensureTripDay(input.tripId, input.dayIndex);
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM places WHERE day_id = ?')
    .get(day.id) as { m: number };
  const id = newId('plc');
  const now = nowIso();
  db.prepare(
    `INSERT INTO places (
      id, trip_id, day_id, name, address, city, category,
      lng_wgs84, lat_wgs84, source_coord_system, photos_json,
      rating, cost, open_time, notes, sort_order, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.tripId,
    day.id,
    input.name,
    input.address ?? '',
    input.city ?? '',
    input.category ?? 'scenic',
    input.lngWgs84,
    input.latWgs84,
    input.sourceCoordSystem ?? 'wgs84',
    JSON.stringify(input.photos ?? []),
    input.rating ?? '',
    input.cost ?? '',
    input.openTime ?? '',
    input.notes ?? '',
    maxOrderRow.m + 1,
    input.status ?? 'planned',
    now,
  );
  db.prepare('UPDATE trips SET updated_at = ? WHERE id = ?').run(now, input.tripId);
  const row = db.prepare('SELECT * FROM places WHERE id = ?').get(id) as Record<string, unknown>;
  return mapPlace(row);
}

export function deletePlace(placeId: string): void {
  const row = db.prepare('SELECT trip_id FROM places WHERE id = ?').get(placeId) as { trip_id: string } | undefined;
  db.prepare('DELETE FROM places WHERE id = ?').run(placeId);
  if (row) {
    db.prepare('UPDATE trips SET updated_at = ? WHERE id = ?').run(nowIso(), row.trip_id);
  }
}

export function reorderPlacesInDay(dayId: string, orderedPlaceIds: string[]): void {
  const stmt = db.prepare('UPDATE places SET sort_order = ?, day_id = ? WHERE id = ?');
  orderedPlaceIds.forEach((pid, idx) => {
    stmt.run(idx, dayId, pid);
  });
}

export function reorderTripPlaces(
  tripId: string,
  dayOrders: Array<{ dayId: string; placeIds: string[]; title?: string; summary?: string }>,
): void {
  const stmt = db.prepare('UPDATE places SET sort_order = ?, day_id = ? WHERE id = ? AND trip_id = ?');
  const dayStmt = db.prepare(
    'UPDATE trip_days SET title = COALESCE(?, title), summary = COALESCE(?, summary) WHERE id = ? AND trip_id = ?',
  );
  for (const item of dayOrders) {
    if (item.title !== undefined || item.summary !== undefined) {
      dayStmt.run(item.title ?? null, item.summary ?? null, item.dayId, tripId);
    }
    item.placeIds.forEach((pid, idx) => {
      stmt.run(idx, item.dayId, pid, tripId);
    });
  }
  db.prepare('UPDATE trips SET updated_at = ? WHERE id = ?').run(nowIso(), tripId);
}

export function upsertRouteSegment(input: {
  tripId: string;
  fromPlaceId: string;
  toPlaceId: string;
  mode: TransportMode;
  customModeLabel?: string;
  distanceMeters: number;
  durationMinutes: number;
  note?: string;
  polylineWgs84?: Array<[number, number]>;
  source: RouteSegment['source'];
}): void {
  const now = nowIso();
  db.prepare(
    `INSERT INTO route_segments (
       trip_id, from_place_id, to_place_id, mode, custom_mode_label,
       distance_meters, duration_minutes, note, polyline_json, source, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(trip_id, from_place_id, to_place_id) DO UPDATE SET
       mode = excluded.mode,
       custom_mode_label = excluded.custom_mode_label,
       distance_meters = excluded.distance_meters,
       duration_minutes = excluded.duration_minutes,
       note = excluded.note,
       polyline_json = excluded.polyline_json,
       source = excluded.source,
       updated_at = excluded.updated_at`,
  ).run(
    input.tripId,
    input.fromPlaceId,
    input.toPlaceId,
    input.mode,
    input.customModeLabel ?? '',
    Math.max(0, Math.round(input.distanceMeters)),
    Math.max(1, Math.round(input.durationMinutes)),
    input.note ?? '',
    input.polylineWgs84 && input.polylineWgs84.length >= 2
      ? JSON.stringify(input.polylineWgs84)
      : '',
    input.source,
    now,
  );
  db.prepare('UPDATE trips SET updated_at = ? WHERE id = ?').run(now, input.tripId);
}

// ===== Share Links, Votes & Comments =====

function hashPasscode(passcode: string): string {
  return crypto.createHash('sha256').update(`tuling_share:${passcode.trim()}`).digest('hex');
}

function mapShareRow(r: Record<string, unknown>): ShareLink {
  return {
    token: String(r.token),
    tripId: String(r.trip_id),
    permission: (String(r.permission) as SharePermission) || 'read',
    hasPasscode: Boolean(r.passcode_hash && String(r.passcode_hash).length > 0),
    expiresAt: r.expires_at ? String(r.expires_at) : undefined,
    createdAt: String(r.created_at),
  };
}

export function createShareLink(input: {
  tripId: string;
  permission: SharePermission;
  passcode?: string;
  expiresInDays?: number;
}): ShareLink {
  const token = crypto.randomBytes(6).toString('base64url');
  const now = nowIso();
  const passcodeHash = input.passcode?.trim() ? hashPasscode(input.passcode) : '';
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 86400_000).toISOString()
      : '';

  db.prepare(
    `INSERT INTO share_links (token, trip_id, permission, passcode_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(token, input.tripId, input.permission, passcodeHash, expiresAt, now);

  const row = db.prepare('SELECT * FROM share_links WHERE token = ?').get(token) as Record<
    string,
    unknown
  >;
  return mapShareRow(row);
}

export function listShareLinksForTrip(tripId: string): ShareLink[] {
  const rows = db
    .prepare('SELECT * FROM share_links WHERE trip_id = ? ORDER BY created_at DESC')
    .all(tripId) as Array<Record<string, unknown>>;
  return rows.map(mapShareRow);
}

export function deleteShareLink(token: string): void {
  db.prepare('DELETE FROM share_links WHERE token = ?').run(token);
}

export function verifyShareAccess(
  token: string,
  passcode?: string,
): { ok: true; share: ShareLink } | { ok: false; code: 'not_found' | 'expired' | 'passcode_required' | 'passcode_invalid' } {
  const row = db.prepare('SELECT * FROM share_links WHERE token = ?').get(token) as
    | Record<string, unknown>
    | undefined;
  if (!row) return { ok: false, code: 'not_found' };

  const share = mapShareRow(row);
  if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) {
    return { ok: false, code: 'expired' };
  }

  const storedHash = String(row.passcode_hash || '');
  if (storedHash) {
    if (!passcode?.trim()) return { ok: false, code: 'passcode_required' };
    if (hashPasscode(passcode) !== storedHash) return { ok: false, code: 'passcode_invalid' };
  }

  return { ok: true, share };
}

export function listVotesForTrip(tripId: string): PlaceVoteSummary[] {
  const rows = db
    .prepare('SELECT place_id, voter_name FROM place_votes WHERE trip_id = ? ORDER BY created_at ASC')
    .all(tripId) as Array<{ place_id: string; voter_name: string }>;

  const map = new Map<string, string[]>();
  for (const r of rows) {
    const arr = map.get(r.place_id) ?? [];
    arr.push(r.voter_name);
    map.set(r.place_id, arr);
  }
  return Array.from(map.entries()).map(([placeId, voters]) => ({
    placeId,
    count: voters.length,
    voters,
  }));
}

export function togglePlaceVote(tripId: string, placeId: string, voterName: string): PlaceVoteSummary[] {
  const cleanName = voterName.trim().slice(0, 24) || '同行伙伴';
  const existing = db
    .prepare('SELECT 1 FROM place_votes WHERE place_id = ? AND voter_name = ?')
    .get(placeId, cleanName);
  if (existing) {
    db.prepare('DELETE FROM place_votes WHERE place_id = ? AND voter_name = ?').run(
      placeId,
      cleanName,
    );
  } else {
    db.prepare(
      'INSERT INTO place_votes (trip_id, place_id, voter_name, created_at) VALUES (?, ?, ?, ?)',
    ).run(tripId, placeId, cleanName, nowIso());
  }
  return listVotesForTrip(tripId);
}

export function listCommentsForTrip(tripId: string): PlaceComment[] {
  const rows = db
    .prepare('SELECT * FROM place_comments WHERE trip_id = ? ORDER BY created_at ASC')
    .all(tripId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    tripId: String(r.trip_id),
    placeId: String(r.place_id),
    authorName: String(r.author_name),
    content: String(r.content),
    createdAt: String(r.created_at),
  }));
}

export function addPlaceComment(
  tripId: string,
  placeId: string,
  authorName: string,
  content: string,
): PlaceComment {
  const id = newId('cmt');
  const now = nowIso();
  const cleanAuthor = authorName.trim().slice(0, 24) || '同行伙伴';
  const cleanContent = content.trim().slice(0, 300);
  db.prepare(
    'INSERT INTO place_comments (id, trip_id, place_id, author_name, content, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, tripId, placeId, cleanAuthor, cleanContent, now);
  return {
    id,
    tripId,
    placeId,
    authorName: cleanAuthor,
    content: cleanContent,
    createdAt: now,
  };
}

// ===== Phase 3: Footprints & Check-ins =====

function mapFootprintRow(r: Record<string, unknown>): Footprint {
  return {
    id: String(r.id),
    placeId: r.place_id ? String(r.place_id) : undefined,
    tripId: r.trip_id ? String(r.trip_id) : undefined,
    name: String(r.name),
    city: String(r.city || ''),
    province: r.province ? String(r.province) : undefined,
    address: r.address ? String(r.address) : undefined,
    category: (String(r.category) as PlaceCategory) || 'scenic',
    lngWgs84: Number(r.lng_wgs84),
    latWgs84: Number(r.lat_wgs84),
    visitedAt: String(r.visited_at),
    rating: Number(r.rating) || 5,
    note: r.note ? String(r.note) : undefined,
    photos: JSON.parse(String(r.photos_json || '[]')) as PlacePhoto[],
    createdAt: String(r.created_at),
  };
}

export function listFootprints(): Footprint[] {
  const rows = db
    .prepare('SELECT * FROM footprints ORDER BY visited_at DESC, created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapFootprintRow);
}

export function computeFootprintStats(list: Footprint[]): FootprintStats {
  const cityCounts = new Map<string, number>();
  const provCounts = new Map<string, number>();
  let totalPhotos = 0;

  for (const fp of list) {
    totalPhotos += fp.photos.length;
    const city = fp.city.trim();
    if (city) cityCounts.set(city, (cityCounts.get(city) ?? 0) + 1);
    const prov = (fp.province || '').trim();
    if (prov) provCounts.set(prov, (provCounts.get(prov) ?? 0) + 1);
  }

  return {
    totalFootprints: list.length,
    totalCities: cityCounts.size,
    totalProvinces: provCounts.size,
    totalPhotos,
    cities: Array.from(cityCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    provinces: Array.from(provCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
  };
}

export function createFootprint(input: {
  placeId?: string;
  tripId?: string;
  name: string;
  city?: string;
  province?: string;
  address?: string;
  category?: PlaceCategory;
  lngWgs84: number;
  latWgs84: number;
  visitedAt?: string;
  rating?: number;
  note?: string;
  photos?: PlacePhoto[];
}): Footprint {
  const id = newId('fp');
  const now = nowIso();
  const visitedAt = input.visitedAt || now;
  const rating = Math.max(1, Math.min(5, Math.round(input.rating ?? 5)));

  db.prepare(
    `INSERT INTO footprints (
      id, place_id, trip_id, name, city, province, address, category,
      lng_wgs84, lat_wgs84, visited_at, rating, note, photos_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.placeId ?? '',
    input.tripId ?? '',
    input.name.trim(),
    (input.city ?? '').trim(),
    (input.province ?? '').trim(),
    (input.address ?? '').trim(),
    input.category ?? 'scenic',
    input.lngWgs84,
    input.latWgs84,
    visitedAt,
    rating,
    (input.note ?? '').trim(),
    JSON.stringify(input.photos ?? []),
    now,
  );

  // If checked in from a planned place, mark that place as 'visited'
  if (input.placeId) {
    db.prepare(`UPDATE places SET status = 'visited' WHERE id = ?`).run(input.placeId);
  }

  const row = db.prepare('SELECT * FROM footprints WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return mapFootprintRow(row);
}

export function deleteFootprint(id: string): void {
  const row = db.prepare('SELECT place_id FROM footprints WHERE id = ?').get(id) as
    | { place_id?: string }
    | undefined;
  db.prepare('DELETE FROM footprints WHERE id = ?').run(id);
  if (row?.place_id) {
    const remaining = db
      .prepare('SELECT COUNT(*) as c FROM footprints WHERE place_id = ?')
      .get(row.place_id) as { c: number };
    if (remaining.c === 0) {
      db.prepare(`UPDATE places SET status = 'planned' WHERE id = ?`).run(row.place_id);
    }
  }
}

/**
 * Seed one clean Chengdu starter itinerary on first launch so the map canvas is alive immediately.
 */
export function seedInitialDataIfEmpty(): void {
  const count = (db.prepare('SELECT COUNT(*) as c FROM trips').get() as { c: number }).c;
  if (count > 0) return;

  const trip = createTrip({
    title: '成都烟火气 2 日漫游（示例）',
    destinationCity: '成都',
    centerLngWgs84: 104.0668,
    centerLatWgs84: 30.6598,
    dayCount: 2,
  });

  addPlaceToTrip({
    tripId: trip.id,
    dayIndex: 1,
    name: '人民公园 · 鹤鸣茶社',
    address: '青羊区少城路12号人民公园内',
    city: '成都',
    category: 'cafe',
    lngWgs84: 104.0558,
    latWgs84: 30.6579,
    sourceCoordSystem: 'wgs84',
    rating: '4.8',
    cost: '¥30/人',
    notes: '百年老茶馆，上午晒太阳喝盖碗茶体验最地道的成都慢生活。',
  });

  addPlaceToTrip({
    tripId: trip.id,
    dayIndex: 1,
    name: '奎星楼街美食街',
    address: '青羊区奎星楼街',
    city: '成都',
    category: 'food',
    lngWgs84: 104.0539,
    latWgs84: 30.6683,
    sourceCoordSystem: 'wgs84',
    rating: '4.7',
    cost: '¥65/人',
    notes: '本地人常去的宝藏吃货街，冒椒火辣串串、蛋烘糕、糖油果子一站打卡。',
  });

  addPlaceToTrip({
    tripId: trip.id,
    dayIndex: 1,
    name: '春熙路 & 成都太古里',
    address: '锦江区中纱帽街8号',
    city: '成都',
    category: 'shopping',
    lngWgs84: 104.0809,
    latWgs84: 30.6531,
    sourceCoordSystem: 'wgs84',
    rating: '4.8',
    cost: '免费逛街',
    notes: '川西古建筑与现代潮流街区融合，傍晚看大慈寺亮灯氛围极佳。',
  });

  addPlaceToTrip({
    tripId: trip.id,
    dayIndex: 2,
    name: '成都大熊猫繁育研究基地',
    address: '成华区外北熊猫大道1375号',
    city: '成都',
    category: 'scenic',
    lngWgs84: 104.1449,
    latWgs84: 30.7376,
    sourceCoordSystem: 'wgs84',
    rating: '4.9',
    cost: '¥55/人',
    notes: '建议 8:00 前从南门入园看花花和早起干饭的熊猫们。',
  });

  addPlaceToTrip({
    tripId: trip.id,
    dayIndex: 2,
    name: '东郊记忆',
    address: '成华区建设南支路4号',
    city: '成都',
    category: 'scenic',
    lngWgs84: 104.1225,
    latWgs84: 30.6693,
    sourceCoordSystem: 'wgs84',
    rating: '4.7',
    cost: '免费入园',
    notes: '红砖老厂房改造的文创艺术区，顺路打卡“成都”打卡墙和独立咖啡馆。',
  });
}

seedInitialDataIfEmpty();
