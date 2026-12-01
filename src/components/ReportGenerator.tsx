import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import { formatDateTime } from '../lib/statusStyles.ts';
import type { AnalyticsData, ImageAssessment, Incident, SeverityLevel } from '../types.ts';

type ReportKind = 'incidents' | 'assessments' | 'statistics';

interface ReportGeneratorProps {
  incidents: Incident[];
  refreshTrigger: number;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ReportGenerator({ incidents, refreshTrigger }: ReportGeneratorProps) {
  const [reportType, setReportType] = useState<ReportKind>('incidents');
  const [severityFilter, setSeverityFilter] = useState<'All' | SeverityLevel>('All');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [assessments, setAssessments] = useState<ImageAssessment[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([api.getAssessments(), api.getAnalytics()])
      .then(([asm, ana]) => {
        if (!cancelled) {
          setAssessments(asm);
          setAnalytics(ana);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshTrigger]);

  const filteredIncidents = useMemo(
    () =>
      incidents.filter((i) => {
        if (severityFilter !== 'All' && i.severity !== severityFilter) return false;
        const day = i.reported_at.slice(0, 10);
        if (fromDate && day < fromDate) return false;
        if (toDate && day > toDate) return false;
        return true;
      }),
    [incidents, severityFilter, fromDate, toDate]
  );

  const filteredAssessments = useMemo(
    () =>
      assessments.filter((a) => {
        if (severityFilter !== 'All' && a.severity_estimate !== severityFilter) return false;
        const day = a.created_at.slice(0, 10);
        if (fromDate && day < fromDate) return false;
        if (toDate && day > toDate) return false;
        return true;
      }),
    [assessments, severityFilter, fromDate, toDate]
  );

  const generatedTimestamp = new Date().toISOString();

  const handleDownloadCsv = () => {
    let csvLines: string[] = [];
    let filename = 'disasteriq_report.csv';

    if (reportType === 'incidents') {
      filename = `disasteriq_incidents_${new Date().toISOString().slice(0, 10)}.csv`;
      csvLines = [
        ['Incident ID', 'Title', 'Type', 'Severity', 'Status', 'Location', 'Region', 'Assigned Team', 'Reported At', 'Dataset'].join(','),
        ...filteredIncidents.map((i) =>
          [
            i.id,
            i.title,
            i.disaster_type,
            i.severity,
            i.status,
            i.location_name,
            i.region,
            i.assigned_team_name || 'Unassigned',
            i.reported_at,
            i.is_demo ? 'DEMO DATA' : 'FIELD LOGGED',
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];
    } else if (reportType === 'assessments') {
      filename = `disasteriq_ai_assessments_${new Date().toISOString().slice(0, 10)}.csv`;
      csvLines = [
        [
          'Assessment ID',
          'Linked Incident',
          'Disaster Type',
          'Severity Estimate',
          'Analysis Mode',
          'Structural Damage Summary',
          'Infrastructure Impact',
          'Ground Truth Verified',
          'Created At',
        ].join(','),
        ...filteredAssessments.map((a) =>
          [
            a.id,
            a.incident_id || 'Unlinked',
            a.detected_disaster_type,
            a.severity_estimate,
            a.analysis_mode,
            a.structural_damage_summary,
            a.infrastructure_impact,
            a.ground_truth_verified ? 'Verified' : 'Unverified',
            a.created_at,
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];
    } else if (analytics) {
      filename = `disasteriq_statistics_${new Date().toISOString().slice(0, 10)}.csv`;
      csvLines = [
        ['Section', 'Category / Metric', 'Value', 'Additional Detail'].join(','),
        ...analytics.frequencyByType.map((f) =>
          ['Disaster Category', f.type, f.count, `${f.critical} critical`].map(escapeCsvCell).join(',')
        ),
        ...analytics.severityDistribution.map((s) =>
          ['Severity Distribution', s.severity, s.count, ''].map(escapeCsvCell).join(',')
        ),
        ...analytics.locationAnalysis.map((l) =>
          ['Regional Summary', l.region, l.total, `${l.active} active / ${l.resolved} resolved`].map(escapeCsvCell).join(',')
        ),
      ];
    }

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFontSize(16);
    doc.text('DisasterIQ AI — Emergency Operations Report', 14, 18);
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(
      `Report Type: ${reportType.toUpperCase()} | Generated: ${formatDateTime(generatedTimestamp)} | Filter: ${severityFilter}`,
      14,
      24
    );
    doc.text('Note: Records marked DEMO DATA represent pre-seeded demonstration scenarios.', 14, 29);

    if (reportType === 'incidents') {
      autoTable(doc, {
        startY: 35,
        head: [['ID', 'Title', 'Type', 'Severity', 'Status', 'Region', 'Reported']],
        body: filteredIncidents.map((i) => [
          i.id,
          i.title,
          i.disaster_type,
          i.severity,
          i.status,
          i.region,
          formatDateTime(i.reported_at),
        ]),
        styles: { fontSize: 8 },
      });
      doc.save(`disasteriq_incidents_${new Date().toISOString().slice(0, 10)}.pdf`);
    } else if (reportType === 'assessments') {
      autoTable(doc, {
        startY: 35,
        head: [['ID', 'Type', 'Severity', 'Mode', 'Ground Truth', 'Structural Damage Summary']],
        body: filteredAssessments.map((a) => [
          a.id,
          a.detected_disaster_type,
          a.severity_estimate,
          a.analysis_mode,
          a.ground_truth_verified ? 'Verified' : 'Pending',
          a.structural_damage_summary,
        ]),
        styles: { fontSize: 8 },
      });
      doc.save(`disasteriq_assessments_${new Date().toISOString().slice(0, 10)}.pdf`);
    } else if (analytics) {
      autoTable(doc, {
        startY: 35,
        head: [['Category', 'Total Incidents', 'Critical Incidents']],
        body: analytics.frequencyByType.map((f) => [f.type, String(f.count), String(f.critical)]),
        styles: { fontSize: 9 },
      });
      const afterFirst = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;
      autoTable(doc, {
        startY: afterFirst + 8,
        head: [['Region', 'Total', 'Active', 'Resolved', 'Avg Radius (m)']],
        body: analytics.locationAnalysis.map((l) => [
          l.region,
          String(l.total),
          String(l.active),
          String(l.resolved),
          String(l.avgRadiusM),
        ]),
        styles: { fontSize: 9 },
      });
      doc.save(`disasteriq_statistics_${new Date().toISOString().slice(0, 10)}.pdf`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar (hidden when printing) */}
      <div className="no-print rounded-lg bg-[#0f172a] border border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'incidents', label: 'Incident Summary Report' },
              { key: 'assessments', label: 'AI Image Assessment Report' },
              { key: 'statistics', label: 'Disaster Statistics Report' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setReportType(tab.key)}
              className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                reportType === tab.key
                  ? 'bg-sky-600 text-white'
                  : 'bg-[#080d1a] border border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}

          {reportType !== 'statistics' && (
            <>
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value as 'All' | SeverityLevel)}
                className="bg-[#080d1a] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200"
                aria-label="Filter report by severity"
              >
                <option value="All">All Severities</option>
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Moderate">Moderate</option>
                <option value="Low">Low</option>
              </select>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
                className="bg-[#080d1a] border border-slate-700 rounded-md px-2.5 py-2 text-xs font-mono text-slate-200"
              />
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
                className="bg-[#080d1a] border border-slate-700 rounded-md px-2.5 py-2 text-xs font-mono text-slate-200"
              />
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Layout</span>
          </button>
        </div>
      </div>

      {/* Clean Printable Report Sheet */}
      <article className="print-container rounded-lg bg-[#0f172a] border border-slate-800 p-6 sm:p-8 space-y-6">
        <header className="border-b border-slate-800 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-sky-400">DISASTERIQ AI · OFFICIAL OPERATIONS REPORT</div>
            <h2 className="text-xl font-bold text-slate-50 mt-1">
              {reportType === 'incidents'
                ? 'Incident Summary & Response Log'
                : reportType === 'assessments'
                ? 'AI Multimodal Damage Assessment Report'
                : 'Regional Disaster Statistics & Readiness Report'}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Note: Pre-seeded demonstration records are explicitly marked DEMO DATA.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-400 sm:text-right">
            <div>Generated: {formatDateTime(generatedTimestamp)}</div>
            <div>Scope: {severityFilter === 'All' ? 'All Severities' : `${severityFilter} Severity`}</div>
          </div>
        </header>

        {reportType === 'incidents' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-700 text-slate-400">
                  <th className="py-2.5 pr-3">ID</th>
                  <th className="py-2.5 pr-3">Incident Title & Location</th>
                  <th className="py-2.5 pr-3">Type</th>
                  <th className="py-2.5 pr-3">Severity</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Assigned Unit</th>
                  <th className="py-2.5 text-right">Reported Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredIncidents.map((inc) => (
                  <tr key={inc.id}>
                    <td className="py-3 pr-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {inc.id} {inc.is_demo ? '(DEMO)' : ''}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-medium text-slate-100">{inc.title}</div>
                      <div className="text-slate-400">
                        {inc.location_name}, {inc.region}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-slate-300">{inc.disaster_type}</td>
                    <td className="py-3 pr-3 font-medium text-slate-200">{inc.severity}</td>
                    <td className="py-3 pr-3 text-slate-200">{inc.status}</td>
                    <td className="py-3 pr-3 text-slate-300">{inc.assigned_team_name || 'Unassigned'}</td>
                    <td className="py-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateTime(inc.reported_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportType === 'assessments' && (
          <div className="space-y-4">
            {filteredAssessments.length === 0 ? (
              <div className="text-sm text-slate-400 py-6">No saved AI image assessments match the current filter.</div>
            ) : (
              filteredAssessments.map((asm) => (
                <div key={asm.id} className="border border-slate-800 rounded-md p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <div className="font-mono text-slate-200">
                      {asm.id} · {asm.detected_disaster_type} · {asm.severity_estimate} Severity
                    </div>
                    <div className="text-slate-400">
                      {asm.analysis_mode} · {asm.ground_truth_verified ? 'Ground Truth Verified' : 'Unverified AI Output'} ·{' '}
                      {formatDateTime(asm.created_at)}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <span className="text-slate-400 font-medium">Structural Damage: </span>
                      <span className="text-slate-200">{asm.structural_damage_summary}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-medium">Infrastructure Impact: </span>
                      <span className="text-slate-200">{asm.infrastructure_impact}</span>
                    </div>
                  </div>
                  {asm.verified_notes && (
                    <div className="text-emerald-400 pt-1">Field Verification Note: {asm.verified_notes}</div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {reportType === 'statistics' && analytics && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800 pb-1.5">
                Incidents by Disaster Category
              </h3>
              <table className="w-full text-left">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-2">Category</th>
                    <th className="py-2 text-right">Total</th>
                    <th className="py-2 text-right">Critical</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {analytics.frequencyByType.map((f) => (
                    <tr key={f.type}>
                      <td className="py-2 text-slate-200">{f.type}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-200">{f.count}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-red-400">{f.critical}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800 pb-1.5">
                Regional Risk Summary
              </h3>
              <table className="w-full text-left">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-2">Region</th>
                    <th className="py-2 text-right">Total</th>
                    <th className="py-2 text-right">Active</th>
                    <th className="py-2 text-right">Resolved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {analytics.locationAnalysis.map((l) => (
                    <tr key={l.region}>
                      <td className="py-2 text-slate-200">{l.region}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-200">{l.total}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-orange-400">{l.active}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-emerald-400">{l.resolved}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </article>
    </div>
  );
}
