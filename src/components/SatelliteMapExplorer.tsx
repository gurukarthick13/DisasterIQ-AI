import L from 'leaflet';
import {
  Camera,
  CheckCircle2,
  Cloud,
  Crosshair,
  Download,
  Eye,
  Layers,
  LocateFixed,
  MessageSquare,
  Minus,
  Plus,
  Radar,
  Satellite,
  Search,
  Send,
  SplitSquareHorizontal,
  SquareDashedMousePointer,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from '../lib/api.ts';
import { formatDateTime, getSeverityColor, getSeverityTextClass } from '../lib/statusStyles.ts';
import type {
  EmergencyFacility,
  GeocodedPlace,
  Incident,
  IncidentCandidate,
  ResponseTeam,
  SatelliteDetectionOverlay,
  SatelliteScene,
  SatelliteSourceId,
  SatelliteUploadAnalysis,
} from '../types.ts';

interface SatelliteMapExplorerProps {
  incidents: Incident[];
  candidates: IncidentCandidate[];
  facilities: EmergencyFacility[];
  teams: ResponseTeam[];
  focusIncidentId: string | null;
  focusCandidateId?: string | null;
  onDataChanged: () => void;
  onOpenIncident: (incident: Incident) => void;
}

const REGION_QUICK_JUMPS = [
  { label: 'Demo Grid: Seattle / Duwamish', lat: 47.545, lng: -122.26, zoom: 11 },
  { label: 'Chennai Coastal Basin, IN', lat: 13.0674, lng: 80.2376, zoom: 11 },
  { label: 'Wayanad Hills, Kerala, IN', lat: 11.6854, lng: 76.132, zoom: 11 },
  { label: 'Guwahati / Brahmaputra, IN', lat: 26.1445, lng: 91.7362, zoom: 11 },
  { label: 'Houston Ship Channel, US', lat: 29.7499, lng: -95.2764, zoom: 11 },
];

const UAV_DEMO_SAMPLES = {
  postFlood: '/src/assets/images/uav_rooftop_flood_rescue_1796105421238.jpg',
  preBaseline: '/src/assets/images/uav_pre_disaster_baseline_1796105421767.jpg',
};

const SAT_DEMO_SAMPLES = [
  {
    label: 'Urban Flash Flood (Demo)',
    path: '/src/assets/images/sample_flood_damage_1796103907306.jpg',
  },
  {
    label: 'Hillside Wildfire Smoke (Demo)',
    path: '/src/assets/images/sample_wildfire_smoke_1796103908153.jpg',
  },
  {
    label: 'Earthquake Structural Damage (Demo)',
    path: '/src/assets/images/sample_earthquake_rubble_1796103908661.jpg',
  },
];

const SOURCE_OPTIONS: Array<{ id: SatelliteSourceId; label: string; resolution: string; attribution: string }> = [
  {
    id: 'esri_world_imagery',
    label: 'Esri World Imagery (High-Res Optical)',
    resolution: '0.3m – 15m optical mosaic',
    attribution: 'Esri, Maxar, Earthstar Geographics',
  },
  {
    id: 'nasa_gibs_viirs',
    label: 'NASA GIBS VIIRS True Color (Date-Selectable)',
    resolution: '~250m – 375m daily swath',
    attribution: 'NASA EOSDIS GIBS',
  },
  {
    id: 'sentinel_2_l2a',
    label: 'Sentinel-2 L2A Optical (STAC Catalog)',
    resolution: '10m – 20m multispectral',
    attribution: 'Copernicus Sentinel-2 / Earth Search STAC',
  },
  {
    id: 'sentinel_1_sar',
    label: 'Sentinel-1 SAR Radar (Flood Monitoring)',
    resolution: '10m C-band SAR',
    attribution: 'Copernicus Sentinel-1 / Earth Search STAC',
  },
  {
    id: 'landsat_c2_l2',
    label: 'Landsat Collection-2 L2 (STAC Catalog)',
    resolution: '30m optical/thermal',
    attribution: 'USGS / NASA Landsat C2',
  },
  {
    id: 'isro_bhuvan_nrsc',
    label: 'ISRO / NRSC Bhuvan (Auth Check)',
    resolution: 'Institutional (token required)',
    attribution: 'ISRO / NRSC Bhuvan',
  },
];

function computeBoxAreaSqKm(bbox: [number, number, number, number]): number {
  const [west, south, east, north] = bbox;
  const meanLatRad = (((north + south) / 2) * Math.PI) / 180;
  const heightKm = Math.abs(north - south) * 111.32;
  const widthKm = Math.abs(east - west) * 111.32 * Math.cos(meanLatRad);
  return Math.max(0.05, Math.round(heightKm * widthKm * 100) / 100);
}

function latLngToGibsTile(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function SatelliteMapExplorer({
  incidents,
  candidates,
  facilities,
  teams: _teams,
  focusIncidentId,
  focusCandidateId,
  onDataChanged,
  onOpenIncident,
}: SatelliteMapExplorerProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const baseSatLayerRef = useRef<L.TileLayer | null>(null);
  const baseGeoLayerRef = useRef<L.TileLayer | null>(null);
  const gibsLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const drawRectRef = useRef<L.Rectangle | null>(null);
  const drawStartRef = useRef<L.LatLng | null>(null);

  // Layer visibility controls (all 8 requested layers)
  const [layerSatellite, setLayerSatellite] = useState(true);
  const [layerStandardMap, setLayerStandardMap] = useState(false);
  const [layerFloodAreas, setLayerFloodAreas] = useState(true);
  const [layerDamagedBuildings, setLayerDamagedBuildings] = useState(true);
  const [layerAffectedRoads, setLayerAffectedRoads] = useState(true);
  const [layerAiDetections, setLayerAiDetections] = useState(true);
  const [layerRescuePriority, setLayerRescuePriority] = useState(true);
  const [layerFacilities, setLayerFacilities] = useState(true);

  // Interactive AOI selection mode (Click vs Drag Rectangle)
  const [aoiSelectMode, setAoiSelectMode] = useState<'click' | 'draw'>('click');
  const aoiSelectModeRef = useRef<'click' | 'draw'>('click');
  useEffect(() => {
    aoiSelectModeRef.current = aoiSelectMode;
  }, [aoiSelectMode]);

  // Map tile resilience state
  const [tileErrorCount, setTileErrorCount] = useState(0);
  const [mapZoom, setMapZoom] = useState(11);

  // Satellite source, dates & before/after comparison
  const [sourceId, setSourceId] = useState<SatelliteSourceId>('esri_world_imagery');
  const [acquisitionDate, setAcquisitionDate] = useState('2026-11-28');
  const [beforeDate, setBeforeDate] = useState('2026-11-10');
  const [compareMode, setCompareMode] = useState<'after' | 'before'>('after');
  const [isroBanner, setIsroBanner] = useState<string>('');

  // Split-screen comparison state
  const [compareSourceTab, setCompareSourceTab] = useState<'gibs' | 'stac' | 'uploaded'>('gibs');
  const [swipePercent, setSwipePercent] = useState(50);
  const [beforeSceneId, setBeforeSceneId] = useState<string>('');
  const [afterSceneId, setAfterSceneId] = useState<string>('');
  const [gibsBeforeBroken, setGibsBeforeBroken] = useState(false);
  const [gibsAfterBroken, setGibsAfterBroken] = useState(false);

  // Location search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodedPlace[]>([]);
  const [searchingPlace, setSearchingPlace] = useState(false);

  // STAC catalog scenes
  const [stacScenes, setStacScenes] = useState<SatelliteScene[]>([]);
  const [selectedScene, setSelectedScene] = useState<SatelliteScene | null>(null);
  const [loadingScenes, setLoadingScenes] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);

  // Selected AOI / clicked location & custom bbox
  const [aoiPoint, setAoiPoint] = useState<{
    lat: number;
    lng: number;
    name: string;
    bbox: [number, number, number, number];
  }>({
    lat: 47.5295,
    lng: -122.3235,
    name: 'South Park Riverside Residential Block, Seattle, WA (DEMO AOI)',
    bbox: [-122.3345, 47.5215, -122.3125, 47.5375],
  });
  const [hoverCoords, setHoverCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<IncidentCandidate | null>(candidates[0] || null);
  const [selectedOverlay, setSelectedOverlay] = useState<SatelliteDetectionOverlay | null>(null);
  const [analyzingAoi, setAnalyzingAoi] = useState(false);
  const [aoiError, setAoiError] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Upload Satellite & Drone Images for AI Analysis
  const [uploadKind, setUploadKind] = useState<'satellite' | 'drone'>('satellite');
  const [uploadPrimaryFile, setUploadPrimaryFile] = useState<File | null>(null);
  const [uploadBeforeFile, setUploadBeforeFile] = useState<File | null>(null);
  const [attachUploadToAoi, setAttachUploadToAoi] = useState(true);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<SatelliteUploadAnalysis | null>(null);

  // GeoJSON Export Scope
  const [exportScope, setExportScope] = useState<'selected' | 'visible'>('visible');

  // AI Map Assistant
  const [mapQuestion, setMapQuestion] = useState('');
  const [mapAnswer, setMapAnswer] = useState<{ mode: string; answer: string } | null>(null);
  const [askingAi, setAskingAi] = useState(false);

  useEffect(() => {
    api
      .getSatelliteSources()
      .then((res) => setIsroBanner(res.isroStatus.message))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedCandidate && candidates.length > 0) {
      setSelectedCandidate(candidates[0]);
    }
  }, [candidates, selectedCandidate]);

  // Initialize Leaflet map with ResizeObserver & tile error handling
  useEffect(() => {
    if (!mapRef.current || leafletMapRef.current) return;

    const map = L.map(mapRef.current, {
      center: [47.55, -122.25],
      zoom: 11,
      zoomControl: false,
    });

    const esriSat = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
        maxZoom: 19,
      }
    );

    const osmStandard = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });

    const onTileError = () => setTileErrorCount((c) => c + 1);
    const onTileLoad = () => setTileErrorCount(0);
    esriSat.on('tileerror', onTileError);
    esriSat.on('tileload', onTileLoad);
    osmStandard.on('tileerror', onTileError);
    osmStandard.on('tileload', onTileLoad);

    esriSat.addTo(map);
    const overlayGroup = L.layerGroup().addTo(map);

    map.on('zoomend', () => setMapZoom(map.getZoom()));
    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setHoverCoords({ lat: e.latlng.lat, lng: e.latlng.lng });
      if (aoiSelectModeRef.current === 'draw' && drawStartRef.current) {
        const bounds = L.latLngBounds(drawStartRef.current, e.latlng);
        if (!drawRectRef.current) {
          drawRectRef.current = L.rectangle(bounds, {
            color: '#10b981',
            weight: 2,
            dashArray: '5 4',
            fillColor: '#10b981',
            fillOpacity: 0.14,
          }).addTo(map);
        } else {
          drawRectRef.current.setBounds(bounds);
        }
      }
    });

    map.on('mousedown', (e: L.LeafletMouseEvent) => {
      if (aoiSelectModeRef.current !== 'draw') return;
      drawStartRef.current = e.latlng;
    });

    map.on('mouseup', async (e: L.LeafletMouseEvent) => {
      if (aoiSelectModeRef.current !== 'draw' || !drawStartRef.current) return;
      const start = drawStartRef.current;
      drawStartRef.current = null;
      if (drawRectRef.current) {
        map.removeLayer(drawRectRef.current);
        drawRectRef.current = null;
      }
      const south = Math.min(start.lat, e.latlng.lat);
      const north = Math.max(start.lat, e.latlng.lat);
      const west = Math.min(start.lng, e.latlng.lng);
      const east = Math.max(start.lng, e.latlng.lng);
      if (Math.abs(north - south) < 0.0005 || Math.abs(east - west) < 0.0005) {
        return;
      }
      const cLat = (south + north) / 2;
      const cLng = (west + east) / 2;
      setSelectedOverlay(null);
      setAoiPoint({
        lat: cLat,
        lng: cLng,
        name: `Custom AOI (${cLat.toFixed(4)}, ${cLng.toFixed(4)})...`,
        bbox: [west, south, east, north],
      });
      setAoiSelectMode('click');
      try {
        const res = await api.reverseGeocode(cLat, cLng);
        setAoiPoint({
          lat: cLat,
          lng: cLng,
          name: res.displayName,
          bbox: [west, south, east, north],
        });
      } catch {
        setAoiPoint({
          lat: cLat,
          lng: cLng,
          name: `Custom AOI (${cLat.toFixed(4)}, ${cLng.toFixed(4)})`,
          bbox: [west, south, east, north],
        });
      }
    });

    map.on('click', async (e: L.LeafletMouseEvent) => {
      if (aoiSelectModeRef.current === 'draw') return;
      const { lat, lng } = e.latlng;
      const dLat = 0.008;
      const dLng = 0.011;
      const bbox: [number, number, number, number] = [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
      setSelectedOverlay(null);
      setAoiPoint({ lat, lng, name: `Resolving ${lat.toFixed(4)}, ${lng.toFixed(4)}...`, bbox });
      try {
        const res = await api.reverseGeocode(lat, lng);
        setAoiPoint({ lat, lng, name: res.displayName, bbox });
      } catch {
        setAoiPoint({ lat, lng, name: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, bbox });
      }
    });

    leafletMapRef.current = map;
    baseSatLayerRef.current = esriSat;
    baseGeoLayerRef.current = osmStandard;
    overlayGroupRef.current = overlayGroup;

    map.whenReady(() => {
      map.invalidateSize();
    });
    const timer = window.setTimeout(() => map.invalidateSize(), 200);

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(mapRef.current);

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      map.remove();
      leafletMapRef.current = null;
      baseSatLayerRef.current = null;
      baseGeoLayerRef.current = null;
      gibsLayerRef.current = null;
      overlayGroupRef.current = null;
    };
  }, []);

  // Enable/disable Leaflet map dragging when switching between Click and Draw AOI Box modes
  useEffect(() => {
    const map = leafletMapRef.current;
    if (!map) return;
    if (aoiSelectMode === 'draw') {
      map.dragging.disable();
      map.getContainer().style.cursor = 'crosshair';
    } else {
      map.dragging.enable();
      map.getContainer().style.cursor = '';
    }
  }, [aoiSelectMode]);

  // Sync base tile layers (Esri Satellite, NASA GIBS date-based, Standard OSM)
  useEffect(() => {
    const map = leafletMapRef.current;
    const esriSat = baseSatLayerRef.current;
    const osmStd = baseGeoLayerRef.current;
    if (!map || !esriSat || !osmStd) return;

    if (gibsLayerRef.current && map.hasLayer(gibsLayerRef.current)) {
      map.removeLayer(gibsLayerRef.current);
      gibsLayerRef.current = null;
    }

    if (layerStandardMap) {
      if (map.hasLayer(esriSat)) map.removeLayer(esriSat);
      if (!map.hasLayer(osmStd)) osmStd.addTo(map);
    } else if (layerSatellite) {
      if (map.hasLayer(osmStd)) map.removeLayer(osmStd);
      if (sourceId === 'nasa_gibs_viirs') {
        if (map.hasLayer(esriSat)) map.removeLayer(esriSat);
        const activeGibsDate = compareMode === 'before' ? beforeDate : acquisitionDate;
        const gibs = L.tileLayer(
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${activeGibsDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
          {
            attribution: 'Imagery &copy; NASA EOSDIS GIBS',
            maxNativeZoom: 9,
            maxZoom: 16,
          }
        );
        gibs.on('tileerror', () => setTileErrorCount((c) => c + 1));
        gibs.on('tileload', () => setTileErrorCount(0));
        gibs.addTo(map);
        gibsLayerRef.current = gibs;
      } else {
        if (!map.hasLayer(esriSat)) esriSat.addTo(map);
      }
    } else {
      if (map.hasLayer(esriSat)) map.removeLayer(esriSat);
      if (map.hasLayer(osmStd)) map.removeLayer(osmStd);
    }
  }, [layerSatellite, layerStandardMap, sourceId, acquisitionDate, beforeDate, compareMode]);

  // Render vector overlays + selected AOI bbox + STAC footprint
  useEffect(() => {
    const map = leafletMapRef.current;
    const group = overlayGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const [west, south, east, north] = aoiPoint.bbox;
    L.rectangle(
      [
        [south, west],
        [north, east],
      ],
      {
        color: '#38bdf8',
        weight: 2,
        dashArray: '6 4',
        fillColor: '#38bdf8',
        fillOpacity: 0.08,
      }
    ).addTo(group);

    L.circleMarker([aoiPoint.lat, aoiPoint.lng], {
      radius: 6,
      color: '#f8fafc',
      weight: 2,
      fillColor: '#0284c7',
      fillOpacity: 1,
    })
      .bindTooltip(`Selected AOI (${computeBoxAreaSqKm(aoiPoint.bbox).toFixed(2)} km²)`, { direction: 'top' })
      .addTo(group);

    if (selectedScene && selectedScene.geometry) {
      try {
        L.geoJSON(selectedScene.geometry as GeoJSON.GeoJsonObject, {
          style: {
            color: '#a855f7',
            weight: 2,
            dashArray: '4 4',
            fillOpacity: 0.04,
          },
        }).addTo(group);
      } catch {
        // ignore invalid geometry
      }
    }

    for (const cand of candidates) {
      if (cand.verification_status === 'Dismissed') continue;
      for (const det of cand.detections) {
        if (det.polygon && det.polygon.length >= 3 && layerFloodAreas) {
          const polyColor = cand.disaster_type === 'Wildfire' ? '#f97316' : '#0ea5e9';
          const poly = L.polygon(det.polygon, {
            color: polyColor,
            weight: 2,
            fillColor: polyColor,
            fillOpacity: 0.28,
          });
          poly.on('click', (ev) => {
            L.DomEvent.stopPropagation(ev);
            setSelectedCandidate(cand);
            setSelectedOverlay(det);
            const lats = det.polygon!.map((p) => p[0]);
            const lngs = det.polygon!.map((p) => p[1]);
            setAoiPoint({
              lat: det.latitude,
              lng: det.longitude,
              name: cand.location_name,
              bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
            });
          });
          poly.bindTooltip(`${det.label} [${det.verification_status}]`);
          poly.addTo(group);
        }

        if (det.polyline && det.polyline.length >= 2 && layerAffectedRoads) {
          const isClear = det.category === 'Accessible Road';
          const roadLine = L.polyline(det.polyline, {
            color: isClear ? '#22c55e' : '#ef4444',
            weight: 4,
            opacity: 0.9,
            dashArray: isClear ? undefined : '8 5',
          });
          roadLine.on('click', (ev) => {
            L.DomEvent.stopPropagation(ev);
            setSelectedCandidate(cand);
            setSelectedOverlay(det);
          });
          roadLine.bindTooltip(`${det.label} — ${det.verification_status}`);
          roadLine.addTo(group);
        }

        if (det.category === 'Damaged Building' && layerDamagedBuildings) {
          const m = L.circleMarker([det.latitude, det.longitude], {
            radius: 7,
            color: '#fef2f2',
            weight: 1.5,
            fillColor: '#f97316',
            fillOpacity: 0.95,
          });
          m.on('click', (ev) => {
            L.DomEvent.stopPropagation(ev);
            setSelectedCandidate(cand);
            setSelectedOverlay(det);
          });
          m.bindTooltip(`${det.label} [${det.verification_status}]`);
          m.addTo(group);
        }

        if (
          (det.category === 'Person / Rooftop' ||
            det.category === 'Vehicle' ||
            det.category === 'Isolated Settlement') &&
          layerAiDetections
        ) {
          const m = L.circleMarker([det.latitude, det.longitude], {
            radius: 7,
            color: '#fef08a',
            weight: 2,
            fillColor: '#eab308',
            fillOpacity: 0.95,
          });
          m.on('click', (ev) => {
            L.DomEvent.stopPropagation(ev);
            setSelectedCandidate(cand);
            setSelectedOverlay(det);
          });
          m.bindTooltip(`${det.label} [${det.verification_status}]`);
          m.addTo(group);
        }

        if (det.category === 'Rescue Priority' && layerRescuePriority) {
          const m = L.circleMarker([det.latitude, det.longitude], {
            radius: 10,
            color: '#ffffff',
            weight: 2.5,
            fillColor: '#dc2626',
            fillOpacity: 0.95,
          });
          m.on('click', (ev) => {
            L.DomEvent.stopPropagation(ev);
            setSelectedCandidate(cand);
            setSelectedOverlay(det);
          });
          m.bindTooltip(`RESCUE PRIORITY: ${det.label} [${det.verification_status}]`);
          m.addTo(group);
        }
      }
    }

    if (layerAiDetections) {
      for (const inc of incidents) {
        const color = getSeverityColor(inc.severity);
        const m = L.circleMarker([inc.latitude, inc.longitude], {
          radius: 7,
          color: '#080d1a',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.9,
        });
        m.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          setAoiPoint({
            lat: inc.latitude,
            lng: inc.longitude,
            name: `${inc.id}: ${inc.location_name}`,
            bbox: [inc.longitude - 0.011, inc.latitude - 0.008, inc.longitude + 0.011, inc.latitude + 0.008],
          });
        });
        m.bindTooltip(`${inc.id}: ${inc.title} (${inc.severity} · ${inc.status})`);
        m.addTo(group);
      }
    }

    if (layerFacilities) {
      for (const fac of facilities) {
        const m = L.circleMarker([fac.latitude, fac.longitude], {
          radius: 6,
          color: '#f8fafc',
          weight: 1.5,
          fillColor: '#10b981',
          fillOpacity: 0.95,
        });
        m.bindTooltip(`${fac.name} (${fac.facility_type} · ${fac.status})`);
        m.addTo(group);
      }
    }
  }, [
    candidates,
    incidents,
    facilities,
    aoiPoint,
    selectedScene,
    layerFloodAreas,
    layerDamagedBuildings,
    layerAffectedRoads,
    layerAiDetections,
    layerRescuePriority,
    layerFacilities,
  ]);

  useEffect(() => {
    if (!focusIncidentId || !leafletMapRef.current) return;
    const inc = incidents.find((i) => i.id === focusIncidentId);
    if (inc) {
      leafletMapRef.current.setView([inc.latitude, inc.longitude], 13, { animate: true });
      setAoiPoint({
        lat: inc.latitude,
        lng: inc.longitude,
        name: inc.location_name,
        bbox: [inc.longitude - 0.011, inc.latitude - 0.008, inc.longitude + 0.011, inc.latitude + 0.008],
      });
    }
  }, [focusIncidentId, incidents]);

  useEffect(() => {
    if (!focusCandidateId || !leafletMapRef.current) return;
    const cand = candidates.find((c) => c.id === focusCandidateId);
    if (cand) {
      leafletMapRef.current.setView([cand.latitude, cand.longitude], 13, { animate: true });
      setSelectedCandidate(cand);
      setAoiPoint({
        lat: cand.latitude,
        lng: cand.longitude,
        name: cand.location_name,
        bbox: [cand.longitude - 0.011, cand.latitude - 0.008, cand.longitude + 0.011, cand.latitude + 0.008],
      });
    }
  }, [focusCandidateId, candidates]);

  const handlePlaceSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchingPlace(true);
    setSceneError(null);
    try {
      const results = await api.searchPlaces(searchQuery.trim());
      setSearchResults(results);
      if (results.length > 0 && leafletMapRef.current) {
        const first = results[0];
        const [south, north, west, east] = first.boundingbox;
        if ([south, north, west, east].every(Number.isFinite)) {
          leafletMapRef.current.fitBounds([
            [south, west],
            [north, east],
          ]);
        } else {
          leafletMapRef.current.setView([first.lat, first.lon], 12);
        }
        setAoiPoint({
          lat: first.lat,
          lng: first.lon,
          name: first.displayName,
          bbox: [first.lon - 0.011, first.lat - 0.008, first.lon + 0.011, first.lat + 0.008],
        });
      }
    } catch (err) {
      setSceneError(err instanceof Error ? err.message : 'Location search failed.');
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleQuickJump = (preset: (typeof REGION_QUICK_JUMPS)[number]) => {
    leafletMapRef.current?.setView([preset.lat, preset.lng], preset.zoom, { animate: true });
    setAoiPoint({
      lat: preset.lat,
      lng: preset.lng,
      name: preset.label,
      bbox: [preset.lng - 0.011, preset.lat - 0.008, preset.lng + 0.011, preset.lat + 0.008],
    });
    setSearchResults([]);
  };

  const handleFetchStacScenes = async (useAoiBox = false) => {
    const map = leafletMapRef.current;
    if (!map) return;
    const collection =
      sourceId === 'sentinel_1_sar'
        ? 'sentinel-1-grd'
        : sourceId === 'landsat_c2_l2'
        ? 'landsat-c2-l2'
        : 'sentinel-2-l2a';

    const bounds = map.getBounds();
    const bbox: [number, number, number, number] = useAoiBox
      ? aoiPoint.bbox
      : [
          Math.max(-180, bounds.getWest()),
          Math.max(-90, bounds.getSouth()),
          Math.min(180, bounds.getEast()),
          Math.min(90, bounds.getNorth()),
        ];

    setLoadingScenes(true);
    setSceneError(null);
    try {
      const res = await api.searchSatelliteScenes({
        bbox,
        collection,
        dateFrom: beforeDate || undefined,
        dateTo: acquisitionDate || undefined,
      });
      setStacScenes(res.scenes);
      if (res.scenes.length > 0) {
        setSelectedScene(res.scenes[0]);
        setAfterSceneId(res.scenes[0].id);
        setBeforeSceneId(res.scenes[Math.min(1, res.scenes.length - 1)].id);
        if (res.scenes.some((s) => s.previewUrl)) {
          setCompareSourceTab('stac');
        }
      } else {
        setSceneError('No satellite scenes returned for this date range and bounding box. Try expanding the dates.');
      }
    } catch (err) {
      setSceneError(err instanceof Error ? err.message : 'Failed to fetch STAC scenes.');
    } finally {
      setLoadingScenes(false);
    }
  };

  const handleAnalyzeAoi = async () => {
    setAnalyzingAoi(true);
    setAoiError(null);
    setActionMsg(null);
    try {
      const sourceLabel = SOURCE_OPTIONS.find((s) => s.id === sourceId)?.label || sourceId;
      const res = await api.analyzeSatelliteAoi({
        latitude: aoiPoint.lat,
        longitude: aoiPoint.lng,
        bbox: aoiPoint.bbox,
        locationName: aoiPoint.name,
        sourceName: selectedScene ? selectedScene.sourceLabel : sourceLabel,
        acquisitionDate: selectedScene?.datetime ? selectedScene.datetime.slice(0, 10) : acquisitionDate,
        beforeDate,
        cloudCoverPct: selectedScene?.cloudCover ?? null,
        previewUrl: selectedScene?.previewUrl ?? null,
      });
      setSelectedCandidate(res.candidate);
      setActionMsg(
        `Generated incident candidate ${res.candidate.id} (${res.analysisMode}${
          res.usedLivePreviewImage ? ' using real STAC preview' : ''
        }).`
      );
      onDataChanged();
    } catch (err) {
      setAoiError(err instanceof Error ? err.message : 'Unable to analyze selected area.');
    } finally {
      setAnalyzingAoi(false);
    }
  };

  const handleApproveCandidate = async (cand: IncidentCandidate) => {
    setApprovingId(cand.id);
    setAoiError(null);
    try {
      const res = await api.approveCandidate(cand.id);
      setSelectedCandidate(res.candidate);
      setActionMsg(`Verified & promoted ${cand.id} -> ${res.incident.id}.`);
      onDataChanged();
    } catch (err) {
      setAoiError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setApprovingId(null);
    }
  };

  const handleDismissCandidate = async (cand: IncidentCandidate) => {
    try {
      const updated = await api.dismissCandidate(cand.id);
      setSelectedCandidate(updated);
      onDataChanged();
    } catch (err) {
      setAoiError(err instanceof Error ? err.message : 'Unable to dismiss candidate.');
    }
  };

  const handleAnalyzeUpload = async (samplePathOverride?: string, sampleBeforeOverride?: string) => {
    setUploadLoading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('imageryKind', uploadKind);
      if (samplePathOverride) {
        formData.append('sampleImagePath', samplePathOverride);
        if (sampleBeforeOverride) {
          formData.append('sampleBeforePath', sampleBeforeOverride);
        }
      } else if (uploadPrimaryFile) {
        formData.append('image', uploadPrimaryFile);
        if (uploadBeforeFile) {
          formData.append('beforeImage', uploadBeforeFile);
        }
      } else {
        setUploadError('Select a satellite or drone image file (or choose a demo sample).');
        setUploadLoading(false);
        return;
      }

      if (attachUploadToAoi) {
        formData.append('latitude', String(aoiPoint.lat));
        formData.append('longitude', String(aoiPoint.lng));
        formData.append('locationName', aoiPoint.name);
        formData.append('bbox', JSON.stringify(aoiPoint.bbox));
        formData.append('createCandidate', uploadKind === 'satellite' ? 'true' : 'false');
      }

      const res = await api.analyzeSatelliteUpload(formData);
      setUploadResult(res);
      if (res.beforeImageUrl) {
        setCompareSourceTab('uploaded');
      }
      if (res.candidate) {
        setSelectedCandidate(res.candidate);
        setActionMsg(`Georeferenced uploaded satellite frame into candidate ${res.candidate.id}.`);
        onDataChanged();
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Imagery upload analysis failed.');
    } finally {
      setUploadLoading(false);
    }
  };

  const handleExportGeoJson = () => {
    const features: Array<{
      type: 'Feature';
      geometry: { type: string; coordinates: unknown };
      properties: Record<string, unknown>;
    }> = [];

    const candidateList =
      exportScope === 'selected' && selectedCandidate
        ? [selectedCandidate]
        : candidates.filter((c) => c.verification_status !== 'Dismissed');

    // Include Selected AOI bounding rectangle
    const [w, s, e, n] = aoiPoint.bbox;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [w, n],
            [e, n],
            [e, s],
            [w, s],
            [w, n],
          ],
        ],
      },
      properties: {
        feature_role: 'Selected Area of Interest',
        location_name: aoiPoint.name,
        area_sq_km: computeBoxAreaSqKm(aoiPoint.bbox),
        source: SOURCE_OPTIONS.find((opt) => opt.id === sourceId)?.label || sourceId,
        acquisition_date: acquisitionDate,
      },
    });

    for (const cand of candidateList) {
      for (const det of cand.detections) {
        if (det.polygon && det.polygon.length >= 3 && (exportScope === 'selected' || layerFloodAreas)) {
          const ring = det.polygon.map(([lat, lng]) => [lng, lat]);
          if (ring.length > 0 && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
            ring.push(ring[0]);
          }
          features.push({
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [ring] },
            properties: {
              candidate_id: cand.id,
              detection_id: det.id,
              category: det.category,
              label: det.label,
              severity: cand.severity,
              verification_status: det.verification_status,
              source: det.source,
              timestamp: det.timestamp,
              is_demo: Boolean(cand.is_demo),
              notes: det.notes,
            },
          });
        } else if (det.polyline && det.polyline.length >= 2 && (exportScope === 'selected' || layerAffectedRoads)) {
          features.push({
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: det.polyline.map(([lat, lng]) => [lng, lat]),
            },
            properties: {
              candidate_id: cand.id,
              detection_id: det.id,
              category: det.category,
              label: det.label,
              severity: cand.severity,
              verification_status: det.verification_status,
              source: det.source,
              timestamp: det.timestamp,
              is_demo: Boolean(cand.is_demo),
              notes: det.notes,
            },
          });
        } else {
          const isVisible =
            exportScope === 'selected' ||
            (det.category === 'Damaged Building' && layerDamagedBuildings) ||
            (det.category === 'Rescue Priority' && layerRescuePriority) ||
            layerAiDetections;
          if (!isVisible) continue;
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [det.longitude, det.latitude] },
            properties: {
              candidate_id: cand.id,
              detection_id: det.id,
              category: det.category,
              label: det.label,
              severity: cand.severity,
              verification_status: det.verification_status,
              source: det.source,
              timestamp: det.timestamp,
              is_demo: Boolean(cand.is_demo),
              notes: det.notes,
            },
          });
        }
      }
    }

    if (exportScope === 'visible') {
      if (layerAiDetections) {
        for (const inc of incidents) {
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [inc.longitude, inc.latitude] },
            properties: {
              incident_id: inc.id,
              title: inc.title,
              disaster_type: inc.disaster_type,
              severity: inc.severity,
              status: inc.status,
              location_name: inc.location_name,
              is_demo: Boolean(inc.is_demo),
            },
          });
        }
      }
      if (layerFacilities) {
        for (const fac of facilities) {
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [fac.longitude, fac.latitude] },
            properties: {
              facility_id: fac.id,
              name: fac.name,
              facility_type: fac.facility_type,
              status: fac.status,
              capacity: fac.capacity,
              is_demo: Boolean(fac.is_demo),
            },
          });
        }
      }
    }

    const collection = {
      type: 'FeatureCollection',
      generated_at: new Date().toISOString(),
      scope: exportScope,
      features,
    };

    const blob = new Blob([JSON.stringify(collection, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `disasteriq-${exportScope === 'selected' && selectedCandidate ? selectedCandidate.id : 'map-detections'}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setActionMsg(`Exported ${features.length} GeoJSON feature(s) (${exportScope} scope).`);
  };

  const handleAskAssistant = async (e: FormEvent) => {
    e.preventDefault();
    if (!mapQuestion.trim() || askingAi) return;
    setAskingAi(true);
    try {
      const res = await api.askMapAssistant({
        question: mapQuestion.trim(),
        aoiContext: {
          locationName: aoiPoint.name,
          latitude: aoiPoint.lat,
          longitude: aoiPoint.lng,
          sourceName: SOURCE_OPTIONS.find((s) => s.id === sourceId)?.label || sourceId,
          acquisitionDate,
          beforeDate,
        },
      });
      setMapAnswer(res);
    } catch (err) {
      setMapAnswer({
        mode: 'Error',
        answer: err instanceof Error ? err.message : 'Assistant request failed.',
      });
    } finally {
      setAskingAi(false);
    }
  };

  const nearbyFacilities = useMemo(
    () =>
      facilities
        .map((f) => ({
          ...f,
          distDeg: Math.hypot(f.latitude - aoiPoint.lat, f.longitude - aoiPoint.lng),
        }))
        .sort((a, b) => a.distDeg - b.distDeg)
        .slice(0, 3),
    [facilities, aoiPoint]
  );

  // Split-screen comparison media resolution
  const gibsTileCoords = useMemo(() => latLngToGibsTile(aoiPoint.lat, aoiPoint.lng, 7), [aoiPoint]);
  const activeSourceMeta = SOURCE_OPTIONS.find((s) => s.id === sourceId) || SOURCE_OPTIONS[0];
  const aoiAreaSqKm = useMemo(() => computeBoxAreaSqKm(aoiPoint.bbox), [aoiPoint.bbox]);

  const compareMedia = useMemo(() => {
    if (compareSourceTab === 'stac') {
      const beforeSc = stacScenes.find((s) => s.id === beforeSceneId) || stacScenes[1] || stacScenes[0];
      const afterSc = stacScenes.find((s) => s.id === afterSceneId) || stacScenes[0];
      return {
        beforeUrl: beforeSc?.previewUrl || null,
        afterUrl: afterSc?.previewUrl || null,
        beforeLabel: beforeSc ? `Before: ${beforeSc.sourceLabel} (${beforeSc.datetime.slice(0, 10)})` : 'Before STAC scene not queried',
        afterLabel: afterSc ? `After: ${afterSc.sourceLabel} (${afterSc.datetime.slice(0, 10)})` : 'After STAC scene not queried',
      };
    }
    if (compareSourceTab === 'uploaded') {
      return {
        beforeUrl: uploadResult?.beforeImageUrl || UAV_DEMO_SAMPLES.preBaseline,
        afterUrl: uploadResult?.imageUrl || UAV_DEMO_SAMPLES.postFlood,
        beforeLabel: uploadResult?.beforeImageUrl ? 'Before: Uploaded Baseline Frame' : 'Before: Pre-Disaster Baseline (DEMO DATA)',
        afterLabel: uploadResult?.imageUrl ? `After: ${uploadResult.imageFilename}` : 'After: Flood Rooftop Survey (DEMO DATA)',
      };
    }
    return {
      beforeUrl: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${beforeDate}/GoogleMapsCompatible_Level9/7/${gibsTileCoords.y}/${gibsTileCoords.x}.jpg`,
      afterUrl: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${acquisitionDate}/GoogleMapsCompatible_Level9/7/${gibsTileCoords.y}/${gibsTileCoords.x}.jpg`,
      beforeLabel: `Before: NASA GIBS VIIRS (${beforeDate})`,
      afterLabel: `After: NASA GIBS VIIRS (${acquisitionDate})`,
    };
  }, [compareSourceTab, stacScenes, beforeSceneId, afterSceneId, uploadResult, beforeDate, acquisitionDate, gibsTileCoords]);

  useEffect(() => {
    setGibsBeforeBroken(false);
    setGibsAfterBroken(false);
  }, [compareMedia.beforeUrl, compareMedia.afterUrl]);

  return (
    <div className="space-y-5">
      {/* Top Satellite Search + Source + AOI Action Bar */}
      <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center gap-3">
          <form onSubmit={handlePlaceSearch} className="flex flex-1 gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search country, state, district, city, or village (e.g., Chennai, Wayanad, Assam, Houston)..."
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="submit"
              disabled={searchingPlace}
              className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {searchingPlace ? 'Searching...' : 'Locate'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value as SatelliteSourceId)}
              aria-label="Satellite data source"
              className="bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100"
            >
              {SOURCE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void handleFetchStacScenes(true)}
              disabled={loadingScenes}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Radar className="w-3.5 h-3.5" />
              <span>{loadingScenes ? 'Querying STAC...' : 'Query Live Scenes'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleAnalyzeAoi()}
              disabled={analyzingAoi}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{analyzingAoi ? 'Analyzing Area...' : 'AI Analyze Selected Area'}</span>
            </button>
          </div>
        </div>

        {/* Search Matches */}
        {searchResults.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs border-t border-slate-800 pt-3">
            <span className="text-slate-400">Matches:</span>
            {searchResults.map((place, i) => (
              <button
                key={`${place.lat}-${place.lon}-${i}`}
                type="button"
                onClick={() => {
                  const [south, north, west, east] = place.boundingbox;
                  const hasValidBox = [south, north, west, east].every(Number.isFinite);
                  if (leafletMapRef.current && hasValidBox) {
                    leafletMapRef.current.fitBounds([
                      [south, west],
                      [north, east],
                    ]);
                  }
                  setAoiPoint({
                    lat: place.lat,
                    lng: place.lon,
                    name: place.displayName,
                    bbox: hasValidBox
                      ? [west, south, east, north]
                      : [place.lon - 0.011, place.lat - 0.008, place.lon + 0.011, place.lat + 0.008],
                  });
                  setSearchResults([]);
                }}
                className="px-2.5 py-1 rounded bg-[#080d1a] hover:bg-slate-800 border border-slate-700 text-slate-200 truncate max-w-xs cursor-pointer"
              >
                {place.displayName}
              </button>
            ))}
          </div>
        )}

        {/* Quick Regional Jumps + Acquisition Date & GeoJSON Export */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 mr-1">Quick Regions:</span>
            {REGION_QUICK_JUMPS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => handleQuickJump(preset)}
                className="px-2.5 py-1 rounded bg-[#080d1a] hover:bg-slate-800 border border-slate-800 text-slate-300 whitespace-nowrap cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Before:</span>
              <input
                type="date"
                value={beforeDate}
                onChange={(e) => setBeforeDate(e.target.value)}
                className="bg-[#080d1a] border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>After:</span>
              <input
                type="date"
                value={acquisitionDate}
                onChange={(e) => setAcquisitionDate(e.target.value)}
                className="bg-[#080d1a] border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
              />
            </label>

            <div className="flex items-center gap-1.5 pl-2 border-l border-slate-800">
              <select
                value={exportScope}
                onChange={(e) => setExportScope(e.target.value as 'selected' | 'visible')}
                aria-label="GeoJSON export scope"
                className="bg-[#080d1a] border border-slate-700 rounded px-2 py-1 text-slate-200"
              >
                <option value="visible">All Visible Layers</option>
                <option value="selected">Selected AOI Only</option>
              </select>
              <button
                type="button"
                onClick={handleExportGeoJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>Export GeoJSON</span>
              </button>
            </div>
          </div>
        </div>

        {/* Honest ISRO Notice */}
        {sourceId === 'isro_bhuvan_nrsc' && (
          <div className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded p-3">
            {isroBanner ||
              'ISRO / NRSC Bhuvan services require an authorized institutional token. Falling back to accessible Sentinel-1/2, NASA GIBS, Landsat, and Esri imagery.'}
          </div>
        )}

        {/* Tile connectivity notice if sandbox blocks external tile servers */}
        {tileErrorCount > 3 && (
          <div className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded p-3 flex flex-wrap items-center justify-between gap-2">
            <span>
              DEMO MODE Tile Notice: External raster tile requests are throttled or unreachable in this network. Vector overlays, GeoJSON coordinates, and AI analysis remain active.
            </span>
            {!layerStandardMap && (
              <button
                type="button"
                onClick={() => {
                  setLayerSatellite(false);
                  setLayerStandardMap(true);
                  setTileErrorCount(0);
                }}
                className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 cursor-pointer"
              >
                Switch to Standard Map Layer
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Grid: Map & Imagery Tools (8 cols) + Location Readout & AI Panel (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 8 Columns */}
        <div className="xl:col-span-8 space-y-4">
          {/* Layer Bar + Interactive Map Tool Mode */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAoiSelectMode('click')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-medium whitespace-nowrap cursor-pointer ${
                    aoiSelectMode === 'click'
                      ? 'bg-sky-600 border-sky-500 text-white'
                      : 'bg-[#080d1a] border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>Click Point AOI</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAoiSelectMode('draw')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-medium whitespace-nowrap cursor-pointer ${
                    aoiSelectMode === 'draw'
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-[#080d1a] border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <SquareDashedMousePointer className="w-3.5 h-3.5" />
                  <span>{aoiSelectMode === 'draw' ? 'Drag on Map to Select Box...' : 'Draw Custom AOI Box'}</span>
                </button>

                {sourceId === 'nasa_gibs_viirs' && (
                  <div className="flex items-center rounded border border-slate-700 overflow-hidden ml-1">
                    <button
                      type="button"
                      onClick={() => setCompareMode('before')}
                      className={`px-2.5 py-1.5 cursor-pointer ${
                        compareMode === 'before' ? 'bg-sky-600 text-white' : 'bg-[#080d1a] text-slate-400'
                      }`}
                    >
                      Map: Before ({beforeDate})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareMode('after')}
                      className={`px-2.5 py-1.5 cursor-pointer ${
                        compareMode === 'after' ? 'bg-sky-600 text-white' : 'bg-[#080d1a] text-slate-400'
                      }`}
                    >
                      Map: After ({acquisitionDate})
                    </button>
                  </div>
                )}
              </div>

              {/* Explicit Zoom / Recenter Controls */}
              <div className="flex items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => leafletMapRef.current?.zoomIn()}
                  className="p-1.5 rounded bg-[#080d1a] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
                  aria-label="Zoom in"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => leafletMapRef.current?.zoomOut()}
                  className="p-1.5 rounded bg-[#080d1a] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
                  aria-label="Zoom out"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono tabular-nums text-slate-400">Z{mapZoom}</span>
                <button
                  type="button"
                  onClick={() => leafletMapRef.current?.setView([aoiPoint.lat, aoiPoint.lng], 12, { animate: true })}
                  className="px-2.5 py-1.5 rounded bg-[#080d1a] border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Center AOI
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs pt-2 border-t border-slate-800/80">
              <span className="inline-flex items-center gap-1.5 text-slate-400 font-medium">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                <span>Layers:</span>
              </span>
              {[
                { label: '1. Satellite Imagery', checked: layerSatellite, set: setLayerSatellite },
                { label: '2. Standard Map', checked: layerStandardMap, set: setLayerStandardMap },
                { label: '3. Flood Areas', checked: layerFloodAreas, set: setLayerFloodAreas },
                { label: '4. Damaged Buildings', checked: layerDamagedBuildings, set: setLayerDamagedBuildings },
                { label: '5. Affected Roads', checked: layerAffectedRoads, set: setLayerAffectedRoads },
                { label: '6. AI Detections', checked: layerAiDetections, set: setLayerAiDetections },
                { label: '7. Rescue Priority', checked: layerRescuePriority, set: setLayerRescuePriority },
                { label: '8. Facilities & Shelters', checked: layerFacilities, set: setLayerFacilities },
              ].map((lyr) => (
                <label key={lyr.label} className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lyr.checked}
                    onChange={(e) => {
                      if (lyr.label.startsWith('2.') && e.target.checked) setLayerSatellite(false);
                      if (lyr.label.startsWith('1.') && e.target.checked) setLayerStandardMap(false);
                      lyr.set(e.target.checked);
                    }}
                    className="accent-sky-500"
                  />
                  <span>{lyr.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Interactive Leaflet Map Canvas */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div ref={mapRef} className="w-full h-[560px] min-h-[560px] z-10" aria-label="Interactive geographical satellite map" />
            <div className="px-4 py-2.5 bg-[#0b1222] border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="font-mono tabular-nums text-slate-300">
                {hoverCoords
                  ? `Cursor: ${hoverCoords.lat.toFixed(5)}, ${hoverCoords.lng.toFixed(5)}`
                  : `AOI Center: ${aoiPoint.lat.toFixed(5)}, ${aoiPoint.lng.toFixed(5)}`}
                <span className="text-slate-500 ml-3">AOI Span: {aoiAreaSqKm.toFixed(2)} km²</span>
              </div>
              <div className="text-slate-400">
                {layerStandardMap ? 'Base: OpenStreetMap' : `Base: ${activeSourceMeta.label}`} · Click map or drag box to set AOI
              </div>
            </div>
          </div>

          {/* Dedicated Map Legend (Markers + Detection Types + Severity Scale) */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Map Legend & Detection Classification Guide</h2>
              <span className="text-slate-400">Overlays appear strictly where georeferenced data exists</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-3.5 h-3.5 border border-sky-400 bg-sky-500/30 shrink-0" />
                <span>Flood / Hazard Extent</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-3.5 h-3.5 border border-orange-400 bg-orange-500/30 shrink-0" />
                <span>Wildfire / Burn Zone</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-3 h-3 rounded-full bg-orange-500 border border-white shrink-0" />
                <span>Damaged Building</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-4 h-0 border-t-2 border-dashed border-red-500 shrink-0" />
                <span>Blocked / Affected Road</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-4 h-0 border-t-2 border-emerald-500 shrink-0" />
                <span>Accessible Road</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-3 h-3 rounded-full bg-yellow-400 border border-yellow-200 shrink-0" />
                <span>AI Object Detection</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-3.5 h-3.5 rounded-full bg-red-600 border-2 border-white shrink-0" />
                <span>Rescue Priority Zone</span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span className="w-3 h-3 rounded-full bg-emerald-500 border border-white shrink-0" />
                <span>Hospital / Shelter</span>
              </div>
            </div>

            <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-400">
              <span className="font-medium text-slate-300">Disaster Severity:</span>
              <span className="text-red-400 font-medium">Critical (Life-safety / Structural collapse)</span>
              <span className="text-orange-400 font-medium">High (Major impact / Isolation)</span>
              <span className="text-yellow-400 font-medium">Moderate (Localized disruption)</span>
              <span className="text-emerald-400 font-medium">Low (Precautionary)</span>
            </div>
          </div>

          {/* Interactive Split-Screen Before-and-After Comparison Panel */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <SplitSquareHorizontal className="w-4 h-4 text-sky-400" />
                  <span>Before & After Satellite Imagery Comparison</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Drag the split slider to inspect surface change across dates, STAC scenes, or uploaded imagery.
                </p>
              </div>

              <div className="inline-flex rounded-md border border-slate-700 bg-[#080d1a] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCompareSourceTab('gibs')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    compareSourceTab === 'gibs' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  NASA GIBS Daily
                </button>
                <button
                  type="button"
                  onClick={() => setCompareSourceTab('stac')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    compareSourceTab === 'stac' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  STAC Scenes ({stacScenes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCompareSourceTab('uploaded')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    compareSourceTab === 'uploaded' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Uploaded / UAV Pair
                </button>
              </div>
            </div>

            {compareSourceTab === 'stac' && stacScenes.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Before Scene</span>
                  <select
                    value={beforeSceneId}
                    onChange={(e) => setBeforeSceneId(e.target.value)}
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                  >
                    {stacScenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.datetime.slice(0, 10)} · {s.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">After Scene</span>
                  <select
                    value={afterSceneId}
                    onChange={(e) => setAfterSceneId(e.target.value)}
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                  >
                    {stacScenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.datetime.slice(0, 10)} · {s.id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {compareMedia.beforeUrl && compareMedia.afterUrl && !(gibsBeforeBroken || gibsAfterBroken) ? (
              <div className="space-y-2.5">
                <div className="relative h-64 sm:h-72 w-full rounded-md overflow-hidden border border-slate-800 bg-[#080d1a] select-none">
                  {/* After Image (Full Base) */}
                  <img
                    src={compareMedia.afterUrl}
                    alt={compareMedia.afterLabel}
                    referrerPolicy="no-referrer"
                    onError={() => setGibsAfterBroken(true)}
                    className="absolute inset-0 w-full h-full object-cover"
                  />

                  {/* Before Image (Clipped by slider %) */}
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - swipePercent}% 0 0)` }}
                  >
                    <img
                      src={compareMedia.beforeUrl}
                      alt={compareMedia.beforeLabel}
                      referrerPolicy="no-referrer"
                      onError={() => setGibsBeforeBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  {/* Vertical Divider Line */}
                  <div
                    className="absolute inset-y-0 w-0.5 bg-sky-400 pointer-events-none"
                    style={{ left: `${swipePercent}%` }}
                  />

                  {/* Corner Captions */}
                  <div className="absolute top-2.5 left-2.5 bg-[#080d1a]/85 border border-slate-700 px-2.5 py-1 rounded text-[11px] text-slate-200">
                    {compareMedia.beforeLabel}
                  </div>
                  <div className="absolute top-2.5 right-2.5 bg-[#080d1a]/85 border border-slate-700 px-2.5 py-1 rounded text-[11px] text-sky-300">
                    {compareMedia.afterLabel}
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="whitespace-nowrap">Before (0%)</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={swipePercent}
                    onChange={(e) => setSwipePercent(Number(e.target.value))}
                    aria-label="Before and after comparison swipe slider"
                    className="flex-1 accent-sky-500 cursor-pointer"
                  />
                  <span className="whitespace-nowrap">After (100%)</span>
                </div>
              </div>
            ) : (
              <div className="p-5 rounded bg-[#080d1a] border border-slate-800 text-xs text-slate-400 space-y-2">
                <div className="font-medium text-slate-200">
                  {compareSourceTab === 'stac'
                    ? 'Query Live Scenes first to populate real Sentinel-2 / Landsat before-and-after previews.'
                    : 'Live NASA GIBS tile unavailable for this exact date/coordinate — try an earlier date or switch to Uploaded / UAV Pair.'}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleFetchStacScenes(true)}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
                  >
                    Query STAC Scenes for AOI
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareSourceTab('uploaded')}
                    className="px-3 py-1.5 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    View Uploaded / UAV Demo Pair
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live STAC Satellite Scene Results */}
          {(stacScenes.length > 0 || sceneError) && (
            <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  Accessible Satellite Scenes (Earth Search STAC)
                </h2>
                <span className="text-xs text-slate-400">Click any scene to inspect footprint & pass preview to AI</span>
              </div>

              {sceneError && <div className="text-xs text-amber-400">{sceneError}</div>}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {stacScenes.map((scene) => {
                  const isSel = selectedScene?.id === scene.id;
                  const highCloud = scene.cloudCover !== null && scene.cloudCover > 40;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => {
                        setSelectedScene(scene);
                        setAfterSceneId(scene.id);
                        if (leafletMapRef.current && scene.bbox.length === 4) {
                          leafletMapRef.current.fitBounds([
                            [scene.bbox[1], scene.bbox[0]],
                            [scene.bbox[3], scene.bbox[2]],
                          ]);
                        }
                      }}
                      className={`flex items-center gap-3 p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                        isSel ? 'border-sky-500 bg-sky-500/10' : 'border-slate-800 bg-[#080d1a] hover:border-slate-700'
                      }`}
                    >
                      {scene.previewUrl ? (
                        <img
                          src={scene.previewUrl}
                          alt={scene.id}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded object-cover shrink-0 bg-slate-900 border border-slate-800"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0 text-slate-600">
                          <Satellite className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0 space-y-1 text-xs">
                        <div className="font-mono text-slate-200 truncate">{scene.id}</div>
                        <div className="text-slate-400">{scene.sourceLabel}</div>
                        <div className="flex flex-wrap items-center gap-2 text-slate-400 font-mono tabular-nums">
                          <span>{scene.datetime.slice(0, 10)}</span>
                          {scene.cloudCover !== null && (
                            <span className={highCloud ? 'text-amber-400' : 'text-emerald-400'}>
                              <Cloud className="w-3 h-3 inline mr-1" />
                              {scene.cloudCover}% cloud
                            </span>
                          )}
                        </div>
                        {highCloud && (
                          <div className="text-[11px] text-amber-400">
                            High cloud cover — switch to Sentinel-1 SAR for radar penetration
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upload Satellite Images & Drone Images for AI Analysis */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-sky-400" />
                  <span>Upload Satellite or Drone Image for AI Analysis</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Analyze uploaded orbital satellite imagery or high-resolution UAV drone frames; optionally link to your selected map AOI.
                </p>
              </div>

              <div className="inline-flex rounded-md border border-slate-700 bg-[#080d1a] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setUploadKind('satellite')}
                  className={`px-3 py-1.5 rounded font-medium cursor-pointer ${
                    uploadKind === 'satellite' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Satellite Image
                </button>
                <button
                  type="button"
                  onClick={() => setUploadKind('drone')}
                  className={`px-3 py-1.5 rounded font-medium cursor-pointer ${
                    uploadKind === 'drone' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Drone / UAV Image
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <label className="flex flex-col gap-1.5 p-3 rounded border border-dashed border-slate-700 bg-[#080d1a] cursor-pointer hover:border-sky-500/60">
                <span className="font-medium text-slate-200 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  <span>
                    {uploadPrimaryFile
                      ? `Primary (${uploadKind}): ${uploadPrimaryFile.name}`
                      : `Upload ${uploadKind === 'satellite' ? 'Satellite' : 'Drone / UAV'} Image (After / Event)`}
                  </span>
                </span>
                <span className="text-slate-500">JPG, PNG, or WEBP up to 10 MB</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setUploadPrimaryFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              <label className="flex flex-col gap-1.5 p-3 rounded border border-dashed border-slate-700 bg-[#080d1a] cursor-pointer hover:border-slate-500">
                <span className="font-medium text-slate-200 flex items-center gap-1.5">
                  <SplitSquareHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {uploadBeforeFile
                      ? `Before Image: ${uploadBeforeFile.name}`
                      : 'Optional Before Image (for swipe comparison)'}
                  </span>
                </span>
                <span className="text-slate-500">Pairs automatically in Before & After comparison above</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setUploadBeforeFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachUploadToAoi}
                  onChange={(e) => setAttachUploadToAoi(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>
                  Bind to selected map AOI (<span className="font-mono">{aoiPoint.lat.toFixed(4)}, {aoiPoint.lng.toFixed(4)}</span>)
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadLoading || !uploadPrimaryFile}
                  onClick={() => void handleAnalyzeUpload()}
                  className="px-3.5 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
                >
                  {uploadLoading ? 'Analyzing Upload...' : `Analyze Uploaded ${uploadKind === 'satellite' ? 'Satellite' : 'Drone'} Image`}
                </button>

                {uploadKind === 'drone' ? (
                  <button
                    type="button"
                    disabled={uploadLoading}
                    onClick={() => void handleAnalyzeUpload(UAV_DEMO_SAMPLES.postFlood, UAV_DEMO_SAMPLES.preBaseline)}
                    className="px-3 py-2 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
                  >
                    Run Demo UAV Rooftop Scan
                  </button>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {SAT_DEMO_SAMPLES.map((smp) => (
                      <button
                        key={smp.path}
                        type="button"
                        disabled={uploadLoading}
                        onClick={() => void handleAnalyzeUpload(smp.path)}
                        className="px-2.5 py-1.5 rounded bg-[#080d1a] border border-slate-700 hover:bg-slate-800 text-slate-300 cursor-pointer"
                      >
                        {smp.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {uploadError && <div className="text-xs text-red-400">{uploadError}</div>}

            {uploadResult && (
              <div className="pt-3 border-t border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-6 relative rounded overflow-hidden border border-slate-800 bg-slate-950">
                  <img
                    src={uploadResult.imageUrl}
                    alt={uploadResult.imageFilename}
                    referrerPolicy="no-referrer"
                    className="w-full h-auto block"
                  />
                  {uploadResult.uavAnalysis?.detections.map((box, idx) => {
                    const [ymin, xmin, ymax, xmax] = box.box_2d;
                    const boxColor =
                      box.category === 'person_on_rooftop'
                        ? '#ef4444'
                        : box.category === 'building_surrounded'
                        ? '#f97316'
                        : box.category === 'vehicle'
                        ? '#eab308'
                        : '#38bdf8';
                    return (
                      <div
                        key={`${box.label}-${idx}`}
                        style={{
                          top: `${ymin / 10}%`,
                          left: `${xmin / 10}%`,
                          height: `${Math.max(2, (ymax - ymin) / 10)}%`,
                          width: `${Math.max(2, (xmax - xmin) / 10)}%`,
                          borderColor: boxColor,
                        }}
                        className="absolute border-2 pointer-events-none"
                      >
                        <span
                          style={{ backgroundColor: boxColor }}
                          className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-medium text-slate-950 whitespace-nowrap rounded-t"
                        >
                          {box.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="lg:col-span-6 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                    <span>
                      {uploadResult.imageryKind === 'drone' ? 'UAV / Drone Analysis' : 'Satellite Image Analysis'} ·{' '}
                      <span className={uploadResult.analysisMode === 'Live Gemini AI' ? 'text-emerald-400' : 'text-amber-400'}>
                        {uploadResult.analysisMode}
                      </span>
                    </span>
                    <span className={`font-semibold ${getSeverityTextClass(uploadResult.severity)}`}>
                      {uploadResult.severity} Severity
                    </span>
                  </div>

                  <div className="text-slate-100 font-medium">
                    Human Detection Verification: <span className="text-amber-300">{uploadResult.humanDetectionStatus}</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{uploadResult.summary}</p>
                  <p className="text-slate-400 leading-relaxed">{uploadResult.aiExplanation}</p>

                  {uploadResult.recommendedActions.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {uploadResult.recommendedActions.map((act, i) => (
                        <li key={i}>{act}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right 4 Columns: Clicked Location & Imagery Info + Candidate Inspector + Map Assistant */}
        <aside className="xl:col-span-4 space-y-4">
          {actionMsg && (
            <div className="rounded-md bg-emerald-950/40 border border-emerald-800/60 p-3 text-xs text-emerald-300">
              {actionMsg}
            </div>
          )}
          {aoiError && (
            <div className="rounded-md bg-red-950/40 border border-red-800/60 p-3 text-xs text-red-300">
              {aoiError}
            </div>
          )}

          {/* Clicked Location & Available Imagery Readout */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <div className="text-xs font-mono tabular-nums text-sky-400">
                  {aoiPoint.lat.toFixed(5)}, {aoiPoint.lng.toFixed(5)} · {aoiAreaSqKm.toFixed(2)} km²
                </div>
                <h2 className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{aoiPoint.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => leafletMapRef.current?.setView([aoiPoint.lat, aoiPoint.lng], 13)}
                className="p-1.5 text-slate-400 hover:text-sky-400 cursor-pointer shrink-0"
                aria-label="Center map on AOI"
              >
                <LocateFixed className="w-4 h-4" />
              </button>
            </div>

            {/* Available Imagery Info for Selected Location */}
            <div className="p-3 rounded bg-[#080d1a] border border-slate-800 space-y-1.5 text-xs">
              <div className="font-semibold text-slate-200">Available Imagery at Selected Coordinates</div>
              <div className="text-slate-400">
                Active Source: <span className="text-slate-200">{activeSourceMeta.label}</span>
              </div>
              <div className="text-slate-400">
                Nominal Resolution: <span className="text-slate-200">{activeSourceMeta.resolution}</span>
              </div>
              <div className="text-slate-400">
                STAC Catalog Scenes Loaded:{' '}
                <span className="font-mono tabular-nums text-sky-300">{stacScenes.length}</span>
                {selectedScene ? ` · Latest ${selectedScene.datetime.slice(0, 10)}` : ''}
              </div>
              <div className="pt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleAnalyzeAoi()}
                  disabled={analyzingAoi}
                  className="flex-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer"
                >
                  {analyzingAoi ? 'Analyzing...' : 'AI Analyze Selected Area'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleFetchStacScenes(true)}
                  disabled={loadingScenes}
                  className="px-3 py-1.5 rounded border border-slate-700 hover:bg-slate-800 text-slate-200 cursor-pointer"
                >
                  Find Scenes
                </button>
              </div>
            </div>

            {selectedCandidate ? (
              <div className="space-y-3 text-xs pt-2 border-t border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-slate-300">
                    {selectedCandidate.id} {selectedCandidate.is_demo ? '· DEMO DATA' : ''}
                  </span>
                  <span
                    className={`font-medium ${
                      selectedCandidate.verification_status === 'Approved'
                        ? 'text-emerald-400'
                        : selectedCandidate.verification_status === 'Dismissed'
                        ? 'text-slate-500'
                        : 'text-amber-400'
                    }`}
                  >
                    {selectedCandidate.verification_status}
                  </span>
                </div>

                <div className="text-sm font-semibold text-slate-100">{selectedCandidate.title}</div>

                <div className="grid grid-cols-2 gap-2.5 bg-[#080d1a] border border-slate-800 rounded p-3">
                  <div>
                    <div className="text-slate-500">Satellite Source</div>
                    <div className="text-slate-200 mt-0.5 truncate">{selectedCandidate.source_name}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Acquisition Date</div>
                    <div className="font-mono text-slate-200 mt-0.5">{selectedCandidate.acquisition_date}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Disaster Type</div>
                    <div className="text-slate-200 mt-0.5">{selectedCandidate.disaster_type}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Est. Affected Extent</div>
                    <div className="font-mono tabular-nums text-sky-300 mt-0.5">
                      {selectedCandidate.area_sq_km} sq km
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Detected Buildings</div>
                    <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                      {selectedCandidate.detected_buildings_count}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Affected Roads</div>
                    <div className="font-mono tabular-nums text-orange-400 mt-0.5">
                      {selectedCandidate.affected_roads_count}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Rescue Priority</div>
                    <div className={`font-medium mt-0.5 ${getSeverityTextClass(selectedCandidate.rescue_priority_level)}`}>
                      {selectedCandidate.rescue_priority_level}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Human Detection</div>
                    <div className="text-amber-300 mt-0.5">{selectedCandidate.human_detection_status}</div>
                  </div>
                </div>

                {selectedOverlay && (
                  <div className="p-3 rounded bg-sky-950/30 border border-sky-800/50 space-y-1">
                    <div className="font-medium text-sky-300">
                      Overlay: {selectedOverlay.label} ({selectedOverlay.category})
                    </div>
                    <div className="text-amber-300">{selectedOverlay.verification_status}</div>
                    <p className="text-slate-300">{selectedOverlay.notes}</p>
                    <div className="text-slate-500 font-mono">
                      {selectedOverlay.source} · {formatDateTime(selectedOverlay.timestamp)}
                    </div>
                  </div>
                )}

                <div>
                  <div className="text-slate-400 font-medium mb-1">Damage & Evidence Summary</div>
                  <p className="text-slate-200 leading-relaxed">{selectedCandidate.evidence_summary}</p>
                </div>

                <div>
                  <div className="text-slate-400 font-medium mb-1">AI-Generated Explanation</div>
                  <p className="text-slate-300 leading-relaxed">{selectedCandidate.ai_explanation}</p>
                </div>

                {selectedCandidate.verification_status === 'Pending Verification' && (
                  <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={approvingId === selectedCandidate.id}
                      onClick={() => void handleApproveCandidate(selectedCandidate)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {approvingId === selectedCandidate.id ? 'Approving...' : 'Verify & Approve Incident'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDismissCandidate(selectedCandidate)}
                      className="px-3 py-2 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-300 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {selectedCandidate.approved_incident_id && (
                  <button
                    type="button"
                    onClick={() => {
                      const inc = incidents.find((i) => i.id === selectedCandidate.approved_incident_id);
                      if (inc) onOpenIncident(inc);
                    }}
                    className="w-full py-2 rounded border border-emerald-700/60 text-emerald-300 hover:bg-emerald-950/30 text-xs font-medium cursor-pointer"
                  >
                    Open Verified Incident {selectedCandidate.approved_incident_id}
                  </button>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                Click any location on the map or drag a box, then select <strong>AI Analyze Selected Area</strong>.
              </div>
            )}

            <div className="pt-3 border-t border-slate-800 space-y-2 text-xs">
              <div className="font-medium text-slate-300">Nearest Emergency Facilities (Data Layer)</div>
              {nearbyFacilities.map((f) => (
                <div key={f.id} className="flex items-center justify-between text-slate-400">
                  <span className="truncate text-slate-200">{f.name}</span>
                  <span className="shrink-0 ml-2">
                    {f.facility_type} · {f.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Candidate Switcher Queue */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Detected AOI Candidates ({candidates.length})</span>
              <span className="text-slate-400">Click to focus</span>
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCandidate(c);
                    setSelectedOverlay(null);
                    setAoiPoint({
                      lat: c.latitude,
                      lng: c.longitude,
                      name: c.location_name,
                      bbox: [c.longitude - 0.011, c.latitude - 0.008, c.longitude + 0.011, c.latitude + 0.008],
                    });
                    leafletMapRef.current?.setView([c.latitude, c.longitude], 13, { animate: true });
                  }}
                  className={`w-full text-left p-2.5 rounded border text-xs transition-colors cursor-pointer ${
                    selectedCandidate?.id === c.id
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-800 bg-[#080d1a] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-slate-300">{c.id}</span>
                    <span className={getSeverityTextClass(c.severity)}>{c.severity}</span>
                  </div>
                  <div className="font-medium text-slate-100 truncate mt-0.5">{c.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {c.verification_status} · {c.area_sq_km} sq km
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* AI Map Explorer Assistant */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <MessageSquare className="w-4 h-4 text-sky-400" />
              <span>AI Map Explorer Assistant</span>
            </div>

            <form onSubmit={handleAskAssistant} className="flex gap-2">
              <input
                type="text"
                value={mapQuestion}
                onChange={(e) => setMapQuestion(e.target.value)}
                placeholder="Ask about flood extent, surrounded buildings, or blocked roads..."
                className="flex-1 bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={askingAi || !mapQuestion.trim()}
                className="px-3 py-2 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs text-white cursor-pointer"
                aria-label="Ask AI assistant"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {[
                'Which areas are affected by flooding?',
                'Which buildings appear surrounded by floodwater?',
                'Where are possible rescue-priority locations?',
                'Which roads may be inaccessible?',
                'Which areas need further drone inspection?',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setMapQuestion(q)}
                  className="px-2 py-1 rounded bg-[#080d1a] hover:bg-slate-800 border border-slate-800 text-slate-300 text-left cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            {mapAnswer && (
              <div className="pt-2 border-t border-slate-800 text-xs space-y-1">
                <div className="text-sky-400 font-medium flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" />
                  <span>{mapAnswer.mode}</span>
                </div>
                <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">{mapAnswer.answer}</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
