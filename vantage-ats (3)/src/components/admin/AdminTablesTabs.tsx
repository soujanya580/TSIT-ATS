import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  LogOut,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { formatIstDisplay } from '../../lib/convexClient';
import { downloadJdPdf } from '../../lib/pdfExport';
import {
  AdminOverviewAnalyticsPayload,
  addAdminCustomRoleApi,
  approveClientAccountApi,
  fetchAdminInterviewDetailApi,
  rejectClientAccountWithResultApi,
  signOutAllSessionsApi,
} from '../../lib/storage';
import { CompanyInfo, InterviewRecord, JobDescription } from '../../types/ats';
import { CompanyLogo } from '../CompanyLogo';
import { InterviewReportView } from '../InterviewReportView';
import { JdPreviewDrawer } from '../JdPreviewDrawer';

function formatSec(sec: number | null): string {
  if (sec === null || sec === undefined) return 'Active';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function decisionChip(decision: string | null | undefined) {
  if (decision === 'Shortlisted') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  }
  if (decision === 'Next round') {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  }
  if (decision === 'Rejected') {
    return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  }
  return 'bg-[#182132] text-[#94a3b8] border-[#222d40]';
}

/* ==================== 1. CLIENTS TAB ==================== */
export function AdminClientsTab({
  clients,
  onReload,
  onNotify,
}: {
  clients: AdminOverviewAnalyticsPayload['clients'];
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{ id: string; name: string; company: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      const status = c.approvalStatus ?? (c.approved ? 'approved' : 'pending');
      if (filter !== 'all' && status !== filter) return false;
      if (q) {
        return `${c.name} ${c.email} ${c.companyName || ''}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [clients, filter, search]);

  const handleApprove = async (clientId: string, label: string) => {
    setBusyId(clientId);
    try {
      await approveClientAccountApi(clientId);
      await onReload();
      onNotify(`Approved partner access for ${label}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      setRejectError('A non-empty rejection reason is required.');
      return;
    }
    setBusyId(rejectTarget.id);
    setRejectError(null);
    try {
      const res = await rejectClientAccountWithResultApi(rejectTarget.id, rejectReason.trim());
      if (!res.ok) {
        setRejectError(res.error || 'Failed to reject client.');
        return;
      }
      await onReload();
      onNotify(`Rejected client request for ${rejectTarget.company}.`);
      setRejectTarget(null);
      setRejectReason('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#14b8a6]" /> Partner Client Accounts ({clients.length})
          </h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Approve pending client access or reject with a required reason (recorded in Convex &amp; IST audit log).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search partner or company..."
              className="pl-9 pr-3 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-white"
            />
          </div>
          {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`px-3 py-2 rounded-lg font-semibold capitalize cursor-pointer ${
                filter === st
                  ? 'bg-[#14b8a6] text-[#042f2e]'
                  : 'bg-[#0b0f17] border border-[#222d40] text-[#94a3b8] hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-dashed border-[#222d40] rounded-xl p-10 text-center text-xs text-[#94a3b8]">
          No client accounts match this filter.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#222d40] rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
              <tr>
                <th className="py-3 px-4">Partner</th>
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Registered (IST)</th>
                <th className="py-3 px-4">Last Login (IST)</th>
                <th className="py-3 px-4">Decision Note</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222d40]/60">
              {filtered.map((c) => {
                const status = c.approvalStatus ?? (c.approved ? 'approved' : 'pending');
                return (
                  <tr key={c.id} className="hover:bg-[#182132]/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{c.name}</div>
                      <div className="text-[#94a3b8]">{c.email}</div>
                    </td>
                    <td className="py-3 px-4 text-white font-medium">{c.companyName || '—'}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-md font-semibold border capitalize ${
                          status === 'approved'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                            : status === 'rejected'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        }`}
                      >
                        {status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#94a3b8]">{c.registeredAtIst}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#94a3b8]">{c.lastLoginAtIst}</td>
                    <td className="py-3 px-4 text-slate-300 max-w-[220px] truncate" title={c.decisionReason || ''}>
                      {c.decisionReason || '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {status !== 'approved' && (
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => handleApprove(c.id, c.companyName || c.name)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {status === 'rejected' ? 'Re-open & Approve' : 'Approve'}
                          </button>
                        )}
                        {status !== 'rejected' && (
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => {
                              setRejectTarget({
                                id: c.id,
                                name: c.name,
                                company: c.companyName || c.name,
                              });
                              setRejectReason('');
                              setRejectError(null);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReject}
            className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Reject Partner Account</h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg bg-[#0b0f17] text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#94a3b8]">
              Provide a clear reason for rejecting <strong className="text-white">{rejectTarget.name}</strong> ({rejectTarget.company}).
              This reason will be displayed when the client signs in.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Unverified corporate email domain — please register using official company domain."
              className="w-full rounded-xl bg-[#0b0f17] border border-[#222d40] px-3.5 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
            />
            {rejectError && <p className="text-xs text-rose-300">{rejectError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-3.5 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-xs font-semibold text-[#94a3b8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="px-4 py-2 rounded-lg bg-rose-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyId === rejectTarget.id ? 'Rejecting...' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

/* ==================== 2. CANDIDATES TAB ==================== */
export function AdminCandidatesTab({
  candidates,
  onSelectCandidate,
}: {
  candidates: AdminOverviewAnalyticsPayload['candidates'];
  onSelectCandidate: (authId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (decisionFilter !== 'All') {
        if ((c.latestAiDecision || 'Pending') !== decisionFilter) return false;
      }
      if (q) {
        return `${c.name} ${c.email} ${c.currentTitle} ${c.bestMatchCompany}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [candidates, decisionFilter, search]);

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[#14b8a6]" /> Registered Candidates ({candidates.length})
          </h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Click any candidate row to open their 7-tab profile dossier. AI hiring decisions are strictly read-only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, role..."
              className="pl-9 pr-3 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-white"
            />
          </div>
          <select
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
          >
            <option value="All">All AI Decisions</option>
            <option value="Shortlisted">Shortlisted</option>
            <option value="Next round">Next round</option>
            <option value="Rejected">Rejected</option>
            <option value="Pending">Pending</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-dashed border-[#222d40] rounded-xl p-10 text-center text-xs text-[#94a3b8]">
          No candidates match your filter.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#222d40] rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
              <tr>
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Best Match</th>
                <th className="py-3 px-4">LinkedIn / GitHub</th>
                <th className="py-3 px-4">Interview</th>
                <th className="py-3 px-4">AI Decision (Read-Only)</th>
                <th className="py-3 px-4">Last Login (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222d40]/60">
              {filtered.map((c) => (
                <tr
                  key={c.authId}
                  onClick={() => onSelectCandidate(c.authId)}
                  className="hover:bg-[#182132]/60 cursor-pointer"
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-white">{c.name}</div>
                    <div className="text-[#94a3b8]">{c.email}</div>
                  </td>
                  <td className="py-3 px-4">
                    {c.bestMatchScore !== null ? (
                      <div>
                        <span className="font-mono font-bold tabular-nums text-[#14b8a6]">{c.bestMatchScore}%</span>
                        <span className="text-[#94a3b8] ml-1.5">{c.bestMatchCompany}</span>
                      </div>
                    ) : (
                      <span className="text-[#94a3b8]">No resume</span>
                    )}
                  </td>
                  <td className="py-3 px-4 space-y-0.5">
                    <div className="text-slate-200">LI: {c.linkedinStatus}</div>
                    <div className="text-[#94a3b8]">GH: {c.githubStatus}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-white">
                    {c.latestInterviewScore !== null ? `${c.latestInterviewScore}/100` : c.latestInterviewStatus}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2.5 py-0.5 rounded-md font-semibold border ${decisionChip(c.latestAiDecision)}`}>
                      {c.latestAiDecision || 'Pending'}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#94a3b8]">{c.lastLoginAtIst}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ==================== 3. SESSIONS TAB ==================== */
export function AdminSessionsTab({
  sessions,
}: {
  sessions: AdminOverviewAnalyticsPayload['sessions'];
}) {
  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-white">User &amp; Partner Sessions ({sessions.length})</h2>
        <p className="text-xs text-[#94a3b8] mt-0.5">
          Session start/end timestamps in Asia/Kolkata (IST), durations, and failed login counts.
        </p>
      </div>

      <div className="overflow-x-auto border border-[#222d40] rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
            <tr>
              <th className="py-3 px-4">Account</th>
              <th className="py-3 px-4">Role</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Login (IST)</th>
              <th className="py-3 px-4">Logout (IST)</th>
              <th className="py-3 px-4">Duration</th>
              <th className="py-3 px-4">Failed Logins</th>
              <th className="py-3 px-4">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222d40]/60">
            {sessions.map((s) => (
              <tr key={s.sessionId}>
                <td className="py-3 px-4">
                  <div className="font-semibold text-white">{s.name}</div>
                  <div className="text-[#94a3b8]">{s.email}</div>
                </td>
                <td className="py-3 px-4 uppercase font-mono text-[#14b8a6]">{s.role}</td>
                <td className="py-3 px-4">
                  <span
                    className={`px-2 py-0.5 rounded font-semibold border ${
                      s.status === 'Active'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-[#182132] text-[#94a3b8] border-[#222d40]'
                    }`}
                  >
                    {s.status}
                  </span>
                </td>
                <td className="py-3 px-4 font-mono text-[11px] text-slate-200">{s.loginAtIst}</td>
                <td className="py-3 px-4 font-mono text-[11px] text-[#94a3b8]">{s.logoutAtIst}</td>
                <td className="py-3 px-4 font-mono tabular-nums text-[#14b8a6]">{formatSec(s.durationSec)}</td>
                <td className="py-3 px-4 font-mono tabular-nums text-rose-300">{s.failedAttempts}</td>
                <td className="py-3 px-4 font-mono text-[11px] text-[#94a3b8]">{s.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ==================== 4. ACTIVITY TAB ==================== */
export function AdminActivityTab({
  activity,
  onOpenCandidate,
}: {
  activity: AdminOverviewAnalyticsPayload['activity'];
  onOpenCandidate: (authId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activity;
    return activity.filter((a) => JSON.stringify(a).toLowerCase().includes(q));
  }, [activity, search]);

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#14b8a6]" /> Audit Activity Log ({filtered.length})
          </h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Every registration, sign-in, upload, verification, interview, AI decision, and admin action in IST.
          </p>
        </div>
        <div className="relative text-xs">
          <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter activity..."
            className="pl-9 pr-3 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-white"
          />
        </div>
      </div>

      <div className="overflow-x-auto border border-[#222d40] rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
            <tr>
              <th className="py-3 px-4">Time (IST)</th>
              <th className="py-3 px-4">Actor</th>
              <th className="py-3 px-4">Action</th>
              <th className="py-3 px-4">Company</th>
              <th className="py-3 px-4">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222d40]/60">
            {filtered.slice(0, 120).map((a, idx) => {
              const authId = String(a.actorAuthId || a.authId || '');
              const isUser = String(a.actorRole || '') === 'user';
              return (
                <tr key={String(a.id || idx)}>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#94a3b8] whitespace-nowrap">
                    {String(a.atIst || formatIstDisplay(a.at as string))}
                  </td>
                  <td className="py-2.5 px-4">
                    {isUser && authId ? (
                      <button
                        type="button"
                        onClick={() => onOpenCandidate(authId)}
                        className="font-semibold text-[#14b8a6] hover:underline cursor-pointer"
                      >
                        {String(a.actorName || authId)}
                      </button>
                    ) : (
                      <span className="font-semibold text-white">{String(a.actorName || authId || 'System')}</span>
                    )}
                    <span className="ml-1.5 text-[10px] uppercase font-mono text-[#94a3b8]">
                      ({String(a.actorRole || '')})
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#14b8a6]">{String(a.action || '')}</td>
                  <td className="py-2.5 px-4 text-slate-300">{String(a.companyName || '—')}</td>
                  <td className="py-2.5 px-4 text-slate-200">{String(a.details || a.summary || '')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ==================== 5. INTERVIEWS TAB ==================== */
export function AdminInterviewsTab({
  interviews,
  selectedInterviewId,
  onSelectInterviewId,
}: {
  interviews: AdminOverviewAnalyticsPayload['interviews'];
  selectedInterviewId: string | null;
  onSelectInterviewId: (id: string | null) => void;
}) {
  const [drawerDetail, setDrawerDetail] = useState<(InterviewRecord & { candidateName: string; scheduledAtIst: string }) | null>(null);
  const [loadingDrawer, setLoadingDrawer] = useState(false);

  const openDrawer = async (id: string) => {
    onSelectInterviewId(id);
    setLoadingDrawer(true);
    try {
      const res = await fetchAdminInterviewDetailApi(id);
      setDrawerDetail(res?.interview || null);
    } finally {
      setLoadingDrawer(false);
    }
  };

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Video className="w-5 h-5 text-[#14b8a6]" /> All Scheduled &amp; Completed Interviews ({interviews.length})
        </h2>
        <p className="text-xs text-[#94a3b8] mt-0.5">
          Open any interview to inspect full 8-question transcripts, evaluation rubric scores, and PDF export.
        </p>
      </div>

      {interviews.length === 0 ? (
        <div className="border border-dashed border-[#222d40] rounded-xl p-10 text-center text-xs text-[#94a3b8]">
          No interviews scheduled yet.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#222d40] rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
              <tr>
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Company &amp; Role</th>
                <th className="py-3 px-4">Scheduled (IST)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">AI Decision</th>
                <th className="py-3 px-4 text-right">Transcript &amp; Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222d40]/60">
              {interviews.map((iv) => (
                <tr key={iv.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-white">{iv.candidateName}</div>
                    <div className="text-[#94a3b8]">{iv.candidateEmail}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-white">{iv.companyName}</div>
                    <div className="text-[#94a3b8]">{iv.roleTitle} ({iv.mode})</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-200">{iv.scheduledAtIst}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded bg-[#0b0f17] border border-[#222d40] text-[#14b8a6] font-semibold">
                      {iv.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono font-bold tabular-nums text-white">
                    {iv.overallScore !== null ? `${iv.overallScore}/100` : '—'}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-0.5 rounded-md font-semibold border ${decisionChip(iv.aiDecision)}`}>
                      {iv.aiDecision || 'Pending'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openDrawer(iv.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-[#14b8a6] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> View Report
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedInterviewId && (
        <div className="fixed inset-0 z-50 bg-black/75 flex justify-end">
          <div className="flex-1" onClick={() => onSelectInterviewId(null)} aria-hidden="true" />
          <aside className="w-full max-w-3xl bg-[#0e141f] border-l border-[#222d40] h-full flex flex-col shadow-2xl">
            <div className="p-5 border-b border-[#222d40] bg-[#0b0f17] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Interview Report &amp; Transcript</h3>
                {drawerDetail && (
                  <p className="text-xs text-[#94a3b8]">
                    {drawerDetail.candidateName} · {drawerDetail.scheduledAtIst}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectInterviewId(null)}
                className="p-2 rounded-lg bg-[#111824] border border-[#222d40] text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {loadingDrawer || !drawerDetail ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#94a3b8]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#14b8a6]" /> Loading interview details...
                </div>
              ) : (
                <>
                  <InterviewReportView interview={drawerDetail} />
                  {drawerDetail.transcript.length > 0 && (
                    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-3 text-xs">
                      <h4 className="font-bold text-white">Full Conversation Transcript ({drawerDetail.transcript.length} turns)</h4>
                      <div className="space-y-2">
                        {drawerDetail.transcript.map((t) => (
                          <div key={t.id} className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3">
                            <div className="flex justify-between text-[11px] mb-1">
                              <span className="font-bold text-[#14b8a6]">{t.speaker}</span>
                              <span className="font-mono text-[#94a3b8]">{formatIstDisplay(t.timestamp)}</span>
                            </div>
                            <p className="text-slate-200">{t.text}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}

/* ==================== 6. AI DECISIONS TAB ==================== */
export function AdminAiDecisionsTab({
  decisions,
  onOpenCandidate,
}: {
  decisions: AdminOverviewAnalyticsPayload['aiDecisions'];
  onOpenCandidate: (authId: string) => void;
}) {
  const [filter, setFilter] = useState<'All' | 'Shortlisted' | 'Next round' | 'Rejected'>('All');

  const filtered = useMemo(() => {
    if (filter === 'All') return decisions;
    return decisions.filter((d) => d.decision === filter);
  }, [decisions, filter]);

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Award className="w-5 h-5 text-[#14b8a6]" /> Automated AI Hiring Decisions ({decisions.length})
          </h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Decisions are evaluated automatically by Mastra AI rules upon interview completion. Admins &amp; clients have read-only access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(['All', 'Shortlisted', 'Next round', 'Rejected'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                filter === f
                  ? 'bg-[#14b8a6] text-[#042f2e]'
                  : 'bg-[#0b0f17] border border-[#222d40] text-[#94a3b8] hover:text-white'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-dashed border-[#222d40] rounded-xl p-10 text-center text-xs text-[#94a3b8]">
          No AI decisions recorded for this filter.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#222d40] rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
              <tr>
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Company &amp; Role</th>
                <th className="py-3 px-4">Scores</th>
                <th className="py-3 px-4">AI Decision</th>
                <th className="py-3 px-4">Reason &amp; Rule</th>
                <th className="py-3 px-4">Decided (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222d40]/60">
              {filtered.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => onOpenCandidate(d.authId)}
                      className="font-semibold text-[#14b8a6] hover:underline cursor-pointer text-left"
                    >
                      {d.candidateName}
                    </button>
                    <div className="text-[#94a3b8]">{d.candidateEmail}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-white">{d.companyName}</div>
                    <div className="text-[#94a3b8]">{d.roleTitle}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-200">
                    <div>Match: {d.matchScore}% (Min {d.threshold}%)</div>
                    <div>Interview: {d.interviewScore ?? '—'}/100</div>
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2.5 py-0.5 rounded-md font-semibold border ${decisionChip(d.decision)}`}>
                      {d.decision}
                    </span>
                    {d.nextRound && (
                      <div className="text-[11px] text-amber-300 mt-1">
                        {d.nextRound} {d.nextRoundAtIst ? `· ${d.nextRoundAtIst}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 max-w-xs space-y-1">
                    <p className="text-slate-200 leading-relaxed">{d.reason}</p>
                    <p className="text-[10px] font-mono text-[#94a3b8]">{d.matchedRule}</p>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#94a3b8] whitespace-nowrap">
                    {d.decidedAtIst}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ==================== 7. COMPANIES & ROLES TAB ==================== */
export function AdminCompaniesAndRolesTab({
  companies,
  onReload,
  onCatalogUpdated,
  onNotify,
}: {
  companies: AdminOverviewAnalyticsPayload['companies'];
  onReload: () => Promise<void>;
  onCatalogUpdated?: (companies: CompanyInfo[]) => void;
  onNotify: (msg: string) => void;
}) {
  const [previewTarget, setPreviewTarget] = useState<{ company: CompanyInfo; jd: JobDescription } | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [companyId, setCompanyId] = useState(companies[0]?.id || 'tsit-digital');
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [location, setLocation] = useState('Bengaluru / Remote');
  const [workMode, setWorkMode] = useState<JobDescription['workMode']>('Hybrid');
  const [employmentType, setEmploymentType] = useState<JobDescription['employmentType']>('Full-time');
  const [experienceRange, setExperienceRange] = useState('2–5 yrs');
  const [minYears, setMinYears] = useState(2);
  const [minMatchScore, setMinMatchScore] = useState(75);
  const [requiredSkillsRaw, setRequiredSkillsRaw] = useState('TypeScript, React, Node.js, SQL');
  const [preferredSkillsRaw, setPreferredSkillsRaw] = useState('AWS, Docker');
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleAddRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Role title is required.');
      return;
    }
    const reqSkills = requiredSkillsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (reqSkills.length === 0) {
      setFormError('Enter at least one required skill.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await addAdminCustomRoleApi({
        companyId,
        title: title.trim(),
        department: department.trim() || 'Engineering',
        location: location.trim() || 'India / Remote',
        workMode,
        employmentType,
        experienceRange: experienceRange.trim() || '2–5 yrs',
        minYears: Number(minYears) || 2,
        minMatchScore: Number(minMatchScore) || 75,
        requiredSkills: reqSkills,
        preferredSkills: preferredSkillsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        responsibilities: [
          `Deliver production systems for ${title.trim()} using ${reqSkills.slice(0, 3).join(', ')}.`,
          'Collaborate across engineering, QA, and client delivery squads.',
        ],
        qualifications: [`${experienceRange} experience in ${reqSkills.slice(0, 2).join(' and ')}.`],
        summary: summary.trim() || `${title.trim()} opening focused on ${reqSkills.join(', ')}.`,
      });
      if (!res.ok) {
        setFormError(res.error || 'Unable to add role.');
        return;
      }
      if (res.catalog?.companies) {
        onCatalogUpdated?.(res.catalog.companies);
      }
      await onReload();
      onNotify(`Added custom role "${title.trim()}" to catalog.`);
      setTitle('');
      setSummary('');
      setAddModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">Hiring Companies &amp; Open Roles ({companies.length})</h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Inspect company pipelines, preview/download JDs, or publish new roles immediately into candidate matching.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add role
        </button>
      </div>

      <div className="space-y-4">
        {companies.map((c) => (
          <section key={c.id} className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CompanyLogo company={c} size="md" />
                <div>
                  <h3 className="text-base font-bold text-white">{c.name}</h3>
                  <p className="text-xs text-[#94a3b8]">
                    {c.industry} · {c.location} · Min Threshold:{' '}
                    <span className="font-mono text-[#14b8a6]">{c.minMatchScore}%</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                <span className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-[#38bdf8]">
                  Matched: {c.matchedCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-white">
                  Applied: {c.appliedCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-[#14b8a6]">
                  Interviews: {c.interviewCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-emerald-300">
                  Shortlisted: {c.shortlistedCount}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {c.jds.map((jd) => (
                <div
                  key={jd.id}
                  className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-4 flex flex-col justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">{jd.title}</span>
                      {jd.isCustom && (
                        <span className="px-1.5 py-0.5 rounded bg-[#14b8a6]/15 text-[#14b8a6] text-[10px] font-semibold">
                          Custom
                        </span>
                      )}
                    </div>
                    <div className="text-[#94a3b8]">
                      {jd.department} · {jd.workMode || 'Hybrid'} · Min {jd.minMatchScore}%
                    </div>
                    <p className="text-[11px] text-slate-300 line-clamp-2 pt-1">
                      {jd.requiredSkills.join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTarget({ company: c, jd })}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#111824] hover:bg-[#182132] border border-[#222d40] text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#14b8a6]" /> Preview JD
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        downloadJdPdf(c, jd);
                        onNotify(`Downloaded JD PDF for ${c.name} — ${jd.title}`);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#111824] hover:bg-[#182132] border border-[#222d40] text-[#14b8a6] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      title="Download JD PDF"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {previewTarget && (
        <JdPreviewDrawer
          company={previewTarget.company}
          jd={previewTarget.jd}
          resume={null}
          alreadyApplied={false}
          onClose={() => setPreviewTarget(null)}
          onApply={() => {
            onNotify('Admin view is read-only — candidates apply from their dashboard.');
          }}
          onNotifyToast={onNotify}
        />
      )}

      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleAddRole}
            className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-lg w-full p-6 space-y-4 my-8 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Add Open Role</h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1.5 rounded-lg bg-[#0b0f17] text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#94a3b8] font-medium">Company</span>
                <select
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#94a3b8] font-medium">Role Title</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Senior Platform Engineer"
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94a3b8] font-medium">Department</span>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94a3b8] font-medium">Location</span>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94a3b8] font-medium">Work Mode</span>
                <select
                  value={workMode}
                  onChange={(e) => setWorkMode(e.target.value as JobDescription['workMode'])}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                >
                  <option value="Hybrid">Hybrid</option>
                  <option value="Remote">Remote</option>
                  <option value="Onsite">Onsite</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#94a3b8] font-medium">Employment Type</span>
                <select
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value as JobDescription['employmentType'])}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                >
                  <option value="Full-time">Full-time</option>
                  <option value="Contract">Contract</option>
                  <option value="Trainee">Trainee</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#94a3b8] font-medium">Experience Range</span>
                <input
                  type="text"
                  value={experienceRange}
                  onChange={(e) => setExperienceRange(e.target.value)}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94a3b8] font-medium">Min Years</span>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={minYears}
                  onChange={(e) => setMinYears(Number(e.target.value))}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#94a3b8] font-medium">Minimum Match Score (%)</span>
                <input
                  type="number"
                  min={40}
                  max={95}
                  value={minMatchScore}
                  onChange={(e) => setMinMatchScore(Number(e.target.value))}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#94a3b8] font-medium">Required Skills (comma separated)</span>
                <input
                  type="text"
                  value={requiredSkillsRaw}
                  onChange={(e) => setRequiredSkillsRaw(e.target.value)}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#94a3b8] font-medium">Preferred Skills (comma separated)</span>
                <input
                  type="text"
                  value={preferredSkillsRaw}
                  onChange={(e) => setPreferredSkillsRaw(e.target.value)}
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#94a3b8] font-medium">Role Summary</span>
                <textarea
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Describe core deliverables and architecture scope..."
                  className="w-full rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
                />
              </label>
            </div>

            {formError && <p className="text-rose-300">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-[#94a3b8] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#14b8a6] text-[#042f2e] font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Publishing...' : 'Publish Role'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* ==================== 8. SETTINGS TAB ==================== */
export function AdminSettingsTab({
  data,
  onForceLogout,
  onNotify,
}: {
  data: AdminOverviewAnalyticsPayload;
  onForceLogout: () => void;
  onNotify: (msg: string) => void;
}) {
  const [revoking, setRevoking] = useState(false);

  const handleSignOutAll = async () => {
    setRevoking(true);
    try {
      const res = await signOutAllSessionsApi();
      if (!res.ok) {
        onNotify(res.error || 'Failed to revoke active sessions.');
        return;
      }
      onForceLogout();
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section className="lg:col-span-7 bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Settings className="w-5 h-5 text-[#14b8a6]" />
          <h2 className="text-lg font-bold text-white">Fixed Automated AI Decision Rules (Read-Only)</h2>
        </div>
        <p className="text-xs text-[#94a3b8]">
          Rules Version: <span className="font-mono text-[#14b8a6]">{data.rulesConfig.rulesVersion}</span> · Enforced identically on server &amp; Convex audit log.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">Shortlist Score</div>
            <div className="text-lg font-bold font-mono text-emerald-300">
              &ge; {data.rulesConfig.thresholds.minInterviewShortlist}%
            </div>
          </div>
          <div className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">Next Round Band</div>
            <div className="text-lg font-bold font-mono text-amber-300">
              {data.rulesConfig.thresholds.minInterviewNextRound}–74%
            </div>
          </div>
          <div className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">Lockout Policy</div>
            <div className="text-lg font-bold font-mono text-white">
              {data.rulesConfig.thresholds.loginLockoutMaxAttempts} fails / 15m
            </div>
          </div>
        </div>

        <div className="space-y-2 pt-2 text-xs">
          <div className="font-semibold text-white">Next Round Progression Order</div>
          <div className="flex flex-wrap items-center gap-2">
            {data.rulesConfig.nextRoundSequence.map((step, i) => (
              <span key={step} className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-[#222d40] text-slate-200">
                {i + 1}. {step}
              </span>
            ))}
          </div>
        </div>

        <ul className="space-y-2 pt-2 text-xs text-slate-300 list-disc list-inside">
          {data.rulesConfig.rulesSummary.map((rule, idx) => (
            <li key={idx} className="leading-relaxed">{rule}</li>
          ))}
        </ul>
      </section>

      <section className="lg:col-span-5 space-y-5">
        <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#14b8a6]" /> Convex Persistence Status
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-md font-semibold border ${
                data.convexConnected
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
              }`}
            >
              {data.convexConnected ? 'Connected' : 'Local Sync Mode'}
            </span>
          </div>
          <p className="text-[#94a3b8] leading-relaxed">
            {data.convexConnected
              ? 'Server-side ConvexHttpClient writes are live and synchronized across all 17 tables.'
              : data.convexReason || 'Using server store with automatic Convex sync when deployment credentials are present.'}
          </p>
        </div>

        <div className="bg-[#111824] border border-rose-500/30 rounded-2xl p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" /> Session Security Control
          </h3>
          <p className="text-[#94a3b8] leading-relaxed">
            Immediately invalidate every active user, client, and admin session cookie across the workspace. Everyone (including you) will be required to sign in again.
          </p>
          <button
            type="button"
            disabled={revoking}
            onClick={handleSignOutAll}
            className="w-full px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {revoking ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            Sign out of all sessions
          </button>
        </div>
      </section>
    </div>
  );
}
