export type CoordSystem = 'wgs84' | 'gcj02' | 'bd09';

export interface LngLat {
  lng: number;
  lat: number;
}

const PI = Math.PI;
const X_PI = (PI * 3000.0) / 180.0;
const AXIS = 6378245.0;
const EE = 0.00669342162296594323;

/**
 * Rough bounding box check for mainland China where GCJ-02 offset applies.
 */
export function isOutOfChina(lng: number, lat: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

function gcjDelta(lng: number, lat: number): LngLat {
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((AXIS * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((AXIS / sqrtMagic) * Math.cos(radLat) * PI);
  return { lng: dLng, lat: dLat };
}

export function wgs84ToGcj02(lng: number, lat: number): LngLat {
  if (isOutOfChina(lng, lat)) return { lng, lat };
  const d = gcjDelta(lng, lat);
  return { lng: lng + d.lng, lat: lat + d.lat };
}

/**
 * High-precision iterative GCJ-02 -> WGS-84 inverse (sub-meter accuracy).
 */
export function gcj02ToWgs84(lng: number, lat: number): LngLat {
  if (isOutOfChina(lng, lat)) return { lng, lat };
  let wLng = lng;
  let wLat = lat;
  for (let i = 0; i < 5; i++) {
    const g = wgs84ToGcj02(wLng, wLat);
    const dLng = g.lng - lng;
    const dLat = g.lat - lat;
    wLng -= dLng;
    wLat -= dLat;
    if (Math.abs(dLng) < 1e-7 && Math.abs(dLat) < 1e-7) break;
  }
  return { lng: wLng, lat: wLat };
}

export function gcj02ToBd09(lng: number, lat: number): LngLat {
  const z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
  return {
    lng: z * Math.cos(theta) + 0.0065,
    lat: z * Math.sin(theta) + 0.006,
  };
}

export function bd09ToGcj02(lng: number, lat: number): LngLat {
  const x = lng - 0.0065;
  const y = lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return {
    lng: z * Math.cos(theta),
    lat: z * Math.sin(theta),
  };
}

export function wgs84ToBd09(lng: number, lat: number): LngLat {
  const gcj = wgs84ToGcj02(lng, lat);
  return gcj02ToBd09(gcj.lng, gcj.lat);
}

export function bd09ToWgs84(lng: number, lat: number): LngLat {
  const gcj = bd09ToGcj02(lng, lat);
  return gcj02ToWgs84(gcj.lng, gcj.lat);
}

export function convertCoord(point: LngLat, from: CoordSystem, to: CoordSystem): LngLat {
  if (from === to) return { ...point };
  // Normalize to WGS-84 first
  let wgs: LngLat;
  if (from === 'wgs84') {
    wgs = point;
  } else if (from === 'gcj02') {
    wgs = gcj02ToWgs84(point.lng, point.lat);
  } else {
    wgs = bd09ToWgs84(point.lng, point.lat);
  }

  if (to === 'wgs84') return wgs;
  if (to === 'gcj02') return wgs84ToGcj02(wgs.lng, wgs.lat);
  return wgs84ToBd09(wgs.lng, wgs.lat);
}

export function haversineDistanceKm(a: LngLat, b: LngLat): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '1 分钟';
  const m = Math.round(minutes);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} 小时` : `${h} 小时 ${rem} 分`;
}

export function pickDefaultTransportMode(straightKm: number): 'walking' | 'riding' | 'transit' | 'driving' {
  if (straightKm <= 1.2) return 'walking';
  if (straightKm <= 3.5) return 'transit';
  return 'driving';
}

export function estimateRouteMetrics(
  a: LngLat,
  b: LngLat,
  mode?: 'walking' | 'riding' | 'transit' | 'driving' | 'custom',
): {
  mode: 'walking' | 'riding' | 'transit' | 'driving' | 'custom';
  distanceMeters: number;
  durationMinutes: number;
} {
  const straightKm = haversineDistanceKm(a, b);
  const resolvedMode = mode ?? pickDefaultTransportMode(straightKm);
  // Typical urban road detour factor ~1.25x over straight line
  const roadMeters = Math.max(50, Math.round(straightKm * 1000 * 1.25));

  const speedMetersPerMin: Record<string, number> = {
    walking: 75, // ~4.5 km/h
    riding: 220, // ~13.2 km/h
    transit: 300, // ~18 km/h incl. wait/walk
    driving: 480, // ~28.8 km/h urban traffic
    custom: 400,
  };
  const speed = speedMetersPerMin[resolvedMode] ?? 300;
  const overhead = resolvedMode === 'transit' ? 6 : resolvedMode === 'driving' ? 3 : 0;
  const durationMinutes = Math.max(1, Math.round(roadMeters / speed) + overhead);

  return { mode: resolvedMode, distanceMeters: roadMeters, durationMinutes };
}
