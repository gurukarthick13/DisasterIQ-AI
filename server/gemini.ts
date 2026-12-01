import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  DetectionVerificationStatus,
  DisasterType,
  EmergencyFacility,
  EmergencyResource,
  Incident,
  IncidentCandidate,
  RescueOperation,
  ResponseTeam,
  SatelliteDetectionOverlay,
  SeverityLevel,
  UavBoundingBox,
  UavRescueAnalysis,
} from '../src/types.ts';

export const GEMINI_MODEL = 'gemini-4-hydrogen';

export function isLiveAiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY' && key.length > 10);
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      return new Error(`Gemini AI (${parsed.error.code || parsed.error.status || 'Error'}): ${parsed.error.message}`);
    }
  } catch {
    // plain text
  }
  return err instanceof Error ? err : new Error(raw);
}

function isQuotaOrTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('quota') ||
    msg.includes('rate-limit') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand') ||
    msg.includes('UNAVAILABLE')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('500');
      if (!isTransient || attempt === maxAttempts) {
        throw formatGeminiError(err);
      }
      await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    }
  }
  throw formatGeminiError(lastError);
}

export interface VisionAssessmentResult {
  analysisMode: 'Live Gemini AI' | 'Demo Simulation';
  detectedDisasterType: string;
  severityEstimate: SeverityLevel;
  severityRationale: string;
  structuralDamageSummary: string;
  infrastructureImpact: string;
  recommendedActions: string[];
  confidenceNote: string;
  rawObservations: string;
}

export async function analyzeDisasterImage(
  imageBuffer: Buffer,
  mimeType: string,
  filename: string
): Promise<VisionAssessmentResult> {
  if (!isLiveAiConfigured()) {
    return buildDemoVisionFallback(filename);
  }

  const ai = getClient();
  const base64Data = imageBuffer.toString('base64');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text:
                'You are an emergency operations structural and disaster damage analyst. Carefully inspect this uploaded image. ' +
                'Identify the visible disaster type (e.g., Flood, Wildfire, Earthquake, Landslide, Storm, Infrastructure, Hazmat, or No Visible Disaster), ' +
                'describe visible damage to buildings, roads, utilities, and surrounding terrain, classify severity as exactly one of Critical, High, Moderate, or Low with a clear rationale, ' +
                'and provide 3-5 concrete emergency response actions. Do not invent numeric object-detection confidence percentages or claim YOLO detections; base every observation strictly on what is visible in the image.',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Be objective, concise, and operationally actionable. Never hallucinate damage not visible in the image. Always separate direct visual observations from recommendations.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedDisasterType: { type: Type.STRING },
              severityEstimate: { type: Type.STRING },
              severityRationale: { type: Type.STRING },
              structuralDamageSummary: { type: Type.STRING },
              infrastructureImpact: { type: Type.STRING },
              recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
              rawObservations: { type: Type.STRING },
            },
            required: [
              'detectedDisasterType',
              'severityEstimate',
              'severityRationale',
              'structuralDamageSummary',
              'infrastructureImpact',
              'recommendedActions',
              'rawObservations',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<VisionAssessmentResult>;
    const normalizedSeverity = normalizeSeverity(parsed.severityEstimate);

    return {
      analysisMode: 'Live Gemini AI',
      detectedDisasterType: parsed.detectedDisasterType || 'Unclear',
      severityEstimate: normalizedSeverity,
      severityRationale: parsed.severityRationale || 'Visual severity estimated from structural and hazard indicators in frame.',
      structuralDamageSummary: parsed.structuralDamageSummary || 'No definitive structural damage observed or visibility limited.',
      infrastructureImpact: parsed.infrastructureImpact || 'No definitive roadway or utility impact observed.',
      recommendedActions:
        Array.isArray(parsed.recommendedActions) && parsed.recommendedActions.length > 0
          ? parsed.recommendedActions.slice(0, 6)
          : ['Conduct on-site field inspection to confirm ground truth before committing heavy assets.'],
      confidenceNote:
        'Qualitative multimodal interpretation from Gemini (' +
        GEMINI_MODEL +
        '). YOLO bounding-box detection is not active in this runtime, so calibrated per-object confidence scores are omitted. Field verification is required to establish ground truth.',
      rawObservations: parsed.rawObservations || 'Image processed via Gemini multimodal vision.',
    };
  } catch (err) {
    if (isQuotaOrTransientError(err)) {
      return buildDemoVisionFallback(filename);
    }
    throw err;
  }
}

