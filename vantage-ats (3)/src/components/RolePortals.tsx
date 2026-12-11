import { useEffect, useMemo, useState } from 'react';
import { useQuery } from 'convex/react';
import {
  Bell,
  Building2,
  CheckCircle2,
  Database,
  Loader2,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { HIRING_COMPANIES, TSIT_COMPANY, findCompanyByIdOrName } from '../data/companies';
import { convexRefs, formatIstDisplay, useHasConvexProvider } from '../lib/convexClient';
import {
  approveClientAccountApi,
  fetchAdminOverviewApi,
  fetchClientApplicationsApi,
  fetchClientNotificationsApi,
  fetchUserMyDataApi,
  markClientNotificationsReadApi,
  rejectClientAccountApi,
} from '../lib/storage';
import {
  ApplicationRecord,
  AuthUser,
  ClientMatchedCandidateRow,
  ClientNotificationRow,
} from '../types/ats';
import { CompanyLogo } from './CompanyLogo';

function ClientMyDataLiveBridge({
  authId,
  onData,
}: {
  authId: string;
  onData: (data: {
    applications: Array<Record<string, unknown>>;
    matches: Array<Record<string, unknown>>;
    interviews: Array<Record<string, unknown>>;
    verification: Array<Record<string, unknown>>;
  }) => void;
}) {
  const live = useQuery(convexRefs.getUserMyData, { authId });
  useEffect(() => {
    if (live) onData(live);
  }, [live, onData]);
  return null;
}

export function ClientPortalView({ user }: { user: AuthUser }) {
  const hasConvexProvider = useHasConvexProvider();
  const [candidates, setCandidates] = useState<ClientMatchedCandidateRow[]>([]);
  const [notifications, setNotifications] = useState<ClientNotificationRow[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [myData, setMyData] = useState<{
    applications: Array<Record<string, unknown>>;
    matches: Array<Record<string, unknown>>;
    interviews: Array<Record<string, unknown>>;
    verification: Array<Record<string, unknown>>;
    activity?: Array<Record<string, unknown>>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchClientApplicationsApi()
      .then((list) => {
        if (!cancelled) setCandidates(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    fetchClientNotificationsApi().then((list) => {
      if (!cancelled) setNotifications(list);
    });
    fetchUserMyDataApi().then((d) => {
      if (!cancelled && d) setMyData(d);
    });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const handleMarkAllRead = async () => {
    const updated = await markClientNotificationsReadApi();
    setNotifications(updated);
  };

  const partnerCompany = findCompanyByIdOrName(user.companyId || user.companyName);

  return (
    <div className="space-y-6">
      {hasConvexProvider && (
        <ClientMyDataLiveBridge
          authId={user.id}
          onData={(live) => setMyData((prev) => ({ ...prev, ...live }))}
        />
      )}

      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 relative">
        <div className="flex items-center gap-4">
          <CompanyLogo company={partnerCompany} size="lg" />
          <div>
            <h1 className="text-xl font-bold text-white">
              Partner Portal — {user.companyName || partnerCompany.name}
            </h1>
            <p className="text-xs text-[#94a3b8]">
              Company-scoped workspace. Read-only view of candidates, verification checks, and automated AI hiring decisions.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
              aria-label="Client AI decision notifications"
            >
              <Bell className="w-4 h-4 text-[#14b8a6]" />
              <span>Alerts</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#14b8a6] text-[#042f2e] font-mono tabular-nums text-[10px] font-bold">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 z-40 bg-[#111824] border border-[#222d40] rounded-2xl shadow-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-[#222d40] pb-2">
                  <span className="text-xs font-bold text-white">
                    AI Decision Notifications ({notifications.length})
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="text-[11px] font-semibold text-[#14b8a6] hover:underline cursor-pointer"
                    >
                      Mark all as read
                    </button>
                  )}
                </div>

                {notifications.length === 0 ? (
                  <p className="text-xs text-[#94a3b8] py-3 text-center">
                    No AI decisions recorded for your company yet.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1 text-xs">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl p-3 border space-y-1 ${
                          n.read
                            ? 'bg-[#0b0f17]/50 border-[#222d40] text-[#94a3b8]'
                            : 'bg-[#182132] border-[#14b8a6]/40 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{n.candidateName}</span>
                          <span
                            className={`text-[11px] font-semibold ${
                              n.decision === 'Shortlisted'
                                ? 'text-emerald-300'
                                : n.decision === 'Next round'
                                ? 'text-[#14b8a6]'
                                : 'text-rose-300'
                            }`}
                          >
                            {n.decision}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#94a3b8]">{n.roleTitle}</div>
                        {n.nextRound && (
                          <div className="text-[11px] text-[#5eead4]">
                            {n.nextRound}{n.nextRoundAtIst ? ` · ${n.nextRoundAtIst}` : ''}
                          </div>
                        )}
                        <p className="text-[11px] leading-relaxed">{n.reason}</p>
                        <div className="text-[10px] text-slate-500">{n.createdAtIst}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="w-4 h-4" /> Approved Partner
          </span>
        </div>
      </section>

      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">
            Matched &amp; Applied Candidates ({candidates.length})
          </h2>
          <span className="text-[11px] text-[#94a3b8]">
            Read-only partner view · All hiring decisions are automated by Mastra AI
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[#94a3b8] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#14b8a6]" /> Loading matched candidates...
          </div>
        ) : candidates.length === 0 ? (
          <div className="border border-dashed border-[#222d40] rounded-xl p-8 text-center text-sm text-[#94a3b8]">
            No candidates have matched or applied to {user.companyName || partnerCompany.name} yet. Real candidate records appear here once resumes are uploaded.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#222d40] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-3 px-4 font-medium">Candidate</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Match Score</th>
                  <th className="py-3 px-4 font-medium">Verification</th>
                  <th className="py-3 px-4 font-medium">AI Interview</th>
                  <th className="py-3 px-4 font-medium">AI Decision (Read-Only)</th>
                  <th className="py-3 px-4 font-medium">Skills &amp; Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {candidates.map((row) => (
                  <tr key={row.id} className="hover:bg-[#182132]/40 align-top">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{row.candidateName}</div>
                      <div className="text-[11px] text-[#94a3b8]">{row.candidateEmail}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-200 font-medium">{row.roleTitle}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono tabular-nums font-bold text-[#14b8a6]">
                        {row.matchScore}%
                      </div>
                      <div className="text-[11px] text-[#94a3b8] tabular-nums">
                        Min {row.requiredThreshold}%
                      </div>
                    </td>
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="text-emerald-300 font-medium">{row.verdict}</div>
                      {row.linkedinStatus && (
                        <div className="text-[11px] text-[#94a3b8]">LinkedIn: {row.linkedinStatus}</div>
                      )}
                      {row.githubStatus && (
                        <div className="text-[11px] text-[#94a3b8]">GitHub: {row.githubStatus}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {typeof row.interviewScore === 'number' ? (
                        <div>
                          <span className="font-mono tabular-nums font-bold text-emerald-300">
                            {row.interviewScore}/100
                          </span>
                          <div className="text-[11px] text-[#94a3b8]">
                            {row.interviewRecommendation || row.interviewStatus}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#94a3b8]">{row.interviewStatus || 'Not scheduled'}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 min-w-[200px] space-y-1">
                      {row.aiDecision ? (
                        <>
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                              row.aiDecision === 'Shortlisted'
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : row.aiDecision === 'Next round'
                                ? 'bg-[#14b8a6]/15 border-[#14b8a6]/40 text-[#5eead4]'
                                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {row.aiDecision}
                          </span>
                          {row.nextRound && (
                            <div className="text-[11px] text-[#14b8a6]">
                              {row.nextRound}
                              {row.nextRoundAtIst ? ` · ${row.nextRoundAtIst}` : ''}
                            </div>
                          )}
                          {row.aiDecisionReason && (
                            <div className="text-[11px] text-slate-300 line-clamp-3">
                              {row.aiDecisionReason}
                            </div>
                          )}
                          {row.decidedAtIst && (
                            <div className="text-[10px] text-slate-500">{row.decidedAtIst}</div>
                          )}
                        </>
                      ) : (
                        <span className="text-[#94a3b8]">Awaiting interview completion</span>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-xs space-y-1">
                      <div className="text-slate-200 truncate">{row.skills.slice(0, 6).join(', ')}</div>
                      {row.reason && (
                        <div className="text-[11px] text-[#94a3b8] line-clamp-2">{row.reason}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Client "My data" scoped strictly to signed-in client authId */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#14b8a6]" />
            <h2 className="text-base font-bold text-white">My data</h2>
          </div>
          <span className="text-[11px] text-[#94a3b8]">
            Own partner account activity &amp; records scoped to {user.email}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">Role</div>
            <div className="text-white font-semibold mt-1 capitalize">{user.role}</div>
          </div>
          <div className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">Login Count</div>
            <div className="font-mono font-bold tabular-nums text-[#14b8a6] mt-1">
              {user.loginCount ?? 0}
            </div>
          </div>
          <div className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">Last Login (IST)</div>
            <div className="text-white mt-1">{formatIstDisplay(user.lastLoginAt)}</div>
          </div>
          <div className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-3">
            <div className="text-[#94a3b8]">My Activity Events</div>
            <div className="font-mono font-bold tabular-nums text-[#14b8a6] mt-1">
              {myData?.activity?.length ?? 0}
            </div>
          </div>
        </div>

        {myData?.activity && myData.activity.length > 0 ? (
          <div className="overflow-x-auto border border-[#222d40] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-2.5 px-3.5 font-medium">Action</th>
                  <th className="py-2.5 px-3.5 font-medium">Details</th>
                  <th className="py-2.5 px-3.5 font-medium">Time (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {myData.activity.slice(0, 15).map((act, idx) => (
                  <tr key={String(act.id || idx)} className="hover:bg-[#182132]/40">
                    <td className="py-2.5 px-3.5 font-mono text-[#14b8a6]">{String(act.action || '')}</td>
                    <td className="py-2.5 px-3.5 text-slate-200">{String(act.details || act.summary || '')}</td>
                    <td className="py-2.5 px-3.5 text-[#94a3b8] whitespace-nowrap">
                      {formatIstDisplay(act.atMs ?? act.at ?? act.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="border border-dashed border-[#222d40] rounded-xl p-5 text-center text-xs text-[#94a3b8]">
            No activity rows yet
          </div>
        )}
      </section>
    </div>
  );
}

export function AdminPortalView({
  user,
  onOpenDataExplorer,
}: {
  user: AuthUser;
  onOpenDataExplorer?: () => void;
}) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [interviews, setInterviews] = useState<
    Array<{
      id: string;
      userId: string;
      companyId: string;
      companyName: string;
      roleTitle: string;
      scheduledDate: string;
      startTime: string;
      mode: string;
      status: string;
      overallScore?: number;
      recommendation?: string;
    }>
  >([]);
  const [companyFilter, setCompanyFilter] = useState('All');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchAdminOverviewApi()
      .then((data) => {
        if (cancelled) return;
        setUsers(data.users);
        setApplications(data.applications);
        setInterviews(data.interviews ?? []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const clientAccounts = users.filter((u) => u.role === 'client');

  const handleApprove = async (clientId: string) => {
    const updatedUsers = await approveClientAccountApi(clientId);
    if (updatedUsers.length > 0) {
      setUsers(updatedUsers);
    }
  };

  const handleReject = async (clientId: string) => {
    const updatedUsers = await rejectClientAccountApi(clientId);
    if (updatedUsers.length > 0) {
      setUsers(updatedUsers);
    }
  };

  const companyStats = useMemo(() => {
    return HIRING_COMPANIES.map((c) => {
      const appCount = applications.filter(
        (a) => a.companyId === c.id || a.companyName.toLowerCase() === c.name.toLowerCase()
      ).length;
      const intCount = interviews.filter(
        (i) => i.companyId === c.id || i.companyName.toLowerCase() === c.name.toLowerCase()
      ).length;
      return {
        company: c,
        rolesCount: c.jds.length,
        appCount,
        intCount,
      };
    });
  }, [applications, interviews]);

  const filteredApplications = useMemo(() => {
    if (companyFilter === 'All') return applications;
    return applications.filter(
      (a) => a.companyId === companyFilter || a.companyName === companyFilter
    );
  }, [applications, companyFilter]);

  const filteredInterviews = useMemo(() => {
    if (companyFilter === 'All') return interviews;
    return interviews.filter(
      (i) => i.companyId === companyFilter || i.companyName === companyFilter
    );
  }, [interviews, companyFilter]);

  return (
    <div className="space-y-6">
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#182132] border border-[#222d40] flex items-center justify-center text-[#14b8a6]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Admin Workspace</h1>
            <p className="text-xs text-[#94a3b8]">
              Approve or reject partner clients, monitor stats across all 10 hiring companies, and browse all Convex tables.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-[#94a3b8] tabular-nums">
            {users.length} account(s) · {applications.length} application(s) · {interviews.length} interview(s)
          </div>
          {onOpenDataExplorer && (
            <button
              type="button"
              onClick={onOpenDataExplorer}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              Open Data Explorer
            </button>
          )}
        </div>
      </section>

      {/* Per-Company Stats Grid (10 companies) */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">
            Hiring Companies Overview (10 Companies · 31 Roles)
          </h2>
          <select
            aria-label="Filter admin overview by company"
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-1.5 text-xs text-white"
          >
            <option value="All">All companies (10)</option>
            {HIRING_COMPANIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {companyStats.map(({ company, rolesCount, appCount, intCount }) => {
            const active = companyFilter === company.id;
            return (
              <button
                key={company.id}
                type="button"
                onClick={() =>
                  setCompanyFilter((prev) => (prev === company.id ? 'All' : company.id))
                }
                className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer space-y-2 ${
                  active
                    ? 'bg-[#132a2e] border-[#14b8a6]'
                    : 'bg-[#0b0f17]/65 border-[#222d40] hover:border-[#14b8a6]/50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <CompanyLogo company={company} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{company.name}</div>
                    <div className="text-[11px] text-[#94a3b8] tabular-nums">{rolesCount} roles</div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-300 tabular-nums pt-1 border-t border-[#222d40]/60">
                  <span>{appCount} apps</span>
                  <span>{intCount} interviews</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Partner Approvals & Rejections */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#14b8a6]" />
          Partner Client Accounts ({clientAccounts.length})
        </h2>

        {loading ? (
          <p className="text-xs text-[#94a3b8]">Loading accounts...</p>
        ) : clientAccounts.length === 0 ? (
          <p className="text-xs text-[#94a3b8]">No partner companies have registered yet.</p>
        ) : (
          <div className="divide-y divide-[#222d40]/60 border border-[#222d40] rounded-xl overflow-hidden">
            {clientAccounts.map((c) => {
              const comp = findCompanyByIdOrName(c.companyId || c.companyName || TSIT_COMPANY.id);
              const status = c.approvalStatus ?? (c.approved ? 'approved' : 'pending');
              return (
                <div
                  key={c.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 bg-[#0b0f17]/40"
                >
                  <div className="flex items-center gap-3">
                    <CompanyLogo company={comp} size="sm" />
                    <div>
                      <p className="text-sm font-semibold text-white">{c.companyName || c.name}</p>
                      <p className="text-xs text-[#94a3b8]">
                        {c.name} ({c.email})
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {status === 'approved' ? (
                      <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" /> Approved
                      </span>
                    ) : status === 'rejected' ? (
                      <>
                        <span className="text-xs font-semibold text-rose-300 flex items-center gap-1">
                          <XCircle className="w-4 h-4" /> Rejected
                        </span>
                        <button
                          type="button"
                          onClick={() => handleApprove(c.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white cursor-pointer"
                        >
                          Approve
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleApprove(c.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer"
                        >
                          Approve Partner
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(c.id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-semibold text-rose-300 cursor-pointer"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Real Candidate Applications & Interviews */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-[#14b8a6]" />
              Candidate Applications ({filteredApplications.length})
            </h2>
            <span className="text-[11px] text-[#94a3b8]">Real records only</span>
          </div>

          {filteredApplications.length === 0 ? (
            <div className="border border-dashed border-[#222d40] rounded-xl p-6 text-center text-xs text-[#94a3b8]">
              No candidate applications recorded for the selected company filter.
            </div>
          ) : (
            <div className="divide-y divide-[#222d40]/60 border border-[#222d40] rounded-xl overflow-hidden max-h-96 overflow-y-auto">
              {filteredApplications.map((entry) => (
                <div
                  key={entry.id}
                  className="p-4 bg-[#0b0f17]/40 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {entry.candidateName} ·{' '}
                      <span className="text-[#14b8a6]">{entry.companyName}</span>
                    </p>
                    <p className="text-xs text-[#94a3b8] truncate">
                      {entry.roleTitle} · {formatIstDisplay(entry.appliedAt)}
                    </p>
                  </div>
                  <div className="text-right text-xs shrink-0">
                    <div className="font-mono tabular-nums font-bold text-[#14b8a6]">
                      {entry.matchScore}%
                    </div>
                    <div className="text-emerald-300 font-medium">{entry.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">
              Scheduled &amp; Completed Interviews ({filteredInterviews.length})
            </h2>
            <span className="text-[11px] text-[#94a3b8]">Across 10 companies</span>
          </div>

          {filteredInterviews.length === 0 ? (
            <div className="border border-dashed border-[#222d40] rounded-xl p-6 text-center text-xs text-[#94a3b8]">
              No interviews recorded for the selected company filter.
            </div>
          ) : (
            <div className="divide-y divide-[#222d40]/60 border border-[#222d40] rounded-xl overflow-hidden max-h-96 overflow-y-auto">
              {filteredInterviews.map((iv) => (
                <div
                  key={iv.id}
                  className="p-4 bg-[#0b0f17]/40 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {iv.companyName} — {iv.roleTitle}
                    </p>
                    <p className="text-xs text-[#94a3b8]">
                      {iv.scheduledDate} · {iv.startTime} · Mode: {iv.mode}
                    </p>
                  </div>
                  <div className="text-right text-xs shrink-0">
                    <div className="font-semibold text-[#14b8a6]">{iv.status}</div>
                    {typeof iv.overallScore === 'number' && (
                      <div className="font-mono tabular-nums text-emerald-300">
                        {iv.overallScore}/100
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
