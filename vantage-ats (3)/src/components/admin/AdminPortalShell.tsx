import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Building2,
  Database,
  Loader2,
  LogOut,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
  Video,
  Briefcase,
} from 'lucide-react';
import {
  AdminOverviewAnalyticsPayload,
  fetchAdminOverviewAnalyticsApi,
} from '../../lib/storage';
import { AuthUser, CompanyInfo } from '../../types/ats';
import { AdminDataExplorer } from '../AdminDataExplorer';
import { AdminCandidateProfileView } from './AdminCandidateProfileView';
import { AdminOverviewTab } from './AdminOverviewTab';
import {
  AdminActivityTab,
  AdminAiDecisionsTab,
  AdminCandidatesTab,
  AdminClientsTab,
  AdminCompaniesAndRolesTab,
  AdminInterviewsTab,
  AdminSessionsTab,
  AdminSettingsTab,
} from './AdminTablesTabs';

export type AdminPortalTab =
  | 'overview'
  | 'clients'
  | 'candidates'
  | 'sessions'
  | 'activity'
  | 'interviews'
  | 'ai-decisions'
  | 'companies-roles'
  | 'data-explorer'
  | 'settings';

const SIDEBAR_ITEMS: Array<{ id: AdminPortalTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'clients', label: 'Clients', icon: Building2 },
  { id: 'candidates', label: 'Candidates', icon: Users },
  { id: 'sessions', label: 'Sessions', icon: ShieldCheck },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'interviews', label: 'Interviews', icon: Video },
  { id: 'ai-decisions', label: 'AI decisions', icon: Award },
  { id: 'companies-roles', label: 'Companies and roles', icon: Briefcase },
  { id: 'data-explorer', label: 'Data explorer', icon: Database },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AdminPortalShell({
  user,
  initialTab = 'overview',
  onLogout,
  onForceLogout,
  onCatalogUpdated,
  onNotifyToast,
}: {
  user: AuthUser;
  initialTab?: AdminPortalTab;
  onLogout?: () => void;
  onForceLogout: () => void;
  onCatalogUpdated?: (companies: CompanyInfo[]) => void;
  onNotifyToast?: (msg: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<AdminPortalTab>(initialTab);
  const [range, setRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [data, setData] = useState<AdminOverviewAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCandidateAuthId, setSelectedCandidateAuthId] = useState<string | null>(null);
  const [selectedInterviewId, setSelectedInterviewId] = useState<string | null>(null);
  const [bellOpen, setBellOpen] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await fetchAdminOverviewAnalyticsApi(range);
      if (payload) {
        setData(payload);
      }
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const notify = (msg: string) => {
    onNotifyToast?.(msg);
  };

  const pendingClientsList =
    data?.clients.filter((c) => (c.approvalStatus ?? (c.approved ? 'approved' : 'pending')) === 'pending') || [];

  const handleJumpTab = (tab: string) => {
    const valid = SIDEBAR_ITEMS.some((i) => i.id === tab);
    if (valid) {
      setSelectedCandidateAuthId(null);
      setActiveTab(tab as AdminPortalTab);
    }
  };

  const handleOpenCandidate = (authId: string) => {
    setActiveTab('candidates');
    setSelectedCandidateAuthId(authId);
  };

  const handleOpenInterview = (interviewId: string) => {
    setSelectedCandidateAuthId(null);
    setActiveTab('interviews');
    setSelectedInterviewId(interviewId);
  };

  return (
    <div className="space-y-6">
      {/* Top Admin Control Strip with Pending Clients Bell */}
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#14b8a6]">
            Vantage ATS · Admin Command Portal
          </div>
          <h1 className="text-lg font-bold text-white">
            {selectedCandidateAuthId
              ? 'Candidate Profile Dossier'
              : SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Overview'}
          </h1>
        </div>

        <div className="flex items-center gap-2.5 relative">
          {/* Pending Clients Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setBellOpen((o) => !o)}
              className="relative px-3 py-2 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
              aria-label="Pending client alerts"
            >
              <Bell className={`w-4 h-4 ${pendingClientsList.length > 0 ? 'text-amber-300' : 'text-[#94a3b8]'}`} />
              <span>Alerts</span>
              {pendingClientsList.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#0b0f17] font-mono text-[10px] font-bold">
                  {pendingClientsList.length}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-[#0b0f17] border border-[#222d40] rounded-xl p-3 shadow-2xl z-40 space-y-2 text-xs">
                <div className="font-semibold text-white flex items-center justify-between">
                  <span>Pending Client Approvals</span>
                  <span className="font-mono text-amber-300">{pendingClientsList.length}</span>
                </div>
                {pendingClientsList.length === 0 ? (
                  <p className="text-[#94a3b8]">No pending client requests right now.</p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {pendingClientsList.map((pc) => (
                      <button
                        key={pc.id}
                        type="button"
                        onClick={() => {
                          setBellOpen(false);
                          setSelectedCandidateAuthId(null);
                          setActiveTab('clients');
                        }}
                        className="w-full text-left p-2 rounded-lg bg-[#111824] hover:bg-[#182132] border border-[#222d40] cursor-pointer"
                      >
                        <div className="font-semibold text-white">{pc.companyName || pc.name}</div>
                        <div className="text-[11px] text-[#94a3b8]">{pc.email}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={loadAnalytics}
            className="px-3 py-2 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#14b8a6] ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-2 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-[#94a3b8] hover:text-white inline-flex items-center gap-1.5 cursor-pointer sm:hidden"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Layout: Sticky Left Sidebar + Tab Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 xl:col-span-2 lg:sticky lg:top-20 bg-[#111824] border border-[#222d40] rounded-2xl p-3 space-y-1">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
            Navigation
          </div>
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badge =
              item.id === 'clients' && pendingClientsList.length > 0
                ? pendingClientsList.length
                : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedCandidateAuthId(null);
                  setActiveTab(item.id);
                }}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
                  active
                    ? 'bg-[#14b8a6]/20 border border-[#14b8a6]/60 text-white font-semibold'
                    : 'text-[#94a3b8] hover:bg-[#182132] hover:text-white border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#14b8a6]' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {badge !== null && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#0b0f17] font-mono text-[10px] font-bold">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 xl:col-span-10 min-w-0">
          {loading && !data ? (
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-12 flex items-center justify-center gap-2 text-xs text-[#94a3b8]">
              <Loader2 className="w-5 h-5 animate-spin text-[#14b8a6]" />
              Loading admin console data...
            </div>
          ) : !data ? (
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-8 text-xs text-rose-300">
              Unable to load admin analytics payload. Verify you are signed in as the workspace admin.
            </div>
          ) : selectedCandidateAuthId ? (
            <AdminCandidateProfileView
              authId={selectedCandidateAuthId}
              onBack={() => setSelectedCandidateAuthId(null)}
              onNotify={notify}
            />
          ) : (
            <>
              {activeTab === 'overview' && (
                <AdminOverviewTab
                  data={data}
                  range={range}
                  onChangeRange={setRange}
                  onOpenCandidate={handleOpenCandidate}
                  onOpenInterview={handleOpenInterview}
                  onJumpTab={handleJumpTab}
                />
              )}
              {activeTab === 'clients' && (
                <AdminClientsTab
                  clients={data.clients}
                  onReload={loadAnalytics}
                  onNotify={notify}
                />
              )}
              {activeTab === 'candidates' && (
                <AdminCandidatesTab
                  candidates={data.candidates}
                  onSelectCandidate={(authId) => setSelectedCandidateAuthId(authId)}
                />
              )}
              {activeTab === 'sessions' && <AdminSessionsTab sessions={data.sessions} />}
              {activeTab === 'activity' && (
                <AdminActivityTab
                  activity={data.activity}
                  onOpenCandidate={handleOpenCandidate}
                />
              )}
              {activeTab === 'interviews' && (
                <AdminInterviewsTab
                  interviews={data.interviews}
                  selectedInterviewId={selectedInterviewId}
                  onSelectInterviewId={setSelectedInterviewId}
                />
              )}
              {activeTab === 'ai-decisions' && (
                <AdminAiDecisionsTab
                  decisions={data.aiDecisions}
                  onOpenCandidate={handleOpenCandidate}
                />
              )}
              {activeTab === 'companies-roles' && (
                <AdminCompaniesAndRolesTab
                  companies={data.companies}
                  onReload={loadAnalytics}
                  onCatalogUpdated={onCatalogUpdated}
                  onNotify={notify}
                />
              )}
              {activeTab === 'data-explorer' && (
                <AdminDataExplorer callerAuthId={user.id} embedded />
              )}
              {activeTab === 'settings' && (
                <AdminSettingsTab
                  data={data}
                  onForceLogout={onForceLogout}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