export async function analyzeUavRescueImagery(
  imageBuffer: Buffer,
  mimeType: string,
  imageUrl: string,
  filename: string
): Promise<UavRescueAnalysis> {
  if (!isLiveAiConfigured()) {
    return buildDemoUavFallback(imageUrl, filename);
  }

  const ai = getClient();
  const base64Data = imageBuffer.toString('base64');

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            {
              text:
                'You are a UAV/drone disaster rescue analyst. Inspect this aerial image strictly for visible evidence of stranded people (e.g. people standing on rooftops or isolated high ground), buildings surrounded by floodwater, stranded vehicles, blocked roads, and inundated zones. ' +
                'For each visible object or zone, output a 2D bounding box in normalized 0..1000 coordinates [ymin, xmin, ymax, xmax]. ' +
                'CRITICAL RULES: ' +
                '1) Never identify individuals by name or identity. ' +
                '2) If image resolution or angle is too low to confirm individual people, set peopleVerificationStatus to "Insufficient image resolution" and never claim a person is confirmed trapped without clear visual evidence. ' +
                '3) Classify each detection verification_status as one of: "Confirmed visual detection", "Possible detection", "Insufficient image resolution", or "Not verified".',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Be strictly evidence-based. Only emit bounding boxes for objects/zones genuinely visible in the frame.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              resolutionAssessment: { type: Type.STRING },
              peopleDetectionSummary: { type: Type.STRING },
              peopleVerificationStatus: { type: Type.STRING },
              isolatedStructuresCount: { type: Type.INTEGER },
              rescuePriorityLevel: { type: Type.STRING },
              recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
              detections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: {
                      type: Type.STRING,
                      description: 'One of: person_on_rooftop, building_surrounded, vehicle, blocked_road, flood_zone',
                    },
                    label: { type: Type.STRING },
                    box_2d: {
                      type: Type.ARRAY,
                      items: { type: Type.INTEGER },
                      description: '[ymin, xmin, ymax, xmax] integers scaled 0 to 1000',
                    },
                    verification_status: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['category', 'label', 'box_2d', 'verification_status', 'notes'],
                },
              },
            },
            required: [
              'resolutionAssessment',
              'peopleDetectionSummary',
              'peopleVerificationStatus',
              'isolatedStructuresCount',
              'rescuePriorityLevel',
              'recommendedActions',
              'detections',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<UavRescueAnalysis>;
    const detections: UavBoundingBox[] = Array.isArray(parsed.detections)
      ? parsed.detections
          .filter((d) => Array.isArray(d.box_2d) && d.box_2d.length === 4)
          .map((d) => ({
            category: normalizeUavCategory(d.category),
            label: String(d.label || 'Detected object'),
            box_2d: [
              clampCoord(d.box_2d[0]),
              clampCoord(d.box_2d[1]),
              clampCoord(d.box_2d[2]),
              clampCoord(d.box_2d[3]),
            ],
            verification_status: normalizeVerificationStatus(d.verification_status),
            notes: String(d.notes || ''),
          }))
      : [];

    return {
      analysisMode: 'Live Gemini AI',
      imageUrl,
      imageFilename: filename,
      resolutionAssessment:
        parsed.resolutionAssessment || 'High-resolution aerial frame inspected for structural isolation and human presence.',
      peopleDetectionSummary: parsed.peopleDetectionSummary || 'Visual check complete.',
      peopleVerificationStatus: normalizeVerificationStatus(parsed.peopleVerificationStatus),
      isolatedStructuresCount: Number(parsed.isolatedStructuresCount || 0),
      rescuePriorityLevel: normalizeSeverity(parsed.rescuePriorityLevel),
      recommendedActions:
        Array.isArray(parsed.recommendedActions) && parsed.recommendedActions.length > 0
          ? parsed.recommendedActions.slice(0, 5)
          : ['Verify access corridor before deploying surface rescue teams.'],
      detections,
      disclaimer:
        'AI-assisted UAV visual detection via Gemini multimodal vision. No personal identity is inferred. Field team confirmation is required before finalizing rescue dispatch.',
    };
  } catch (err) {
    if (isQuotaOrTransientError(err)) {
      return buildDemoUavFallback(imageUrl, filename);
    }
    throw err;
  }
}

