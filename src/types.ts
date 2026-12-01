export type DisasterType =
  | 'Flood'
  | 'Wildfire'
  | 'Earthquake'
  | 'Landslide'
  | 'Storm'
  | 'Infrastructure'
  | 'Hazmat';

export type SeverityLevel = 'Critical' | 'High' | 'Moderate' | 'Low';

export type IncidentStatus = 'Active' | 'Responding' | 'Contained' | 'Resolved';

export type TeamStatus = 'Available' | 'Deployed' | 'Standby' | 'Offline';

export type OperationStatus = 'Pending' | 'In Progress' | 'Completed' | 'Aborted';

export type ResourceStatus = 'Adequate' | 'Low Stock' | 'Depleted';

export type SatelliteSourceId =
  | 'esri_world_imagery'
  | 'nasa_gibs_viirs'
  | 'sentinel_2_l2a'
  | 'sentinel_1_sar'
  | 'landsat_c2_l2'
  | 'isro_bhuvan_nrsc';

export type DetectionVerificationStatus =
  | 'Confirmed visual detection'
  | 'Possible detection'
  | 'Insufficient image resolution'
  | 'Not verified';

export type CandidateApprovalStatus = 'Pending Verification' | 'Approved' | 'Dismissed';

export type DetectionCategory =
  | 'Flood Extent'
  | 'Damaged Building'
  | 'Affected Road'
  | 'Accessible Road'
  | 'Person / Rooftop'
  | 'Vehicle'
  | 'Isolated Settlement'
  | 'Rescue Priority';

export interface SatelliteDetectionOverlay {
  id: string;
  category: DetectionCategory;
  label: string;
  latitude: number;
  longitude: number;
  verification_status: DetectionVerificationStatus;
  confidence: number | null;
  source: string;
  timestamp: string;
  notes: string;
  polygon?: Array<[number, number]>;
  polyline?: Array<[number, number]>;
  bbox_norm?: [number, number, number, number]; // [ymin, xmin, ymax, xmax] 0..1000 for UAV/scene image
}

export interface IncidentCandidate {
  id: string;
  title: string;
  disaster_type: DisasterType;
  severity: SeverityLevel;
  location_name: string;
  region: string;
  latitude: number;
  longitude: number;
  affected_radius_m: number;
  area_sq_km: number;
  source_name: string;
  acquisition_date: string;
  cloud_cover_pct: number | null;
  evidence_summary: string;
  ai_explanation: string;
  detected_buildings_count: number;
  affected_roads_count: number;
  rescue_priority_level: 'Critical' | 'High' | 'Moderate' | 'Low';
  human_detection_status: DetectionVerificationStatus;
  verification_status: CandidateApprovalStatus;
  approved_incident_id: string | null;
  detections: SatelliteDetectionOverlay[];
  is_demo: number;
  created_at: string;
}

export interface SatelliteScene {
  id: string;
  collection: string;
  sourceLabel: string;
  datetime: string;
  cloudCover: number | null;
  bbox: [number, number, number, number];
  geometry: {
    type: string;
    coordinates: unknown;
  };
  previewUrl: string | null;
}

export interface GeocodedPlace {
  displayName: string;
  lat: number;
  lon: number;
  boundingbox: [number, number, number, number]; // [south, north, west, east]
  type: string;
}

export interface UavBoundingBox {
  category: 'person_on_rooftop' | 'building_surrounded' | 'vehicle' | 'blocked_road' | 'flood_zone';
  label: string;
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] 0..1000
  verification_status: DetectionVerificationStatus;
  notes: string;
}

export interface UavRescueAnalysis {
  analysisMode: 'Live Gemini AI' | 'Demo Simulation';
  imageUrl: string;
  imageFilename: string;
  resolutionAssessment: string;
  peopleDetectionSummary: string;
  peopleVerificationStatus: DetectionVerificationStatus;
  isolatedStructuresCount: number;
  rescuePriorityLevel: 'Critical' | 'High' | 'Moderate' | 'Low';
  recommendedActions: string[];
  detections: UavBoundingBox[];
  disclaimer: string;
}

export interface SatelliteUploadAnalysis {
  imageryKind: 'satellite' | 'drone';
  analysisMode: 'Live Gemini AI' | 'Demo Simulation';
  imageUrl: string;
  imageFilename: string;
  beforeImageUrl?: string | null;
  disasterType: DisasterType;
  severity: SeverityLevel;
  summary: string;
  aiExplanation: string;
  humanDetectionStatus: DetectionVerificationStatus;
  recommendedActions: string[];
  uavAnalysis?: UavRescueAnalysis;
  candidate?: IncidentCandidate | null;
}

