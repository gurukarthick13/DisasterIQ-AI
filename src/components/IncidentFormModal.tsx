import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api.ts';
import type { DisasterType, Incident, IncidentStatus, ResponseTeam, SeverityLevel } from '../types.ts';

const DISASTER_TYPES: DisasterType[] = [
  'Flood',
  'Wildfire',
  'Earthquake',
  'Landslide',
  'Storm',
  'Infrastructure',
  'Hazmat',
];

const SEVERITIES: SeverityLevel[] = ['Critical', 'High', 'Moderate', 'Low'];
const STATUSES: IncidentStatus[] = ['Active', 'Responding', 'Contained', 'Resolved'];

const REGION_PRESETS: Array<{ region: string; lat: number; lng: number }> = [
  { region: 'South Metro', lat: 47.531, lng: -122.323 },
  { region: 'Central District', lat: 47.6062, lng: -122.3321 },
  { region: 'East Foothills', lat: 47.5301, lng: -122.0326 },
  { region: 'North Corridor', lat: 47.6656, lng: -122.375 },
  { region: 'West Peninsula', lat: 47.6388, lng: -122.4045 },
];

interface IncidentFormModalProps {
  initialIncident?: Incident | null;
  teams: ResponseTeam[];
  onClose: () => void;
  onSaved: (incident: Incident) => void;
}

export function IncidentFormModal({ initialIncident, teams, onClose, onSaved }: IncidentFormModalProps) {
  const isEditing = Boolean(initialIncident);
  const [title, setTitle] = useState(initialIncident?.title || '');
  const [disasterType, setDisasterType] = useState<DisasterType>(initialIncident?.disaster_type || 'Flood');
  const [severity, setSeverity] = useState<SeverityLevel>(initialIncident?.severity || 'High');
  const [status, setStatus] = useState<IncidentStatus>(initialIncident?.status || 'Active');
  const [locationName, setLocationName] = useState(initialIncident?.location_name || '');
  const [region, setRegion] = useState(initialIncident?.region || 'Central District');
  const [latitude, setLatitude] = useState(String(initialIncident?.latitude ?? 47.6062));
  const [longitude, setLongitude] = useState(String(initialIncident?.longitude ?? -122.3321));
  const [affectedRadius, setAffectedRadius] = useState(String(initialIncident?.affected_radius_m ?? 600));
  const [assignedTeamId, setAssignedTeamId] = useState(initialIncident?.assigned_team_id || '');
  const [reportedAt, setReportedAt] = useState(() => {
    const raw = initialIncident?.reported_at ? new Date(initialIncident.reported_at) : new Date();
    const local = new Date(raw.getTime() - raw.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  });
  const [description, setDescription] = useState(initialIncident?.description || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegionChange = (newRegion: string) => {
    setRegion(newRegion);
    if (!isEditing) {
      const preset = REGION_PRESETS.find((r) => r.region === newRegion);
      if (preset) {
        setLatitude(String(preset.lat));
        setLongitude(String(preset.lng));
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        disaster_type: disasterType,
        severity,
        status,
        location_name: locationName.trim(),
        region: region.trim(),
        latitude: Number(latitude),
        longitude: Number(longitude),
        affected_radius_m: Number(affectedRadius),
        assigned_team_id: assignedTeamId || null,
        reported_at: reportedAt ? new Date(reportedAt).toISOString() : new Date().toISOString(),
        description: description.trim(),
      };

      const saved = isEditing && initialIncident
        ? await api.updateIncident(initialIncident.id, payload)
        : await api.createIncident(payload);

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save incident.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75">
      <div className="w-full max-w-2xl rounded-lg bg-[#0f172a] border border-slate-800 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              {isEditing ? `Update Incident ${initialIncident?.id}` : 'Register New Disaster Incident'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isEditing
                ? 'Changes are logged automatically in incident history'
                : 'Incident ID (INC-2026-NNN) will be generated automatically'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded p-3">{error}</div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Incident Title</label>
            <input
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Cedar River Bridge Approach Washout"
              className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Disaster Type</label>
              <select
                value={disasterType}
                onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
              >
                {DISASTER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as IncidentStatus)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
              >
                {STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Location / Street Address</label>
              <input
                type="text"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="e.g., Rainier Ave S & MLK Jr Way"
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Operational Region</label>
              <select
                value={region}
                onChange={(e) => handleRegionChange(e.target.value)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
              >
                {REGION_PRESETS.map((r) => (
                  <option key={r.region} value={r.region}>
                    {r.region}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Latitude</label>
              <input
                type="number"
                step="any"
                required
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Longitude</label>
              <input
                type="number"
                step="any"
                required
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Affected Radius (m)</label>
              <input
                type="number"
                min={100}
                max={25000}
                required
                value={affectedRadius}
                onChange={(e) => setAffectedRadius(e.target.value)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Assigned Response Team</label>
              <select
                value={assignedTeamId}
                onChange={(e) => setAssignedTeamId(e.target.value)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
              >
                <option value="">Unassigned</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.status} · {t.personnel_count} personnel)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Date & Time</label>
              <input
                type="datetime-local"
                required
                value={reportedAt}
                onChange={(e) => setReportedAt(e.target.value)}
                className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Incident Description</label>
            <textarea
              rows={3}
              required
              minLength={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe observed hazards, affected infrastructure, and immediate civilian impacts..."
              className="w-full bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-slate-700 text-sm text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-sm font-medium text-white cursor-pointer"
            >
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Register Incident'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