export async function analyzeSatelliteAreaWithAI(params: {
  latitude: number;
  longitude: number;
  bbox?: [number, number, number, number];
  locationName: string;
  region: string;
  sourceName: string;
  acquisitionDate: string;
  beforeDate?: string;
  cloudCoverPct: number | null;
  previewImage?: { buffer: Buffer; mimeType: string } | null;
  nearbyIncidents: Incident[];
}): Promise<{
  analysisMode: 'Live Gemini AI' | 'Demo Simulation';
  title: string;
  disasterType: DisasterType;
  severity: SeverityLevel;
  areaSqKm: number;
  evidenceSummary: string;
  aiExplanation: string;
  detectedBuildingsCount: number;
  affectedRoadsCount: number;
  rescuePriorityLevel: SeverityLevel;
  humanDetectionStatus: DetectionVerificationStatus;
  overlays: SatelliteDetectionOverlay[];
}> {
  const {
    latitude,
    longitude,
    bbox,
    locationName,
    region,
    sourceName,
    acquisitionDate,
    beforeDate,
    cloudCoverPct,
    previewImage,
    nearbyIncidents,
  } = params;

  if (!isLiveAiConfigured()) {
    return buildDemoSatelliteAreaAnalysis(params);
  }

  const ai = getClient();
  const bboxSummary = bbox
    ? `Custom Bounding Box [west=${bbox[0].toFixed(4)}, south=${bbox[1].toFixed(4)}, east=${bbox[2].toFixed(4)}, north=${bbox[3].toFixed(4)}]`
    : `Center point radius (~1.8 km span)`;
  const contextText = `
Analyze this selected Geographical Area of Interest (AOI) for disaster monitoring:
- Coordinates: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} (${bboxSummary})
- Resolved Place Name: ${locationName}
- Region: ${region}
- Satellite Data Source: ${sourceName}
- Acquisition Date: ${acquisitionDate}
- Comparison Before Date: ${beforeDate || 'Not specified'}
- Cloud Cover (%): ${cloudCoverPct !== null ? cloudCoverPct : 'Unknown / Radar'}
- Existing Known Incidents Within Nearby Area: ${
    nearbyIncidents.length > 0
      ? nearbyIncidents.map((i) => `${i.id} (${i.disaster_type}, ${i.severity}, ${i.status})`).join('; ')
      : 'None logged yet'
  }

INSTRUCTIONS:
1. If a satellite preview image is attached, inspect visible floodwater extent, smoke plumes, cloud cover occlusion, burn scars, or terrain anomalies directly from the image.
2. If no preview image is attached or cloud cover obscures the surface, state that honestly in evidenceSummary and aiExplanation—never invent fake satellite observations or pretend to see sub-meter building collapse from 250m/10m tiles.
3. For satellite imagery (10m-250m resolution), ALWAYS set humanDetectionStatus to "Insufficient image resolution" because individual people cannot be confirmed from orbital satellite pixels.
4. Return a realistic disasterType (Flood, Wildfire, Earthquake, Landslide, Storm, Infrastructure, or Hazmat), severity (Critical, High, Moderate, Low), estimated areaSqKm (0.1 to 25), and 2-4 spatial detection notes relative to the AOI center.
`;

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  if (previewImage) {
    parts.push({
      inlineData: {
        mimeType: previewImage.mimeType,
        data: previewImage.buffer.toString('base64'),
      },
    });
  }
  parts.push({ text: contextText });

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are an Earth-observation disaster monitoring analyst. Be scientifically honest about sensor resolution, cloud cover, and what can or cannot be confirmed from satellite imagery.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              disasterType: { type: Type.STRING },
              severity: { type: Type.STRING },
              areaSqKm: { type: Type.NUMBER },
              evidenceSummary: { type: Type.STRING },
              aiExplanation: { type: Type.STRING },
              detectedBuildingsCount: { type: Type.INTEGER },
              affectedRoadsCount: { type: Type.INTEGER },
              rescuePriorityLevel: { type: Type.STRING },
              humanDetectionStatus: { type: Type.STRING },
              overlayPoints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    label: { type: Type.STRING },
                    latOffset: { type: Type.NUMBER },
                    lngOffset: { type: Type.NUMBER },
                    verification_status: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['category', 'label', 'latOffset', 'lngOffset', 'verification_status', 'notes'],
                },
              },
            },
            required: [
              'title',
              'disasterType',
              'severity',
              'areaSqKm',
              'evidenceSummary',
              'aiExplanation',
              'detectedBuildingsCount',
              'affectedRoadsCount',
              'rescuePriorityLevel',
              'humanDetectionStatus',
              'overlayPoints',
            ],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      title?: string;
      disasterType?: string;
      severity?: string;
      areaSqKm?: number;
      evidenceSummary?: string;
      aiExplanation?: string;
      detectedBuildingsCount?: number;
      affectedRoadsCount?: number;
      rescuePriorityLevel?: string;
      humanDetectionStatus?: string;
      overlayPoints?: Array<{
        category: string;
        label: string;
        latOffset: number;
        lngOffset: number;
        verification_status: string;
        notes: string;
      }>;
    };

    const nowIso = new Date().toISOString();
    const severity = normalizeSeverity(parsed.severity);
    const dType = normalizeDisasterType(parsed.disasterType);

    const west = bbox ? bbox[0] : longitude - 0.011;
    const south = bbox ? bbox[1] : latitude - 0.008;
    const east = bbox ? bbox[2] : longitude + 0.011;
    const north = bbox ? bbox[3] : latitude + 0.008;
    const spanLat = Math.max(0.002, north - south);
    const spanLng = Math.max(0.002, east - west);
    const computedArea = computeBboxAreaSqKm(west, south, east, north);
    const finalArea = bbox
      ? Math.round(computedArea * 100) / 100
      : Math.max(0.1, Math.min(50, Number(parsed.areaSqKm || 1.5)));

    const overlays: SatelliteDetectionOverlay[] = [
      {
        id: `AOI-${Date.now()}`,
        category: 'Flood Extent',
        label: `${dType} Monitored AOI (${finalArea.toFixed(2)} sq km)`,
        latitude,
        longitude,
        verification_status: previewImage ? 'Possible detection' : 'Not verified',
        confidence: null,
        source: sourceName,
        timestamp: nowIso,
        notes: parsed.evidenceSummary || 'AOI perimeter analyzed.',
        polygon: [
          [north, west],
          [north, east],
          [south, east],
          [south, west],
        ],
      },
    ];

    if (Array.isArray(parsed.overlayPoints)) {
      parsed.overlayPoints.slice(0, 4).forEach((pt, idx) => {
        const clampedLat = latitude + Math.max(-spanLat * 0.45, Math.min(spanLat * 0.45, Number(pt.latOffset || 0)));
        const clampedLng = longitude + Math.max(-spanLng * 0.45, Math.min(spanLng * 0.45, Number(pt.lngOffset || 0)));
        overlays.push({
          id: `OVL-${Date.now()}-${idx}`,
          category: normalizeOverlayCategory(pt.category),
          label: pt.label || 'Satellite Detection Point',
          latitude: clampedLat,
          longitude: clampedLng,
          verification_status: normalizeVerificationStatus(pt.verification_status),
          confidence: null,
          source: sourceName,
          timestamp: nowIso,
          notes: pt.notes || '',
        });
      });
    }

    return {
      analysisMode: 'Live Gemini AI',
      title: parsed.title || `${dType} Assessment near ${region}`,
      disasterType: dType,
      severity,
      areaSqKm: finalArea,
      evidenceSummary: parsed.evidenceSummary || `Analyzed ${sourceName} scene for ${acquisitionDate}.`,
      aiExplanation: parsed.aiExplanation || 'Satellite imagery evaluation complete; field/UAV confirmation advised.',
      detectedBuildingsCount: Math.max(0, Math.round(Number(parsed.detectedBuildingsCount || 0))),
      affectedRoadsCount: Math.max(0, Math.round(Number(parsed.affectedRoadsCount || 0))),
      rescuePriorityLevel: normalizeSeverity(parsed.rescuePriorityLevel),
      humanDetectionStatus: 'Insufficient image resolution',
      overlays,
    };
  } catch (err) {
    if (isQuotaOrTransientError(err)) {
      return buildDemoSatelliteAreaAnalysis(params);
    }
    throw err;
  }
}

