import type { CoordSystem, LngLat } from './coords.ts';

export type MapEngine = 'amap' | 'maplibre';
export type MapTheme = 'apple-light' | 'apple-dark' | 'satellite';
export type AiPinMode = 'auto' | 'confirm';
export type PlaceCategory = 'food' | 'scenic' | 'hotel' | 'transport' | 'shopping' | 'cafe' | 'other';
export type PlaceStatus = 'planned' | 'candidate' | 'visited';
export type TransportMode = 'walking' | 'riding' | 'transit' | 'driving' | 'custom';

export interface RouteSegment {
  fromPlaceId: string;
  toPlaceId: string;
  mode: TransportMode;
  /** Optional custom transport name when mode === 'custom', e.g. '高铁' / '观光车' */
  customModeLabel?: string;
  /** Distance in meters */
  distanceMeters: number;
  /** Estimated or Amap-calculated duration in minutes */
  durationMinutes: number;
  /** Optional user note, e.g. '地铁2号线春熙路站' */
  note?: string;
  /** Optional real street-following polyline points in canonical WGS-84: [[lng, lat], ...] */
  polylineWgs84?: Array<[number, number]>;
  /** 'amap' | 'estimate' | 'manual' */
  source: 'amap' | 'estimate' | 'manual';
}

export interface PlacePhoto {
  url: string;
  title?: string;
}

export interface Place {
  id: string;
  tripId: string;
  dayId: string;
  name: string;
  address?: string;
  city?: string;
  category: PlaceCategory;
  /** Canonical WGS-84 coordinates stored in DB */
  lngWgs84: number;
  latWgs84: number;
  sourceCoordSystem: CoordSystem;
  photos: PlacePhoto[];
  rating?: string;
  cost?: string;
  openTime?: string;
  notes?: string;
  sortOrder: number;
  status: PlaceStatus;
  createdAt: string;
}

export interface TripDay {
  id: string;
  tripId: string;
  dayIndex: number;
  title: string;
  colorHex: string;
  summary?: string;
  places: Place[];
  segments: RouteSegment[];
}

export interface Trip {
  id: string;
  title: string;
  destinationCity: string;
  centerLngWgs84: number;
  centerLatWgs84: number;
  createdAt: string;
  updatedAt: string;
  days: TripDay[];
}

export interface LLMProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  modelName: string;
  isDefault: boolean;
  createdAt: string;
}

export type McpTransport = 'streamable-http' | 'sse' | 'stdio';

export interface McpServerConfig {
  id: string;
  name: string;
  presetId: string;
  transport: McpTransport;
  /** For HTTP / SSE */
  url?: string;
  headers?: Record<string, string>;
  /** For Stdio */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** Original template field values so user can edit cleanly */
  fieldValues?: Record<string, string>;
  enabled: boolean;
  coordSystem?: CoordSystem;
  createdAt: string;
}

export interface MapSettings {
  activeEngine: MapEngine;
  theme: MapTheme;
  amapJsKey: string;
  amapSecurityJsCode: string;
  amapWebServiceKey: string;
  amapCustomStyleId: string;
  defaultPinMode: AiPinMode;
}

export interface MapViewportContext {
  centerWgs84: LngLat;
  zoom: number;
  cityHint?: string;
}

export interface RecommendedPlaceCard {
  tempId: string;
  name: string;
  address?: string;
  city?: string;
  category: PlaceCategory;
  lngWgs84: number;
  latWgs84: number;
  sourceCoordSystem: CoordSystem;
  dayIndex: number;
  reason?: string;
  rating?: string;
  cost?: string;
  openTime?: string;
  photos: PlacePhoto[];
  addedPlaceId?: string;
}

export type MapAction =
  | {
      type: 'fly_to';
      lngWgs84: number;
      latWgs84: number;
      zoom?: number;
      pitch?: number;
    }
  | {
      type: 'add_places';
      places: Place[];
    };

export interface ToolTraceItem {
  serverName: string;
  toolName: string;
  status: 'ok' | 'error';
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  cards?: RecommendedPlaceCard[];
  toolTraces?: ToolTraceItem[];
  createdAt: string;
}

export interface ChatRequest {
  tripId: string;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  llmProfileId?: string;
  pinMode: AiPinMode;
  viewport?: MapViewportContext;
}

export interface ChatResponse {
  reply: string;
  cards: RecommendedPlaceCard[];
  actions: MapAction[];
  toolTraces: ToolTraceItem[];
  updatedTrip?: Trip;
}

// ===== Phase 2: Import, Route Doctor & Multi-person Share =====

export type SharePermission = 'read' | 'collaborate';

export interface ShareLink {
  token: string;
  tripId: string;
  permission: SharePermission;
  hasPasscode: boolean;
  expiresAt?: string;
  createdAt: string;
}

export interface PlaceVoteSummary {
  placeId: string;
  count: number;
  voters: string[];
}

export interface PlaceComment {
  id: string;
  tripId: string;
  placeId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface PublicSharePayload {
  share: ShareLink;
  trip: Trip;
  mapPublicConfig: {
    activeEngine: MapEngine;
    theme: MapTheme;
    amapJsKey: string;
    amapSecurityJsCode: string;
    amapCustomStyleId: string;
  };
  votes: PlaceVoteSummary[];
  comments: PlaceComment[];
}

export interface ImportExtractResponse {
  sourceType: 'url' | 'text';
  sourceTitle?: string;
  extractedCount: number;
  cards: RecommendedPlaceCard[];
  warning?: string;
}

export type HealthIssueSeverity = 'warning' | 'info' | 'good';

export interface HealthCheckIssue {
  id: string;
  dayIndex?: number;
  severity: HealthIssueSeverity;
  category: 'detour' | 'pace' | 'closure' | 'smooth';
  title: string;
  detail: string;
}

export interface HealthCheckReport {
  score: number;
  summary: string;
  issues: HealthCheckIssue[];
  canAutoOptimize: boolean;
  savedKmEstimate: number;
  optimizedDayOrders: Array<{ dayId: string; placeIds: string[] }>;
}

export interface ReorganizedDayPlan {
  dayId: string;
  dayIndex: number;
  title: string;
  summary: string;
  placeIds: string[];
}

export interface AiReorganizeResponse {
  evaluation: string;
  comfortScore: number;
  tips: string[];
  days: ReorganizedDayPlan[];
}

// ===== Phase 3: Footprints, Check-ins & Photo EXIF =====

export interface Footprint {
  id: string;
  placeId?: string;
  tripId?: string;
  name: string;
  city: string;
  province?: string;
  address?: string;
  category: PlaceCategory;
  lngWgs84: number;
  latWgs84: number;
  visitedAt: string;
  rating: number;
  note?: string;
  photos: PlacePhoto[];
  createdAt: string;
}

export interface FootprintStats {
  totalFootprints: number;
  totalCities: number;
  totalProvinces: number;
  totalPhotos: number;
  cities: Array<{ name: string; count: number }>;
  provinces: Array<{ name: string; count: number }>;
}
