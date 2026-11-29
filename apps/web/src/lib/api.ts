import type {
  AiReorganizeResponse,
  ChatRequest,
  ChatResponse,
  CoordSystem,
  Footprint,
  FootprintStats,
  HealthCheckReport,
  ImportExtractResponse,
  LLMProfile,
  LlmPresetTemplate,
  MapSettings,
  McpPresetTemplate,
  McpServerConfig,
  Place,
  PlaceCategory,
  PlaceComment,
  PlacePhoto,
  PlaceVoteSummary,
  PublicSharePayload,
  ShareLink,
  SharePermission,
  TransportMode,
  Trip,
} from '@tuling/shared';

const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ||
  (window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost'
    ? 'http://127.0.0.1:3456'
    : '');

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Trips
  listTrips: () => request<{ trips: Trip[] }>('/api/trips'),
  createTrip: (body: { title: string; destinationCity: string; dayCount?: number }) =>
    request<{ trip: Trip }>('/api/trips', { method: 'POST', body: JSON.stringify(body) }),
  updateTripTitle: (id: string, title: string) =>
    request<{ trip: Trip }>(`/api/trips/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteTrip: (id: string) => request<{ ok: boolean }>(`/api/trips/${id}`, { method: 'DELETE' }),
  addTripDay: (tripId: string) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/days`, { method: 'POST' }),
  deleteTripDay: (tripId: string, dayId: string) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/days/${dayId}`, { method: 'DELETE' }),
  addPlace: (
    tripId: string,
    body: {
      dayIndex?: number;
      name: string;
      address?: string;
      city?: string;
      category?: PlaceCategory;
      lngWgs84?: number;
      latWgs84?: number;
      lng?: number;
      lat?: number;
      coordSystem?: CoordSystem;
      photos?: Array<{ url: string; title?: string }>;
      rating?: string;
      cost?: string;
      openTime?: string;
      notes?: string;
    },
  ) =>
    request<{ place: Place; trip: Trip }>(`/api/trips/${tripId}/places`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deletePlace: (tripId: string, placeId: string) =>
    request<{ ok: boolean; trip: Trip }>(`/api/trips/${tripId}/places/${placeId}`, {
      method: 'DELETE',
    }),
  reorderDayPlaces: (tripId: string, dayId: string, placeIds: string[]) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/days/${dayId}/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ placeIds }),
    }),
  reorderTripPlaces: (
    tripId: string,
    dayOrders: Array<{ dayId: string; placeIds: string[]; title?: string; summary?: string }>,
  ) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ dayOrders }),
    }),
  aiReorganizeTrip: (tripId: string, body: { llmProfileId?: string; preference?: string }) =>
    request<{ plan: AiReorganizeResponse }>(`/api/trips/${tripId}/ai-reorganize`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getProxiedImageUrl: (url: string) =>
    `${API_BASE}/api/proxy-image?url=${encodeURIComponent(url)}`,
  getTripStaticMapUrl: (tripId: string, cacheKey?: string) =>
    `${API_BASE}/api/trips/${encodeURIComponent(tripId)}/static-map${
      cacheKey ? `?v=${encodeURIComponent(cacheKey)}` : ''
    }`,
  updateRouteSegment: (
    tripId: string,
    body: {
      fromPlaceId: string;
      toPlaceId: string;
      mode: TransportMode;
      customModeLabel?: string;
      distanceMeters?: number;
      durationMinutes?: number;
      note?: string;
      autoCalculate?: boolean;
    },
  ) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/segments`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  recalculateTripSegments: (tripId: string) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/segments/recalculate`, {
      method: 'POST',
    }),

  // Settings
  getPresets: () =>
    request<{ llmPresets: LlmPresetTemplate[]; mcpPresets: McpPresetTemplate[] }>(
      '/api/settings/presets',
    ),
  getMapSettings: () => request<{ settings: MapSettings }>('/api/settings/map'),
  saveMapSettings: (patch: Partial<MapSettings>) =>
    request<{ settings: MapSettings }>('/api/settings/map', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  // LLM
  listLlmProfiles: () => request<{ profiles: LLMProfile[] }>('/api/settings/llm'),
  saveLlmProfile: (body: Omit<LLMProfile, 'id' | 'createdAt'> & { id?: string }) =>
    request<{ profile: LLMProfile; profiles: LLMProfile[] }>('/api/settings/llm', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  testLlmProfile: (body: { baseUrl: string; apiKey: string; modelName: string }) =>
    request<{ ok: boolean; reply?: string; error?: string }>('/api/settings/llm/test', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteLlmProfile: (id: string) =>
    request<{ ok: boolean; profiles: LLMProfile[] }>(`/api/settings/llm/${id}`, {
      method: 'DELETE',
    }),

  // MCP
  listMcpServers: () => request<{ servers: McpServerConfig[] }>('/api/settings/mcp'),
  saveMcpServer: (body: Omit<McpServerConfig, 'id' | 'createdAt'> & { id?: string }) =>
    request<{ server: McpServerConfig; servers: McpServerConfig[] }>('/api/settings/mcp', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  testMcpServer: (id: string) =>
    request<{
      ok: boolean;
      toolCount: number;
      tools: string[];
      error?: string;
      debug?: {
        requestUrl: string;
        method?: string;
        httpStatus?: number;
        contentType?: string;
        rawResponse?: string;
      };
    }>(`/api/settings/mcp/${id}/test`, { method: 'POST' }),
  deleteMcpServer: (id: string) =>
    request<{ ok: boolean; servers: McpServerConfig[] }>(`/api/settings/mcp/${id}`, {
      method: 'DELETE',
    }),

  // AI Chat
  sendChat: (body: ChatRequest) =>
    request<ChatResponse>('/api/chat', { method: 'POST', body: JSON.stringify(body) }),

  // Phase 2: Guide Import, Health Check & Share
  importGuide: (
    tripId: string,
    body: {
      text?: string;
      url?: string;
      dayCount?: number;
      llmProfileId?: string;
      autoClusterDays?: boolean;
    },
  ) =>
    request<ImportExtractResponse>(`/api/trips/${tripId}/import`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  addPlacesBatch: (
    tripId: string,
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
    }>,
  ) =>
    request<{ trip: Trip }>(`/api/trips/${tripId}/places/batch`, {
      method: 'POST',
      body: JSON.stringify({ places }),
    }),
  getHealthCheck: (tripId: string) =>
    request<{ report: HealthCheckReport }>(`/api/trips/${tripId}/health-check`),

  // Admin Share
  listShares: (tripId: string) => request<{ shares: ShareLink[] }>(`/api/trips/${tripId}/shares`),
  createShare: (
    tripId: string,
    body: { permission: SharePermission; passcode?: string; expiresInDays?: number },
  ) =>
    request<{ share: ShareLink; shares: ShareLink[] }>(`/api/trips/${tripId}/shares`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteShare: (token: string) =>
    request<{ ok: boolean }>(`/api/shares/${token}`, { method: 'DELETE' }),

  // Public Share (isolated)
  getPublicShare: async (token: string, passcode?: string): Promise<PublicSharePayload> => {
    const res = await fetch(`${API_BASE}/api/public/share/${encodeURIComponent(token)}`, {
      headers: passcode ? { 'X-Share-Passcode': passcode } : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((data as { error?: string }).error || `HTTP ${res.status}`) as Error & {
        code?: string;
      };
      err.code = (data as { code?: string }).code;
      throw err;
    }
    return data as PublicSharePayload;
  },
  togglePublicVote: (token: string, placeId: string, voterName: string, passcode?: string) =>
    request<{ votes: PlaceVoteSummary[] }>(`/api/public/share/${encodeURIComponent(token)}/vote`, {
      method: 'POST',
      headers: passcode ? { 'X-Share-Passcode': passcode } : undefined,
      body: JSON.stringify({ placeId, voterName }),
    }),
  addPublicComment: (
    token: string,
    placeId: string,
    authorName: string,
    content: string,
    passcode?: string,
  ) =>
    request<{ comment: PlaceComment; comments: PlaceComment[] }>(
      `/api/public/share/${encodeURIComponent(token)}/comment`,
      {
        method: 'POST',
        headers: passcode ? { 'X-Share-Passcode': passcode } : undefined,
        body: JSON.stringify({ placeId, authorName, content }),
      },
    ),
  getPublicEventsUrl: (token: string, passcode?: string) => {
    const q = passcode ? `?passcode=${encodeURIComponent(passcode)}` : '';
    return `${API_BASE}/api/public/share/${encodeURIComponent(token)}/events${q}`;
  },

  // Phase 3: Footprints & Photo Uploads
  uploadPhoto: (dataUrl: string, title?: string) =>
    request<{ url: string; title: string }>('/api/uploads', {
      method: 'POST',
      body: JSON.stringify({ dataUrl, title }),
    }),
  listFootprints: () => request<{ footprints: Footprint[]; stats: FootprintStats }>('/api/footprints'),
  regeoCoord: (lngWgs84: number, latWgs84: number) =>
    request<{
      geo: { name: string; city: string; province: string; address: string } | null;
    }>('/api/footprints/regeo', {
      method: 'POST',
      body: JSON.stringify({ lngWgs84, latWgs84 }),
    }),
  createFootprint: (body: {
    placeId?: string;
    tripId?: string;
    name?: string;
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
  }) =>
    request<{ footprint: Footprint; footprints: Footprint[]; stats: FootprintStats }>(
      '/api/footprints',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  createFootprintsBatch: (
    items: Array<{
      name?: string;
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
    }>,
  ) =>
    request<{ footprints: Footprint[]; stats: FootprintStats }>('/api/footprints/batch', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  deleteFootprint: (id: string) =>
    request<{ ok: boolean; footprints: Footprint[]; stats: FootprintStats }>(
      `/api/footprints/${id}`,
      { method: 'DELETE' },
    ),
  resolveAssetUrl: (url: string) => {
    if (!url) return url;
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
      return url;
    }
    return `${API_BASE}${url}`;
  },
};