export async function answerMapExplorerQuestion(params: {
  question: string;
  aoiContext: {
    locationName: string;
    latitude: number;
    longitude: number;
    sourceName: string;
    acquisitionDate: string;
    beforeDate?: string;
  } | null;
  candidates: IncidentCandidate[];
  incidents: Incident[];
  facilities: EmergencyFacility[];
}): Promise<{ mode: 'Live Gemini AI' | 'Demo Simulation'; answer: string }> {
  if (!isLiveAiConfigured()) {
    const floodCands = params.candidates.filter((c) => c.disaster_type === 'Flood');
    const rescuePrio = params.candidates.filter(
      (c) => c.rescue_priority_level === 'Critical' || c.human_detection_status === 'Confirmed visual detection'
    );
    return {
      mode: 'Demo Simulation',
      answer:
        `[DEMO MODE — GEMINI_API_KEY not configured] Currently tracking ${params.candidates.length} satellite/UAV candidate zones and ${params.incidents.length} verified/active incidents. ` +
        `Flood-affected candidates: ${floodCands.map((c) => `${c.id} (${c.location_name}, ${c.area_sq_km} sq km)`).join('; ') || 'none'}. ` +
        `Top rescue-priority locations: ${rescuePrio.map((c) => `${c.id} [${c.human_detection_status}]`).join('; ') || 'none'}. ` +
        `Nearby facilities available in map layer: ${params.facilities.map((f) => `${f.name} (${f.status})`).join(', ')}.`,
    };
  }

  const ai = getClient();
  const snapshot = {
    selectedAOI: params.aoiContext,
    candidates: params.candidates.map((c) => ({
      id: c.id,
      title: c.title,
      type: c.disaster_type,
      severity: c.severity,
      location: c.location_name,
      area_sq_km: c.area_sq_km,
      source: c.source_name,
      acquisition_date: c.acquisition_date,
      buildings_affected: c.detected_buildings_count,
      roads_affected: c.affected_roads_count,
      rescue_priority: c.rescue_priority_level,
      human_detection_status: c.human_detection_status,
      verification_status: c.verification_status,
      detections: c.detections.map((d) => ({
        category: d.category,
        label: d.label,
        verification_status: d.verification_status,
        notes: d.notes,
      })),
      is_demo: Boolean(c.is_demo),
    })),
    incidents: params.incidents.map((i) => ({
      id: i.id,
      title: i.title,
      type: i.disaster_type,
      severity: i.severity,
      status: i.status,
      location: i.location_name,
      is_demo: Boolean(i.is_demo),
    })),
    facilities: params.facilities.map((f) => ({
      name: f.name,
      type: f.facility_type,
      status: f.status,
      capacity: f.capacity,
    })),
  };

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Map Explorer Context (JSON):\n${JSON.stringify(snapshot)}\n\nOperator Question: ${params.question}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are the DisasterIQ Satellite Map Explorer AI Assistant. Answer strictly using the provided geospatial candidates, detections, facilities, and incidents. Never invent coordinates, road safety guarantees, or unverified human detections. Explicitly note if data is DEMO DATA or Insufficient image resolution for human detection.',
        },
      })
    );

    return {
      mode: 'Live Gemini AI',
      answer: (response.text ?? 'No analysis available.').trim(),
    };
  } catch (err) {
    if (isQuotaOrTransientError(err)) {
      const floodCands = params.candidates.filter((c) => c.disaster_type === 'Flood');
      const rescuePrio = params.candidates.filter(
        (c) => c.rescue_priority_level === 'Critical' || c.human_detection_status === 'Confirmed visual detection'
      );
      return {
        mode: 'Demo Simulation',
        answer:
          `[Gemini API rate/availability fallback — grounded local database summary] Tracking ${params.candidates.length} satellite/UAV candidate zones and ${params.incidents.length} verified/active incidents` +
          (params.aoiContext
            ? ` near ${params.aoiContext.locationName} (${params.aoiContext.latitude.toFixed(4)}, ${params.aoiContext.longitude.toFixed(4)}) via ${params.aoiContext.sourceName}. `
            : '. ') +
          `Flood-affected candidates: ${floodCands.map((c) => `${c.id} (${c.location_name}, ${c.area_sq_km} sq km${c.is_demo ? ', DEMO DATA' : ''})`).join('; ') || 'none'}. ` +
          `Top rescue-priority locations: ${rescuePrio.map((c) => `${c.id} [${c.human_detection_status}]`).join('; ') || 'none'}. ` +
          `Nearby mapped facilities: ${params.facilities.map((f) => `${f.name} (${f.status})`).join(', ')}.`,
      };
    }
    throw err;
  }
}

