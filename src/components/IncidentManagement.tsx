import {
  CheckCircle2,
  Edit3,
  FileText,
  MapPin,
  Plus,
  Satellite,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import {
  formatDateTime,
  getIncidentStatusClass,
  getSeverityTextClass,
} from '../lib/statusStyles.ts';
import type {
  Incident,
  IncidentCandidate,
  IncidentHistoryEntry,
  IncidentStatus,
  ResponseTeam,
} from '../types.ts';
import { IncidentFormModal } from './IncidentFormModal.tsx';

interface IncidentManagementProps {
  incidents: Incident[];
  candidates: IncidentCandidate[];
  teams: ResponseTeam[];
  selectedIncidentId: string | null;
  onSelectIncidentId: (id: string | null) => void;
  onOpenNewModal: () => void;
  onDataChanged: () => void;
  onViewOnMap: (incident: Incident) => void;
  onInspectCandidateOnMap: (candidate: IncidentCandidate) => void;
  onOpenExplorer: () => void;
}

export function IncidentManagement({
  incidents,
  candidates,
  teams,
  selectedIncidentId,
  onSelectIncidentId,
  onOpenNewModal,
  onDataChanged,
  onViewOnMap,
  onInspectCandidateOnMap,
  onOpenExplorer,
}: IncidentManagementProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [editingIncident, setEditingIncident] = useState<Incident | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Incident | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [detailHistory, setDetailHistory] = useState<IncidentHistoryEntry[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [aiBriefLoading, setAiBriefLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [candidateBusyId, setCandidateBusyId] = useState<string | null>(null);
  const [candidateNotice, setCandidateNotice] = useState<string | null>(null);
  const [candidateTeamMap, setCandidateTeamMap] = useState<Record<string, string>>({});

  const pendingCandidates = useMemo(
    () => candidates.filter((c) => c.verification_status === 'Pending Verification'),
    [candidates]
  );

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) || null,
    [incidents, selectedIncidentId]
  );

  useEffect(() => {
    if (!selectedIncidentId) {
      setDetailHistory([]);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .getIncidentDetail(selectedIncidentId)
      .then((res) => {
        if (!cancelled) setDetailHistory(res.history);
      })
      .catch(() => {
        if (!cancelled) setDetailHistory([]);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedIncidentId, incidents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (
        q &&
        !inc.id.toLowerCase().includes(q) &&
        !inc.title.toLowerCase().includes(q) &&
        !inc.location_name.toLowerCase().includes(q) &&
        !inc.region.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (typeFilter !== 'All' && inc.disaster_type !== typeFilter) return false;
      if (severityFilter !== 'All' && inc.severity !== severityFilter) return false;
      if (statusFilter !== 'All' && inc.status !== statusFilter) return false;
      return true;
    });
  }, [incidents, search, typeFilter, severityFilter, statusFilter]);

  const handleApproveCandidate = async (cand: IncidentCandidate) => {
    setCandidateBusyId(cand.id);
    setActionError(null);
    setCandidateNotice(null);
    try {
      const assignedTeamId = candidateTeamMap[cand.id] || null;
      const res = await api.approveCandidate(cand.id, assignedTeamId);
      setCandidateNotice(`Approved ${cand.id} -> created verified incident ${res.incident.id}.`);
      onSelectIncidentId(res.incident.id);
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to approve candidate.');
    } finally {
      setCandidateBusyId(null);
    }
  };

  const handleDismissCandidate = async (cand: IncidentCandidate) => {
    setCandidateBusyId(cand.id);
    setActionError(null);
    setCandidateNotice(null);
    try {
      await api.dismissCandidate(cand.id);
      setCandidateNotice(`Dismissed candidate ${cand.id}.`);
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to dismiss candidate.');
    } finally {
      setCandidateBusyId(null);
    }
  };

  const handleQuickStatusChange = async (inc: Incident, newStatus: IncidentStatus) => {
    setActionError(null);
    try {
      await api.updateIncident(inc.id, {
        status: newStatus,
        update_note: `Status updated to ${newStatus}`,
      });
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleGenerateBrief = async (inc: Incident) => {
    setAiBriefLoading(true);
    setActionError(null);
    try {
      await api.summarizeIncident(inc.id);
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate AI briefing.');
    } finally {
      setAiBriefLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      await api.deleteIncident(confirmDelete.id);
      if (selectedIncidentId === confirmDelete.id) {
        onSelectIncidentId(null);
      }
      setConfirmDelete(null);
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete incident.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Automated AI Incident Candidates (Primary Satellite/UAV Intake Queue) */}
      <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Automated Satellite & UAV Incident Candidates ({pendingCandidates.length} Pending Verification)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Generated from satellite/UAV AOI scans. Authorized responders verify evidence before dispatching teams.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenExplorer}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
          >
            <Satellite className="w-3.5 h-3.5" />
            <span>Analyze AOI on Satellite Map</span>
          </button>
        </div>

        {candidateNotice && (
          <div className="px-5 py-2.5 bg-emerald-950/40 border-b border-emerald-900/50 text-xs text-emerald-300">
            {candidateNotice}
          </div>
        )}

        {pendingCandidates.length === 0 ? (
          <div className="p-5 text-xs text-slate-400">
            No pending AI-detected candidates. Use Satellite Map Explorer to scan an area of interest.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {pendingCandidates.map((cand) => (
              <div
                key={cand.id}
                className="px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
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
                  <div className="text-sm font-semibold text-slate-100">{cand.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{cand.evidence_summary}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span className="font-mono tabular-nums">{cand.area_sq_km.toFixed(2)} km²</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{cand.detected_buildings_count} buildings</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{cand.affected_roads_count} roads</span>
                    <span aria-hidden="true">·</span>
                    <span>Human detection check: {cand.human_detection_status}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={candidateTeamMap[cand.id] || ''}
                    onChange={(e) =>
                      setCandidateTeamMap((prev) => ({ ...prev, [cand.id]: e.target.value }))
                    }
                    className="bg-[#080d1a] border border-slate-700/80 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
                    aria-label={`Assign response team for ${cand.id}`}
                  >
                    <option value="">Assign team on approval (optional)</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.status})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onInspectCandidateOnMap(cand)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Map</span>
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
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700 hover:border-red-800 hover:text-red-300 text-xs text-slate-400 cursor-pointer disabled:opacity-50"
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

      {/* Search and Filter Bar (with secondary Manual Registration button) */}
      <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search verified incidents by ID, title, location, or region..."
            className="w-full bg-[#080d1a] border border-slate-700/80 rounded-md pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-[#080d1a] border border-slate-700/80 rounded-md px-3 py-2 text-xs text-slate-200"
            aria-label="Filter by disaster type"
          >
            <option value="All">All Types</option>
            <option value="Flood">Flood</option>
            <option value="Wildfire">Wildfire</option>
            <option value="Earthquake">Earthquake</option>
            <option value="Landslide">Landslide</option>
            <option value="Storm">Storm</option>
            <option value="Infrastructure">Infrastructure</option>
            <option value="Hazmat">Hazmat</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="bg-[#080d1a] border border-slate-700/80 rounded-md px-3 py-2 text-xs text-slate-200"
            aria-label="Filter by severity"
          >
            <option value="All">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Moderate">Moderate</option>
            <option value="Low">Low</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#080d1a] border border-slate-700/80 rounded-md px-3 py-2 text-xs text-slate-200"
            aria-label="Filter by status"
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Responding">Responding</option>
            <option value="Contained">Contained</option>
            <option value="Resolved">Resolved</option>
          </select>

          <button
            type="button"
            onClick={onOpenNewModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Manual Entry</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded p-3">
          {actionError}
        </div>
      )}

      {/* Main Split: Verified Incidents Table + Detail Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div
          className={`${
            selectedIncident ? 'xl:col-span-7' : 'xl:col-span-12'
          } rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden`}
        >
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span>
              Verified Incidents: showing{' '}
              <span className="font-mono tabular-nums text-slate-200">{filtered.length}</span> of{' '}
              <span className="font-mono tabular-nums text-slate-200">{incidents.length}</span>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400 font-medium bg-[#0b1222]">
                  <th className="py-3 px-4 whitespace-nowrap">Incident ID</th>
                  <th className="py-3 px-4">Event & Location</th>
                  <th className="py-3 px-4 whitespace-nowrap">Type</th>
                  <th className="py-3 px-4 whitespace-nowrap">Severity</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Team</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-4 text-center text-slate-400">
                      No incidents match the current search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  filtered.map((inc) => {
                    const isSelected = selectedIncidentId === inc.id;
                    return (
                      <tr
                        key={inc.id}
                        onClick={() => onSelectIncidentId(inc.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-sky-500/10' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          <div>{inc.id}</div>
                          {inc.is_demo === 1 && <div className="text-[11px] text-amber-400">DEMO DATA</div>}
                        </td>
                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="font-medium text-slate-100 truncate">{inc.title}</div>
                          <div className="text-slate-400 truncate mt-0.5">
                            {inc.location_name} · {inc.region}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{inc.disaster_type}</td>
                        <td className={`py-3 px-4 font-medium whitespace-nowrap ${getSeverityTextClass(inc.severity)}`}>
                          {inc.severity}
                        </td>
                        <td className={`py-3 px-4 font-medium whitespace-nowrap ${getIncidentStatusClass(inc.status)}`}>
                          {inc.status}
                        </td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                          {inc.assigned_team_name || <span className="text-slate-500">Unassigned</span>}
                        </td>
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingIncident(inc)}
                              className="p-1.5 text-slate-400 hover:text-sky-400 cursor-pointer"
                              aria-label={`Edit ${inc.id}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(inc)}
                              className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                              aria-label={`Delete ${inc.id}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Incident Detail & History Drawer */}
        {selectedIncident && (
          <aside className="xl:col-span-5 rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono tabular-nums text-slate-300">{selectedIncident.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedIncident.disaster_type}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`font-medium ${getSeverityTextClass(selectedIncident.severity)}`}>
                    {selectedIncident.severity}
                  </span>
                  {selectedIncident.is_demo === 1 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400">DEMO DATA</span>
                    </>
                  )}
                </div>
                <h2 className="text-base font-semibold text-slate-100">{selectedIncident.title}</h2>
                <div className="text-xs text-slate-400">
                  {selectedIncident.location_name} ({selectedIncident.region})
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectIncidentId(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close detail panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-sm text-slate-200 leading-relaxed">{selectedIncident.description}</p>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                <div>
                  <div className="text-slate-500">Coordinates</div>
                  <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                    {selectedIncident.latitude.toFixed(4)}, {selectedIncident.longitude.toFixed(4)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Affected Radius</div>
                  <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                    {selectedIncident.affected_radius_m} m
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Reported At</div>
                  <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                    {formatDateTime(selectedIncident.reported_at)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Assigned Unit</div>
                  <div className="text-slate-200 mt-0.5">
                    {selectedIncident.assigned_team_name || 'Unassigned'}
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Status & Actions */}
            <div className="pt-3 border-t border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400">Update Status</span>
                <div className="flex flex-wrap gap-1.5">
                  {(['Active', 'Responding', 'Contained', 'Resolved'] as IncidentStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void handleQuickStatusChange(selectedIncident, st)}
                      className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                        selectedIncident.status === st
                          ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                          : 'bg-[#080d1a] border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setEditingIncident(selectedIncident)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Record</span>
                </button>
                <button
                  type="button"
                  onClick={() => onViewOnMap(selectedIncident)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>View on Satellite Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateBrief(selectedIncident)}
                  disabled={aiBriefLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{aiBriefLoading ? 'Generating...' : 'Generate AI Briefing'}</span>
                </button>
              </div>
            </div>

            {selectedIncident.ai_summary && (
              <div className="p-3.5 rounded-md bg-[#080d1a] border border-slate-800 space-y-1">
                <div className="text-xs font-medium text-sky-400">AI Operational Briefing</div>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {selectedIncident.ai_summary}
                </p>
              </div>
            )}

            {/* Incident History Timeline */}
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-300">Incident History Log</h3>
              {detailLoading ? (
                <div className="text-xs text-slate-500">Loading history...</div>
              ) : detailHistory.length === 0 ? (
                <div className="text-xs text-slate-500">No history entries recorded.</div>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                  {detailHistory.map((h) => (
                    <div key={h.id} className="text-xs border-b border-slate-800/70 pb-2 last:border-0">
                      <div className="flex items-center justify-between text-slate-300 font-medium">
                        <span>{h.action}</span>
                        <span className="font-mono tabular-nums text-slate-500">{formatDateTime(h.created_at)}</span>
                      </div>
                      <p className="text-slate-400 mt-0.5">{h.notes}</p>
                      <div className="text-slate-500 mt-0.5">Logged by {h.actor}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Edit Incident Modal */}
      {editingIncident && (
        <IncidentFormModal
          initialIncident={editingIncident}
          teams={teams}
          onClose={() => setEditingIncident(null)}
          onSaved={() => {
            setEditingIncident(null);
            onDataChanged();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75">
          <div className="w-full max-w-md rounded-lg bg-[#0f172a] border border-slate-800 p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-100">Confirm Incident Deletion</h2>
            <p className="text-sm text-slate-300">
              Are you sure you want to permanently remove incident{' '}
              <span className="font-mono text-slate-100">{confirmDelete.id}</span> ({confirmDelete.title}) and its
              history log?
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-md border border-slate-700 text-sm text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-md bg-red-600 hover:bg-red-500 text-sm font-medium text-white cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete Incident'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
