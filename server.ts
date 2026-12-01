import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { db, generateNextId, initDatabase, seedDemoData } from './server/db.ts';
import {
  analyzeDisasterImage,
  analyzeSatelliteAreaWithAI,
  analyzeUavRescueImagery,
  answerMapExplorerQuestion,
  GEMINI_MODEL,
  isLiveAiConfigured,
  queryDisasterRecordsWithAI,
  summarizeIncidentWithAI,
} from './server/gemini.ts';
import {
  fetchAllowlistedPreviewImage,
  getIsroBhuvanStatus,
  reverseGeocodePoint,
  searchGeocodePlaces,
  searchSatelliteScenes,
} from './server/satellite.ts';
import type {
  AnalyticsData,
  DashboardSummary,
  EmergencyFacility,
  EmergencyResource,
  Incident,
  IncidentCandidate,
  RescueOperation,
  ResponseTeam,
  SatelliteDetectionOverlay,
} from './src/types.ts';

dotenv.config();
initDatabase();

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'src/assets/images');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file format. Please upload JPG, JPEG, PNG, or WEBP images.'));
    }
  },
});

function detectImageSignature(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

const VALID_TYPES = new Set(['Flood', 'Wildfire', 'Earthquake', 'Landslide', 'Storm', 'Infrastructure', 'Hazmat']);
const VALID_SEVERITIES = new Set(['Critical', 'High', 'Moderate', 'Low']);
const VALID_STATUSES = new Set(['Active', 'Responding', 'Contained', 'Resolved']);
const VALID_TEAM_STATUSES = new Set(['Available', 'Deployed', 'Standby', 'Offline']);
const VALID_OP_STATUSES = new Set(['Pending', 'In Progress', 'Completed', 'Aborted']);
const VALID_OP_PRIORITIES = new Set(['Critical', 'High', 'Routine']);

function getAiStatusPayload() {
  const live = isLiveAiConfigured();
  return {
    liveAiConfigured: live,
    model: GEMINI_MODEL,
    yoloAvailable: false,
    modeLabel: live ? `Live Gemini Vision (${GEMINI_MODEL})` : 'Demo Mode (GEMINI_API_KEY not configured)',
  };
}

function safeParseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function formatCandidateRow(row: Record<string, unknown>): IncidentCandidate {
  return {
    ...(row as unknown as IncidentCandidate),
    detections: safeParseJsonArray<SatelliteDetectionOverlay>(row.detections),
  };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      ai: getAiStatusPayload(),
      isroBhuvan: getIsroBhuvanStatus(),
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json(getAiStatusPayload());
  });

  app.post('/api/system/reset-demo', (_req, res) => {
    try {
      seedDemoData();
      res.json({ ok: true, message: 'Demonstration dataset restored cleanly.' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset demo data' });
    }
  });

  // =========================================================================
  // GEOSPATIAL & SATELLITE INTEGRATION ROUTES
  // =========================================================================

  app.get('/api/geo/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      if (!q.trim()) {
        res.json([]);
        return;
      }
      const places = await searchGeocodePlaces(q);
      res.json(places);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Location search unavailable.' });
    }
  });

  app.get('/api/geo/reverse', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const displayName = await reverseGeocodePoint(lat, lon);
    res.json({ displayName });
  });

  app.get('/api/satellite/sources', (_req, res) => {
    const isro = getIsroBhuvanStatus();
    res.json({
      isroStatus: isro,
      sources: [
        {
          id: 'esri_world_imagery',
          name: 'Esri World Imagery (High-Res Optical)',
          resolution: '0.3m – 15m',
          supportsDateSelection: false,
          liveAccessible: true,
          notes: 'Global high-resolution optical composite tiles.',
        },
        {
          id: 'nasa_gibs_viirs',
          name: 'NASA GIBS VIIRS True Color (Daily)',
          resolution: '~250m – 375m',
          supportsDateSelection: true,
          liveAccessible: true,
          notes: 'Real daily satellite imagery by acquisition date (supports before/after date comparison).',
        },
        {
          id: 'sentinel_2_l2a',
          name: 'Sentinel-2 L2A Optical (STAC)',
          resolution: '10m – 20m',
          supportsDateSelection: true,
          liveAccessible: true,
          notes: 'Multispectral optical scenes with cloud-cover metadata via Earth Search STAC.',
        },
        {
          id: 'sentinel_1_sar',
          name: 'Sentinel-1 SAR Radar (Flood Monitoring)',
          resolution: '10m',
          supportsDateSelection: true,
          liveAccessible: true,
          notes: 'Cloud-penetrating C-band radar ideal for flood monitoring under storm clouds.',
        },
        {
          id: 'landsat_c2_l2',
          name: 'Landsat Collection-2 L2 (STAC)',
          resolution: '30m',
          supportsDateSelection: true,
          liveAccessible: true,
          notes: 'Historical and ongoing USGS/NASA Earth-observation archive.',
        },
        {
          id: 'isro_bhuvan_nrsc',
          name: 'ISRO / NRSC Bhuvan Services',
          resolution: 'Institutional',
          supportsDateSelection: false,
          liveAccessible: isro.connected,
          notes: isro.message,
        },
      ],
    });
  });

  app.post('/api/satellite/scenes', async (req, res) => {
    try {
      const body = req.body ?? {};
      const bbox = Array.isArray(body.bbox) ? body.bbox.map(Number) : null;
      const collection = String(body.collection ?? 'sentinel-2-l2a');
      if (!bbox || bbox.length !== 4) {
        res.status(400).json({ error: 'Valid [west, south, east, north] bbox array is required.' });
        return;
      }
      if (!['sentinel-2-l2a', 'sentinel-1-grd', 'landsat-c2-l2'].includes(collection)) {
        res.status(400).json({ error: 'Unsupported STAC collection.' });
        return;
      }
      const scenes = await searchSatelliteScenes({
        bbox: bbox as [number, number, number, number],
        collection: collection as 'sentinel-2-l2a' | 'sentinel-1-grd' | 'landsat-c2-l2',
        dateFrom: typeof body.dateFrom === 'string' ? body.dateFrom : undefined,
        dateTo: typeof body.dateTo === 'string' ? body.dateTo : undefined,
        limit: 6,
      });
      res.json({ scenes });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to query satellite STAC catalog.' });
    }
  });

  app.post('/api/satellite/analyze-aoi', async (req, res) => {
    try {
      const body = req.body ?? {};
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        res.status(400).json({ error: 'Valid latitude and longitude are required.' });
        return;
      }

      let validBbox: [number, number, number, number] | undefined;
      if (Array.isArray(body.bbox) && body.bbox.length === 4) {
        const nums = body.bbox.map(Number) as [number, number, number, number];
        if (nums.every(Number.isFinite) && nums[0] < nums[2] && nums[1] < nums[3]) {
          validBbox = nums;
        }
      }

      const locationName =
        typeof body.locationName === 'string' && body.locationName.trim()
          ? body.locationName.trim()
          : await reverseGeocodePoint(latitude, longitude);
      const region =
        typeof body.region === 'string' && body.region.trim()
          ? body.region.trim()
          : locationName.split(',').slice(-2).join(', ').trim() || 'Monitored Sector';
      const sourceName = String(body.sourceName ?? 'Esri World Imagery / Satellite').trim();
      const acquisitionDate = String(body.acquisitionDate ?? new Date().toISOString().slice(0, 10)).trim();
      const beforeDate = typeof body.beforeDate === 'string' ? body.beforeDate.trim() : undefined;
      const cloudCoverPct = body.cloudCoverPct !== null && body.cloudCoverPct !== undefined ? Number(body.cloudCoverPct) : null;
      const previewUrl = typeof body.previewUrl === 'string' ? body.previewUrl : null;

      let previewImage: { buffer: Buffer; mimeType: string } | null = null;
      if (previewUrl) {
        previewImage = await fetchAllowlistedPreviewImage(previewUrl);
      }

      const allIncidents = db.prepare('SELECT * FROM incidents').all() as Incident[];
      const nearbyIncidents = allIncidents.filter(
        (i) => Math.abs(i.latitude - latitude) < 0.25 && Math.abs(i.longitude - longitude) < 0.25
      );

      const aiResult = await analyzeSatelliteAreaWithAI({
        latitude,
        longitude,
        bbox: validBbox,
        locationName,
        region,
        sourceName,
        acquisitionDate,
        beforeDate,
        cloudCoverPct,
        previewImage,
        nearbyIncidents,
      });

      const id = generateNextId('incident_candidates', 'CAND-2026');
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO incident_candidates (
          id, title, disaster_type, severity, location_name, region, latitude, longitude,
          affected_radius_m, area_sq_km, source_name, acquisition_date, cloud_cover_pct,
          evidence_summary, ai_explanation, detected_buildings_count, affected_roads_count,
          rescue_priority_level, human_detection_status, verification_status, approved_incident_id,
          detections, is_demo, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Verification', NULL, ?, ?, ?)`
      ).run(
        id,
        aiResult.title,
        aiResult.disasterType,
        aiResult.severity,
        locationName,
        region,
        latitude,
        longitude,
        Math.round(Math.sqrt((aiResult.areaSqKm * 1_000_000) / Math.PI)),
        aiResult.areaSqKm,
        sourceName,
        acquisitionDate,
        cloudCoverPct,
        aiResult.evidenceSummary,
        aiResult.aiExplanation,
        aiResult.detectedBuildingsCount,
        aiResult.affectedRoadsCount,
        aiResult.rescuePriorityLevel,
        aiResult.humanDetectionStatus,
        JSON.stringify(aiResult.overlays),
        aiResult.analysisMode === 'Demo Simulation' ? 1 : 0,
        now
      );

      const created = db.prepare('SELECT * FROM incident_candidates WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json({
        candidate: formatCandidateRow(created),
        analysisMode: aiResult.analysisMode,
        usedLivePreviewImage: Boolean(previewImage),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Satellite AOI analysis failed.' });
    }
  });

  app.post(
    '/api/satellite/analyze-upload',
    upload.fields([
      { name: 'image', maxCount: 1 },
      { name: 'beforeImage', maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const files = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
        const mainFile = files.image?.[0];
        const beforeFile = files.beforeImage?.[0];

        const imageryKind = req.body?.imageryKind === 'drone' ? 'drone' : 'satellite';

        const saveOrResolveImage = (
          fileObj: Express.Multer.File | undefined,
          samplePathRaw: unknown,
          prefix: string
        ): { buffer: Buffer; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; filename: string; url: string } | null => {
          if (fileObj) {
            const detectedMime = detectImageSignature(fileObj.buffer);
            if (!detectedMime) {
              throw new Error('Invalid image file. Upload JPG, PNG, or WEBP.');
            }
            const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
            const storedName = `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
            const destPath = path.resolve(UPLOADS_DIR, storedName);
            if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
              throw new Error('Invalid upload destination.');
            }
            fs.writeFileSync(destPath, fileObj.buffer);
            return {
              buffer: fileObj.buffer,
              mimeType: detectedMime,
              filename: fileObj.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || storedName,
              url: `/uploads/${storedName}`,
            };
          }
          if (typeof samplePathRaw === 'string' && samplePathRaw.trim()) {
            const requestedRel = samplePathRaw.trim().replace(/^\/+/, '');
            const resolvedSample = path.resolve(process.cwd(), requestedRel);
            if (!resolvedSample.startsWith(ASSETS_IMAGES_DIR + path.sep) || !fs.existsSync(resolvedSample)) {
              throw new Error('Invalid sample image path.');
            }
            const buffer = fs.readFileSync(resolvedSample);
            return {
              buffer,
              mimeType: detectImageSignature(buffer) || 'image/jpeg',
              filename: path.basename(resolvedSample),
              url: `/${requestedRel}`,
            };
          }
          return null;
        };

        const primary = saveOrResolveImage(mainFile, req.body?.sampleImagePath, imageryKind);
        if (!primary) {
          res.status(400).json({ error: 'Upload a satellite or drone image (or choose a demo sample).' });
          return;
        }
        const before = saveOrResolveImage(beforeFile, req.body?.sampleBeforePath, `${imageryKind}_before`);

        const latRaw = req.body?.latitude !== undefined && req.body?.latitude !== '' ? Number(req.body.latitude) : NaN;
        const lngRaw = req.body?.longitude !== undefined && req.body?.longitude !== '' ? Number(req.body.longitude) : NaN;
        const hasCoords = Number.isFinite(latRaw) && Number.isFinite(lngRaw);
        const locationName =
          typeof req.body?.locationName === 'string' && req.body.locationName.trim()
            ? req.body.locationName.trim()
            : hasCoords
              ? `${latRaw.toFixed(4)}, ${lngRaw.toFixed(4)}`
              : 'Uploaded Imagery Frame (Ungeoreferenced)';

        if (imageryKind === 'drone') {
          const uav = await analyzeUavRescueImagery(primary.buffer, primary.mimeType, primary.url, primary.filename);
          res.json({
            imageryKind: 'drone',
            analysisMode: uav.analysisMode,
            imageUrl: primary.url,
            imageFilename: primary.filename,
            beforeImageUrl: before?.url || null,
            disasterType: 'Flood',
            severity: uav.rescuePriorityLevel,
            summary: uav.peopleDetectionSummary,
            aiExplanation: uav.resolutionAssessment,
            humanDetectionStatus: uav.peopleVerificationStatus,
            recommendedActions: uav.recommendedActions,
            uavAnalysis: uav,
            candidate: null,
          });
          return;
        }

        // Satellite uploaded image inspection (uses analyzeDisasterImage + optional AOI candidate)
        const vision = await analyzeDisasterImage(primary.buffer, primary.mimeType, primary.filename);
        let createdCandidate: IncidentCandidate | null = null;
        const createCandidate = String(req.body?.createCandidate) === 'true';

        if (createCandidate && hasCoords) {
          let validBbox: [number, number, number, number] | undefined;
          if (typeof req.body?.bbox === 'string') {
            try {
              const arr = JSON.parse(req.body.bbox) as number[];
              if (Array.isArray(arr) && arr.length === 4 && arr.every(Number.isFinite) && arr[0] < arr[2] && arr[1] < arr[3]) {
                validBbox = arr as [number, number, number, number];
              }
            } catch {
              // ignore malformed bbox string
            }
          }
          const region = locationName.split(',').slice(-2).join(', ').trim() || 'Uploaded AOI';
          const allIncidents = db.prepare('SELECT * FROM incidents').all() as Incident[];
          const nearbyIncidents = allIncidents.filter(
            (i) => Math.abs(i.latitude - latRaw) < 0.25 && Math.abs(i.longitude - lngRaw) < 0.25
          );
          const aoiResult = await analyzeSatelliteAreaWithAI({
            latitude: latRaw,
            longitude: lngRaw,
            bbox: validBbox,
            locationName,
            region,
            sourceName: `Uploaded Satellite Imagery (${primary.filename})`,
            acquisitionDate: new Date().toISOString().slice(0, 10),
            cloudCoverPct: null,
            previewImage: { buffer: primary.buffer, mimeType: primary.mimeType },
            nearbyIncidents,
          });
          const id = generateNextId('incident_candidates', 'CAND-2026');
          const now = new Date().toISOString();
          db.prepare(
            `INSERT INTO incident_candidates (
              id, title, disaster_type, severity, location_name, region, latitude, longitude,
              affected_radius_m, area_sq_km, source_name, acquisition_date, cloud_cover_pct,
              evidence_summary, ai_explanation, detected_buildings_count, affected_roads_count,
              rescue_priority_level, human_detection_status, verification_status, approved_incident_id,
              detections, is_demo, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'Insufficient image resolution', 'Pending Verification', NULL, ?, ?, ?)`
          ).run(
            id,
            aoiResult.title,
            aoiResult.disasterType,
            aoiResult.severity,
            locationName,
            region,
            latRaw,
            lngRaw,
            Math.round(Math.sqrt((aoiResult.areaSqKm * 1_000_000) / Math.PI)),
            aoiResult.areaSqKm,
            `Uploaded Satellite (${primary.filename})`,
            now.slice(0, 10),
            vision.structuralDamageSummary,
            vision.severityRationale,
            aoiResult.detectedBuildingsCount,
            aoiResult.affectedRoadsCount,
            aoiResult.rescuePriorityLevel,
            JSON.stringify(aoiResult.overlays),
            vision.analysisMode === 'Demo Simulation' ? 1 : 0,
            now
          );
          const row = db.prepare('SELECT * FROM incident_candidates WHERE id = ?').get(id) as Record<string, unknown>;
          createdCandidate = formatCandidateRow(row);
        }

        const dtypeLower = vision.detectedDisasterType.toLowerCase();
        const mappedType = dtypeLower.includes('fire')
          ? 'Wildfire'
          : dtypeLower.includes('quake')
            ? 'Earthquake'
            : dtypeLower.includes('land')
              ? 'Landslide'
              : dtypeLower.includes('storm')
                ? 'Storm'
                : dtypeLower.includes('hazmat')
                  ? 'Hazmat'
                  : dtypeLower.includes('infra')
                    ? 'Infrastructure'
                    : 'Flood';

        res.json({
          imageryKind: 'satellite',
          analysisMode: vision.analysisMode,
          imageUrl: primary.url,
          imageFilename: primary.filename,
          beforeImageUrl: before?.url || null,
          disasterType: mappedType,
          severity: vision.severityEstimate,
          summary: `${vision.structuralDamageSummary} ${vision.infrastructureImpact}`.trim(),
          aiExplanation: `${vision.severityRationale} ${vision.confidenceNote}`,
          humanDetectionStatus: 'Insufficient image resolution',
          recommendedActions: vision.recommendedActions,
          candidate: createdCandidate,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Uploaded imagery analysis failed.' });
      }
    }
  );

  app.post('/api/satellite/uav-detect', upload.single('image'), async (req, res) => {
    try {
      let imageBuffer: Buffer;
      let mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      let filename: string;
      let imageUrl: string;

      if (req.file) {
        const detectedMime = detectImageSignature(req.file.buffer);
        if (!detectedMime) {
          res.status(400).json({ error: 'Invalid image file. Upload JPG, PNG, or WEBP.' });
          return;
        }
        imageBuffer = req.file.buffer;
        mimeType = detectedMime;
        const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
        const storedName = `uav_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
        const destPath = path.resolve(UPLOADS_DIR, storedName);
        if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }
        fs.writeFileSync(destPath, imageBuffer);
        filename = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || storedName;
        imageUrl = `/uploads/${storedName}`;
      } else if (typeof req.body?.sampleImagePath === 'string') {
        const requestedRel = req.body.sampleImagePath.replace(/^\/+/, '');
        const resolvedSample = path.resolve(process.cwd(), requestedRel);
        if (!resolvedSample.startsWith(ASSETS_IMAGES_DIR + path.sep) || !fs.existsSync(resolvedSample)) {
          res.status(400).json({ error: 'Invalid UAV sample path.' });
          return;
        }
        imageBuffer = fs.readFileSync(resolvedSample);
        mimeType = detectImageSignature(imageBuffer) || 'image/jpeg';
        filename = path.basename(resolvedSample);
        imageUrl = `/${requestedRel}`;
      } else {
        res.status(400).json({ error: 'Upload a UAV/drone image or choose a UAV sample.' });
        return;
      }

      const result = await analyzeUavRescueImagery(imageBuffer, mimeType, imageUrl, filename);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'UAV detection failed.' });
    }
  });

  app.post('/api/satellite/map-assistant', async (req, res) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      if (!question || question.length < 3) {
        res.status(400).json({ error: 'Enter a valid question about the map or satellite detections.' });
        return;
      }
      const aoiContext = req.body?.aoiContext ?? null;
      const candidatesRaw = db.prepare('SELECT * FROM incident_candidates ORDER BY created_at DESC').all() as Array<
        Record<string, unknown>
      >;
      const candidates = candidatesRaw.map(formatCandidateRow);
      const incidents = db.prepare('SELECT * FROM incidents ORDER BY reported_at DESC').all() as Incident[];
      const facilities = db.prepare('SELECT * FROM facilities').all() as EmergencyFacility[];

      const result = await answerMapExplorerQuestion({
        question,
        aoiContext,
        candidates,
        incidents,
        facilities,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Map assistant error.' });
    }
  });

  // =========================================================================
  // AUTOMATED INCIDENT CANDIDATES WORKFLOW
  // =========================================================================

  app.get('/api/candidates', (_req, res) => {
    const rows = db.prepare('SELECT * FROM incident_candidates ORDER BY created_at DESC').all() as Array<
      Record<string, unknown>
    >;
    res.json(rows.map(formatCandidateRow));
  });

  app.post('/api/candidates/:id/approve', (req, res) => {
    const raw = db.prepare('SELECT * FROM incident_candidates WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!raw) {
      res.status(404).json({ error: 'Incident candidate not found.' });
      return;
    }
    const cand = formatCandidateRow(raw);
    if (cand.verification_status === 'Approved' && cand.approved_incident_id) {
      res.status(400).json({ error: 'Candidate is already approved.' });
      return;
    }

    const assignedTeamId = req.body?.assigned_team_id ? String(req.body.assigned_team_id).trim() : null;
    const incId = generateNextId('incidents', 'INC-2026');
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare(
        `INSERT INTO incidents (
          id, title, disaster_type, severity, status, location_name, region,
          latitude, longitude, affected_radius_m, description, assigned_team_id,
          reported_at, updated_at, is_demo, ai_summary
        ) VALUES (?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        incId,
        cand.title,
        cand.disaster_type,
        cand.severity,
        cand.location_name,
        cand.region,
        cand.latitude,
        cand.longitude,
        cand.affected_radius_m,
        `${cand.evidence_summary} [Verified from Satellite/UAV Candidate ${cand.id}; Source: ${cand.source_name}, ${cand.acquisition_date}]`,
        assignedTeamId,
        now,
        now,
        cand.is_demo,
        cand.ai_explanation
      );

      db.prepare(
        'INSERT INTO incident_history (incident_id, action, notes, actor, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(
        incId,
        'Promoted from AI Satellite Candidate',
        `Authorized verification of ${cand.id} (${cand.source_name}, ${cand.area_sq_km} sq km, Human Detection: ${cand.human_detection_status}).`,
        'Authorized Watch Officer',
        now
      );

      db.prepare(
        "UPDATE incident_candidates SET verification_status = 'Approved', approved_incident_id = ? WHERE id = ?"
      ).run(incId, cand.id);
    })();

    const updatedCand = formatCandidateRow(
      db.prepare('SELECT * FROM incident_candidates WHERE id = ?').get(cand.id) as Record<string, unknown>
    );
    const createdInc = db
      .prepare(
        `SELECT i.*, t.name as assigned_team_name
         FROM incidents i
         LEFT JOIN response_teams t ON i.assigned_team_id = t.id
         WHERE i.id = ?`
      )
      .get(incId);

    res.json({ candidate: updatedCand, incident: createdInc });
  });

  app.post('/api/candidates/:id/dismiss', (req, res) => {
    const result = db
      .prepare("UPDATE incident_candidates SET verification_status = 'Dismissed' WHERE id = ?")
      .run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    const updated = formatCandidateRow(
      db.prepare('SELECT * FROM incident_candidates WHERE id = ?').get(req.params.id) as Record<string, unknown>
    );
    res.json(updated);
  });

  app.delete('/api/candidates/:id', (req, res) => {
    const result = db.prepare('DELETE FROM incident_candidates WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // COMMAND CENTRE DASHBOARD (REDESIGNED WITH SATELLITE MONITORING)
  // =========================================================================

  app.get('/api/dashboard', (_req, res) => {
    const incidents = db
      .prepare(
        `SELECT i.*, t.name as assigned_team_name
         FROM incidents i
         LEFT JOIN response_teams t ON i.assigned_team_id = t.id
         ORDER BY i.reported_at DESC`
      )
      .all() as Incident[];

    const candidatesRaw = db.prepare('SELECT * FROM incident_candidates ORDER BY created_at DESC').all() as Array<
      Record<string, unknown>
    >;
    const candidates = candidatesRaw.map(formatCandidateRow);

    const teams = db.prepare('SELECT * FROM response_teams').all() as ResponseTeam[];
    const operations = db
      .prepare(
        `SELECT o.*, i.title as incident_title, t.name as team_name
         FROM rescue_operations o
         LEFT JOIN incidents i ON o.incident_id = i.id
         LEFT JOIN response_teams t ON o.team_id = t.id
         ORDER BY o.started_at DESC`
      )
      .all() as RescueOperation[];
    const resources = db.prepare('SELECT * FROM resources').all() as EmergencyResource[];

    const activeEmergencies = incidents.filter((i) => i.status === 'Active' || i.status === 'Responding').length;
    const criticalIncidents = incidents.filter((i) => i.severity === 'Critical' && i.status !== 'Resolved').length;
    const resolvedIncidents = incidents.filter((i) => i.status === 'Resolved').length;
    const availableTeams = teams.filter((t) => t.status === 'Available').length;
    const activeOperationsCount = operations.filter((o) => o.status === 'Pending' || o.status === 'In Progress').length;
    const lowStockResources = resources.filter((r) => r.status !== 'Adequate').length;

    const pendingCandidates = candidates.filter((c) => c.verification_status === 'Pending Verification');
    const floodAreaSum = candidates
      .filter((c) => c.disaster_type === 'Flood' && c.verification_status !== 'Dismissed')
      .reduce((acc, c) => acc + c.area_sq_km, 0);
    const buildingsTotal = candidates
      .filter((c) => c.verification_status !== 'Dismissed')
      .reduce((acc, c) => acc + c.detected_buildings_count, 0);
    const rescuePrioCount = candidates.filter(
      (c) =>
        c.verification_status !== 'Dismissed' &&
        (c.rescue_priority_level === 'Critical' || c.human_detection_status === 'Confirmed visual detection')
    ).length;

    const typeCounts = new Map<string, number>();
    const sevCounts = new Map<string, number>([
      ['Critical', 0],
      ['High', 0],
      ['Moderate', 0],
      ['Low', 0],
    ]);
    const regionMap = new Map<string, { region: string; total: number; active: number; critical: number }>();

    for (const inc of incidents) {
      typeCounts.set(inc.disaster_type, (typeCounts.get(inc.disaster_type) || 0) + 1);
      sevCounts.set(inc.severity, (sevCounts.get(inc.severity) || 0) + 1);
      const reg = regionMap.get(inc.region) || { region: inc.region, total: 0, active: 0, critical: 0 };
      reg.total += 1;
      if (inc.status === 'Active' || inc.status === 'Responding') reg.active += 1;
      if (inc.severity === 'Critical' && inc.status !== 'Resolved') reg.critical += 1;
      regionMap.set(inc.region, reg);
    }

    const summary: DashboardSummary = {
      kpis: {
        totalIncidents: incidents.length,
        activeEmergencies,
        criticalIncidents,
        resolvedIncidents,
        availableTeams,
        totalTeams: teams.length,
        activeOperations: activeOperationsCount,
        lowStockResources,
      },
      satelliteMonitoring: {
        latestImageryDate: candidates[0]?.acquisition_date || new Date().toISOString().slice(0, 10),
        monitoredAreasCount: candidates.length,
        pendingCandidatesCount: pendingCandidates.length,
        totalCandidatesCount: candidates.length,
        estimatedFloodAreaSqKm: Math.round(floodAreaSum * 100) / 100,
        detectedBuildingsTotal: buildingsTotal,
        rescuePriorityCount: rescuePrioCount,
        isroStatus: getIsroBhuvanStatus().message,
      },
      byDisasterType: Array.from(typeCounts.entries()).map(([type, count]) => ({ type, count })),
      bySeverity: Array.from(sevCounts.entries()).map(([severity, count]) => ({
        severity: severity as Incident['severity'],
        count,
      })),
      byRegion: Array.from(regionMap.values()).sort((a, b) => b.total - a.total),
      recentIncidents: incidents.slice(0, 6),
      pendingCandidates: pendingCandidates.slice(0, 5),
      activeOperations: operations.filter((o) => o.status === 'Pending' || o.status === 'In Progress').slice(0, 5),
      aiStatus: getAiStatusPayload(),
    };

    res.json(summary);
  });

  // =========================================================================
  // EXISTING INCIDENTS, TEAMS, OPERATIONS, RESOURCES, FACILITIES, ASSESSMENTS
  // =========================================================================

  app.get('/api/incidents', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const type = typeof req.query.type === 'string' ? req.query.type : '';
    const severity = typeof req.query.severity === 'string' ? req.query.severity : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';

    let rows = db
      .prepare(
        `SELECT i.*, t.name as assigned_team_name
         FROM incidents i
         LEFT JOIN response_teams t ON i.assigned_team_id = t.id
         ORDER BY i.reported_at DESC`
      )
      .all() as Incident[];

    if (search) {
      rows = rows.filter(
        (r) =>
          r.id.toLowerCase().includes(search) ||
          r.title.toLowerCase().includes(search) ||
          r.location_name.toLowerCase().includes(search) ||
          r.region.toLowerCase().includes(search) ||
          r.description.toLowerCase().includes(search)
      );
    }
    if (type && type !== 'All') rows = rows.filter((r) => r.disaster_type === type);
    if (severity && severity !== 'All') rows = rows.filter((r) => r.severity === severity);
    if (status && status !== 'All') rows = rows.filter((r) => r.status === status);

    res.json(rows);
  });

  app.get('/api/incidents/:id', (req, res) => {
    const incident = db
      .prepare(
        `SELECT i.*, t.name as assigned_team_name
         FROM incidents i
         LEFT JOIN response_teams t ON i.assigned_team_id = t.id
         WHERE i.id = ?`
      )
      .get(req.params.id) as Incident | undefined;

    if (!incident) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }

    const history = db
      .prepare('SELECT * FROM incident_history WHERE incident_id = ? ORDER BY created_at DESC')
      .all(req.params.id);

    res.json({ incident, history });
  });

  app.post('/api/incidents', (req, res) => {
    const body = req.body ?? {};
    const title = String(body.title ?? '').trim();
    const disaster_type = String(body.disaster_type ?? '').trim();
    const severity = String(body.severity ?? '').trim();
    const status = String(body.status ?? 'Active').trim();
    const location_name = String(body.location_name ?? '').trim();
    const region = String(body.region ?? '').trim();
    const description = String(body.description ?? '').trim();
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const affected_radius_m = Number(body.affected_radius_m || 500);
    const assigned_team_id = body.assigned_team_id ? String(body.assigned_team_id).trim() : null;
    const reported_at = body.reported_at ? String(body.reported_at) : new Date().toISOString();

    if (!title || title.length < 3) {
      res.status(400).json({ error: 'Incident title must be at least 3 characters.' });
      return;
    }
    if (!VALID_TYPES.has(disaster_type)) {
      res.status(400).json({ error: 'Invalid disaster type.' });
      return;
    }
    if (!VALID_SEVERITIES.has(severity)) {
      res.status(400).json({ error: 'Invalid severity level.' });
      return;
    }
    if (!VALID_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid incident status.' });
      return;
    }
    if (!location_name || !region) {
      res.status(400).json({ error: 'Location name and region are required.' });
      return;
    }
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      res.status(400).json({ error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required.' });
      return;
    }
    if (!description || description.length < 5) {
      res.status(400).json({ error: 'Incident description is required.' });
      return;
    }

    if (assigned_team_id) {
      const teamExists = db.prepare('SELECT id FROM response_teams WHERE id = ?').get(assigned_team_id);
      if (!teamExists) {
        res.status(400).json({ error: 'Selected response team does not exist.' });
        return;
      }
    }

    const id = generateNextId('incidents', 'INC-2026');
    const now = new Date().toISOString();

    const insertTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO incidents (
          id, title, disaster_type, severity, status, location_name, region,
          latitude, longitude, affected_radius_m, description, assigned_team_id,
          reported_at, updated_at, is_demo, ai_summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)`
      ).run(
        id,
        title,
        disaster_type,
        severity,
        status,
        location_name,
        region,
        latitude,
        longitude,
        Math.max(100, Math.min(25000, Math.round(affected_radius_m))),
        description,
        assigned_team_id,
        reported_at,
        now
      );

      db.prepare(
        'INSERT INTO incident_history (incident_id, action, notes, actor, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(id, 'Incident Registered', `Logged ${severity} ${disaster_type} incident at ${location_name}.`, 'Command Operator', now);

      if (assigned_team_id) {
        db.prepare("UPDATE response_teams SET status = 'Deployed' WHERE id = ? AND status = 'Available'").run(assigned_team_id);
        db.prepare(
          'INSERT INTO incident_history (incident_id, action, notes, actor, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run(id, 'Team Assigned', `Assigned response unit ${assigned_team_id}.`, 'Command Operator', now);
      }
    });

    insertTx();

    const created = db
      .prepare(
        `SELECT i.*, t.name as assigned_team_name
         FROM incidents i
         LEFT JOIN response_teams t ON i.assigned_team_id = t.id
         WHERE i.id = ?`
      )
      .get(id);
    res.status(201).json(created);
  });

  app.patch('/api/incidents/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id) as Incident | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }

    const body = req.body ?? {};
    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    const disaster_type = body.disaster_type !== undefined ? String(body.disaster_type).trim() : existing.disaster_type;
    const severity = body.severity !== undefined ? String(body.severity).trim() : existing.severity;
    const status = body.status !== undefined ? String(body.status).trim() : existing.status;
    const location_name = body.location_name !== undefined ? String(body.location_name).trim() : existing.location_name;
    const region = body.region !== undefined ? String(body.region).trim() : existing.region;
    const description = body.description !== undefined ? String(body.description).trim() : existing.description;
    const assigned_team_id =
      body.assigned_team_id !== undefined
        ? body.assigned_team_id
          ? String(body.assigned_team_id).trim()
          : null
        : existing.assigned_team_id;
    const latitude = body.latitude !== undefined ? Number(body.latitude) : existing.latitude;
    const longitude = body.longitude !== undefined ? Number(body.longitude) : existing.longitude;
    const affected_radius_m =
      body.affected_radius_m !== undefined ? Number(body.affected_radius_m) : existing.affected_radius_m;
    const reported_at = body.reported_at !== undefined ? String(body.reported_at) : existing.reported_at;

    if (!title || !VALID_TYPES.has(disaster_type) || !VALID_SEVERITIES.has(severity) || !VALID_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid incident fields provided.' });
      return;
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      res.status(400).json({ error: 'Invalid coordinates.' });
      return;
    }

    const now = new Date().toISOString();
    const updateTx = db.transaction(() => {
      db.prepare(
        `UPDATE incidents
         SET title = ?, disaster_type = ?, severity = ?, status = ?, location_name = ?, region = ?,
             latitude = ?, longitude = ?, affected_radius_m = ?, description = ?, assigned_team_id = ?, reported_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        title,
        disaster_type,
        severity,
        status,
        location_name,
        region,
        latitude,
        longitude,
        Math.max(100, Math.min(25000, Math.round(affected_radius_m))),
        description,
        assigned_team_id,
        reported_at,
        now,
        req.params.id
      );

      const changes: string[] = [];
      if (status !== existing.status) changes.push(`Status changed ${existing.status} -> ${status}`);
      if (severity !== existing.severity) changes.push(`Severity changed ${existing.severity} -> ${severity}`);
      if (assigned_team_id !== existing.assigned_team_id) {
        changes.push(`Assigned team updated to ${assigned_team_id || 'Unassigned'}`);
      }
      const note = body.update_note ? String(body.update_note).trim() : changes.join('; ') || 'Record details updated.';

      db.prepare(
        'INSERT INTO incident_history (incident_id, action, notes, actor, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(req.params.id, 'Incident Updated', note, 'Command Operator', now);
    });

    updateTx();

    const updated = db
      .prepare(
        `SELECT i.*, t.name as assigned_team_name
         FROM incidents i
         LEFT JOIN response_teams t ON i.assigned_team_id = t.id
         WHERE i.id = ?`
      )
      .get(req.params.id);
    res.json(updated);
  });

  app.delete('/api/incidents/:id', (req, res) => {
    const result = db.prepare('DELETE FROM incidents WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }
    res.json({ ok: true, id: req.params.id });
  });

  app.get('/api/teams', (_req, res) => {
    res.json(db.prepare('SELECT * FROM response_teams ORDER BY id ASC').all());
  });

  app.post('/api/teams', (req, res) => {
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim();
    const unit_type = String(body.unit_type ?? '').trim();
    const status = String(body.status ?? 'Available').trim();
    const personnel_count = Number(body.personnel_count || 6);
    const base_location = String(body.base_location ?? '').trim();
    const latitude = Number(body.latitude ?? 47.6062);
    const longitude = Number(body.longitude ?? -122.3321);
    const contact_phone = String(body.contact_phone ?? '').trim();
    const contact_radio = String(body.contact_radio ?? '').trim();
    const lead_officer = String(body.lead_officer ?? '').trim();

    if (!name || !unit_type || !base_location || !contact_phone || !lead_officer) {
      res.status(400).json({ error: 'Team name, unit type, base location, phone, and lead officer are required.' });
      return;
    }
    if (!VALID_TEAM_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid team status.' });
      return;
    }

    const id = generateNextId('response_teams', 'TEAM');
    db.prepare(
      `INSERT INTO response_teams (id, name, unit_type, status, personnel_count, base_location, latitude, longitude, contact_phone, contact_radio, lead_officer, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
      id,
      name,
      unit_type,
      status,
      Math.max(1, Math.round(personnel_count)),
      base_location,
      latitude,
      longitude,
      contact_phone,
      contact_radio || 'CH-01',
      lead_officer
    );

    res.status(201).json(db.prepare('SELECT * FROM response_teams WHERE id = ?').get(id));
  });

  app.patch('/api/teams/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM response_teams WHERE id = ?').get(req.params.id) as ResponseTeam | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Team not found' });
      return;
    }
    const status = req.body?.status !== undefined ? String(req.body.status).trim() : existing.status;
    if (!VALID_TEAM_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid team status.' });
      return;
    }
    const personnel_count =
      req.body?.personnel_count !== undefined ? Math.max(1, Math.round(Number(req.body.personnel_count))) : existing.personnel_count;

    db.prepare('UPDATE response_teams SET status = ?, personnel_count = ? WHERE id = ?').run(status, personnel_count, req.params.id);
    res.json(db.prepare('SELECT * FROM response_teams WHERE id = ?').get(req.params.id));
  });

  app.get('/api/operations', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT o.*, i.title as incident_title, t.name as team_name
         FROM rescue_operations o
         LEFT JOIN incidents i ON o.incident_id = i.id
         LEFT JOIN response_teams t ON o.team_id = t.id
         ORDER BY o.started_at DESC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/operations', (req, res) => {
    const body = req.body ?? {};
    const operation_name = String(body.operation_name ?? '').trim();
    const incident_id = body.incident_id ? String(body.incident_id).trim() : null;
    const team_id = body.team_id ? String(body.team_id).trim() : null;
    const priority = String(body.priority ?? 'High').trim();
    const status = String(body.status ?? 'Pending').trim();
    const assigned_resources = String(body.assigned_resources ?? 'Standard Field Kit').trim();
    const notes = String(body.notes ?? '').trim();

    if (!operation_name || !VALID_OP_PRIORITIES.has(priority) || !VALID_OP_STATUSES.has(status)) {
      res.status(400).json({ error: 'Valid operation name, priority, and status are required.' });
      return;
    }

    const id = generateNextId('rescue_operations', 'OPS-2026');
    const now = new Date().toISOString();
    const completed_at = status === 'Completed' ? now : null;

    db.transaction(() => {
      db.prepare(
        `INSERT INTO rescue_operations (id, incident_id, team_id, operation_name, priority, status, assigned_resources, notes, started_at, completed_at, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(id, incident_id, team_id, operation_name, priority, status, assigned_resources, notes || 'Operation registered.', now, completed_at);

      if (team_id && status === 'In Progress') {
        db.prepare("UPDATE response_teams SET status = 'Deployed' WHERE id = ?").run(team_id);
      }
      if (incident_id) {
        db.prepare(
          'INSERT INTO incident_history (incident_id, action, notes, actor, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run(incident_id, 'Operation Registered', `${id}: ${operation_name} (${status})`, 'Response Coordinator', now);
      }
    })();

    const created = db
      .prepare(
        `SELECT o.*, i.title as incident_title, t.name as team_name
         FROM rescue_operations o
         LEFT JOIN incidents i ON o.incident_id = i.id
         LEFT JOIN response_teams t ON o.team_id = t.id
         WHERE o.id = ?`
      )
      .get(id);
    res.status(201).json(created);
  });

  app.patch('/api/operations/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM rescue_operations WHERE id = ?').get(req.params.id) as RescueOperation | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Operation not found' });
      return;
    }
    const status = req.body?.status !== undefined ? String(req.body.status).trim() : existing.status;
    if (!VALID_OP_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid operation status.' });
      return;
    }
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : existing.notes;
    const completed_at = status === 'Completed' ? new Date().toISOString() : status === 'In Progress' || status === 'Pending' ? null : existing.completed_at;

    db.prepare('UPDATE rescue_operations SET status = ?, notes = ?, completed_at = ? WHERE id = ?').run(
      status,
      notes,
      completed_at,
      req.params.id
    );

    const updated = db
      .prepare(
        `SELECT o.*, i.title as incident_title, t.name as team_name
         FROM rescue_operations o
         LEFT JOIN incidents i ON o.incident_id = i.id
         LEFT JOIN response_teams t ON o.team_id = t.id
         WHERE o.id = ?`
      )
      .get(req.params.id);
    res.json(updated);
  });

  app.delete('/api/operations/:id', (req, res) => {
    const result = db.prepare('DELETE FROM rescue_operations WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Operation not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/resources', (_req, res) => {
    res.json(db.prepare('SELECT * FROM resources ORDER BY id ASC').all());
  });

  app.post('/api/resources', (req, res) => {
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim();
    const category = String(body.category ?? '').trim();
    const quantity_total = Math.max(1, Math.round(Number(body.quantity_total || 10)));
    const quantity_allocated = Math.max(0, Math.min(quantity_total, Math.round(Number(body.quantity_allocated || 0))));
    const unit = String(body.unit ?? 'units').trim();
    const depot_location = String(body.depot_location ?? '').trim();

    if (!name || !category || !depot_location) {
      res.status(400).json({ error: 'Resource name, category, and depot location are required.' });
      return;
    }

    const available = quantity_total - quantity_allocated;
    const status = available <= 0 ? 'Depleted' : available / quantity_total <= 0.25 ? 'Low Stock' : 'Adequate';
    const id = generateNextId('resources', 'RES');
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO resources (id, name, category, quantity_total, quantity_allocated, unit, depot_location, status, updated_at, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(id, name, category, quantity_total, quantity_allocated, unit, depot_location, status, now);

    res.status(201).json(db.prepare('SELECT * FROM resources WHERE id = ?').get(id));
  });

  app.patch('/api/resources/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM resources WHERE id = ?').get(req.params.id) as EmergencyResource | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Resource not found' });
      return;
    }

    const quantity_total =
      req.body?.quantity_total !== undefined ? Math.max(1, Math.round(Number(req.body.quantity_total))) : existing.quantity_total;
    const quantity_allocated =
      req.body?.quantity_allocated !== undefined
        ? Math.max(0, Math.min(quantity_total, Math.round(Number(req.body.quantity_allocated))))
        : Math.min(quantity_total, existing.quantity_allocated);

    const available = quantity_total - quantity_allocated;
    const status = available <= 0 ? 'Depleted' : available / quantity_total <= 0.25 ? 'Low Stock' : 'Adequate';
    const now = new Date().toISOString();

    db.prepare('UPDATE resources SET quantity_total = ?, quantity_allocated = ?, status = ?, updated_at = ? WHERE id = ?').run(
      quantity_total,
      quantity_allocated,
      status,
      now,
      req.params.id
    );

    res.json(db.prepare('SELECT * FROM resources WHERE id = ?').get(req.params.id));
  });

  app.get('/api/facilities', (_req, res) => {
    res.json(db.prepare('SELECT * FROM facilities ORDER BY id ASC').all());
  });

  app.get('/api/assessments', (_req, res) => {
    const rows = db.prepare('SELECT * FROM image_assessments ORDER BY created_at DESC').all() as Array<
      Record<string, unknown>
    >;
    res.json(
      rows.map((row) => ({
        ...row,
        recommended_actions: safeParseJsonArray<string>(row.recommended_actions),
      }))
    );
  });

  app.post('/api/ai/assess-image', upload.single('image'), async (req, res) => {
    try {
      let imageBuffer: Buffer;
      let mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      let filename: string;
      let imageUrl: string;
      let sourceType: 'Upload' | 'Demo Sample';

      if (req.file) {
        const detectedMime = detectImageSignature(req.file.buffer);
        if (!detectedMime) {
          res.status(400).json({ error: 'Invalid or corrupted image file. Only genuine JPG, PNG, or WEBP images are accepted.' });
          return;
        }
        imageBuffer = req.file.buffer;
        mimeType = detectedMime;
        const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
        const storedName = `assessment_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
        const destPath = path.resolve(UPLOADS_DIR, storedName);
        if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }
        fs.writeFileSync(destPath, imageBuffer);
        filename = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || storedName;
        imageUrl = `/uploads/${storedName}`;
        sourceType = 'Upload';
      } else if (typeof req.body?.sampleImagePath === 'string') {
        const requestedRel = req.body.sampleImagePath.replace(/^\/+/, '');
        const resolvedSample = path.resolve(process.cwd(), requestedRel);
        if (!resolvedSample.startsWith(ASSETS_IMAGES_DIR + path.sep) || !fs.existsSync(resolvedSample)) {
          res.status(400).json({ error: 'Invalid sample image path.' });
          return;
        }
        imageBuffer = fs.readFileSync(resolvedSample);
        mimeType = detectImageSignature(imageBuffer) || 'image/jpeg';
        filename = path.basename(resolvedSample);
        imageUrl = `/${requestedRel}`;
        sourceType = 'Demo Sample';
      } else {
        res.status(400).json({ error: 'Please upload an image file (JPG, PNG, WEBP) or select a sample scenario.' });
        return;
      }

      const result = await analyzeDisasterImage(imageBuffer, mimeType, filename);

      res.json({
        preview: {
          image_filename: filename,
          image_url: imageUrl,
          source_type: sourceType,
          analysis_mode: result.analysisMode,
          detected_disaster_type: result.detectedDisasterType,
          severity_estimate: result.severityEstimate,
          severity_rationale: result.severityRationale,
          structural_damage_summary: result.structuralDamageSummary,
          infrastructure_impact: result.infrastructureImpact,
          recommended_actions: result.recommendedActions,
          confidence_note: result.confidenceNote,
          raw_observations: result.rawObservations,
        },
        aiStatus: getAiStatusPayload(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Image analysis failed.' });
    }
  });

  app.post('/api/assessments', (req, res) => {
    const body = req.body ?? {};
    const image_filename = String(body.image_filename ?? '').trim();
    const image_url = String(body.image_url ?? '').trim();
    const source_type = body.source_type === 'Demo Sample' ? 'Demo Sample' : 'Upload';
    const analysis_mode = body.analysis_mode === 'Live Gemini AI' ? 'Live Gemini AI' : 'Demo Simulation';
    const detected_disaster_type = String(body.detected_disaster_type ?? '').trim();
    const severity_estimate = String(body.severity_estimate ?? 'Moderate').trim();
    const severity_rationale = String(body.severity_rationale ?? '').trim();
    const structural_damage_summary = String(body.structural_damage_summary ?? '').trim();
    const infrastructure_impact = String(body.infrastructure_impact ?? '').trim();
    const recommended_actions = Array.isArray(body.recommended_actions)
      ? body.recommended_actions.map((a: unknown) => String(a))
      : [];
    const confidence_note = String(body.confidence_note ?? '').trim();
    const raw_observations = String(body.raw_observations ?? '').trim();
    const incident_id = body.incident_id ? String(body.incident_id).trim() : null;

    if (!image_filename || !image_url || !detected_disaster_type || !VALID_SEVERITIES.has(severity_estimate)) {
      res.status(400).json({ error: 'Complete assessment fields are required to save.' });
      return;
    }

    const id = generateNextId('image_assessments', 'ASM-2026');
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO image_assessments (
        id, incident_id, image_filename, image_url, source_type, analysis_mode,
        detected_disaster_type, severity_estimate, severity_rationale,
        structural_damage_summary, infrastructure_impact, recommended_actions,
        confidence_note, raw_observations, ground_truth_verified, verified_notes, created_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
    ).run(
      id,
      incident_id,
      image_filename,
      image_url,
      source_type,
      analysis_mode,
      detected_disaster_type,
      severity_estimate,
      severity_rationale,
      structural_damage_summary,
      infrastructure_impact,
      JSON.stringify(recommended_actions),
      confidence_note,
      raw_observations,
      now,
      source_type === 'Demo Sample' ? 1 : 0
    );

    const created = db.prepare('SELECT * FROM image_assessments WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      ...created,
      recommended_actions: safeParseJsonArray<string>(created.recommended_actions),
    });
  });

  app.patch('/api/assessments/:id/verify', (req, res) => {
    const existing = db.prepare('SELECT * FROM image_assessments WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Assessment not found' });
      return;
    }
    const verified = req.body?.ground_truth_verified ? 1 : 0;
    const verified_notes = req.body?.verified_notes ? String(req.body.verified_notes).trim() : null;

    db.prepare('UPDATE image_assessments SET ground_truth_verified = ?, verified_notes = ? WHERE id = ?').run(
      verified,
      verified_notes,
      req.params.id
    );

    const updated = db.prepare('SELECT * FROM image_assessments WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({
      ...updated,
      recommended_actions: safeParseJsonArray<string>(updated.recommended_actions),
    });
  });

  app.delete('/api/assessments/:id', (req, res) => {
    const result = db.prepare('DELETE FROM image_assessments WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Assessment not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/ai/summarize-incident', async (req, res) => {
    try {
      const incidentId = String(req.body?.incidentId ?? '').trim();
      const incident = db
        .prepare(
          `SELECT i.*, t.name as assigned_team_name
           FROM incidents i
           LEFT JOIN response_teams t ON i.assigned_team_id = t.id
           WHERE i.id = ?`
        )
        .get(incidentId) as Incident | undefined;

      if (!incident) {
        res.status(404).json({ error: 'Incident not found.' });
        return;
      }
      const ops = db
        .prepare('SELECT * FROM rescue_operations WHERE incident_id = ?')
        .all(incidentId) as RescueOperation[];

      const result = await summarizeIncidentWithAI(incident, ops);
      db.prepare('UPDATE incidents SET ai_summary = ? WHERE id = ?').run(result.summary, incidentId);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to summarize incident.' });
    }
  });

  app.post('/api/ai/query', async (req, res) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      if (!question || question.length < 3) {
        res.status(400).json({ error: 'Please enter a valid operational question.' });
        return;
      }

      const incidents = db
        .prepare(
          `SELECT i.*, t.name as assigned_team_name
           FROM incidents i
           LEFT JOIN response_teams t ON i.assigned_team_id = t.id`
        )
        .all() as Incident[];
      const teams = db.prepare('SELECT * FROM response_teams').all() as ResponseTeam[];
      const operations = db.prepare('SELECT * FROM rescue_operations').all() as RescueOperation[];
      const resources = db.prepare('SELECT * FROM resources').all() as EmergencyResource[];

      const result = await queryDisasterRecordsWithAI(question, { incidents, teams, operations, resources });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Query failed.' });
    }
  });

  app.get('/api/analytics', (_req, res) => {
    const incidents = db.prepare('SELECT * FROM incidents ORDER BY reported_at ASC').all() as Incident[];
    const operations = db.prepare('SELECT * FROM rescue_operations').all() as RescueOperation[];
    const teams = db.prepare('SELECT * FROM response_teams').all() as ResponseTeam[];
    const resources = db.prepare('SELECT * FROM resources').all() as EmergencyResource[];

    const typeMap = new Map<string, { type: string; count: number; critical: number }>();
    const sevMap = new Map<string, number>([
      ['Critical', 0],
      ['High', 0],
      ['Moderate', 0],
      ['Low', 0],
    ]);
    const locMap = new Map<
      string,
      { region: string; total: number; active: number; resolved: number; radiusSum: number }
    >();
    const dateMap = new Map<string, { date: string; incidents: number; criticalOrHigh: number }>();

    for (const inc of incidents) {
      const t = typeMap.get(inc.disaster_type) || { type: inc.disaster_type, count: 0, critical: 0 };
      t.count += 1;
      if (inc.severity === 'Critical') t.critical += 1;
      typeMap.set(inc.disaster_type, t);

      sevMap.set(inc.severity, (sevMap.get(inc.severity) || 0) + 1);

      const l = locMap.get(inc.region) || { region: inc.region, total: 0, active: 0, resolved: 0, radiusSum: 0 };
      l.total += 1;
      if (inc.status === 'Resolved') l.resolved += 1;
      else l.active += 1;
      l.radiusSum += inc.affected_radius_m;
      locMap.set(inc.region, l);

      const day = inc.reported_at.slice(0, 10);
      const d = dateMap.get(day) || { date: day, incidents: 0, criticalOrHigh: 0 };
      d.incidents += 1;
      if (inc.severity === 'Critical' || inc.severity === 'High') d.criticalOrHigh += 1;
      dateMap.set(day, d);
    }

    const opCounts = {
      pending: operations.filter((o) => o.status === 'Pending').length,
      inProgress: operations.filter((o) => o.status === 'In Progress').length,
      completed: operations.filter((o) => o.status === 'Completed').length,
      aborted: operations.filter((o) => o.status === 'Aborted').length,
    };
    const totalOps = operations.length || 1;

    const teamStatusMap = new Map<string, { status: string; count: number; personnel: number }>();
    for (const tm of teams) {
      const entry = teamStatusMap.get(tm.status) || { status: tm.status, count: 0, personnel: 0 };
      entry.count += 1;
      entry.personnel += tm.personnel_count;
      teamStatusMap.set(tm.status, entry);
    }

    const analytics: AnalyticsData = {
      frequencyByType: Array.from(typeMap.values()).sort((a, b) => b.count - a.count),
      severityDistribution: Array.from(sevMap.entries()).map(([severity, count]) => ({ severity, count })),
      locationAnalysis: Array.from(locMap.values())
        .map((l) => ({
          region: l.region,
          total: l.total,
          active: l.active,
          resolved: l.resolved,
          avgRadiusM: Math.round(l.radiusSum / l.total),
        }))
        .sort((a, b) => b.total - a.total),
      timelineTrends: Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      operationPerformance: {
        ...opCounts,
        completionRatePct: Math.round((opCounts.completed / totalOps) * 100),
      },
      teamReadiness: Array.from(teamStatusMap.values()),
      resourceUtilization: resources.map((r) => ({
        name: r.name,
        category: r.category,
        allocated: r.quantity_allocated,
        available: Math.max(0, r.quantity_total - r.quantity_allocated),
        utilizationPct: Math.round((r.quantity_allocated / Math.max(1, r.quantity_total)) * 100),
        status: r.status,
      })),
    };

    res.json(analytics);
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DisasterIQ AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DisasterIQ AI server:', err);
  process.exit(1);
});
