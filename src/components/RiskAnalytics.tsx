import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api.ts';
import { getSeverityColor } from '../lib/statusStyles.ts';
import type { AnalyticsData, SeverityLevel } from '../types.ts';

interface RiskAnalyticsProps {
  refreshTrigger: number;
}

export function RiskAnalytics({ refreshTrigger }: RiskAnalyticsProps) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [refreshTrigger]);

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-72 rounded-lg bg-[#0f172a] border border-slate-800 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg bg-[#0f172a] border border-red-900/50 p-6 space-y-3">
        <div className="text-sm font-medium text-red-400">{error || 'No analytics data available.'}</div>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          className="px-3.5 py-2 rounded bg-slate-800 text-xs text-slate-200 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-xs text-slate-400">
          All charts are dynamically computed from live database records (including clearly labelled DEMO DATA scenarios).
        </p>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-300 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Recalculate</span>
        </button>
      </div>

      {/* Performance Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">Operation Completion Rate</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-emerald-400">
            {data.operationPerformance.completionRatePct}%
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.operationPerformance.completed} completed ops
          </div>
        </div>
        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">Operations In Progress</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-sky-400">
            {data.operationPerformance.inProgress}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.operationPerformance.pending} pending dispatch
          </div>
        </div>
        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">Monitored Regions</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-slate-100">
            {data.locationAnalysis.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Active geographic sectors</div>
        </div>
        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">Distinct Disaster Categories</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-slate-100">
            {data.frequencyByType.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Logged hazard classifications</div>
        </div>
      </div>

      {/* Row 1: Category Comparison + Severity Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <h2 className="text-base font-semibold text-slate-100">Disaster Frequency & Critical Comparison</h2>
          <p className="text-xs text-slate-400 mt-0.5 mb-4">Total incidents vs Critical-severity events per category</p>
          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.frequencyByType} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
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
                <Legend wrapperStyle={{ fontSize: '12px', color: '#cbd5e1' }} />
                <Bar dataKey="count" name="Total Incidents" fill="#38bdf8" radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Bar dataKey="critical" name="Critical Incidents" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <h2 className="text-base font-semibold text-slate-100">Incident Severity Breakdown</h2>
          <p className="text-xs text-slate-400 mt-0.5 mb-4">Proportional risk classification</p>
          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.severityDistribution}
                  dataKey="count"
                  nameKey="severity"
                  innerRadius={50}
                  outerRadius={82}
                  paddingAngle={3}
                  stroke="none"
                >
                  {data.severityDistribution.map((entry) => (
                    <Cell key={entry.severity} fill={getSeverityColor(entry.severity as SeverityLevel)} />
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
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Historical Trend Timeline + Regional Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <h2 className="text-base font-semibold text-slate-100">Historical Incident Trend</h2>
          <p className="text-xs text-slate-400 mt-0.5 mb-4">Daily reported incidents vs Critical/High escalations</p>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.timelineTrends} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={{ stroke: '#1e293b' }} />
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
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area
                  type="monotone"
                  dataKey="incidents"
                  name="Reported"
                  stroke="#38bdf8"
                  fill="#38bdf8"
                  fillOpacity={0.2}
                />
                <Area
                  type="monotone"
                  dataKey="criticalOrHigh"
                  name="Critical / High"
                  stroke="#f97316"
                  fill="#f97316"
                  fillOpacity={0.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg bg-[#0f172a] border border-slate-800 p-5">
          <h2 className="text-base font-semibold text-slate-100">Location-Based Impact Analysis</h2>
          <p className="text-xs text-slate-400 mt-0.5 mb-4">Active vs resolved incidents across operational regions</p>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.locationAnalysis} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 12 }} />
                <YAxis
                  type="category"
                  dataKey="region"
                  width={110}
                  tick={{ fill: '#cbd5e1', fontSize: 12 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#080d1a',
                    borderColor: '#1e293b',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="active" name="Active / Open" stackId="reg" fill="#f97316" barSize={20} />
                <Bar dataKey="resolved" name="Resolved" stackId="reg" fill="#22c55e" barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Resource Utilization & Team Readiness */}
      <div className="rounded-lg bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">Resource Allocation & Stock Utilization</h2>
          <p className="text-xs text-slate-400 mt-0.5">Live inventory consumption across emergency supply depots</p>
        </div>
        <div className="divide-y divide-slate-800/80">
          {data.resourceUtilization.map((item) => (
            <div key={item.name} className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-12 items-center gap-3 text-xs">
              <div className="sm:col-span-4">
                <div className="font-medium text-slate-100">{item.name}</div>
                <div className="text-slate-400">{item.category}</div>
              </div>
              <div className="sm:col-span-5">
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${
                      item.utilizationPct >= 90
                        ? 'bg-red-500'
                        : item.utilizationPct >= 75
                        ? 'bg-orange-500'
                        : 'bg-sky-500'
                    }`}
                    style={{ width: `${item.utilizationPct}%` }}
                  />
                </div>
              </div>
              <div className="sm:col-span-3 sm:text-right font-mono tabular-nums text-slate-300">
                {item.utilizationPct}% allocated ({item.available} left)
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