export interface Incident {
  id: string;
  title: string;
  disaster_type: DisasterType;
  severity: SeverityLevel;
  status: IncidentStatus;
  location_name: string;
  region: string;
  latitude: number;
  longitude: number;
  affected_radius_m: number;
  description: string;
  assigned_team_id: string | null;
  assigned_team_name?: string | null;
  reported_at: string;
  updated_at: string;
  is_demo: number;
  ai_summary: string | null;
}

export interface IncidentHistoryEntry {
  id: number;
  incident_id: string;
  action: string;
  notes: string;
  actor: string;
  created_at: string;
}

export interface ResponseTeam {
  id: string;
  name: string;
  unit_type: string;
  status: TeamStatus;
  personnel_count: number;
  base_location: string;
  latitude: number;
  longitude: number;
  contact_phone: string;
  contact_radio: string;
  lead_officer: string;
  is_demo: number;
}

export interface RescueOperation {
  id: string;
  incident_id: string | null;
  incident_title?: string | null;
  team_id: string | null;
  team_name?: string | null;
  operation_name: string;
  priority: 'Critical' | 'High' | 'Routine';
  status: OperationStatus;
  assigned_resources: string;
  notes: string;
  started_at: string;
  completed_at: string | null;
  is_demo: number;
}

export interface EmergencyResource {
  id: string;
  name: string;
  category: string;
  quantity_total: number;
  quantity_allocated: number;
  unit: string;
  depot_location: string;
  status: ResourceStatus;
  updated_at: string;
  is_demo: number;
}

export interface EmergencyFacility {
  id: string;
  name: string;
  facility_type: 'Hospital' | 'Emergency Shelter' | 'Fire Station' | 'Command Depot';
  address: string;
  latitude: number;
  longitude: number;
  capacity: number;
  status: 'Operational' | 'Limited' | 'Full';
  contact_phone: string;
  is_demo: number;
}

export interface ImageAssessment {
  id: string;
  incident_id: string | null;
  image_filename: string;
  image_url: string;
  source_type: 'Upload' | 'Demo Sample';
  analysis_mode: 'Live Gemini AI' | 'Demo Simulation';
  detected_disaster_type: string;
  severity_estimate: SeverityLevel;
  severity_rationale: string;
  structural_damage_summary: string;
  infrastructure_impact: string;
  recommended_actions: string[];
  confidence_note: string;
  raw_observations: string;
  ground_truth_verified: number;
  verified_notes: string | null;
  created_at: string;
  is_demo: number;
}

export interface DashboardSummary {
  kpis: {
    totalIncidents: number;
    activeEmergencies: number;
    criticalIncidents: number;
    resolvedIncidents: number;
    availableTeams: number;
    totalTeams: number;
    activeOperations: number;
    lowStockResources: number;
  };
  satelliteMonitoring: {
    latestImageryDate: string;
    monitoredAreasCount: number;
    pendingCandidatesCount: number;
    totalCandidatesCount: number;
    estimatedFloodAreaSqKm: number;
    detectedBuildingsTotal: number;
    rescuePriorityCount: number;
    isroStatus: string;
  };
  byDisasterType: Array<{ type: string; count: number }>;
  bySeverity: Array<{ severity: SeverityLevel; count: number }>;
  byRegion: Array<{
    region: string;
    total: number;
    active: number;
    critical: number;
  }>;
  recentIncidents: Incident[];
  pendingCandidates: IncidentCandidate[];
  activeOperations: RescueOperation[];
  aiStatus: {
    liveAiConfigured: boolean;
    model: string;
    yoloAvailable: boolean;
    modeLabel: string;
  };
}

export interface AnalyticsData {
  frequencyByType: Array<{ type: string; count: number; critical: number }>;
  severityDistribution: Array<{ severity: string; count: number }>;
  locationAnalysis: Array<{
    region: string;
    total: number;
    active: number;
    resolved: number;
    avgRadiusM: number;
  }>;
  timelineTrends: Array<{ date: string; incidents: number; criticalOrHigh: number }>;
  operationPerformance: {
    pending: number;
    inProgress: number;
    completed: number;
    aborted: number;
    completionRatePct: number;
  };
  teamReadiness: Array<{ status: string; count: number; personnel: number }>;
  resourceUtilization: Array<{
    name: string;
    category: string;
    allocated: number;
    available: number;
    utilizationPct: number;
    status: string;
  }>;
}
