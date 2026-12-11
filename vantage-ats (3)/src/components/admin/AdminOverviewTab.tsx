import { useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Radio,
  ShieldCheck,
  Table2,
  Users,
  Video,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { formatIstDisplay } from '../../lib/convexClient';
import { AdminOverviewAnalyticsPayload } from '../../lib/storage';

const COLORS = {
  teal: '#14b8a6',
  emerald: '#10b981',
  amber: '#f59e0b',
  sky: '#38bdf8',
  slate: '#94a3b8',
  rose: '#f43f5e',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

const DECISION_COLOR_MAP: Record<string, string> = {
  Shortlisted: COLORS.emerald,
  'Next round': COLORS.amber,
  Rejected: COLORS.rose,
  Pending: COLORS.sky,
};

function ChartCard({
  title,
  subtitle,
  showTable,
  onToggleTable,
  children,
  tableContent,
}: {
  title: string;
  subtitle: string;
  showTable: boolean;
  onToggleTable: () => void;
  children: React.ReactNode;
  tableContent: React.ReactNode;
}) {
  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">{title}</h3>
          <p className="text-[11px] text-[#94a3b8] mt-0.5">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onToggleTable}
          className="px-2.5 py-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          {showTable ? <BarChart3 className="w-3.5 h-3.5 text-[#14b8a6]" /> : <Table2 className="w-3.5 h-3.5 text-[#14b8a6]" />}
          {showTable ? 'View chart' : 'View table'}
        </button>
      </div>
      {showTable ? <div className="overflow-x-auto max-h-64 border border-[#222d40] rounded-xl">{tableContent}</div> : children}
    </section>
  );
}

export function AdminOverviewTab({
  data,
  range,
  onChangeRange,
  onOpenCandidate,
  onOpenInterview,
  onJumpTab,
}: {
  data: AdminOverviewAnalyticsPayload;
  range: '7d' | '30d' | '90d' | 'all';
  onChangeRange: (r: '7d' | '30d' | '90d' | 'all') => void;
  onOpenCandidate: (authId: string) => void;
  onOpenInterview: (interviewId: string) => void;
  onJumpTab: (tab: string) => void;
}) {
  const [tableView, setTableView] = useState<Record<string, boolean>>({});
  const toggleTable = (id: string) =>
    setTableView((prev) => ({ ...prev, [id]: !prev[id] }));

  const { kpis, charts, liveActivityFeed } = data;

  const pieData = [
    { name: 'Shortlisted', value: charts.decisionCounts.Shortlisted, color: COLORS.emerald },
    { name: 'Next round', value: charts.decisionCounts['Next round'], color: COLORS.amber },
    { name: 'Rejected', value: charts.decisionCounts.Rejected, color: COLORS.rose },
  ];

  const maxHeatmapVal = Math.max(
    1,
    ...charts.activityHeatmap.flatMap((row) => row)
  );

  const tooltipStyle = {
    backgroundColor: '#0b0f17',
    border: '1px solid #222d40',
    borderRadius: '10px',
    fontSize: '12px',
    color: '#eef2f6',
  };

  return (
    <div className="space-y-6">
      {/* Header & Range Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#111824] border border-[#222d40] rounded-2xl p-5">
        <div>
          <h2 className="text-lg font-bold text-white">Platform Analytics &amp; Operations Overview</h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Live metrics computed from verified server &amp; Convex records · Times shown in Asia/Kolkata (IST)
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#0b0f17] border border-[#222d40] p-1 rounded-xl text-xs">
          {(['7d', '30d', '90d', 'all'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeRange(r)}
              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                range === r
                  ? 'bg-[#14b8a6] text-[#042f2e]'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              {r === 'all' ? 'All time' : r.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* 9 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3">
        {[
          { label: 'Candidates', val: kpis.totalUsers, icon: Users, accent: 'text-[#14b8a6]', tab: 'candidates' },
          { label: 'Partner Clients', val: kpis.totalClients, icon: Building2, accent: 'text-[#38bdf8]', tab: 'clients' },
          {
            label: 'Pending Approvals',
            val: kpis.pendingClients,
            icon: Clock,
            accent: kpis.pendingClients > 0 ? 'text-amber-300' : 'text-[#94a3b8]',
            tab: 'clients',
          },
          { label: 'Sessions (24h)', val: kpis.activeSessions24h, icon: Radio, accent: 'text-emerald-300', tab: 'sessions' },
          { label: 'Resumes Uploaded', val: kpis.resumesUploaded, icon: FileText, accent: 'text-[#14b8a6]', tab: 'candidates' },
          { label: 'Verified Profiles', val: kpis.verifiedProfiles, icon: ShieldCheck, accent: 'text-emerald-300', tab: 'candidates' },
          { label: 'Total Interviews', val: kpis.interviewsTotal, icon: Video, accent: 'text-[#38bdf8]', tab: 'interviews' },
          { label: 'Completed Interviews', val: kpis.interviewsCompleted, icon: CheckCircle2, accent: 'text-emerald-300', tab: 'interviews' },
          { label: 'AI Decisions', val: kpis.aiDecisionsTotal, icon: Award, accent: 'text-[#14b8a6]', tab: 'ai-decisions' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onJumpTab(card.tab)}
              className="text-left bg-[#111824] hover:bg-[#182132] border border-[#222d40] rounded-2xl p-4 space-y-2 cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] text-[#94a3b8]">
                <span className="truncate">{card.label}</span>
                <Icon className={`w-3.5 h-3.5 shrink-0 ${card.accent}`} />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white">
                {card.val}
              </div>
            </button>
          );
        })}
      </div>

      {/* 8 Analytics Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Daily Registrations */}
        <ChartCard
          title="1. Daily Registrations"
          subtitle="Candidate vs Partner Client sign-ups by day (IST)"
          showTable={Boolean(tableView.c1)}
          onToggleTable={() => toggleTable('c1')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Candidates</th>
                  <th className="py-2 px-3">Clients</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.registrationsSeries.map((r) => (
                  <tr key={r.dayKey}>
                    <td className="py-2 px-3 text-white">{r.date}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#14b8a6]">{r.users}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#38bdf8]">{r.clients}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.registrationsSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="users" name="Candidates" fill={COLORS.teal} radius={[4, 4, 0, 0]} />
                <Bar dataKey="clients" name="Partner Clients" fill={COLORS.sky} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Chart 2: Logins, Logouts & Failed Logins */}
        <ChartCard
          title="2. Logins, Logouts &amp; Failed Attempts"
          subtitle="Authentication events tracked in Better Auth + Convex"
          showTable={Boolean(tableView.c2)}
          onToggleTable={() => toggleTable('c2')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Logins</th>
                  <th className="py-2 px-3">Logouts</th>
                  <th className="py-2 px-3">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.loginsSeries.map((r) => (
                  <tr key={r.dayKey}>
                    <td className="py-2 px-3 text-white">{r.date}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-emerald-300">{r.logins}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#94a3b8]">{r.logouts}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-rose-300">{r.failedLogins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.loginsSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line type="monotone" dataKey="logins" name="Logins" stroke={COLORS.emerald} strokeWidth={2} dot={{ r: 2.5 }} />
                <Line type="monotone" dataKey="logouts" name="Logouts" stroke={COLORS.slate} strokeWidth={2} dot={{ r: 2 }} />
                <Line type="monotone" dataKey="failedLogins" name="Failed Logins" stroke={COLORS.rose} strokeWidth={2} dot={{ r: 2.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Chart 3: Activity Heatmap (7x24 IST) */}
        <ChartCard
          title="3. Activity by Day &amp; Hour (IST)"
          subtitle="Hourly event density across Asia/Kolkata timezone"
          showTable={Boolean(tableView.c3)}
          onToggleTable={() => toggleTable('c3')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Day</th>
                  <th className="py-2 px-3">Total Events</th>
                  <th className="py-2 px-3">Peak Hour (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.activityHeatmap.map((row, dayIdx) => {
                  const total = row.reduce((acc, v) => acc + v, 0);
                  const maxVal = Math.max(...row);
                  const peakHour = row.indexOf(maxVal);
                  return (
                    <tr key={WEEKDAYS[dayIdx]}>
                      <td className="py-2 px-3 text-white font-semibold">{WEEKDAYS[dayIdx]}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#14b8a6]">{total}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#94a3b8]">
                        {total > 0 ? `${String(peakHour).padStart(2, '0')}:00 (${maxVal})` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          }
        >
          <div className="space-y-2 pt-1 overflow-x-auto">
            <div className="min-w-[520px] space-y-1.5">
              <div className="flex items-center gap-1 pl-9 text-[10px] font-mono text-[#94a3b8]">
                {HOURS.map((h) => (
                  <div key={h} className="flex-1 text-center">
                    {h % 3 === 0 ? String(h).padStart(2, '0') : ''}
                  </div>
                ))}
              </div>
              {charts.activityHeatmap.map((row, dayIdx) => (
                <div key={WEEKDAYS[dayIdx]} className="flex items-center gap-1">
                  <span className="w-8 text-[11px] font-medium text-[#94a3b8] shrink-0">
                    {WEEKDAYS[dayIdx]}
                  </span>
                  {row.map((val, hr) => {
                    const intensity = val === 0 ? 0 : Math.max(0.22, val / maxHeatmapVal);
                    return (
                      <div
                        key={hr}
                        title={`${WEEKDAYS[dayIdx]} ${String(hr).padStart(2, '0')}:00 IST — ${val} event(s)`}
                        className="flex-1 h-6 rounded-[4px] border border-[#222d40]"
                        style={{
                          backgroundColor:
                            val === 0 ? '#0b0f17' : `rgba(20, 184, 166, ${intensity.toFixed(2)})`,
                        }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </ChartCard>

        {/* Chart 4: Candidate Funnel */}
        <ChartCard
          title="4. Candidate Pipeline Funnel"
          subtitle="Conversion from registration through interview completion"
          showTable={Boolean(tableView.c4)}
          onToggleTable={() => toggleTable('c4')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Stage</th>
                  <th className="py-2 px-3">Candidates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.funnel.map((row) => (
                  <tr key={row.stage}>
                    <td className="py-2 px-3 text-white">{row.stage}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#14b8a6]">{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.funnel} layout="vertical" margin={{ left: 24, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="stage" stroke="#94a3b8" fontSize={11} width={130} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Candidates" fill={COLORS.teal} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Chart 5: Match Score Histogram */}
        <ChartCard
          title="5. Match Score Distribution"
          subtitle="Candidate-to-JD match scores bucketed across score bands"
          showTable={Boolean(tableView.c5)}
          onToggleTable={() => toggleTable('c5')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Score Band</th>
                  <th className="py-2 px-3">Evaluations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.matchScoreHistogram.map((r) => (
                  <tr key={r.band}>
                    <td className="py-2 px-3 font-mono text-white">{r.band}%</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#38bdf8]">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.matchScoreHistogram}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                <XAxis dataKey="band" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Role Matches" fill={COLORS.sky} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Chart 6: AI Decisions Breakdown (Donut + By Company) */}
        <ChartCard
          title="6. Automated AI Decisions Breakdown"
          subtitle="Shortlisted, Next round &amp; Rejected totals + per-company split"
          showTable={Boolean(tableView.c6)}
          onToggleTable={() => toggleTable('c6')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Company</th>
                  <th className="py-2 px-3">Shortlisted</th>
                  <th className="py-2 px-3">Next round</th>
                  <th className="py-2 px-3">Rejected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.aiDecisionsByCompany.map((r) => (
                  <tr key={r.company}>
                    <td className="py-2 px-3 text-white">{r.company}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-emerald-300">{r.Shortlisted}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-amber-300">{r.NextRound}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-rose-300">{r.Rejected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 h-64 items-center">
            <div className="sm:col-span-5 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={42}
                    outerRadius={68}
                    paddingAngle={3}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="sm:col-span-7 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.aiDecisionsByCompany.slice(0, 6)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                  <XAxis dataKey="company" stroke="#94a3b8" fontSize={10} hide />
                  <YAxis stroke="#94a3b8" fontSize={10} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="Shortlisted" stackId="a" fill={COLORS.emerald} />
                  <Bar dataKey="NextRound" name="Next round" stackId="a" fill={COLORS.amber} />
                  <Bar dataKey="Rejected" stackId="a" fill={COLORS.rose} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </ChartCard>

        {/* Chart 7: Interview Score vs Match Score */}
        <ChartCard
          title="7. Interview Score vs Match Score"
          subtitle="Completed interview evaluations plotted against resume match score"
          showTable={Boolean(tableView.c7)}
          onToggleTable={() => toggleTable('c7')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Candidate</th>
                  <th className="py-2 px-3">Company</th>
                  <th className="py-2 px-3">Match %</th>
                  <th className="py-2 px-3">Interview %</th>
                  <th className="py-2 px-3">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.interviewVsMatchScatter.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#94a3b8]">
                      No completed interviews yet.
                    </td>
                  </tr>
                ) : (
                  charts.interviewVsMatchScatter.map((pt, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 text-white">{pt.candidateName}</td>
                      <td className="py-2 px-3 text-[#94a3b8]">{pt.companyName}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#38bdf8]">{pt.matchScore}%</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#14b8a6]">{pt.interviewScore}%</td>
                      <td className="py-2 px-3 text-slate-200">{pt.decision}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                <XAxis
                  type="number"
                  dataKey="matchScore"
                  name="Match Score"
                  domain={[0, 100]}
                  stroke="#94a3b8"
                  fontSize={11}
                  unit="%"
                />
                <YAxis
                  type="number"
                  dataKey="interviewScore"
                  name="Interview Score"
                  domain={[0, 100]}
                  stroke="#94a3b8"
                  fontSize={11}
                  unit="%"
                />
                <ZAxis range={[64, 64]} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ strokeDasharray: '3 3' }} />
                <Scatter name="Candidates" data={charts.interviewVsMatchScatter}>
                  {charts.interviewVsMatchScatter.map((pt, idx) => (
                    <Cell
                      key={idx}
                      fill={DECISION_COLOR_MAP[pt.decision] || COLORS.teal}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Chart 8: Verification Breakdown by Source */}
        <ChartCard
          title="8. Verification Coverage by Source"
          subtitle="GitHub, LinkedIn PDF &amp; Portfolio verification status distribution"
          showTable={Boolean(tableView.c8)}
          onToggleTable={() => toggleTable('c8')}
          tableContent={
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3">Verified</th>
                  <th className="py-2 px-3">Partial / Link Only</th>
                  <th className="py-2 px-3">Unverified / Mismatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {charts.verificationBreakdown.map((r) => (
                  <tr key={r.source}>
                    <td className="py-2 px-3 text-white font-semibold">{r.source}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-emerald-300">{r.Verified}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-amber-300">{r.PartialOrPending}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-rose-300">{r.UnverifiedOrMismatch}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.verificationBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222d40" />
                <XAxis dataKey="source" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="Verified" name="Verified / PDF Verified" stackId="v" fill={COLORS.emerald} />
                <Bar dataKey="PartialOrPending" name="Link Only / Partial" stackId="v" fill={COLORS.amber} />
                <Bar dataKey="UnverifiedOrMismatch" name="Mismatch / Invalid / Unprovided" stackId="v" fill={COLORS.rose} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      {/* Live Activity Feed (15 items) */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#14b8a6]" />
            <h3 className="text-sm font-bold text-white">Live Activity Feed (Latest 15 Events)</h3>
          </div>
          <button
            type="button"
            onClick={() => onJumpTab('activity')}
            className="text-xs font-semibold text-[#14b8a6] hover:underline cursor-pointer"
          >
            View full activity log
          </button>
        </div>

        {liveActivityFeed.length === 0 ? (
          <p className="text-xs text-[#94a3b8]">No activity recorded yet.</p>
        ) : (
          <div className="divide-y divide-[#222d40]/60 text-xs">
            {liveActivityFeed.map((item, idx) => {
              const actorAuthId = String(item.actorAuthId || item.authId || '');
              const entityType = String(item.entityType || '');
              const entityId = String(item.entityId || '');
              const actorRole = String(item.actorRole || 'user');
              const canOpenCandidate = actorRole === 'user' && actorAuthId && actorAuthId !== 'unknown' && actorAuthId !== 'lockout';
              const canOpenInterview = entityType === 'interviews' && entityId;

              return (
                <div key={String(item.id || idx)} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">
                        {String(item.actorName || actorAuthId || 'System')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#182132] border border-[#222d40] text-[10px] font-mono text-[#14b8a6]">
                        {String(item.action || 'event')}
                      </span>
                      {item.companyName ? (
                        <span className="text-[11px] text-[#94a3b8] inline-flex items-center gap-1">
                          <Briefcase className="w-3 h-3 text-[#14b8a6]" />
                          {String(item.companyName)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-slate-300">{String(item.details || item.summary || '')}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-[11px] text-[#94a3b8] tabular-nums">
                      {String(item.atIst || formatIstDisplay(item.at as string))}
                    </span>
                    {canOpenInterview ? (
                      <button
                        type="button"
                        onClick={() => onOpenInterview(entityId)}
                        className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-[11px] font-semibold text-[#14b8a6] hover:border-[#14b8a6] cursor-pointer"
                      >
                        Interview
                      </button>
                    ) : canOpenCandidate ? (
                      <button
                        type="button"
                        onClick={() => onOpenCandidate(actorAuthId)}
                        className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-[11px] font-semibold text-[#14b8a6] hover:border-[#14b8a6] cursor-pointer"
                      >
                        Profile
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
