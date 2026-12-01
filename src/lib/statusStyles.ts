import type { IncidentStatus, OperationStatus, ResourceStatus, SeverityLevel, TeamStatus } from '../types.ts';

export function getSeverityColor(severity: SeverityLevel): string {
  switch (severity) {
    case 'Critical':
      return '#ef4444';
    case 'High':
      return '#f97316';
    case 'Moderate':
      return '#eab308';
    case 'Low':
      return '#22c55e';
    default:
      return '#94a3b8';
  }
}

export function getSeverityTextClass(severity: SeverityLevel): string {
  switch (severity) {
    case 'Critical':
      return 'text-red-400';
    case 'High':
      return 'text-orange-400';
    case 'Moderate':
      return 'text-yellow-400';
    case 'Low':
      return 'text-emerald-400';
    default:
      return 'text-slate-400';
  }
}

export function getSeverityIndicatorClass(severity: SeverityLevel): string {
  switch (severity) {
    case 'Critical':
      return 'bg-red-500';
    case 'High':
      return 'bg-orange-500';
    case 'Moderate':
      return 'bg-yellow-500';
    case 'Low':
      return 'bg-emerald-500';
    default:
      return 'bg-slate-500';
  }
}

export function getIncidentStatusClass(status: IncidentStatus): string {
  switch (status) {
    case 'Active':
      return 'text-red-400';
    case 'Responding':
      return 'text-orange-400';
    case 'Contained':
      return 'text-yellow-400';
    case 'Resolved':
      return 'text-emerald-400';
    default:
      return 'text-slate-400';
  }
}

export function getTeamStatusClass(status: TeamStatus): string {
  switch (status) {
    case 'Available':
      return 'text-emerald-400';
    case 'Deployed':
      return 'text-orange-400';
    case 'Standby':
      return 'text-yellow-400';
    case 'Offline':
      return 'text-slate-500';
    default:
      return 'text-slate-400';
  }
}

export function getOperationStatusClass(status: OperationStatus): string {
  switch (status) {
    case 'Pending':
      return 'text-yellow-400';
    case 'In Progress':
      return 'text-sky-400';
    case 'Completed':
      return 'text-emerald-400';
    case 'Aborted':
      return 'text-red-400';
    default:
      return 'text-slate-400';
  }
}

export function getResourceStatusClass(status: ResourceStatus): string {
  switch (status) {
    case 'Adequate':
      return 'text-emerald-400';
    case 'Low Stock':
      return 'text-orange-400';
    case 'Depleted':
      return 'text-red-400';
    default:
      return 'text-slate-400';
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  });
}
