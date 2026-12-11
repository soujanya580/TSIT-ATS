import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Github,
  Globe,
  Linkedin,
  Loader2,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { formatIstDisplay } from '../../lib/convexClient';
import { downloadCandidateDossierPdf } from '../../lib/pdfExport';
import { ensureAbsoluteHttpUrl } from '../../lib/resumeParser';
import {
  AdminCandidateDetailPayload,
  downloadAdminCandidateResumeApi,
  fetchAdminCandidateDetailApi,
} from '../../lib/storage';
import { InterviewReportView } from '../InterviewReportView';

type CandidateDetailTab =
  | 'summary'
  | 'matches'
  | 'verification'
  | 'interview'
  | 'ai-decisions'
  | 'activity'
  | 'resume';

const TABS: Array<{ id: CandidateDetailTab; label: string }> = [
  { id: 'summary', label: 'Summary' },
  { id: 'matches', label: 'Role matches' },
  { id: 'verification', label: 'Verification' },
  { id: 'interview', label: 'Interview' },
  { id: 'ai-decisions', label: 'AI decisions' },
  { id: 'activity', label: 'Activity' },
  { id: 'resume', label: 'Resume' },
];

function decisionChipClass(decision: string | null | undefined) {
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

export function AdminCandidateProfileView({
  authId,
  onBack,
  onNotify,
}: {
  authId: string;
  onBack: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<AdminCandidateDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<CandidateDetailTab>('summary');
  const [downloadingResume, setDownloadingResume] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchAdminCandidateDetailApi(authId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authId]);

  if (loading) {
    return (
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-12 flex items-center justify-center gap-2 text-xs text-[#94a3b8]">
        <Loader2 className="w-5 h-5 animate-spin text-[#14b8a6]" />
        Loading candidate dossier...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-8 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="px-3.5 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Candidates
        </button>
        <p className="text-sm text-rose-300">Candidate record could not be loaded.</p>
      </div>
    );
  }

  const {
    user,
    resume,
    profile,
    matches,
    verificationReports,
    interviews,
    aiDecisions,
    activity,
    authEvents,
  } = detail;

  const latestDecision = aiDecisions[0] || null;
  const linkedinStatus =
    profile?.linkedin?.status ||
    profile?.mastraReport?.linkedinStatus ||
    String(verificationReports.find((v) => v.source === 'linkedin')?.status || 'Not provided');

  const handleDownloadResume = async () => {
    setDownloadingResume(true);
    try {
      const file = await downloadAdminCandidateResumeApi(
        authId,
        resume?.sourceFileName || `${user.name}_Resume.pdf`
      );
      onNotify?.(`Downloaded ${file}`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to download resume file.');
    } finally {
      setDownloadingResume(false);
    }
  };

  const handleDownloadProfilePdf = () => {
    if (!resume) {
      onNotify?.('No parsed resume available to export as profile PDF.');
      return;
    }
    downloadCandidateDossierPdf({
      resume,
      github: profile?.github || null,
      linkedin: profile?.linkedin || {
        status: 'Not provided',
        profileUrl: resume.links.linkedin,
        handle: null,
        nameSlugMatch: false,
        reachableStatus: null,
        summaryMessage: 'Not provided',
      },
      portfolio: profile?.portfolio || {
        url: resume.links.portfolio,
        status: resume.links.portfolio ? 'reachable' : 'no_link',
        message: 'Portfolio status',
      },
      mastraReport: profile?.mastraReport || null,
      targetMatch: profile?.matches?.[0] || null,
      allMatches: profile?.matches || [],
      aiOverallSummary: profile?.aiOverallSummary || null,
    });
    onNotify?.(`Exported profile dossier PDF for ${resume.name || user.name}.`);
  };

  return (
    <div className="space-y-6">
      {/* Header Card (Read-only AI Decision — ZERO human decision buttons) */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-[#94a3b8] hover:text-white inline-flex items-center gap-1.5 cursor-pointer mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Candidates
            </button>

            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold text-white">{resume?.name || user.name}</h2>
              {latestDecision ? (
                <span
                  className={`px-3 py-1 rounded-md text-xs font-semibold border ${decisionChipClass(
                    latestDecision.decision
                  )}`}
                >
                  AI Decision (Read-Only): {latestDecision.decision}
                  {latestDecision.nextRound ? ` — ${latestDecision.nextRound}` : ''}
                </span>
              ) : (
                <span className="px-3 py-1 rounded-md text-xs font-semibold border bg-[#182132] text-[#94a3b8] border-[#222d40]">
                  AI Decision: Pending interview completion
                </span>
              )}
            </div>

            <p className="text-xs text-[#94a3b8] flex flex-wrap items-center gap-2">
              <span>{user.email}</span>
              <span>·</span>
              <span>{resume?.currentTitle || 'Candidate'}</span>
              <span>·</span>
              <span>Registered: {detail.registeredAtIst}</span>
              <span>·</span>
              <span>Last login: {detail.lastLoginAtIst}</span>
              <span>·</span>
              <span className="font-mono tabular-nums text-[#14b8a6]">
                {user.loginCount ?? 0} login(s)
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {resume && (
              <button
                type="button"
                onClick={handleDownloadResume}
                disabled={downloadingResume}
                className="px-3.5 py-2 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {downloadingResume ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14b8a6]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
                )}
                Download resume
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadProfilePdf}
              disabled={!resume}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5" />
              Download profile PDF
            </button>
          </div>
        </div>

        {/* 7 Sub-tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#222d40] pt-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#14b8a6] text-[#042f2e]'
                  : 'bg-[#0b0f17] text-[#94a3b8] hover:text-white border border-[#222d40]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* TAB 1: SUMMARY */}
      {activeTab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-white">Executive AI Summary</h3>
            <p className="text-xs text-slate-200 leading-relaxed">
              {profile?.aiOverallSummary ||
                profile?.mastraReport?.executiveAssessment ||
                resume?.summary ||
                'Candidate has not uploaded a resume yet.'}
            </p>
            {resume && (
              <div className="space-y-2 pt-2 border-t border-[#222d40]">
                <div className="text-xs font-semibold text-white">
                  Extracted Skills ({resume.skills.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {resume.skills.map((s) => (
                    <span
                      key={s}
                      className="px-2.5 py-1 rounded-md bg-[#0b0f17] border border-[#222d40] text-xs text-slate-200"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-white">Profile Snapshot</h3>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">Resume File</span>
                <span className="text-white font-medium">{resume?.sourceFileName || 'None'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">LinkedIn Verification</span>
                <span className="text-[#14b8a6] font-semibold">{linkedinStatus}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">GitHub Status</span>
                <span className="text-white font-semibold">
                  {profile?.github?.status === 'verified'
                    ? `@${profile.github.username} (${profile.github.coveragePercent}%)`
                    : profile?.github?.errorMessage || 'Not verified'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">Overall Verdict</span>
                <span className="text-white font-semibold">{profile?.verdict?.verdict || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">Applications</span>
                <span className="font-mono tabular-nums text-white">{detail.applications.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">Interviews</span>
                <span className="font-mono tabular-nums text-white">{interviews.length}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ROLE MATCHES */}
      {activeTab === 'matches' && (
        <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">Role Match Evaluations ({matches.length})</h3>
          {matches.length === 0 ? (
            <p className="text-xs text-[#94a3b8]">No JD match evaluations recorded yet.</p>
          ) : (
            <div className="overflow-x-auto border border-[#222d40] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                  <tr>
                    <th className="py-2.5 px-3">Company</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Score</th>
                    <th className="py-2.5 px-3">Threshold</th>
                    <th className="py-2.5 px-3">Matched Skills</th>
                    <th className="py-2.5 px-3">Missing Skills</th>
                    <th className="py-2.5 px-3">Evaluated (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222d40]/60">
                  {matches.map((m, i) => (
                    <tr key={String(m.id || i)}>
                      <td className="py-2.5 px-3 text-white font-semibold">{String(m.companyName || '')}</td>
                      <td className="py-2.5 px-3 text-slate-200">{String(m.roleTitle || '')}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#14b8a6] font-bold">
                        {Number(m.score ?? 0)}%
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#94a3b8]">
                        {Number(m.threshold ?? 75)}%
                      </td>
                      <td className="py-2.5 px-3 text-emerald-300 max-w-[200px] truncate">
                        {Array.isArray(m.matchedSkills) ? m.matchedSkills.join(', ') : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-amber-300 max-w-[200px] truncate">
                        {Array.isArray(m.missingSkills) && m.missingSkills.length > 0
                          ? m.missingSkills.join(', ')
                          : 'None'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#94a3b8]">
                        {String(m.evaluatedAtIst || '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: VERIFICATION */}
      {activeTab === 'verification' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-white">
                <Linkedin className="w-4 h-4 text-[#14b8a6]" /> LinkedIn Verification
              </div>
              <div className="text-[#14b8a6] font-semibold">{linkedinStatus}</div>
              {ensureAbsoluteHttpUrl(profile?.linkedin?.profileUrl || resume?.links.linkedin) && (
                <a
                  href={ensureAbsoluteHttpUrl(profile?.linkedin?.profileUrl || resume?.links.linkedin)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-300 hover:underline inline-flex items-center gap-1 break-all"
                >
                  Open LinkedIn <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <p className="text-[#94a3b8] leading-relaxed">
                {profile?.linkedin?.summaryMessage || 'No LinkedIn details checked yet.'}
              </p>
              {profile?.linkedin?.pdfMatches && profile.linkedin.pdfMatches.length > 0 && (
                <div className="pt-2 border-t border-[#222d40] space-y-1">
                  <div className="text-emerald-300 font-semibold">PDF Confirmed Points</div>
                  <ul className="list-disc list-inside text-slate-200 space-y-0.5">
                    {profile.linkedin.pdfMatches.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {profile?.linkedin?.pdfMismatches && profile.linkedin.pdfMismatches.length > 0 && (
                <div className="pt-2 border-t border-[#222d40] space-y-1">
                  <div className="text-rose-300 font-semibold">PDF Mismatches</div>
                  <ul className="list-disc list-inside text-rose-200 space-y-0.5">
                    {profile.linkedin.pdfMismatches.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-white">
                <Github className="w-4 h-4 text-[#14b8a6]" /> GitHub Verification
              </div>
              <div className="text-white font-semibold">
                {profile?.github?.status === 'verified'
                  ? `${profile.github.evidenceStatus} (@${profile.github.username})`
                  : profile?.github?.errorMessage || 'No GitHub verified'}
              </div>
              {profile?.github?.profileUrl && (
                <a
                  href={profile.github.profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-300 hover:underline inline-flex items-center gap-1"
                >
                  Open GitHub <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {profile?.github?.status === 'verified' && (
                <p className="text-[#94a3b8]">
                  Technical coverage: <strong className="font-mono text-[#14b8a6]">{profile.github.coveragePercent}%</strong> ·{' '}
                  {profile.github.repos.length} public repos · {profile.github.totalContributions} contributions
                </p>
              )}
            </div>

            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-white">
                <Globe className="w-4 h-4 text-[#14b8a6]" /> Portfolio Check
              </div>
              <div className="text-white font-semibold">{profile?.portfolio?.status || 'no_link'}</div>
              {ensureAbsoluteHttpUrl(profile?.portfolio?.url || resume?.links.portfolio) && (
                <a
                  href={ensureAbsoluteHttpUrl(profile?.portfolio?.url || resume?.links.portfolio)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-300 hover:underline inline-flex items-center gap-1 break-all"
                >
                  Open Portfolio <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <p className="text-[#94a3b8]">{profile?.portfolio?.message || 'No portfolio URL provided.'}</p>
            </div>
          </div>

          <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-3">
            <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#14b8a6]" /> Verification Audit Reports
            </h4>
            <div className="overflow-x-auto border border-[#222d40] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                  <tr>
                    <th className="py-2 px-3">Source</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Evidence</th>
                    <th className="py-2 px-3">Reason</th>
                    <th className="py-2 px-3">Checked (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222d40]/60">
                  {verificationReports.map((vr, idx) => (
                    <tr key={String(vr.id || idx)}>
                      <td className="py-2 px-3 font-semibold text-white uppercase">{String(vr.source || '')}</td>
                      <td className="py-2 px-3 text-[#14b8a6] font-semibold">{String(vr.status || '')}</td>
                      <td className="py-2 px-3 text-slate-200 max-w-[240px]">{String(vr.evidence || '—')}</td>
                      <td className="py-2 px-3 text-[#94a3b8] max-w-[260px]">{String(vr.reason || '—')}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#94a3b8]">{String(vr.checkedAtIst || '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: INTERVIEW */}
      {activeTab === 'interview' && (
        <div className="space-y-5">
          {interviews.length === 0 ? (
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-8 text-xs text-[#94a3b8]">
              No AI interviews scheduled or completed for this candidate.
            </div>
          ) : (
            interviews.map((iv) => (
              <div key={iv.id} className="space-y-4">
                <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Video className="w-4 h-4 text-[#14b8a6]" />
                      <span className="font-bold text-white text-sm">
                        {iv.companyName} — {iv.roleTitle}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#0b0f17] border border-[#222d40] text-[#14b8a6]">
                        {iv.status}
                      </span>
                    </div>
                    <span className="font-mono text-[#94a3b8]">{iv.scheduledAtIst}</span>
                  </div>

                  {iv.transcript.length > 0 && (
                    <div className="pt-3 border-t border-[#222d40] space-y-2">
                      <div className="font-semibold text-white">Interview Transcript ({iv.transcript.length} turns)</div>
                      <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                        {iv.transcript.map((turn) => (
                          <div
                            key={turn.id}
                            className={`p-3 rounded-xl border ${
                              turn.speaker === 'AI Interviewer'
                                ? 'bg-[#0b0f17] border-[#222d40]'
                                : 'bg-[#182132]/70 border-[#14b8a6]/30'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px] mb-1">
                              <span className={turn.speaker === 'AI Interviewer' ? 'font-bold text-[#14b8a6]' : 'font-bold text-white'}>
                                {turn.speaker}
                                {turn.questionIndex !== undefined ? ` (Q${turn.questionIndex + 1})` : ''}
                              </span>
                              <span className="font-mono text-[#94a3b8]">{formatIstDisplay(turn.timestamp)}</span>
                            </div>
                            <p className="text-slate-200 leading-relaxed">{turn.text}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {iv.report && <InterviewReportView interview={iv} />}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 5: AI DECISIONS (READ-ONLY) */}
      {activeTab === 'ai-decisions' && (
        <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-[#14b8a6]" /> Automated AI Decisions Audit Trail ({aiDecisions.length})
            </h3>
            <span className="text-[11px] text-[#94a3b8]">
              Generated automatically by Mastra AI rules — read-only for humans
            </span>
          </div>

          {aiDecisions.length === 0 ? (
            <p className="text-xs text-[#94a3b8]">No automated AI decisions recorded yet for this candidate.</p>
          ) : (
            <div className="space-y-3">
              {aiDecisions.map((dec) => (
                <div key={dec.id} className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-md font-semibold border ${decisionChipClass(dec.decision)}`}>
                        {dec.decision}
                      </span>
                      <span className="font-bold text-white">
                        {dec.companyName} — {dec.roleTitle}
                      </span>
                      {dec.nextRound && (
                        <span className="text-amber-300 font-semibold">
                          {dec.nextRound} {dec.nextRoundAtIst ? `(${dec.nextRoundAtIst})` : ''}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[#94a3b8]">{dec.decidedAtIst}</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{dec.reason}</p>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#94a3b8] font-mono">
                    <span>Match: {dec.matchScore}% (Min {dec.threshold}%)</span>
                    {dec.interviewScore !== undefined && <span>Interview: {dec.interviewScore}/100</span>}
                    <span>Rule: {dec.matchedRule}</span>
                    <span>Version: {dec.rulesVersion}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 6: ACTIVITY */}
      {activeTab === 'activity' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Activity Events ({activity.length})</h3>
            <div className="space-y-2 text-xs max-h-96 overflow-y-auto">
              {activity.map((ev, i) => (
                <div key={String(ev.id || i)} className="bg-[#0b0f17] border border-[#222d40] rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[#14b8a6] font-semibold">{String(ev.action || '')}</span>
                    <span className="font-mono text-[11px] text-[#94a3b8]">{String(ev.atIst || '')}</span>
                  </div>
                  <p className="text-slate-200">{String(ev.details || ev.summary || '')}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Auth Sessions &amp; Security Log ({authEvents.length})</h3>
            <div className="space-y-2 text-xs max-h-96 overflow-y-auto">
              {authEvents.map((ev, i) => (
                <div key={String(ev.id || i)} className="bg-[#0b0f17] border border-[#222d40] rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sky-300 font-semibold">{String(ev.event || '')}</span>
                    <span className="font-mono text-[11px] text-[#94a3b8]">{String(ev.atIst || '')}</span>
                  </div>
                  <p className="text-slate-200">{String(ev.details || '')}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 7: RESUME */}
      {activeTab === 'resume' && (
        <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5 text-xs">
          {!resume ? (
            <p className="text-[#94a3b8]">No resume uploaded yet by this candidate.</p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-white">Work Experience ({resume.experience.length})</h3>
                  {resume.experience.length === 0 ? (
                    <p className="text-[#94a3b8]">None extracted.</p>
                  ) : (
                    resume.experience.map((e, i) => (
                      <div key={i} className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3 space-y-1">
                        <div className="font-bold text-white">{e.title} — {e.company}</div>
                        <div className="text-[#94a3b8]">{[e.startDate, e.endDate].filter(Boolean).join(' – ') || e.duration || 'Dates unlisted'}</div>
                        {e.description && <p className="text-slate-300 leading-relaxed">{e.description}</p>}
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-white">Education &amp; Projects</h3>
                  {resume.education.map((ed, i) => (
                    <div key={i} className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3 space-y-0.5">
                      <div className="font-bold text-white">{ed.degree}</div>
                      <div className="text-[#94a3b8]">{ed.institution} {ed.year ? `(${ed.year})` : ''}</div>
                    </div>
                  ))}
                  {resume.projects.map((p, i) => (
                    <div key={i} className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-3 space-y-1">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#14b8a6]" /> {p.name}
                      </div>
                      {p.description && <p className="text-slate-300">{p.description}</p>}
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-[#222d40]">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">Raw Extracted Resume Text</h4>
                <pre className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-4 font-mono text-[11px] text-slate-300 whitespace-pre-wrap max-h-80 overflow-y-auto">
                  {resume.rawText || 'No raw text stored.'}
                </pre>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
