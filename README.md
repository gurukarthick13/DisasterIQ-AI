# DisasterIQ AI — Satellite & UAV Disaster Monitoring and Emergency Response Platform

DisasterIQ AI is a full-stack satellite and UAV disaster monitoring and emergency operations platform built with React, TypeScript, Tailwind CSS, Express, SQLite (`better-sqlite3`), Leaflet, Recharts, jsPDF, and the `@google/genai` SDK.

## Architecture & Core Capabilities

- `server.ts` — Express server (port 3000) serving REST API endpoints (`/api/*`), safe image upload handling (`multer`), Nominatim geospatial search/reverse-geocoding, Element84 Earth Search STAC queries, automated AOI candidate generation, UAV bounding-box detection, and Vite middleware in development (or `dist/` in production).
- `server/satellite.ts` — SSRF-safe Nominatim geocoding (`searchGeocodePlaces`, `reverseGeocodePoint`), live Element84 Earth Search STAC scene search (`sentinel-2-l2a`, `sentinel-1-grd`, `landsat-c2-l2`), allowlisted STAC preview image fetcher, and transparent ISRO / NRSC Bhuvan authorization check (`ISRO_BHUVAN_TOKEN`).
- `server/db.ts` — SQLite schema initialization (`data/disasteriq.db`), prepared-statement helpers, `incident_candidates` verification queue (`CAND-2026-NNN`), `incidents`, `response_teams`, `rescue_operations`, `resources`, `facilities`, and `image_assessments` seeded with clearly labelled `DEMO DATA`.
- `server/gemini.ts` — Server-side Gemini multimodal (`gemini-4-hydrogen`) integration for satellite AOI change/damage analysis, high-resolution UAV bounding-box rescue detection, map-context Q&A, disaster image damage assessment, incident briefings, and natural-language queries, with an explicit Demo Simulation fallback when `GEMINI_API_KEY` is absent.
- `src/components/` — Seven satellite-first operational modules:
  1. `SatelliteMapExplorer.tsx` — Flagship interactive Leaflet geographical map with Nominatim place search, click-to-read coordinates, 8 toggleable map layers (Satellite imagery, Standard map, Flood-affected areas, Damaged buildings, Affected roads, AI object detections, Rescue-priority locations, Emergency facilities/shelters), 6 imagery sources (Esri World Imagery, NASA GIBS VIIRS date-selectable daily tiles, Sentinel-2 L2A STAC, Sentinel-1 SAR STAC, Landsat C2 L2 STAC, and honest ISRO/NRSC Bhuvan status), before/after date comparison, automated AOI analysis, high-res UAV bounding-box rooftop detection, and AI Map Explorer Assistant.
  2. `CommandCentre.tsx` — Embedded live satellite overview map, Satellite & UAV Monitoring Status panel, prominent **EXPLORE SATELLITE MAP** launch button, Pending Incident Verification Queue, KPIs, risk overview charts, regional summary, and natural-language query bar.
  3. `ImageAssessment.tsx` — Dual-mode AI Image & UAV Lab supporting structural disaster damage reports (with ground-truth verification) and UAV person/rooftop/vehicle/blocked-road bounding-box detection with before/after comparison.
  4. `IncidentManagement.tsx` — Automated satellite/UAV incident candidate approval queue (`Verify & Approve` / `Dismiss`) above the verified incident ledger, CRUD, search/filters, history timeline, and optional manual entry.
  5. `ResponseManagement.tsx` — Rescue operations, response team availability, supply inventory allocation, and emergency contact directory.
  6. `RiskAnalytics.tsx` — Dynamic category frequency, severity distribution, regional impact, historical trends, and supply utilization charts.
  7. `ReportGenerator.tsx` — Incident, AI Assessment, and Statistics reports with CSV export, PDF export, and print layout.

## Setup & Verification

1. **Install Dependencies & Configure Environment**
   - `npm install`
   - Optional environment variables in runtime secrets: `GEMINI_API_KEY` (enables live Gemini multimodal analysis) and `ISRO_BHUVAN_TOKEN` (if authorized for ISRO/NRSC Bhuvan services; otherwise the system explicitly notifies users and uses open Esri, NASA GIBS, and Element84 Earth Search STAC feeds).
2. **Launch Application**
   - Development: `npm run dev` (Express + Vite on `http://localhost:3000`)
   - Production build & start: `npm run build && npm start`
3. **Verification**
   - Type check: `npm run lint`
   - Production bundle: `npm run build`
