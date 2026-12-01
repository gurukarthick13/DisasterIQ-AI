import {
  Camera,
  CheckCircle2,
  Eye,
  ImagePlus,
  Info,
  Save,
  SplitSquareHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react';
import { api } from '../lib/api.ts';
import { formatDateTime, getSeverityTextClass } from '../lib/statusStyles.ts';
import type { ImageAssessment, Incident, UavRescueAnalysis } from '../types.ts';

const DEMO_SAMPLES = [
  {
    label: 'Urban Flash Flood (Demo)',
    path: '/src/assets/images/sample_flood_damage_1796103907306.jpg',
    caption: 'Submerged residential street and rescue craft',
  },
  {
    label: 'Hillside Wildfire (Demo)',
    path: '/src/assets/images/sample_wildfire_smoke_1796103908153.jpg',
    caption: 'Active brush fire near homes and power lines',
  },
  {
    label: 'Earthquake Structural Damage (Demo)',
    path: '/src/assets/images/sample_earthquake_rubble_1796103908661.jpg',
    caption: 'Fractured concrete facade and cracked asphalt',
  },
];

const UAV_SAMPLES = {
  postFlood: '/src/assets/images/uav_rooftop_flood_rescue_1796105421238.jpg',
  preBaseline: '/src/assets/images/uav_pre_disaster_baseline_1796105421767.jpg',
};

interface ImageAssessmentProps {
  incidents: Incident[];
  liveAiConfigured: boolean;
  onDataChanged: () => void;
}

type DraftAssessment = Omit<
  ImageAssessment,
  'id' | 'incident_id' | 'ground_truth_verified' | 'verified_notes' | 'created_at' | 'is_demo'
>;

export function ImageAssessmentModule({ incidents, liveAiConfigured, onDataChanged }: ImageAssessmentProps) {
  const [labMode, setLabMode] = useState<'damage' | 'uav'>('damage');

  const [assessments, setAssessments] = useState<ImageAssessment[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [draft, setDraft] = useState<DraftAssessment | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');
  const [selectedSaved, setSelectedSaved] = useState<ImageAssessment | null>(null);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifying, setVerifying] = useState(false);

  // UAV / Drone Rescue Bounding-Box Inspection state
  const [uavLoading, setUavLoading] = useState(false);
  const [uavError, setUavError] = useState<string | null>(null);
  const [uavResult, setUavResult] = useState<UavRescueAnalysis | null>(null);
  const [uavShowBaseline, setUavShowBaseline] = useState(false);

  const loadAssessments = async () => {
    setLoadingList(true);
    try {
      const list = await api.getAssessments();
      setAssessments(list);
      if (!selectedSaved && !draft && list.length > 0) {
        setSelectedSaved(list[0]);
        setVerifyNotes(list[0].verified_notes || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load assessment archive.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadAssessments();
  }, []);

  const handleFileAnalyze = async (file: File) => {
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setError('Unsupported file type. Please upload a JPG, JPEG, PNG, or WEBP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image exceeds 10 MB size limit.');
      return;
    }

    setError(null);
    setAnalyzing(true);
    setSelectedSaved(null);
    try {
      const res = await api.analyzeImageFile(file);
      setDraft(res.preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze image.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFileAnalyze(file);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileAnalyze(file);
  };

  const handleAnalyzeSample = async (samplePath: string) => {
    setError(null);
    setAnalyzing(true);
    setSelectedSaved(null);
    try {
      const res = await api.analyzeSampleImage(samplePath);
      setDraft(res.preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze sample image.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUavSample = async (samplePath: string) => {
    setUavLoading(true);
    setUavError(null);
    setUavShowBaseline(false);
    try {
      const res = await api.detectUavSample(samplePath);
      setUavResult(res);
    } catch (err) {
      setUavError(err instanceof Error ? err.message : 'UAV detection failed.');
    } finally {
      setUavLoading(false);
    }
  };

  const handleUavFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUavLoading(true);
    setUavError(null);
    setUavShowBaseline(false);
    try {
      const res = await api.detectUavFile(file);
      setUavResult(res);
    } catch (err) {
      setUavError(err instanceof Error ? err.message : 'UAV upload detection failed.');
    } finally {
      setUavLoading(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveAssessment({
        ...draft,
        incident_id: selectedIncidentId || null,
      });
      setAssessments((prev) => [saved, ...prev]);
      setDraft(null);
      setSelectedSaved(saved);
      setVerifyNotes('');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save assessment.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyGroundTruth = async (verified: boolean) => {
    if (!selectedSaved) return;
    setVerifying(true);
    setError(null);
    try {
      const updated = await api.verifyAssessment(selectedSaved.id, verified, verifyNotes);
      setAssessments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setSelectedSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ground-truth status.');
    } finally {
      setVerifying(false);
    }
  };

  const handleDeleteAssessment = async (id: string) => {
    try {
      await api.deleteAssessment(id);
      const remaining = assessments.filter((a) => a.id !== id);
      setAssessments(remaining);
      if (selectedSaved?.id === id) {
        setSelectedSaved(remaining[0] || null);
        setVerifyNotes(remaining[0]?.verified_notes || '');
      }
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete assessment.');
    }
  };

  const activeView = draft || selectedSaved;

  return (
    <div className="space-y-6">
      {/* Lab Mode Switcher + Honesty / Capability Notice */}
      <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start md:items-center gap-2.5 text-xs text-slate-300">
          <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5 md:mt-0" />
          <span>
            Vision analysis runs via server-side Gemini multimodal inference (
            <span className={liveAiConfigured ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
              {liveAiConfigured ? 'Live Gemini AI Active' : 'Demo Simulation Mode — GEMINI_API_KEY not set'}
            </span>
            ). For human rescue checks, low-resolution orbital imagery is marked{' '}
            <span className="text-slate-100 font-medium">Insufficient image resolution</span>; high-resolution UAV imagery is required for bounding-box detection.
          </span>
        </div>

        <div className="inline-flex rounded-md border border-slate-700 bg-[#080d1a] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setLabMode('damage')}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
              labMode === 'damage' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Structural Damage Lab
          </button>
          <button
            type="button"
            onClick={() => setLabMode('uav')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
              labMode === 'uav' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>UAV Rescue Detection</span>
          </button>
        </div>
      </div>

      {labMode === 'uav' ? (
        <section className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                High-Resolution UAV / Drone Person & Rescue Priority Detection
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Detects stranded residents on rooftops, surrounded structures, vehicles, and blocked roads. Never identifies individuals by name.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uavLoading}
                onClick={() => void handleUavSample(UAV_SAMPLES.postFlood)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{uavLoading ? 'Detecting...' : 'Run Demo Flood UAV Scan'}</span>
              </button>
              <button
                type="button"
                disabled={uavLoading}
                onClick={() => void handleUavSample(UAV_SAMPLES.preBaseline)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer disabled:opacity-50"
              >
                <span>Scan Pre-Disaster Baseline</span>
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload UAV Photo</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={handleUavFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {uavError && (
            <div className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded p-3">{uavError}</div>
          )}

          {!uavResult ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => void handleUavSample(UAV_SAMPLES.postFlood)}
                className="rounded-md border border-slate-800 hover:border-sky-500/60 bg-[#080d1a] p-4 text-left space-y-2 cursor-pointer"
              >
                <img
                  src={UAV_SAMPLES.postFlood}
                  alt="Post-flood UAV demo frame"
                  className="w-full h-48 object-cover rounded border border-slate-800"
                />
                <div className="text-sm font-medium text-slate-100">
                  Post-Flood Rooftop Rescue UAV Frame (DEMO DATA)
                </div>
                <div className="text-xs text-slate-400">
                  Inspect stranded rooftop occupants, submerged vehicles, and inundated perimeter roads.
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleUavSample(UAV_SAMPLES.preBaseline)}
                className="rounded-md border border-slate-800 hover:border-sky-500/60 bg-[#080d1a] p-4 text-left space-y-2 cursor-pointer"
              >
                <img
                  src={UAV_SAMPLES.preBaseline}
                  alt="Pre-disaster baseline UAV frame"
                  className="w-full h-48 object-cover rounded border border-slate-800"
                />
                <div className="text-sm font-medium text-slate-100">
                  Pre-Disaster Baseline UAV Frame (DEMO DATA)
                </div>
                <div className="text-xs text-slate-400">
                  Dry baseline frame of the same residential block for before-and-after comparison.
                </div>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-300 font-medium">
                    {uavShowBaseline ? 'Pre-Disaster Baseline UAV Reference' : 'UAV Bounding-Box Overlay View'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setUavShowBaseline((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    <SplitSquareHorizontal className="w-3.5 h-3.5" />
                    <span>{uavShowBaseline ? 'Show Post-Disaster Detections' : 'Compare Pre-Disaster Baseline'}</span>
                  </button>
                </div>

                <div className="relative rounded-md overflow-hidden border border-slate-800 bg-[#080d1a]">
                  <img
                    src={uavShowBaseline ? UAV_SAMPLES.preBaseline : uavResult.imageUrl}
                    alt={uavResult.imageFilename}
                    className="w-full h-auto block"
                  />
                  {!uavShowBaseline &&
                    uavResult.detections.map((box, idx) => {
                      const [ymin, xmin, ymax, xmax] = box.box_2d;
                      const top = `${Math.max(0, Math.min(100, ymin / 10))}%`;
                      const left = `${Math.max(0, Math.min(100, xmin / 10))}%`;
                      const height = `${Math.max(2, Math.min(100, (ymax - ymin) / 10))}%`;
                      const width = `${Math.max(2, Math.min(100, (xmax - xmin) / 10))}%`;
                      const borderColor =
                        box.category === 'person_on_rooftop'
                          ? 'border-rose-400 bg-rose-500/15'
                          : box.category === 'building_surrounded'
                            ? 'border-orange-400 bg-orange-500/10'
                            : box.category === 'blocked_road'
                              ? 'border-yellow-400 bg-yellow-500/10'
                              : 'border-sky-400 bg-sky-500/10';
                      return (
                        <div
                          key={`${box.label}-${idx}`}
                          style={{ top, left, width, height }}
                          className={`absolute border-2 ${borderColor} pointer-events-none`}
                        >
                          <span className="absolute -top-5 left-0 bg-[#080d1a]/90 text-[10px] text-slate-100 px-1.5 py-0.5 whitespace-nowrap border border-slate-700">
                            {box.label} · {box.verification_status}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4 text-xs">
                <div className="p-4 rounded-md bg-[#080d1a] border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>{uavResult.analysisMode}</span>
                    <span className={`font-semibold ${getSeverityTextClass(uavResult.rescuePriorityLevel)}`}>
                      {uavResult.rescuePriorityLevel} Rescue Priority
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-100">
                    Human Detection Status: {uavResult.peopleVerificationStatus}
                  </div>
                  <p className="text-slate-300 leading-relaxed">{uavResult.peopleDetectionSummary}</p>
                  <div className="text-slate-400 pt-1 border-t border-slate-800">
                    Resolution: {uavResult.resolutionAssessment} · Isolated structures:{' '}
                    <span className="font-mono tabular-nums text-slate-200">{uavResult.isolatedStructuresCount}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-semibold text-slate-200">Detected Objects & Verification Labels</div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {uavResult.detections.map((d, i) => (
                      <div key={i} className="p-2.5 rounded bg-[#080d1a] border border-slate-800 space-y-0.5">
                        <div className="flex items-center justify-between text-slate-200 font-medium">
                          <span>{d.label}</span>
                          <span className="text-sky-400">{d.verification_status}</span>
                        </div>
                        <div className="text-slate-400">{d.notes}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-200">Recommended Rescue Actions</div>
                  <ul className="list-disc pl-4 space-y-1 text-slate-300">
                    {uavResult.recommendedActions.map((act, idx) => (
                      <li key={idx}>{act}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3 rounded bg-amber-950/25 border border-amber-900/40 text-amber-200/90 leading-relaxed">
                  {uavResult.disclaimer}
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Explained Severity Categories Reference */}
          <div className="rounded-lg bg-[#0f172a] border border-slate-800 px-4 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="font-semibold text-red-400">Critical:</span>{' '}
              <span className="text-slate-400">Immediate life safety threat, structural collapse, or impassable arterial routes.</span>
            </div>
            <div>
              <span className="font-semibold text-orange-400">High:</span>{' '}
              <span className="text-slate-400">Major structural/utility damage requiring urgent containment or evacuation.</span>
            </div>
            <div>
              <span className="font-semibold text-yellow-400">Moderate:</span>{' '}
              <span className="text-slate-400">Localized property or roadway disruption with stable surrounding structures.</span>
            </div>
            <div>
              <span className="font-semibold text-emerald-400">Low:</span>{' '}
              <span className="text-slate-400">Minor debris, precautionary monitoring, or superficial non-structural wear.</span>
            </div>
          </div>

          {/* Upload + Sample Selection */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Upload Disaster Imagery</h2>
                  <p className="text-xs text-slate-400 mt-0.5">Supports JPG, JPEG, PNG, and WEBP up to 10 MB</p>
                </div>
              </div>

              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center border border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'border-slate-700 hover:border-slate-500 bg-[#080d1a]/60'
                }`}
              >
                <Upload className="w-7 h-7 text-sky-400 mb-3" />
                <span className="text-sm font-medium text-slate-200">
                  {analyzing ? 'Analyzing imagery...' : 'Drop disaster photograph here or click to browse'}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  Uploaded images are analyzed on the server and stored safely for reporting
                </span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={handleFileInput}
                  disabled={analyzing}
                  className="hidden"
                />
              </label>

              {error && <div className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded p-3">{error}</div>}
            </div>

            {/* Demo Scenario Quick-Load */}
            <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5 space-y-3">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Demo Scenario Samples</h2>
                <p className="text-xs text-slate-400 mt-0.5">Click any sample image to run assessment</p>
              </div>
              <div className="space-y-2.5">
                {DEMO_SAMPLES.map((sample) => (
                  <button
                    key={sample.path}
                    type="button"
                    disabled={analyzing}
                    onClick={() => void handleAnalyzeSample(sample.path)}
                    className="w-full flex items-center gap-3 p-2 rounded-md border border-slate-800 hover:border-slate-700 hover:bg-slate-800/40 transition-colors text-left cursor-pointer disabled:opacity-50"
                  >
                    <img
                      src={sample.path}
                      alt={sample.label}
                      referrerPolicy="no-referrer"
                      className="w-14 h-11 rounded object-cover shrink-0 bg-slate-900"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">{sample.label}</div>
                      <div className="text-xs text-slate-500 truncate">{sample.caption}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Main Assessment Workspace: Image + Structured Report */}
          {activeView && (
            <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>{draft ? 'Unsaved Assessment Draft' : `Saved Report ${(selectedSaved as ImageAssessment).id}`}</span>
                    <span aria-hidden="true">·</span>
                    <span className={activeView.analysis_mode === 'Live Gemini AI' ? 'text-emerald-400' : 'text-amber-400'}>
                      {activeView.analysis_mode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeView.source_type}</span>
                  </div>
                  <h2 className="text-base font-semibold text-slate-100">
                    {activeView.detected_disaster_type} —{' '}
                    <span className={getSeverityTextClass(activeView.severity_estimate)}>
                      {activeView.severity_estimate} Severity
                    </span>
                  </h2>
                </div>

                {draft && (
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={selectedIncidentId}
                      onChange={(e) => setSelectedIncidentId(e.target.value)}
                      className="bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200"
                      aria-label="Link to incident"
                    >
                      <option value="">Link to Incident (Optional)</option>
                      {incidents.map((inc) => (
                        <option key={inc.id} value={inc.id}>
                          {inc.id} — {inc.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      disabled={saving}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Saving...' : 'Save Assessment Report'}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
                <div className="lg:col-span-5 p-5 space-y-3 bg-[#0b1222]">
                  <div className="aspect-[4/3] w-full rounded-md overflow-hidden border border-slate-800 bg-[#080d1a] flex items-center justify-center">
                    {activeView.image_url ? (
                      <img
                        src={activeView.image_url}
                        alt={activeView.image_filename}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="w-10 h-10 text-slate-600" />
                    )}
                  </div>
                  <div className="text-xs text-slate-400 flex items-center justify-between gap-2">
                    <span className="font-mono truncate">{activeView.image_filename}</span>
                    {!draft && selectedSaved && (
                      <span className="font-mono tabular-nums text-slate-500 shrink-0">
                        {formatDateTime(selectedSaved.created_at)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-7 p-5 space-y-5">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <h3 className="text-sm font-semibold text-sky-300">
                        AI-Generated Visual Observations (Unverified)
                      </h3>
                      <span className="text-xs text-slate-500">{activeView.analysis_mode}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <div className="text-slate-400 font-medium mb-1">Severity Rationale</div>
                        <p className="text-slate-200 leading-relaxed">{activeView.severity_rationale}</p>
                      </div>
                      <div>
                        <div className="text-slate-400 font-medium mb-1">Raw Visual Inventory</div>
                        <p className="text-slate-200 leading-relaxed">{activeView.raw_observations}</p>
                      </div>
                      <div>
                        <div className="text-slate-400 font-medium mb-1">Structural & Building Damage</div>
                        <p className="text-slate-200 leading-relaxed">{activeView.structural_damage_summary}</p>
                      </div>
                      <div>
                        <div className="text-slate-400 font-medium mb-1">Roads & Infrastructure Impact</div>
                        <p className="text-slate-200 leading-relaxed">{activeView.infrastructure_impact}</p>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs text-slate-400 font-medium mb-1.5">Recommended Response Actions</div>
                      <ul className="space-y-1 text-xs text-slate-200 list-disc pl-4">
                        {activeView.recommended_actions.map((action, idx) => (
                          <li key={idx}>{action}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="text-xs text-slate-400 bg-[#080d1a] border border-slate-800 rounded p-3">
                      {activeView.confidence_note}
                    </div>
                  </div>

                  {!draft && selectedSaved && (
                    <div className="pt-4 border-t border-slate-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-emerald-300">
                          Field Verification & Ground Truth Record
                        </h3>
                        <span
                          className={`text-xs font-medium ${
                            selectedSaved.ground_truth_verified ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {selectedSaved.ground_truth_verified
                            ? 'Ground Truth Verified'
                            : 'Pending Field Verification'}
                        </span>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3">
                        <input
                          type="text"
                          value={verifyNotes}
                          onChange={(e) => setVerifyNotes(e.target.value)}
                          placeholder="Enter field inspector confirmation notes or ground-truth corrections..."
                          className="flex-1 bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          disabled={verifying}
                          onClick={() => void handleVerifyGroundTruth(!selectedSaved.ground_truth_verified)}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {selectedSaved.ground_truth_verified ? 'Update Verification' : 'Verify Ground Truth'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Saved Assessment Archive */}
          <section className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Saved Assessment Archive</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Persisted visual damage reports ({assessments.length} total)
                </p>
              </div>
            </div>

            {loadingList ? (
              <div className="p-6 text-xs text-slate-400">Loading saved assessments...</div>
            ) : assessments.length === 0 ? (
              <div className="p-6 text-sm text-slate-400">
                No saved assessments yet. Upload an image or run a sample scenario above.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {assessments.map((asm) => {
                  const isSelected = !draft && selectedSaved?.id === asm.id;
                  return (
                    <div
                      key={asm.id}
                      className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-sky-500/8' : 'hover:bg-slate-800/30'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(null);
                          setSelectedSaved(asm);
                          setVerifyNotes(asm.verified_notes || '');
                        }}
                        className="flex items-center gap-4 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <img
                          src={asm.image_url}
                          alt={asm.image_filename}
                          referrerPolicy="no-referrer"
                          className="w-16 h-12 rounded object-cover border border-slate-800 shrink-0 bg-slate-900"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="font-mono tabular-nums text-slate-300">{asm.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>{asm.detected_disaster_type}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-medium ${getSeverityTextClass(asm.severity_estimate)}`}>
                              {asm.severity_estimate}
                            </span>
                            {asm.is_demo === 1 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-400">DEMO DATA</span>
                              </>
                            )}
                          </div>
                          <div className="text-sm font-medium text-slate-100 truncate">
                            {asm.structural_damage_summary}
                          </div>
                          <div className="text-xs text-slate-500">
                            {asm.ground_truth_verified ? 'Ground Truth Verified' : 'AI Observation Only'} ·{' '}
                            {formatDateTime(asm.created_at)}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteAssessment(asm.id)}
                        className="p-2 text-slate-500 hover:text-red-400 transition-colors self-end sm:self-center cursor-pointer"
                        aria-label={`Delete assessment ${asm.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
