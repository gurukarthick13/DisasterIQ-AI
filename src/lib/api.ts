import type {
  AnalyticsData,
  DashboardSummary,
  EmergencyFacility,
  EmergencyResource,
  GeocodedPlace,
  ImageAssessment,
  Incident,
  IncidentCandidate,
  IncidentHistoryEntry,
  RescueOperation,
  ResponseTeam,
  SatelliteScene,
  SatelliteUploadAnalysis,
  UavRescueAnalysis,
} from '../types.ts';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  // Satellite & Geospatial APIs
  searchPlaces: (q: string) =>
    request<GeocodedPlace[]>(`/api/geo/search?q=${encodeURIComponent(q)}`),

  reverseGeocode: (lat: number, lon: number) =>
    request<{ displayName: string }>(`/api/geo/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`),

  getSatelliteSources: () =>
    request<{
      isroStatus: { connected: boolean; message: string };
      sources: Array<{
        id: string;
        name: string;
        resolution: string;
        supportsDateSelection: boolean;
        liveAccessible: boolean;
        notes: string;
      }>;
    }>('/api/satellite/sources'),

  searchSatelliteScenes: (payload: {
    bbox: [number, number, number, number];
    collection: 'sentinel-2-l2a' | 'sentinel-1-grd' | 'landsat-c2-l2';
    dateFrom?: string;
    dateTo?: string;
  }) =>
    request<{ scenes: SatelliteScene[] }>('/api/satellite/scenes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  analyzeSatelliteAoi: (payload: {
    latitude: number;
    longitude: number;
    bbox?: [number, number, number, number];
    locationName?: string;
    region?: string;
    sourceName: string;
    acquisitionDate: string;
    beforeDate?: string;
    cloudCoverPct?: number | null;
    previewUrl?: string | null;
  }) =>
    request<{ candidate: IncidentCandidate; analysisMode: string; usedLivePreviewImage: boolean }>(
      '/api/satellite/analyze-aoi',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  analyzeSatelliteUpload: (formData: FormData) =>
    request<SatelliteUploadAnalysis>('/api/satellite/analyze-upload', {
      method: 'POST',
      body: formData,
    }),

  detectUavFile: async (file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return request<UavRescueAnalysis>('/api/satellite/uav-detect', {
      method: 'POST',
      body: formData,
    });
  },

  detectUavSample: (sampleImagePath: string) =>
    request<UavRescueAnalysis>('/api/satellite/uav-detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleImagePath }),
    }),

  askMapAssistant: (payload: {
    question: string;
    aoiContext: {
      locationName: string;
      latitude: number;
      longitude: number;
      sourceName: string;
      acquisitionDate: string;
      beforeDate?: string;
    } | null;
  }) =>
    request<{ mode: string; answer: string }>('/api/satellite/map-assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Automated Incident Candidates
  getCandidates: () => request<IncidentCandidate[]>('/api/candidates'),

  approveCandidate: (id: string, assigned_team_id?: string | null) =>
    request<{ candidate: IncidentCandidate; incident: Incident }>(`/api/candidates/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigned_team_id: assigned_team_id || null }),
    }),

  dismissCandidate: (id: string) =>
    request<IncidentCandidate>(`/api/candidates/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
    }),

  deleteCandidate: (id: string) =>
    request<{ ok: boolean }>(`/api/candidates/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Existing Incident & Response endpoints
  getIncidents: (params?: { search?: string; type?: string; severity?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.type) qs.set('type', params.type);
    if (params?.severity) qs.set('severity', params.severity);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<Incident[]>(`/api/incidents${suffix}`);
  },

  getIncidentDetail: (id: string) =>
    request<{ incident: Incident; history: IncidentHistoryEntry[] }>(`/api/incidents/${encodeURIComponent(id)}`),

  createIncident: (payload: Partial<Incident>) =>
    request<Incident>('/api/incidents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  updateIncident: (id: string, payload: Partial<Incident> & { update_note?: string }) =>
    request<Incident>(`/api/incidents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteIncident: (id: string) =>
    request<{ ok: boolean }>(`/api/incidents/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getTeams: () => request<ResponseTeam[]>('/api/teams'),

  createTeam: (payload: Partial<ResponseTeam>) =>
    request<ResponseTeam>('/api/teams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  updateTeam: (id: string, payload: Partial<ResponseTeam>) =>
    request<ResponseTeam>(`/api/teams/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getOperations: () => request<RescueOperation[]>('/api/operations'),

  createOperation: (payload: Partial<RescueOperation>) =>
    request<RescueOperation>('/api/operations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  updateOperation: (id: string, payload: Partial<RescueOperation>) =>
    request<RescueOperation>(`/api/operations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteOperation: (id: string) =>
    request<{ ok: boolean }>(`/api/operations/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getResources: () => request<EmergencyResource[]>('/api/resources'),

  createResource: (payload: Partial<EmergencyResource>) =>
    request<EmergencyResource>('/api/resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  updateResource: (id: string, payload: Partial<EmergencyResource>) =>
    request<EmergencyResource>(`/api/resources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getFacilities: () => request<EmergencyFacility[]>('/api/facilities'),

  getAssessments: () => request<ImageAssessment[]>('/api/assessments'),

  analyzeImageFile: async (file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return request<{
      preview: Omit<
        ImageAssessment,
        'id' | 'incident_id' | 'ground_truth_verified' | 'verified_notes' | 'created_at' | 'is_demo'
      >;
      aiStatus: DashboardSummary['aiStatus'];
    }>('/api/ai/assess-image', { method: 'POST', body: formData });
  },

  analyzeSampleImage: (sampleImagePath: string) =>
    request<{
      preview: Omit<
        ImageAssessment,
        'id' | 'incident_id' | 'ground_truth_verified' | 'verified_notes' | 'created_at' | 'is_demo'
      >;
      aiStatus: DashboardSummary['aiStatus'];
    }>('/api/ai/assess-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleImagePath }),
    }),

  saveAssessment: (payload: Partial<ImageAssessment>) =>
    request<ImageAssessment>('/api/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  verifyAssessment: (id: string, ground_truth_verified: boolean, verified_notes: string) =>
    request<ImageAssessment>(`/api/assessments/${encodeURIComponent(id)}/verify`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ground_truth_verified, verified_notes }),
    }),

  deleteAssessment: (id: string) =>
    request<{ ok: boolean }>(`/api/assessments/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  summarizeIncident: (incidentId: string) =>
    request<{ mode: string; summary: string }>('/api/ai/summarize-incident', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ incidentId }),
    }),

  queryAI: (question: string) =>
    request<{ mode: string; answer: string }>('/api/ai/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    }),

  getAnalytics: () => request<AnalyticsData>('/api/analytics'),

  resetDemoData: () => request<{ ok: boolean; message: string }>('/api/system/reset-demo', { method: 'POST' }),
};
