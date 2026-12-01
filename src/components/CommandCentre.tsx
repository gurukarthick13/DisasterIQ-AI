import L from 'leaflet';
import {
  ArrowRight,
  CheckCircle2,
  MapPin,
  MessageSquare,
  Radar,
  Satellite,
  Send,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api.ts';
import {
  formatDateTime,
  getIncidentStatusClass,
  getOperationStatusClass,
  getSeverityColor,
  getSeverityTextClass,
} from '../lib/statusStyles.ts';
import type { DashboardSummary, Incident, IncidentCandidate } from '../types.ts';
import type { ModuleKey } from './Layout.tsx';

interface CommandCentreProps {
  data: DashboardSummary | null;
  incidents: Incident[];
  candidates: IncidentCandidate[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onNavigate: (module: ModuleKey) => void;
  onInspectIncident: (incident: Incident) => void;
  onInspectCandidateOnMap: (candidate: IncidentCandidate) => void;
}

export function CommandCentre({
  data,
  incidents,
  candidates,
  loading,
  error,
  onRefresh,
  onNavigate,
  onInspectIncident,
  onInspectCandidateOnMap,
}: CommandCentreProps) {
  const miniMapRef = useRef<HTMLDivElement | null>(null);
  const miniLeafletRef = useRef<L.Map | null>(null);
  const miniOverlayRef = useRef<L.LayerGroup | null>(null);

  const [question, setQuestion] = useState('');
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryResult, setQueryResult] = useState<{ mode: string; answer: string } | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [candidateBusyId, setCandidateBusyId] = useState<string | null>(null);
  const [candidateNotice, setCandidateNotice] = useState<string | null>(null);

  // Initialize embedded live satellite preview map in Command Centre
  useEffect(() => {
    if (!miniMapRef.current || miniLeafletRef.current) return;

    const map = L.map(miniMapRef.current, {
      center: [47.56, -122.28],
      zoom: 10,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Imagery &copy; Esri',
        maxZoom: 18,
      }
    ).addTo(map);

    const overlays = L.layerGroup().addTo(map);
    miniLeafletRef.current = map;
    miniOverlayRef.current = overlays;

    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      miniLeafletRef.current = null;
      miniOverlayRef.current = null;
    };
  }, [data]);

  // Sync candidate AOIs and verified incidents onto mini satellite overview map
  useEffect(() => {
    const map = miniLeafletRef.current;
    const group = miniOverlayRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    for (const cand of candidates) {
      if (cand.verification_status === 'Dismissed') continue;
      const color = getSeverityColor(cand.severity);
      boundsPoints.push([cand.latitude, cand.longitude]);

      L.circle([cand.latitude, cand.longitude], {
        radius: Math.max(250, cand.affected_radius_m),
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.22,
        dashArray: cand.verification_status === 'Pending Verification' ? '4 4' : undefined,
      })
        .bindTooltip(`${cand.id}: ${cand.title} (${cand.verification_status})`)
        .on('click', () => onInspectCandidateOnMap(cand))
        .addTo(group);
    }

    for (const inc of incidents) {
      const color = getSeverityColor(inc.severity);
      boundsPoints.push([inc.latitude, inc.longitude]);
      L.circleMarker([inc.latitude, inc.longitude], {
        radius: 6,
        color: '#080d1a',
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.95,
      })
        .bindTooltip(`${inc.id}: ${inc.title} (${inc.status})`)
        .addTo(group);
    }

    if (boundsPoints.length > 0) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [26, 26], maxZoom: 12 });
    }
  }, [candidates, incidents, onInspectCandidateOnMap]);

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim() || queryLoading) return;
    setQueryLoading(true);
    setQueryError(null);
    try {
      const res = await api.queryAI(question.trim());
      setQueryResult(res);
    } catch (err) {
      setQueryError(err instanceof Error ? err.message : 'Unable to query records.');
    } finally {
      setQueryLoading(false);
    }
  };

  const handleApproveCandidate = async (cand: IncidentCandidate) => {
    setCandidateBusyId(cand.id);
    setCandidateNotice(null);
    try {
      const res = await api.approveCandidate(cand.id);
      setCandidateNotice(`Verified ${cand.id} and promoted to active incident ${res.incident.id}.`);
      onRefresh();
    } catch (err) {
      setCandidateNotice(err instanceof Error ? err.message : 'Failed to approve candidate.');
    } finally {
      setCandidateBusyId(null);
    }
  };

  const handleDismissCandidate = async (cand: IncidentCandidate) => {
    setCandidateBusyId(cand.id);
    setCandidateNotice(null);
    try {
      await api.dismissCandidate(cand.id);
      setCandidateNotice(`Dismissed candidate ${cand.id} from active queue.`);
      onRefresh();
    } catch (err) {
      setCandidateNotice(err instanceof Error ? err.message : 'Failed to dismiss candidate.');
    } finally {
      setCandidateBusyId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-72 rounded-lg bg-[#0f172a] border border-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-lg bg-[#0f172a] border border-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg bg-[#0f172a] border border-red-900/60 p-6 space-y-3">
        <h2 className="text-base font-semibold text-red-400">Unable to load Command Centre data</h2>
        <p className="text-sm text-slate-300">{error || 'Backend data unavailable.'}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-100 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const {
    kpis,
    satelliteMonitoring,
    pendingCandidates,
    byDisasterType,
    bySeverity,
    byRegion,
    recentIncidents,
    activeOperations,
    aiStatus,
  } = data;

  return (
    <div className="space-y-6">
      {/* Satellite-First Hero Command Panel + Embedded Live Satellite Map Preview */}
      <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden grid grid-cols-1 xl:grid-cols-12">
        <div className="xl:col-span-7 relative min-h-[320px] bg-[#080d1a]">
          <div ref={miniMapRef} className="w-full h-full min-h-[320px]" aria-label="Satellite overview map" />
          <div className="absolute top-3 left-3 z-[400] bg-[#080d1a]/90 border border-slate-700/80 rounded-md px-3 py-1.5 text-xs text-slate-200 flex items-center gap-2">
            <Satellite className="w-3.5 h-3.5 text-sky-400" />
            <span>Live Satellite Overlay Preview · Click any AOI to inspect</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="absolute bottom-3 right-3 z-[400] inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-sky-600 hover:bg-sky-500 text-xs sm:text-sm font-semibold text-white shadow-lg cursor-pointer"
          >
            <Satellite className="w-4 h-4" />
            <span>EXPLORE SATELLITE MAP</span>
          </button>
        </div>

        <div className="xl:col-span-5 p-5 flex flex-col justify-between gap-4 border-t xl:border-t-0 xl:border-l border-slate-800">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radar className="w-4 h-4 text-sky-400" />
                <h2 className="text-base font-semibold text-slate-100">Satellite & UAV Monitoring Status</h2>
              </div>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {satelliteMonitoring.latestImageryDate}
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">{satelliteMonitoring.isroStatus}</p>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-800">
              <div>
                <div className="text-[11px] text-slate-400">Monitored AOIs</div>
                <div className="text-xl font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
                  {satelliteMonitoring.monitoredAreasCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Est. Flood Area</div>
                <div className="text-xl font-semibold font-mono tabular-nums text-sky-400 mt-0.5">
                  {satelliteMonitoring.estimatedFloodAreaSqKm.toFixed(1)} km²
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Pending Review</div>
                <div className="text-xl font-semibold font-mono tabular-nums text-amber-400 mt-0.5">
                  {satelliteMonitoring.pendingCandidatesCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Detected Buildings</div>
                <div className="text-xl font-semibold font-mono tabular-nums text-orange-400 mt-0.5">
                  {satelliteMonitoring.detectedBuildingsTotal}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Rescue Priority Zones</div>
                <div className="text-xl font-semibold font-mono tabular-nums text-red-400 mt-0.5">
                  {satelliteMonitoring.rescuePriorityCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Active Sources</div>
                <div className="text-xs font-medium text-emerald-400 mt-1.5">
                  Esri · GIBS · STAC
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onNavigate('explorer')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-sky-600 hover:bg-sky-500 text-xs sm:text-sm font-medium text-white cursor-pointer"
            >
              <Satellite className="w-4 h-4" />
              <span>Explore Satellite Map</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assessment')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              <span>Open UAV & Image Lab</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Automated Incident Candidate Verification Queue */}
      <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Pending Satellite & UAV Incident Verification Queue
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              AI-detected candidates awaiting authority approval before dispatch · Pre-seeded scenarios labelled DEMO DATA
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('incidents')}
            className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
          >
            Open Verification & Incident Ledger
          </button>
        </div>

        {candidateNotice && (
          <div className="px-5 py-2.5 bg-sky-950/40 border-b border-sky-900/50 text-xs text-sky-300">
            {candidateNotice}
          </div>
        )}

        {pendingCandidates.length === 0 ? (
          <div className="p-5 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-3">
            <span>No unverified satellite candidates in the queue. Select an AOI in Satellite Map Explorer to run automated detection.</span>
            <button
              type="button"
              onClick={() => onNavigate('explorer')}
              className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Scan New AOI
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {pendingCandidates.map((cand) => (
              <div
                key={cand.id}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-800/25 transition-colors"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono tabular-nums text-slate-300">{cand.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{cand.disaster_type}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-medium ${getSeverityTextClass(cand.severity)}`}>{cand.severity}</span>
                    <span aria-hidden="true">·</span>
                    <span>{cand.source_name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{cand.acquisition_date}</span>
                    {cand.is_demo === 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-400 font-medium">DEMO DATA</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-medium text-slate-100">{cand.title}</div>
                  <p className="text-xs text-slate-400 leading-relaxed">{cand.evidence_summary}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 font-mono tabular-nums">
                    <span>{cand.area_sq_km.toFixed(2)} km²</span>
                    <span aria-hidden="true">·</span>
                    <span>{cand.detected_buildings_count} buildings flagged</span>
                    <span aria-hidden="true">·</span>
                    <span>{cand.affected_roads_count} roads affected</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans text-slate-300">
                      Human visual check: {cand.human_detection_status}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onInspectCandidateOnMap(cand)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Inspect on Map</span>
                  </button>
                  <button
                    type="button"
                    disabled={candidateBusyId === cand.id}
                    onClick={() => void handleApproveCandidate(cand)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{candidateBusyId === cand.id ? 'Approving...' : 'Verify & Approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={candidateBusyId === cand.id}
                    onClick={() => void handleDismissCandidate(cand)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 hover:border-red-800 hover:text-red-300 text-xs text-slate-400 cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Dismiss</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Primary KPI Strip */}
      <section aria-label="Primary incident metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <div className="text-xs font-medium text-slate-400">Total Verified Incidents</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-semibold font-mono tabular-nums text-slate-50">
              {kpis.totalIncidents}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">{byRegion.length} regions</span>
          </div>
          <div className="mt-3 text-xs text-slate-500">Approved & persisted records</div>
        </div>

        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <div className="text-xs font-medium text-slate-400">Active Emergencies</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-semibold font-mono tabular-nums text-orange-400">
              {kpis.activeEmergencies}
            </span>
            <span className="text-xs text-orange-400/90 tabular-nums">
              {kpis.activeOperations} active ops
            </span>
          </div>
          <div className="mt-3 text-xs text-slate-500">Status: Active or Responding</div>
        </div>

        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <div className="text-xs font-medium text-slate-400">Critical Incidents</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-semibold font-mono tabular-nums text-red-400">
              {kpis.criticalIncidents}
            </span>
            <span className="text-xs text-red-400/90">Immediate priority</span>
          </div>
          <div className="mt-3 text-xs text-slate-500">Unresolved Level-1 alerts</div>
        </div>

        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <div className="text-xs font-medium text-slate-400">Resolved Incidents</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-semibold font-mono tabular-nums text-emerald-400">
              {kpis.resolvedIncidents}
            </span>
            <span className="text-xs text-emerald-400/90 tabular-nums">
              {kpis.availableTeams}/{kpis.totalTeams} teams ready
            </span>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            {kpis.lowStockResources} supply line(s) low/depleted
          </div>
        </div>
      </section>

      {/* Natural Language Operations Query Bar */}
      <section className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100">
              Natural-Language Disaster & Satellite Records Query
            </h2>
          </div>
          <div className="text-xs text-slate-400">
            <span>Engine:</span>{' '}
            <span className={aiStatus.liveAiConfigured ? 'text-emerald-400' : 'text-amber-400'}>
              {aiStatus.modeLabel}
            </span>
          </div>
        </div>

        <form onSubmit={handleAsk} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about active incidents, satellite detections, team readiness, or supply shortages..."
            className="flex-1 bg-[#080d1a] border border-slate-700/80 rounded-md px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            disabled={queryLoading || !question.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-sm font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{queryLoading ? 'Querying...' : 'Query Records'}</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-2 text-xs">
          {[
            'Summarize all critical unresolved incidents',
            'Which response teams are currently available?',
            'List low-stock or depleted emergency supplies',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setQuestion(preset)}
              className="px-2.5 py-1 rounded bg-slate-800/70 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>

        {queryError && <div className="text-xs text-red-400">{queryError}</div>}

        {queryResult && (
          <div className="pt-3 border-t border-slate-800 space-y-1.5">
            <div className="text-xs text-slate-400">
              Response Mode: <span className="text-slate-200 font-medium">{queryResult.mode}</span>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">{queryResult.answer}</p>
          </div>
        )}
      </section>

      {/* Charts Row: Disaster Risk Overview & Severity Distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-lg bg-[#0f172a] border border-slate-800 p-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Disaster Risk Overview by Category</h2>
              <p className="text-xs text-slate-400 mt-0.5">Incident frequency across active & historical records</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
            >
              <span>Full Analytics</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byDisasterType} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="type" tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={{ stroke: '#1e293b' }} />
                <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={{ stroke: '#1e293b' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#080d1a',
                    borderColor: '#1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Incidents" fill="#38bdf8" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 flex flex-col">
          <h2 className="text-base font-semibold text-slate-100">Severity Distribution</h2>
          <p className="text-xs text-slate-400 mt-0.5 mb-3">Classification across all logged incidents</p>
          <div className="h-44 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={bySeverity}
                  dataKey="count"
                  nameKey="severity"
                  innerRadius={44}
                  outerRadius={68}
                  paddingAngle={3}
                  stroke="none"
                >
                  {bySeverity.map((entry) => (
                    <Cell key={entry.severity} fill={getSeverityColor(entry.severity)} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#080d1a',
                    borderColor: '#1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs border-t border-slate-800 pt-3">
            {bySeverity.map((s) => (
              <div key={s.severity} className="flex items-center justify-between">
                <span className={`font-medium ${getSeverityTextClass(s.severity)}`}>{s.severity}</span>
                <span className="font-mono tabular-nums text-slate-200">{s.count}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom Grid: Recent Incident Activity, Location Summary, Response Status */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Recent Incident Activity</h2>
              <p className="text-xs text-slate-400 mt-0.5">Click any row to inspect details and history</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('incidents')}
              className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
            >
              Manage All
            </button>
          </div>

          <div className="divide-y divide-slate-800/80">
            {recentIncidents.length === 0 ? (
              <div className="p-6 text-sm text-slate-400">No incidents recorded yet.</div>
            ) : (
              recentIncidents.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => onInspectIncident(inc)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-800/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono tabular-nums text-slate-300">{inc.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{inc.disaster_type}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${getSeverityTextClass(inc.severity)}`}>{inc.severity}</span>
                      {inc.is_demo === 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-400/90 font-medium">DEMO DATA</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-100 truncate">{inc.title}</div>
                    <div className="text-xs text-slate-400 truncate">
                      {inc.location_name} — {inc.region}
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0 space-y-1">
                    <div className={`text-xs font-medium ${getIncidentStatusClass(inc.status)}`}>{inc.status}</div>
                    <div className="text-xs font-mono tabular-nums text-slate-500">
                      {formatDateTime(inc.reported_at)}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-100">Location-Based Summary</h2>
              <button
                type="button"
                onClick={() => onNavigate('explorer')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
              >
                Open Map
              </button>
            </div>
            <div className="divide-y divide-slate-800/80">
              {byRegion.map((reg) => (
                <div key={reg.region} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="text-sm font-medium text-slate-200">{reg.region}</div>
                    <div className="text-slate-400 mt-0.5 tabular-nums">
                      {reg.active} active · {reg.critical} critical
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-100">{reg.total}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-100">Active Response Operations</h2>
              <button
                type="button"
                onClick={() => onNavigate('response')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
              >
                Dispatch
              </button>
            </div>
            <div className="divide-y divide-slate-800/80">
              {activeOperations.length === 0 ? (
                <div className="p-5 text-xs text-slate-400">No pending or active operations.</div>
              ) : (
                activeOperations.map((op) => (
                  <div key={op.id} className="px-5 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono tabular-nums text-slate-400">{op.id}</span>
                      <span className={`font-medium ${getOperationStatusClass(op.status)}`}>{op.status}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-200 truncate">{op.operation_name}</div>
                    <div className="text-xs text-slate-400 truncate">
                      {op.team_name || 'Unassigned'} · {op.priority} priority
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