export async function summarizeIncidentWithAI(
  incident: Incident,
  operations: RescueOperation[]
): Promise<{ mode: 'Live Gemini AI' | 'Demo Simulation'; summary: string }> {
  if (!isLiveAiConfigured()) {
    return {
      mode: 'Demo Simulation',
      summary:
        `[DEMO MODE — GEMINI_API_KEY not configured] ${incident.id} (${incident.disaster_type}, ${incident.severity} severity) at ${incident.location_name}. ` +
        `Current status: ${incident.status}. ${operations.length} linked operation(s). ` +
        `Recommended next step: verify assigned team (${incident.assigned_team_name || 'Unassigned'}) readiness and confirm ground-truth field updates.`,
    };
  }

  const ai = getClient();
  const prompt = `
Provide a concise 3-4 sentence Emergency Operations Centre briefing and 2 immediate tactical recommendations for this incident:
- Incident ID: ${incident.id}
- Title: ${incident.title}
- Type: ${incident.disaster_type}
- Severity: ${incident.severity}
- Status: ${incident.status}
- Location: ${incident.location_name} (${incident.region})
- Affected Radius: ${incident.affected_radius_m}m
- Assigned Team: ${incident.assigned_team_name || 'None assigned'}
- Description: ${incident.description}
- Linked Operations (${operations.length}): ${operations.map((o) => `${o.operation_name} [${o.status}]`).join('; ') || 'None'}
- Record Label: ${incident.is_demo ? 'DEMO DATA' : 'FIELD LOGGED'}
`;

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are an emergency operations advisor. Write crisp, plain-text operational briefings with zero markdown headings or fabricated data.',
        },
      })
    );

    return {
      mode: 'Live Gemini AI',
      summary: (response.text ?? 'Unable to generate summary.').trim(),
    };
  } catch (err) {
    if (isQuotaOrTransientError(err)) {
      return {
        mode: 'Demo Simulation',
        summary:
          `[Gemini API rate/availability fallback] ${incident.id} (${incident.disaster_type}, ${incident.severity} severity) at ${incident.location_name}. ` +
          `Current status: ${incident.status}. ${operations.length} linked operation(s). ` +
          `Recommended next step: verify assigned team (${incident.assigned_team_name || 'Unassigned'}) readiness and confirm ground-truth field updates.`,
      };
    }
    throw err;
  }
}

