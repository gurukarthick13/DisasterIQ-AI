import { Phone, Plus, Radio, Search, Trash2, Users } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '../lib/api.ts';
import {
  formatDateTime,
  getOperationStatusClass,
  getResourceStatusClass,
  getTeamStatusClass,
} from '../lib/statusStyles.ts';
import type {
  EmergencyFacility,
  EmergencyResource,
  Incident,
  OperationStatus,
  RescueOperation,
  ResponseTeam,
  TeamStatus,
} from '../types.ts';

type ResponseTab = 'operations' | 'teams' | 'resources' | 'directory';

interface ResponseManagementProps {
  incidents: Incident[];
  teams: ResponseTeam[];
  operations: RescueOperation[];
  resources: EmergencyResource[];
  facilities: EmergencyFacility[];
  onDataChanged: () => void;
}

export function ResponseManagement({
  incidents,
  teams,
  operations,
  resources,
  facilities,
  onDataChanged,
}: ResponseManagementProps) {
  const [activeTab, setActiveTab] = useState<ResponseTab>('operations');
  const [error, setError] = useState<string | null>(null);

  // Operation creation state
  const [showNewOp, setShowNewOp] = useState(false);
  const [opName, setOpName] = useState('');
  const [opIncidentId, setOpIncidentId] = useState('');
  const [opTeamId, setOpTeamId] = useState('');
  const [opPriority, setOpPriority] = useState<'Critical' | 'High' | 'Routine'>('High');
  const [opResources, setOpResources] = useState('');
  const [opNotes, setOpNotes] = useState('');
  const [submittingOp, setSubmittingOp] = useState(false);

  // Team creation state
  const [showNewTeam, setShowNewTeam] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [unitType, setUnitType] = useState('Search & Rescue');
  const [personnelCount, setPersonnelCount] = useState('10');
  const [baseLocation, setBaseLocation] = useState('');
  const [leadOfficer, setLeadOfficer] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactRadio, setContactRadio] = useState('');
  const [submittingTeam, setSubmittingTeam] = useState(false);

  // Resource creation state
  const [showNewResource, setShowNewResource] = useState(false);
  const [resName, setResName] = useState('');
  const [resCategory, setResCategory] = useState('Medical');
  const [resTotal, setResTotal] = useState('100');
  const [resUnit, setResUnit] = useState('units');
  const [resDepot, setResDepot] = useState('');
  const [submittingRes, setSubmittingRes] = useState(false);

  // Directory search
  const [dirSearch, setDirSearch] = useState('');

  const pendingOrActiveOps = useMemo(
    () => operations.filter((o) => o.status === 'Pending' || o.status === 'In Progress'),
    [operations]
  );
  const completedOps = useMemo(
    () => operations.filter((o) => o.status === 'Completed' || o.status === 'Aborted'),
    [operations]
  );

  const handleCreateOperation = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittingOp(true);
    try {
      await api.createOperation({
        operation_name: opName.trim(),
        incident_id: opIncidentId || null,
        team_id: opTeamId || null,
        priority: opPriority,
        status: opTeamId ? 'In Progress' : 'Pending',
        assigned_resources: opResources.trim() || 'Standard Response Kit',
        notes: opNotes.trim() || 'Operation dispatched from Command Desk.',
      });
      setOpName('');
      setOpIncidentId('');
      setOpTeamId('');
      setOpResources('');
      setOpNotes('');
      setShowNewOp(false);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register operation.');
    } finally {
      setSubmittingOp(false);
    }
  };

  const handleOpStatus = async (op: RescueOperation, status: OperationStatus) => {
    setError(null);
    try {
      await api.updateOperation(op.id, { status });
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update operation status.');
    }
  };

  const handleDeleteOp = async (id: string) => {
    setError(null);
    try {
      await api.deleteOperation(id);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove operation.');
    }
  };

  const handleCreateTeam = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittingTeam(true);
    try {
      await api.createTeam({
        name: teamName.trim(),
        unit_type: unitType,
        personnel_count: Number(personnelCount),
        base_location: baseLocation.trim(),
        lead_officer: leadOfficer.trim(),
        contact_phone: contactPhone.trim(),
        contact_radio: contactRadio.trim() || 'CH-08',
        status: 'Available',
      });
      setTeamName('');
      setBaseLocation('');
      setLeadOfficer('');
      setContactPhone('');
      setContactRadio('');
      setShowNewTeam(false);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register response team.');
    } finally {
      setSubmittingTeam(false);
    }
  };

  const handleTeamStatus = async (team: ResponseTeam, status: TeamStatus) => {
    setError(null);
    try {
      await api.updateTeam(team.id, { status });
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update team availability.');
    }
  };

  const handleResourceDelta = async (res: EmergencyResource, deltaAllocated: number) => {
    setError(null);
    const nextAllocated = Math.max(0, Math.min(res.quantity_total, res.quantity_allocated + deltaAllocated));
    try {
      await api.updateResource(res.id, { quantity_allocated: nextAllocated });
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update resource allocation.');
    }
  };

  const handleCreateResource = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittingRes(true);
    try {
      await api.createResource({
        name: resName.trim(),
        category: resCategory,
        quantity_total: Number(resTotal),
        quantity_allocated: 0,
        unit: resUnit.trim() || 'units',
        depot_location: resDepot.trim(),
      });
      setResName('');
      setResDepot('');
      setShowNewResource(false);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add emergency resource.');
    } finally {
      setSubmittingRes(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#0f172a] border border-slate-800">
          {(
            [
              { key: 'operations', label: `Rescue Operations (${operations.length})` },
              { key: 'teams', label: `Response Teams (${teams.length})` },
              { key: 'resources', label: `Supplies & Resources (${resources.length})` },
              { key: 'directory', label: 'Emergency Directory' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'operations' && (
            <button
              type="button"
              onClick={() => setShowNewOp((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Operation</span>
            </button>
          )}
          {activeTab === 'teams' && (
            <button
              type="button"
              onClick={() => setShowNewTeam((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Response Team</span>
            </button>
          )}
          {activeTab === 'resources' && (
            <button
              type="button"
              onClick={() => setShowNewResource((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Supply Item</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded p-3">{error}</div>
      )}

      {/* TAB 1: RESCUE OPERATIONS */}
      {activeTab === 'operations' && (
        <div className="space-y-6">
          {showNewOp && (
            <form
              onSubmit={handleCreateOperation}
              className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-100">Register Emergency Response Operation</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Operation Name</label>
                  <input
                    type="text"
                    required
                    value={opName}
                    onChange={(e) => setOpName(e.target.value)}
                    placeholder="e.g., Sector 4 Flood Evacuation"
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Linked Incident</label>
                  <select
                    value={opIncidentId}
                    onChange={(e) => setOpIncidentId(e.target.value)}
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="">General / Unlinked</option>
                    {incidents.map((inc) => (
                      <option key={inc.id} value={inc.id}>
                        {inc.id} — {inc.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Assign Team</label>
                  <select
                    value={opTeamId}
                    onChange={(e) => setOpTeamId(e.target.value)}
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="">Pending Assignment</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Priority</label>
                  <select
                    value={opPriority}
                    onChange={(e) => setOpPriority(e.target.value as 'Critical' | 'High' | 'Routine')}
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Routine">Routine</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Allocated Resources</label>
                  <input
                    type="text"
                    value={opResources}
                    onChange={(e) => setOpResources(e.target.value)}
                    placeholder="e.g., 2x Rescue Boats, Trauma Kits"
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Operational Notes</label>
                  <input
                    type="text"
                    value={opNotes}
                    onChange={(e) => setOpNotes(e.target.value)}
                    placeholder="Scope, staging point, instructions..."
                    className="w-full bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewOp(false)}
                  className="px-3.5 py-2 rounded border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOp}
                  className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
                >
                  {submittingOp ? 'Dispatching...' : 'Save Operation'}
                </button>
              </div>
            </form>
          )}

          {/* Pending & In Progress Operations */}
          <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Pending & Active Operations ({pendingOrActiveOps.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-800/80">
              {pendingOrActiveOps.length === 0 ? (
                <div className="p-6 text-xs text-slate-400">No pending or in-progress operations.</div>
              ) : (
                pendingOrActiveOps.map((op) => (
                  <div
                    key={op.id}
                    className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono tabular-nums text-slate-300">{op.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{op.priority} Priority</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-medium ${getOperationStatusClass(op.status)}`}>{op.status}</span>
                        {op.is_demo === 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-400">DEMO DATA</span>
                          </>
                        )}
                      </div>
                      <div className="text-sm font-medium text-slate-100">{op.operation_name}</div>
                      <div className="text-xs text-slate-400">
                        Unit: <span className="text-slate-200">{op.team_name || 'Unassigned'}</span> · Incident:{' '}
                        <span className="text-slate-200">{op.incident_title || op.incident_id || 'Standalone'}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Resources: {op.assigned_resources} · Started {formatDateTime(op.started_at)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(['Pending', 'In Progress', 'Completed', 'Aborted'] as OperationStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => void handleOpStatus(op, st)}
                          className={`px-2.5 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                            op.status === st
                              ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                              : 'bg-[#080d1a] border-slate-700 text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => void handleDeleteOp(op.id)}
                        className="p-1.5 text-slate-500 hover:text-red-400 cursor-pointer"
                        aria-label={`Delete operation ${op.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Completed Operations */}
          <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800">
              <h2 className="text-sm font-semibold text-slate-100">
                Completed & Closed Operations ({completedOps.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-800/80">
              {completedOps.length === 0 ? (
                <div className="p-6 text-xs text-slate-400">No completed operations yet.</div>
              ) : (
                completedOps.map((op) => (
                  <div key={op.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-slate-400">
                        <span className="font-mono tabular-nums text-slate-300">{op.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-medium ${getOperationStatusClass(op.status)}`}>{op.status}</span>
                      </div>
                      <div className="text-sm font-medium text-slate-200">{op.operation_name}</div>
                      <div className="text-slate-500">{op.notes}</div>
                    </div>
                    <div className="font-mono tabular-nums text-slate-400 shrink-0">
                      Closed {formatDateTime(op.completed_at)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: RESPONSE TEAMS */}
      {activeTab === 'teams' && (
        <div className="space-y-6">
          {showNewTeam && (
            <form
              onSubmit={handleCreateTeam}
              className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-100">Register Response Team</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Team Name (e.g., Golf Drone Recon)"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <select
                  value={unitType}
                  onChange={(e) => setUnitType(e.target.value)}
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                >
                  <option value="Search & Rescue">Search & Rescue</option>
                  <option value="Fire & Hazmat">Fire & Hazmat</option>
                  <option value="Medical Triage">Medical Triage</option>
                  <option value="Structural Engineering">Structural Engineering</option>
                  <option value="Logistics & Relief">Logistics & Relief</option>
                </select>
                <input
                  type="number"
                  min={1}
                  required
                  value={personnelCount}
                  onChange={(e) => setPersonnelCount(e.target.value)}
                  placeholder="Personnel Count"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={baseLocation}
                  onChange={(e) => setBaseLocation(e.target.value)}
                  placeholder="Base Station / Staging Location"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={leadOfficer}
                  onChange={(e) => setLeadOfficer(e.target.value)}
                  placeholder="Lead Officer Name"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="Phone Number"
                    className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    value={contactRadio}
                    onChange={(e) => setContactRadio(e.target.value)}
                    placeholder="Radio Ch"
                    className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewTeam(false)}
                  className="px-3.5 py-2 rounded border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTeam}
                  className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
                >
                  {submittingTeam ? 'Adding...' : 'Add Team'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {teams.map((team) => (
              <div key={team.id} className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono tabular-nums text-slate-400">
                      {team.id} · {team.unit_type}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100 mt-0.5">{team.name}</h3>
                  </div>
                  <span className={`text-xs font-medium ${getTeamStatusClass(team.status)}`}>{team.status}</span>
                </div>

                <div className="text-xs text-slate-400 space-y-1">
                  <div>Lead: <span className="text-slate-200">{team.lead_officer}</span></div>
                  <div>Base: <span className="text-slate-200">{team.base_location}</span></div>
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-slate-500" />
                    <span className="tabular-nums text-slate-200">{team.personnel_count} active personnel</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 flex flex-wrap gap-1.5">
                  {(['Available', 'Deployed', 'Standby', 'Offline'] as TeamStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void handleTeamStatus(team, st)}
                      className={`px-2.5 py-1 rounded text-xs border cursor-pointer ${
                        team.status === st
                          ? 'bg-sky-500/20 border-sky-500/50 text-sky-300 font-medium'
                          : 'bg-[#080d1a] border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: RESOURCES & SUPPLIES */}
      {activeTab === 'resources' && (
        <div className="space-y-6">
          {showNewResource && (
            <form
              onSubmit={handleCreateResource}
              className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-100">Register Emergency Supply Stock</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="text"
                  required
                  value={resName}
                  onChange={(e) => setResName(e.target.value)}
                  placeholder="Supply Item Name"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <select
                  value={resCategory}
                  onChange={(e) => setResCategory(e.target.value)}
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                >
                  <option value="Medical">Medical</option>
                  <option value="Water & Food">Water & Food</option>
                  <option value="Shelter">Shelter</option>
                  <option value="Power & Comms">Power & Comms</option>
                  <option value="Heavy Equipment">Heavy Equipment</option>
                  <option value="Vehicles">Vehicles</option>
                </select>
                <input
                  type="number"
                  min={1}
                  required
                  value={resTotal}
                  onChange={(e) => setResTotal(e.target.value)}
                  placeholder="Total Quantity"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={resUnit}
                  onChange={(e) => setResUnit(e.target.value)}
                  placeholder="Unit (kits, cases)"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={resDepot}
                  onChange={(e) => setResDepot(e.target.value)}
                  placeholder="Depot Location"
                  className="bg-[#080d1a] border border-slate-700 rounded px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewResource(false)}
                  className="px-3.5 py-2 rounded border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRes}
                  className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
                >
                  {submittingRes ? 'Saving...' : 'Add Supply'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#0b1222] text-xs text-slate-400 font-medium">
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Supply Item</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Depot</th>
                    <th className="py-3 px-4 text-right">Available / Total</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Allocation Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {resources.map((res) => {
                    const available = res.quantity_total - res.quantity_allocated;
                    return (
                      <tr key={res.id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400">{res.id}</td>
                        <td className="py-3 px-4 font-medium text-slate-100">{res.name}</td>
                        <td className="py-3 px-4 text-slate-300">{res.category}</td>
                        <td className="py-3 px-4 text-slate-400">{res.depot_location}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                          {available} / {res.quantity_total} {res.unit}
                        </td>
                        <td className={`py-3 px-4 font-medium ${getResourceStatusClass(res.status)}`}>{res.status}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => void handleResourceDelta(res, 1)}
                            disabled={available <= 0}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
                          >
                            Allocate +1
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResourceDelta(res, -1)}
                            disabled={res.quantity_allocated <= 0}
                            className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-slate-300 cursor-pointer"
                          >
                            Return -1
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: EMERGENCY CONTACT DIRECTORY */}
      {activeTab === 'directory' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="Search officers, response units, or facilities..."
              className="w-full bg-[#0f172a] border border-slate-800 rounded-md pl-9 pr-3 py-2 text-xs text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800">
                <h2 className="text-sm font-semibold text-slate-100">Response Unit Contacts</h2>
              </div>
              <div className="divide-y divide-slate-800/80">
                {teams
                  .filter(
                    (t) =>
                      !dirSearch ||
                      t.name.toLowerCase().includes(dirSearch.toLowerCase()) ||
                      t.lead_officer.toLowerCase().includes(dirSearch.toLowerCase())
                  )
                  .map((t) => (
                    <div key={t.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-slate-100">{t.name}</div>
                        <div className="text-slate-400 mt-0.5">
                          {t.lead_officer} · {t.base_location}
                        </div>
                      </div>
                      <div className="text-right space-y-0.5 font-mono tabular-nums shrink-0">
                        <div className="flex items-center justify-end gap-1.5 text-sky-300">
                          <Phone className="w-3 h-3" />
                          <span>{t.contact_phone}</span>
                        </div>
                        <div className="flex items-center justify-end gap-1.5 text-slate-400">
                          <Radio className="w-3 h-3" />
                          <span>{t.contact_radio}</span>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800">
                <h2 className="text-sm font-semibold text-slate-100">Regional Emergency Facilities</h2>
              </div>
              <div className="divide-y divide-slate-800/80">
                {facilities
                  .filter(
                    (f) =>
                      !dirSearch ||
                      f.name.toLowerCase().includes(dirSearch.toLowerCase()) ||
                      f.facility_type.toLowerCase().includes(dirSearch.toLowerCase())
                  )
                  .map((f) => (
                    <div key={f.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-slate-100">{f.name}</div>
                        <div className="text-slate-400 mt-0.5">
                          {f.facility_type} · {f.address}
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        <div className="font-mono tabular-nums text-sky-300">{f.contact_phone}</div>
                        <div className="text-slate-400 tabular-nums">
                          Cap {f.capacity} · {f.status}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
