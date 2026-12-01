import { useCallback, useEffect, useState } from 'react';
import { CommandCentre } from './components/CommandCentre.tsx';
import { ImageAssessmentModule } from './components/ImageAssessment.tsx';
import { IncidentFormModal } from './components/IncidentFormModal.tsx';
import { IncidentManagement } from './components/IncidentManagement.tsx';
import { Layout, type ModuleKey } from './components/Layout.tsx';
import { ReportGenerator } from './components/ReportGenerator.tsx';
import { ResponseManagement } from './components/ResponseManagement.tsx';
import { RiskAnalytics } from './components/RiskAnalytics.tsx';
import { SatelliteMapExplorer } from './components/SatelliteMapExplorer.tsx';
import { api } from './lib/api.ts';
import type {
  DashboardSummary,
  EmergencyFacility,
  EmergencyResource,
  Incident,
  IncidentCandidate,
  RescueOperation,
  ResponseTeam,
} from './types.ts';

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleKey>('command');
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [candidates, setCandidates] = useState<IncidentCandidate[]>([]);
  const [teams, setTeams] = useState<ResponseTeam[]>([]);
  const [operations, setOperations] = useState<RescueOperation[]>([]);
  const [resources, setResources] = useState<EmergencyResource[]>([]);
  const [facilities, setFacilities] = useState<EmergencyFacility[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCounter, setRefreshCounter] = useState(0);

  const [showNewIncidentModal, setShowNewIncidentModal] = useState(false);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [mapFocusIncidentId, setMapFocusIncidentId] = useState<string | null>(null);
  const [mapFocusCandidateId, setMapFocusCandidateId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, incRes, candRes, teamRes, opsRes, resRes, facRes] = await Promise.all([
        api.getDashboard(),
        api.getIncidents(),
        api.getCandidates(),
        api.getTeams(),
        api.getOperations(),
        api.getResources(),
        api.getFacilities(),
      ]);
      setDashboard(dashRes);
      setIncidents(incRes);
      setCandidates(candRes);
      setTeams(teamRes);
      setOperations(opsRes);
      setResources(resRes);
      setFacilities(facRes);
      setRefreshCounter((c) => c + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to DisasterIQ AI backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const handleResetDemo = async () => {
    try {
      const res = await api.resetDemoData();
      setNotice(res.message);
      setSelectedIncidentId(null);
      setMapFocusIncidentId(null);
      setMapFocusCandidateId(null);
      await fetchAll();
      window.setTimeout(() => setNotice(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore demo dataset.');
    }
  };

  const handleInspectIncident = (incident: Incident) => {
    setSelectedIncidentId(incident.id);
    setActiveModule('incidents');
  };

  const handleViewOnMap = (incident: Incident) => {
    setMapFocusCandidateId(null);
    setMapFocusIncidentId(incident.id);
    setActiveModule('explorer');
  };

  const handleInspectCandidateOnMap = (candidate: IncidentCandidate) => {
    setMapFocusIncidentId(null);
    setMapFocusCandidateId(candidate.id);
    setActiveModule('explorer');
  };

  return (
    <Layout
      activeModule={activeModule}
      onSelectModule={setActiveModule}
      onResetDemo={() => void handleResetDemo()}
      aiModeLabel={dashboard?.aiStatus.modeLabel || 'Checking AI Engine...'}
      liveAiConfigured={Boolean(dashboard?.aiStatus.liveAiConfigured)}
    >
      {notice && (
        <div className="mb-4 rounded-md bg-emerald-950/40 border border-emerald-800/60 px-4 py-2.5 text-xs text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-400 hover:text-emerald-200 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeModule === 'explorer' && (
        <SatelliteMapExplorer
          incidents={incidents}
          candidates={candidates}
          facilities={facilities}
          teams={teams}
          focusIncidentId={mapFocusIncidentId}
          focusCandidateId={mapFocusCandidateId}
          onDataChanged={() => void fetchAll()}
          onOpenIncident={handleInspectIncident}
        />
      )}

      {activeModule === 'command' && (
        <CommandCentre
          data={dashboard}
          incidents={incidents}
          candidates={candidates}
          loading={loading}
          error={error}
          onRefresh={() => void fetchAll()}
          onNavigate={setActiveModule}
          onInspectIncident={handleInspectIncident}
          onInspectCandidateOnMap={handleInspectCandidateOnMap}
        />
      )}

      {activeModule === 'assessment' && (
        <ImageAssessmentModule
          incidents={incidents}
          liveAiConfigured={Boolean(dashboard?.aiStatus.liveAiConfigured)}
          onDataChanged={() => void fetchAll()}
        />
      )}

      {activeModule === 'incidents' && (
        <IncidentManagement
          incidents={incidents}
          candidates={candidates}
          teams={teams}
          selectedIncidentId={selectedIncidentId}
          onSelectIncidentId={setSelectedIncidentId}
          onOpenNewModal={() => setShowNewIncidentModal(true)}
          onDataChanged={() => void fetchAll()}
          onViewOnMap={handleViewOnMap}
          onInspectCandidateOnMap={handleInspectCandidateOnMap}
          onOpenExplorer={() => setActiveModule('explorer')}
        />
      )}

      {activeModule === 'response' && (
        <ResponseManagement
          incidents={incidents}
          teams={teams}
          operations={operations}
          resources={resources}
          facilities={facilities}
          onDataChanged={() => void fetchAll()}
        />
      )}

      {activeModule === 'analytics' && <RiskAnalytics refreshTrigger={refreshCounter} />}

      {activeModule === 'reports' && <ReportGenerator incidents={incidents} refreshTrigger={refreshCounter} />}

      {showNewIncidentModal && (
        <IncidentFormModal
          teams={teams}
          onClose={() => setShowNewIncidentModal(false)}
          onSaved={(created) => {
            setShowNewIncidentModal(false);
            setSelectedIncidentId(created.id);
            setActiveModule('incidents');
            setNotice(`Registered incident ${created.id}.`);
            void fetchAll();
            window.setTimeout(() => setNotice(null), 4000);
          }}
        />
      )}
    </Layout>
  );
}