export async function queryDisasterRecordsWithAI(
  question: string,
  context: {
    incidents: Incident[];
    teams: ResponseTeam[];
    operations: RescueOperation[];
    resources: EmergencyResource[];
  }
): Promise<{ mode: 'Live Gemini AI' | 'Demo Simulation'; answer: string }> {
  if (!isLiveAiConfigured()) {
    const active = context.incidents.filter((i) => i.status !== 'Resolved');
    const critical = context.incidents.filter((i) => i.severity === 'Critical' && i.status !== 'Resolved');
    const lowStock = context.resources.filter((r) => r.status !== 'Adequate');
    const availableTeams = context.teams.filter((t) => t.status === 'Available');
    return {
      mode: 'Demo Simulation',
      answer:
        `[DEMO MODE — GEMINI_API_KEY not configured] Based on current database records: there are ${active.length} active/ongoing incidents ` +
        `(${critical.length} Critical: ${critical.map((c) => `${c.id} ${c.title}`).join(', ') || 'none'}). ` +
        `${availableTeams.length} response team(s) are currently Available (${availableTeams.map((t) => t.name).join(', ') || 'none'}), ` +
        `and ${lowStock.length} resource line(s) are Low Stock or Depleted (${lowStock.map((r) => r.name).join(', ') || 'none'}).`,
    };
  }

  const ai = getClient();
  const compactContext = {
    incidents: context.incidents.map((i) => ({
      id: i.id,
      title: i.title,
      type: i.disaster_type,
      severity: i.severity,
      status: i.status,
      location: i.location_name,
      region: i.region,
      team: i.assigned_team_name || 'Unassigned',
      is_demo: Boolean(i.is_demo),
    })),
    teams: context.teams.map((t) => ({
      id: t.id,
      name: t.name,
      unit_type: t.unit_type,
      status: t.status,
      personnel: t.personnel_count,
    })),
    operations: context.operations.map((o) => ({
      id: o.id,
      name: o.operation_name,
      incident_id: o.incident_id,
      status: o.status,
      priority: o.priority,
    })),
    resources: context.resources.map((r) => ({
      id: r.id,
      name: r.name,
      available: r.quantity_total - r.quantity_allocated,
      total: r.quantity_total,
      unit: r.unit,
      status: r.status,
    })),
  };

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Database Snapshot (JSON):\n${JSON.stringify(compactContext)}\n\nOperator Question: ${question}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are the DisasterIQ AI Operations Assistant. Answer the user question accurately using ONLY the provided database snapshot. Cite exact Incident IDs, Team names, or Resource IDs. Note clearly if referenced records are marked is_demo: true. Keep the answer concise (under 150 words) and actionable.',
        },
      })
    );

    return {
      mode: 'Live Gemini AI',
      answer: (response.text ?? 'No response generated.').trim(),
    };
  } catch (err) {
    if (isQuotaOrTransientError(err)) {
      const active = context.incidents.filter((i) => i.status !== 'Resolved');
      const critical = context.incidents.filter((i) => i.severity === 'Critical' && i.status !== 'Resolved');
      const lowStock = context.resources.filter((r) => r.status !== 'Adequate');
      const availableTeams = context.teams.filter((t) => t.status === 'Available');
      return {
        mode: 'Demo Simulation',
        answer:
          `[Gemini API rate/availability fallback — grounded local database summary] ${active.length} active/ongoing incidents ` +
          `(${critical.length} Critical: ${critical.map((c) => `${c.id} ${c.title}`).join(', ') || 'none'}). ` +
          `${availableTeams.length} response team(s) currently Available (${availableTeams.map((t) => t.name).join(', ') || 'none'}), ` +
          `and ${lowStock.length} resource line(s) Low Stock or Depleted (${lowStock.map((r) => r.name).join(', ') || 'none'}).`,
      };
    }
    throw err;
  }
}

