import type { Footprint, FootprintStats, MapSettings, Trip } from '@tuling/shared';

const CACHE_KEY = 'tuling_offline_snapshot_v1';

export interface OfflineSnapshot {
  savedAt: string;
  trips: Trip[];
  footprints: Footprint[];
  footprintStats: FootprintStats | null;
  mapSettings?: MapSettings;
}

export function saveOfflineSnapshot(patch: Partial<OfflineSnapshot>): void {
  try {
    const existing = loadOfflineSnapshot();
    const next: OfflineSnapshot = {
      savedAt: new Date().toISOString(),
      trips: patch.trips ?? existing?.trips ?? [],
      footprints: patch.footprints ?? existing?.footprints ?? [],
      footprintStats: patch.footprintStats ?? existing?.footprintStats ?? null,
      mapSettings: patch.mapSettings ?? existing?.mapSettings,
    };
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
}

export function loadOfflineSnapshot(): OfflineSnapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineSnapshot;
  } catch {
    return null;
  }
}