function clampCoord(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

function normalizeSeverity(val: unknown): SeverityLevel {
  if (typeof val === 'string') {
    const lower = val.toLowerCase();
    if (lower.includes('critical')) return 'Critical';
    if (lower.includes('high')) return 'High';
    if (lower.includes('moderate') || lower.includes('medium')) return 'Moderate';
    if (lower.includes('low')) return 'Low';
  }
  return 'Moderate';
}

function normalizeDisasterType(val: unknown): DisasterType {
  if (typeof val === 'string') {
    const lower = val.toLowerCase();
    if (lower.includes('flood')) return 'Flood';
    if (lower.includes('fire') || lower.includes('wildfire')) return 'Wildfire';
    if (lower.includes('quake')) return 'Earthquake';
    if (lower.includes('landslide') || lower.includes('mud')) return 'Landslide';
    if (lower.includes('storm') || lower.includes('cyclone') || lower.includes('wind')) return 'Storm';
    if (lower.includes('hazmat') || lower.includes('chem')) return 'Hazmat';
    if (lower.includes('infra') || lower.includes('road') || lower.includes('bridge')) return 'Infrastructure';
  }
  return 'Flood';
}

function normalizeVerificationStatus(val: unknown): DetectionVerificationStatus {
  if (typeof val === 'string') {
    const lower = val.toLowerCase();
    if (lower.includes('confirmed')) return 'Confirmed visual detection';
    if (lower.includes('possible')) return 'Possible detection';
    if (lower.includes('insufficient')) return 'Insufficient image resolution';
  }
  return 'Not verified';
}

function normalizeUavCategory(val: unknown): UavBoundingBox['category'] {
  if (typeof val === 'string') {
    const l = val.toLowerCase();
    if (l.includes('person') || l.includes('rooftop') || l.includes('human')) return 'person_on_rooftop';
    if (l.includes('building') || l.includes('house') || l.includes('struct')) return 'building_surrounded';
    if (l.includes('vehicle') || l.includes('car')) return 'vehicle';
    if (l.includes('road')) return 'blocked_road';
  }
  return 'flood_zone';
}

function normalizeOverlayCategory(val: unknown): SatelliteDetectionOverlay['category'] {
  if (typeof val === 'string') {
    const l = val.toLowerCase();
    if (l.includes('building')) return 'Damaged Building';
    if (l.includes('accessible')) return 'Accessible Road';
    if (l.includes('road')) return 'Affected Road';
    if (l.includes('person') || l.includes('rooftop')) return 'Person / Rooftop';
    if (l.includes('vehicle')) return 'Vehicle';
    if (l.includes('settlement')) return 'Isolated Settlement';
    if (l.includes('rescue') || l.includes('priority')) return 'Rescue Priority';
  }
  return 'Flood Extent';
}

function buildDemoVisionFallback(filename: string): VisionAssessmentResult {
  const lower = filename.toLowerCase();
  if (lower.includes('flood') || lower.includes('uav')) {
    return {
      analysisMode: 'Demo Simulation',
      detectedDisasterType: 'Flood',
      severityEstimate: 'Critical',
      severityRationale:
        'DEMO MODE (GEMINI_API_KEY not configured): Simulated flood assessment. Extensive standing floodwater surrounds structures and blocks primary street access.',
      structuralDamageSummary: 'Ground-level perimeters surrounded by floodwater; upper roofs intact.',
      infrastructureImpact: 'Primary street surface submerged and impassable to standard emergency vehicles.',
      recommendedActions: [
        'Deploy swiftwater rescue vessels to isolated structures.',
        'De-energize flooded electrical distribution lines before entry.',
      ],
      confidenceNote:
        'DEMO SIMULATION ONLY: Live Gemini API credentials are not configured on the server.',
      rawObservations: 'Demo simulation mode active.',
    };
  }
  return {
    analysisMode: 'Demo Simulation',
    detectedDisasterType: 'Infrastructure / General Hazard',
    severityEstimate: 'Moderate',
    severityRationale:
      'DEMO MODE (GEMINI_API_KEY not configured): Placeholder simulation generated because no live Gemini API key is configured on the server.',
    structuralDamageSummary: 'Configure GEMINI_API_KEY to analyze uploaded imagery with Gemini Vision.',
    infrastructureImpact: 'Requires live Gemini AI analysis or field inspector review.',
    recommendedActions: ['Configure GEMINI_API_KEY for live multimodal analysis.'],
    confidenceNote: 'DEMO SIMULATION ONLY: Live Gemini API credentials are not configured on the server.',
    rawObservations: `Received file "${filename}".`,
  };
}

function buildDemoUavFallback(imageUrl: string, filename: string): UavRescueAnalysis {
  const isRooftopDemo = filename.includes('uav_rooftop_flood_rescue');
  if (isRooftopDemo) {
    return {
      analysisMode: 'Demo Simulation',
      imageUrl,
      imageFilename: filename,
      resolutionAssessment:
        'DEMO MODE: High-resolution UAV nadir/oblique survey frame (~5 cm/px) sufficient to inspect rooftops, vehicles, and flooded roadways.',
      peopleDetectionSummary:
        'Three unidentifiable figures visible on central flat rooftop surrounded by floodwater (DEMO detection).',
      peopleVerificationStatus: 'Confirmed visual detection',
      isolatedStructuresCount: 14,
      rescuePriorityLevel: 'Critical',
      recommendedActions: [
        'Prioritize boat or helicopter extraction at central flat-roof structure.',
        'Use elevated side corridor only after verifying water depth.',
      ],
      detections: [
        {
          category: 'person_on_rooftop',
          label: 'Stranded Persons on Flat Rooftop (3 individuals)',
          box_2d: [425, 495, 480, 560],
          verification_status: 'Confirmed visual detection',
          notes: 'DEMO DATA: Unidentified figures standing on flat commercial/residential roof.',
        },
        {
          category: 'building_surrounded',
          label: 'Surrounded Flat-Roof Structure',
          box_2d: [395, 450, 595, 612],
          verification_status: 'Confirmed visual detection',
          notes: 'Floodwater surrounds perimeter foundation.',
        },
        {
          category: 'vehicle',
          label: 'Stranded Sedan in Flooded Driveway',
          box_2d: [585, 602, 665, 642],
          verification_status: 'Confirmed visual detection',
          notes: 'Partially submerged passenger vehicle.',
        },
        {
          category: 'blocked_road',
          label: 'Inundated Arterial Street',
          box_2d: [635, 20, 880, 980],
          verification_status: 'Confirmed visual detection',
          notes: 'Roadway completely submerged; impassable to standard vehicles.',
        },
      ],
      disclaimer:
        'DEMO SIMULATION MODE: Illustrative UAV bounding boxes shown because GEMINI_API_KEY is not configured.',
    };
  }

  return {
    analysisMode: 'Demo Simulation',
    imageUrl,
    imageFilename: filename,
    resolutionAssessment: 'DEMO MODE: Configure GEMINI_API_KEY for live UAV bounding-box detection.',
    peopleDetectionSummary: 'Live Gemini Vision required to inspect uploaded UAV imagery.',
    peopleVerificationStatus: 'Not verified',
    isolatedStructuresCount: 0,
    rescuePriorityLevel: 'Moderate',
    recommendedActions: ['Configure GEMINI_API_KEY or perform manual visual inspection.'],
    detections: [],
    disclaimer: 'DEMO SIMULATION MODE: No live vision inference executed.',
  };
}

function computeBboxAreaSqKm(west: number, south: number, east: number, north: number): number {
  const meanLatRad = (((north + south) / 2) * Math.PI) / 180;
  const heightKm = Math.abs(north - south) * 111.32;
  const widthKm = Math.abs(east - west) * 111.32 * Math.cos(meanLatRad);
  return Math.max(0.05, Math.round(heightKm * widthKm * 100) / 100);
}

function buildDemoSatelliteAreaAnalysis(params: {
  latitude: number;
  longitude: number;
  bbox?: [number, number, number, number];
  locationName: string;
  region: string;
  sourceName: string;
  acquisitionDate: string;
}) {
  const nowIso = new Date().toISOString();
  const west = params.bbox ? params.bbox[0] : params.longitude - 0.011;
  const south = params.bbox ? params.bbox[1] : params.latitude - 0.008;
  const east = params.bbox ? params.bbox[2] : params.longitude + 0.011;
  const north = params.bbox ? params.bbox[3] : params.latitude + 0.008;
  const areaSqKm = params.bbox ? computeBboxAreaSqKm(west, south, east, north) : 1.85;
  return {
    analysisMode: 'Demo Simulation' as const,
    title: `AOI Monitoring Candidate — ${params.region}`,
    disasterType: 'Flood' as DisasterType,
    severity: 'High' as SeverityLevel,
    areaSqKm,
    evidenceSummary: `DEMO MODE (Live Gemini unavailable or quota reached): Simulated AOI evaluation at ${params.locationName} using ${params.sourceName} (${params.acquisitionDate}).`,
    aiExplanation:
      'Satellite resolution is insufficient to detect individual people; high-resolution UAV overflight recommended to verify surface damage and access roads.',
    detectedBuildingsCount: 12,
    affectedRoadsCount: 2,
    rescuePriorityLevel: 'High' as SeverityLevel,
    humanDetectionStatus: 'Insufficient image resolution' as DetectionVerificationStatus,
    overlays: [
      {
        id: `AOI-${Date.now()}`,
        category: 'Flood Extent' as const,
        label: `Monitored AOI (${areaSqKm.toFixed(2)} sq km)`,
        latitude: params.latitude,
        longitude: params.longitude,
        verification_status: 'Not verified' as DetectionVerificationStatus,
        confidence: null,
        source: params.sourceName,
        timestamp: nowIso,
        notes: 'DEMO MODE candidate area.',
        polygon: [
          [north, west],
          [north, east],
          [south, east],
          [south, west],
        ] as Array<[number, number]>,
      },
    ],
  };
}
