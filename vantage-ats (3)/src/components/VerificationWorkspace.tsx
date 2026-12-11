import { useEffect, useState } from 'react';
import { useQuery } from 'convex/react';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Github,
  Globe,
  Linkedin,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  CompanyInfo,
  CompanyMatchResult,
  GitHubVerificationResult,
  InterviewRecord,
  JobDescription,
  LinkedInVerificationResult,
  MastraVerificationReport,
  ParsedResume,
  PortfolioCheckResult,
  VerificationVerdict,
} from '../types/ats';
import {
  buildCandidateDossierPdfBlob,
  downloadCandidateDossierPdf,
  downloadJdPdf,
} from '../lib/pdfExport';
import { convexRefs, formatIstDisplay, useHasConvexProvider } from '../lib/convexClient';
import { validatePersonalLinkedInUrl } from '../../shared/decisionRules';
import { ensureAbsoluteHttpUrl, normalizeLinkedInUrl } from '../lib/resumeParser';
import { fetchUserMyDataApi } from '../lib/storage';
import { CompanyLogo } from './CompanyLogo';
import { LightThemeGitHubHeatmap } from './DemoProfilePages';
import { InterviewReportView } from './InterviewReportView';
import { JdPreviewDrawer } from './JdPreviewDrawer';
import { PdfPreviewModal } from './PdfPreviewModal';

interface VerificationWorkspaceProps {
  userId: string;
  resume: ParsedResume | null;
  parsingResume: boolean;
  resumeError: string | null;
  onUploadResume: (file: File) => void;
  onDownloadOriginalResume: () => Promise<void>;
  github: GitHubVerificationResult | null;
  loadingGithub: boolean;
  onRefreshGithub: () => void;
  linkedin: LinkedInVerificationResult;
  noLinkedIn?: boolean;
  verifyingLinkedinPdf?: boolean;
  linkedinUrlDraft?: string;
  onLinkedinUrlDraftChange?: (url: string) => void;
  onSetNoLinkedIn?: (noLinkedIn: boolean) => Promise<void> | void;
  onVerifyLinkedInPdf?: (file: File, linkedinUrl: string) => Promise<void> | void;
  verifyingMastra: boolean;
  mastraReport: MastraVerificationReport | null;
  onVerifyWithMastra: (linkedinUrl: string, targetRoleId?: string) => void;
  targetRoleId: string;
  onChangeTargetRole: (roleId: string) => void;
  portfolio: PortfolioCheckResult;
  checkingPortfolio: boolean;
  verdict: VerificationVerdict;
  matches: CompanyMatchResult[];
  aiOverallSummary: string | null;
  loadingAiReasons: boolean;
  appliedKeys: Set<string>;
  onApply: (company: CompanyInfo, jd: JobDescription, matchScore: number) => void;
  interviews?: InterviewRecord[];
  localVideoUrls?: Record<string, string>;
  onOpenInterviewsPage?: () => void;
  onOpenImportsPage?: () => void;
  onNotifyToast?: (msg: string) => void;
}

type ProfileTabId = 'overview' | 'matches' | 'verification' | 'interviews' | 'resume' | 'mydata';

export function VerificationWorkspace({
  userId,
  resume,
  parsingResume,
  resumeError,
  onUploadResume,
  onDownloadOriginalResume,
  github,
  loadingGithub,
  onRefreshGithub,
  linkedin,
  noLinkedIn = false,
  verifyingLinkedinPdf = false,
  linkedinUrlDraft,
  onLinkedinUrlDraftChange,
  onSetNoLinkedIn,
  onVerifyLinkedInPdf,
  verifyingMastra,
  mastraReport,
  onVerifyWithMastra,
  targetRoleId,
  onChangeTargetRole,
  portfolio,
  checkingPortfolio,
  verdict,
  matches,
  aiOverallSummary,
  loadingAiReasons,
  appliedKeys,
  onApply,
  interviews = [],
  localVideoUrls = {},
  onOpenInterviewsPage,
  onOpenImportsPage,
  onNotifyToast,
}: VerificationWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<ProfileTabId>('overview');
  const [showRawText, setShowRawText] = useState(false);
  const [showAllRepos, setShowAllRepos] = useState(false);
  const [linkedinUrlInput, setLinkedinUrlInput] = useState(
    linkedinUrlDraft ?? (linkedin.profileUrl || resume?.links.linkedin || '')
  );
  const [dossierPreviewBlob, setDossierPreviewBlob] = useState<Blob | null>(null);
  const [downloadingResume, setDownloadingResume] = useState(false);
  const [downloadingProfilePdf, setDownloadingProfilePdf] = useState(false);

  useEffect(() => {
    const next = linkedin.profileUrl || resume?.links.linkedin || linkedinUrlDraft || '';
    setLinkedinUrlInput(next);
  }, [linkedin.profileUrl, resume?.links.linkedin, linkedinUrlDraft]);

  const linkedinValidation =
    !noLinkedIn && linkedinUrlInput.trim()
      ? validatePersonalLinkedInUrl(linkedinUrlInput)
      : null;

  const safeGithubUrl = ensureAbsoluteHttpUrl(resume?.links.github);
  const safeLinkedinUrl = normalizeLinkedInUrl(linkedin.profileUrl || resume?.links.linkedin);
  const safePortfolioUrl = ensureAbsoluteHttpUrl(portfolio.url || resume?.links.portfolio);
  const selectedMatch =
    matches.find(
      (m) => `${m.company.id}::${m.bestJd.id}` === targetRoleId || m.bestJd.id === targetRoleId
    ) ||
    matches[0] ||
    null;

  const verdictStyle =
    verdict.verdict === 'Verified'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : verdict.verdict === 'Partially verified'
      ? 'border-[#14b8a6]/40 bg-[#14b8a6]/10 text-[#14b8a6]'
      : 'border-slate-600/50 bg-[#111824] text-slate-300';

  const VerdictIcon = verdict.verdict === 'Verified' ? ShieldCheck : AlertTriangle;

  const handleFolderChange = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const supported = Array.from(fileList).find((f) => /\.(pdf|docx|txt|md)$/i.test(f.name));
    if (!supported) {
      onNotifyToast?.('No PDF, DOCX, or TXT resume found in the selected folder.');
      return;
    }
    onUploadResume(supported);
  };

  const handleDownloadOriginal = async () => {
    setDownloadingResume(true);
    try {
      await onDownloadOriginalResume();
    } catch (err) {
      onNotifyToast?.(err instanceof Error ? err.message : 'Unable to download original resume.');
    } finally {
      setDownloadingResume(false);
    }
  };

  const handleDownloadProfilePdf = () => {
    if (!resume) return;
    setDownloadingProfilePdf(true);
    try {
      downloadCandidateDossierPdf({
        resume,
        github,
        linkedin,
        portfolio,
        mastraReport,
        targetMatch: selectedMatch,
        allMatches: matches,
        aiOverallSummary,
      });
      onNotifyToast?.('Downloaded Candidate Profile PDF.');
    } finally {
      window.setTimeout(() => setDownloadingProfilePdf(false), 350);
    }
  };

  const tabItems: Array<{ id: ProfileTabId; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'matches', label: `Matches (${matches.length})` },
    { id: 'verification', label: 'Verification' },
    { id: 'interviews', label: `Interviews (${interviews.length})` },
    { id: 'resume', label: 'Resume' },
    { id: 'mydata', label: 'My data' },
  ];

  const resumeKeywordSet = new Set(
    [...(resume?.skills || []), ...(resume?.keywords || [])].map((s) => s.toLowerCase())
  );

  return (
    <div className="space-y-8">
      {/* 1. Resume Upload & Parsing Bar (Local file, Folder, PDF, Google Doc, Drive, Email) */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">1. Upload &amp; Parse Real Resume</h2>
            <p className="text-xs text-[#94a3b8] mt-0.5">
              Upload a local file or folder (PDF, DOCX, TXT) or import from Google Docs, Google Drive, or Email Inbox. Zero sample data.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] hover:shadow-[0_0_20px_rgba(20,184,166,0.4)] transition-all cursor-pointer shrink-0">
              {parsingResume ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Parsing &amp; Running Pipeline...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  {resume ? 'Upload new file' : 'Upload File (PDF, DOCX, TXT)'}
                </>
              )}
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md"
                className="hidden"
                disabled={parsingResume}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadResume(file);
                  e.target.value = '';
                }}
              />
            </label>

            <label className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white cursor-pointer shrink-0">
              <FolderOpen className="w-4 h-4 text-[#14b8a6]" />
              Select Folder
              <input
                type="file"
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                multiple
                className="hidden"
                disabled={parsingResume}
                onChange={(e) => {
                  handleFolderChange(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>

            {onOpenImportsPage && (
              <button
                type="button"
                onClick={onOpenImportsPage}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                <Mail className="w-4 h-4 text-[#14b8a6]" />
                Drive / Docs / Email
              </button>
            )}
          </div>
        </div>

        {resumeError && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {resumeError}
          </div>
        )}

        {/* Required LinkedIn Profile URL field on Resume Upload Step */}
        <div className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="upload-linkedin-url" className="text-xs font-semibold text-white">
              LinkedIn profile URL {!noLinkedIn && <span className="text-[#14b8a6]">*</span>}
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-[#94a3b8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(noLinkedIn)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  if (checked) {
                    setLinkedinUrlInput('');
                    onLinkedinUrlDraftChange?.('');
                  }
                  onSetNoLinkedIn?.(checked);
                }}
                className="rounded border-[#222d40] bg-[#182132] text-[#14b8a6] focus:ring-[#14b8a6]"
              />
              I don&apos;t have LinkedIn
            </label>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="upload-linkedin-url"
              type="url"
              disabled={Boolean(noLinkedIn)}
              value={noLinkedIn ? '' : linkedinUrlInput}
              onChange={(e) => {
                setLinkedinUrlInput(e.target.value);
                onLinkedinUrlDraftChange?.(e.target.value);
              }}
              placeholder="https://www.linkedin.com/in/your-name"
              className="flex-1 rounded-xl bg-[#111824] border border-[#222d40] px-3.5 py-2.5 text-xs font-mono text-white placeholder-[#94a3b8]/50 focus:outline-none focus:ring-2 focus:ring-[#14b8a6] disabled:opacity-50"
            />
            {resume && !noLinkedIn && (
              <button
                type="button"
                disabled={verifyingMastra || !linkedinUrlInput.trim() || Boolean(linkedinValidation && !linkedinValidation.ok)}
                onClick={() => onVerifyWithMastra(linkedinUrlInput, targetRoleId)}
                className="px-4 py-2.5 rounded-xl bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white disabled:opacity-50 cursor-pointer shrink-0"
              >
                {verifyingMastra ? 'Checking...' : 'Save & Check LinkedIn'}
              </button>
            )}
          </div>

          <p className="text-[11px] text-[#94a3b8]">
            Paste your public profile link, for example https://www.linkedin.com/in/your-name
          </p>

          {!noLinkedIn && linkedinValidation && !linkedinValidation.ok && (
            <p className="text-[11px] text-rose-300">{linkedinValidation.error}</p>
          )}
        </div>

        {!resume && (
          <div className="border border-dashed border-[#222d40] rounded-xl p-8 text-center space-y-2 bg-[#0b0f17]/50">
            <FileText className="w-8 h-8 text-[#14b8a6] mx-auto" />
            <p className="text-sm font-medium text-white">No resume uploaded yet</p>
            <p className="text-xs text-[#94a3b8] max-w-lg mx-auto">
              Upload a local file or folder, or import from Google Drive, Google Docs, or your Email Inbox to run Mastra AI screening, verification, and matching across open roles.
            </p>
          </div>
        )}
      </section>

      {/* Candidate Profile (Auto-created after resume & verification) with 5 Tabs */}
      {resume && (
        <>
          <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {tabItems.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    activeTab === t.id
                      ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e]'
                      : 'bg-[#0b0f17] border border-[#222d40] text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingResume}
                onClick={handleDownloadOriginal}
                className="px-3.5 py-2 rounded-xl bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {downloadingResume ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14b8a6]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
                )}
                Download resume
              </button>

              <button
                type="button"
                onClick={() => {
                  const blob = buildCandidateDossierPdfBlob({
                    resume,
                    github,
                    linkedin,
                    portfolio,
                    mastraReport,
                    targetMatch: selectedMatch,
                    allMatches: matches,
                    aiOverallSummary,
                  });
                  setDossierPreviewBlob(blob);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#14b8a6]" />
                Preview PDF
              </button>

              <button
                type="button"
                disabled={downloadingProfilePdf}
                onClick={handleDownloadProfilePdf}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {downloadingProfilePdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Download profile as PDF
              </button>
            </div>
          </div>

          {/* TAB 1: OVERVIEW (Candidate summary + Overall AI Summary + Verification Banner + Quick Matches) */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Verification Banner & Real Extracted Profile Links */}
              <section className={`border rounded-2xl p-5 space-y-4 ${verdictStyle}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <VerdictIcon className="w-5 h-5" />
                    <h2 className="text-base font-bold">Verification Status: {verdict.verdict}</h2>
                  </div>
                  {(safeGithubUrl || safeLinkedinUrl || safePortfolioUrl) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {safeGithubUrl && (
                        <a
                          href={safeGithubUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 rounded-lg bg-[#0b0f17]/80 border border-white/15 text-white hover:border-[#14b8a6] inline-flex items-center gap-1.5"
                        >
                          <Github className="w-3.5 h-3.5" /> GitHub <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {safeLinkedinUrl && !noLinkedIn && (
                        <a
                          href={safeLinkedinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 rounded-lg bg-[#0A66C2] text-white hover:bg-[#004182] inline-flex items-center gap-1.5"
                        >
                          <Linkedin className="w-3.5 h-3.5" /> Open LinkedIn <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {safePortfolioUrl && (
                        <a
                          href={safePortfolioUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 rounded-lg bg-[#0b0f17]/80 border border-white/15 text-white hover:border-[#14b8a6] inline-flex items-center gap-1.5"
                        >
                          <Globe className="w-3.5 h-3.5 text-[#14b8a6]" /> Portfolio <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-200">
                  <div className="bg-[#0b0f17]/65 border border-white/10 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">GitHub</span>
                      <span
                        className={
                          github?.status === 'verified'
                            ? 'text-emerald-300 font-semibold'
                            : !github || github.status === 'no_link'
                            ? 'text-slate-400 font-semibold'
                            : 'text-amber-300 font-semibold'
                        }
                      >
                        {github?.status === 'verified'
                          ? 'Verified'
                          : !github || github.status === 'no_link'
                          ? 'Not provided'
                          : 'Unverified'}
                      </span>
                    </div>
                    <p className="text-slate-300">{verdict.reasons.github}</p>
                  </div>

                  <div className="bg-[#0b0f17]/65 border border-white/10 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">LinkedIn</span>
                      <span
                        className={
                          linkedin.status === 'Verified' || linkedin.status === 'Profile PDF verified'
                            ? 'text-emerald-300 font-semibold'
                            : linkedin.status === 'Mismatch found'
                            ? 'text-rose-300 font-semibold'
                            : linkedin.status === 'Invalid link'
                            ? 'text-amber-300 font-semibold'
                            : 'text-slate-400 font-semibold'
                        }
                      >
                        {linkedin.status}
                      </span>
                    </div>
                    <p className="text-slate-300">{mastraReport?.linkedinSummary || verdict.reasons.linkedin}</p>
                  </div>

                  <div className="bg-[#0b0f17]/65 border border-white/10 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">Portfolio</span>
                      <span
                        className={
                          !portfolio.url
                            ? 'text-slate-400 font-semibold'
                            : portfolio.status === 'reachable'
                            ? 'text-emerald-300 font-semibold'
                            : 'text-[#14b8a6] font-semibold'
                        }
                      >
                        {!portfolio.url ? 'Not provided' : portfolio.status === 'reachable' ? 'Verified' : 'Recorded'}
                      </span>
                    </div>
                    <p className="text-slate-300">{mastraReport?.portfolioSummary || verdict.reasons.portfolio}</p>
                  </div>
                </div>
              </section>

              {/* Overall AI Summary (Inngest screeningAgent + matchingAgent) */}
              <section className="bg-[#111824] border border-[#14b8a6]/40 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#14b8a6]" />
                    Overall AI Summary (Mastra AI Screening)
                  </h2>
                  {loadingAiReasons && (
                    <span className="text-xs text-[#14b8a6] flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Running AI matching pipeline...
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-200 leading-relaxed bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-4">
                  {aiOverallSummary ||
                    mastraReport?.executiveAssessment ||
                    resume.summary ||
                    `${resume.name || 'Candidate'} parsed from ${resume.sourceFileName} with ${resume.skills.length} extracted skills.`}
                </p>

                {mastraReport && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    {[
                      { label: 'Technical Fit', val: mastraReport.technicalFit },
                      { label: 'Experience Alignment', val: mastraReport.experienceAlignment },
                      { label: 'Domain Relevance', val: mastraReport.domainRelevance },
                      { label: 'Verification Readiness', val: mastraReport.verificationReadiness },
                    ].map((metric) => (
                      <div key={metric.label} className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3">
                        <div className="text-[11px] text-[#94a3b8]">{metric.label}</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-[#14b8a6] mt-0.5">
                          {metric.val}%
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Results Table (All 31 Roles across 10 Companies with Threshold Indicator & Apply) */}
              <MatchesResultsTable
                resume={resume}
                matches={matches}
                aiOverallSummary={aiOverallSummary}
                loadingAiReasons={loadingAiReasons}
                resumeKeywordSet={resumeKeywordSet}
                appliedKeys={appliedKeys}
                onApply={onApply}
                onNotifyToast={onNotifyToast}
              />
            </div>
          )}

          {/* TAB 2: MATCHES */}
          {activeTab === 'matches' && (
            <MatchesResultsTable
              resume={resume}
              matches={matches}
              aiOverallSummary={aiOverallSummary}
              loadingAiReasons={loadingAiReasons}
              resumeKeywordSet={resumeKeywordSet}
              appliedKeys={appliedKeys}
              onApply={onApply}
              onNotifyToast={onNotifyToast}
            />
          )}

          {/* TAB 3: VERIFICATION (Full GitHub + Heatmap + Mastra AI LinkedIn URL + Portfolio) */}
          {activeTab === 'verification' && (
            <div className="space-y-6">
              {/* Real GitHub Verification */}
              <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Github className="w-5 h-5 text-white" />
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h2 className="text-lg font-bold text-white">Real GitHub Verification</h2>
                        {github?.status === 'verified' && (
                          <span className="text-[11px] font-semibold text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                            Live from GitHub
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#94a3b8]">
                        Public GitHub REST API + real daily contributions heatmap.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {github?.profileUrl && (
                      <>
                        <button
                          type="button"
                          onClick={onRefreshGithub}
                          disabled={loadingGithub}
                          className="px-3 py-1.5 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loadingGithub ? 'animate-spin' : ''}`} />
                          Refresh
                        </button>
                        <a
                          href={ensureAbsoluteHttpUrl(github.profileUrl) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-white text-[#24292f] hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5"
                        >
                          Open on GitHub
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {loadingGithub ? (
                  <div className="p-8 text-center text-sm text-[#94a3b8] flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#14b8a6]" />
                    Paginating all public repos, languages, topics, READMEs, dependency manifests &amp; notebooks...
                  </div>
                ) : !github || github.status === 'no_link' ? (
                  <div className="bg-[#0b0f17]/50 border border-[#222d40] rounded-xl p-5 text-sm text-[#94a3b8] space-y-1.5">
                    <p>No GitHub link found in the resume.</p>
                    <p className="text-xs text-[#94a3b8]">Private repositories are not visible.</p>
                  </div>
                ) : github.status !== 'verified' || !github.user ? (
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-5 text-sm text-amber-200 space-y-1.5">
                    <p>{github.errorMessage || 'Unable to verify GitHub profile.'}</p>
                    <p className="text-xs text-amber-200/80">Private repositories are not visible.</p>
                  </div>
                ) : (
                  <div className="bg-[#f6f8fa] text-[#24292f] border border-[#d0d7de] rounded-2xl p-5 space-y-5">
                    {/* Profile Header & Evidence Coverage */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <img
                          src={github.user.avatar_url}
                          alt={`${github.user.login} avatar`}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-full border border-[#d0d7de]"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold text-[#1f2328]">
                              {github.user.name || github.user.login}
                            </h3>
                            <span
                              className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${
                                github.evidenceStatus === 'Strong evidence'
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                  : github.evidenceStatus === 'Some evidence'
                                  ? 'bg-sky-50 border-sky-300 text-sky-800'
                                  : 'bg-slate-100 border-slate-300 text-slate-700'
                              }`}
                            >
                              {github.evidenceStatus}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-[#57606a]">@{github.user.login}</p>
                          {github.user.bio && (
                            <p className="text-xs text-[#24292f] mt-1 max-w-xl">{github.user.bio}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col sm:items-end gap-1 text-xs text-[#57606a] tabular-nums">
                        <div className="flex items-center gap-3">
                          <span>
                            <strong className="text-[#1f2328]">{github.user.followers}</strong> followers
                          </span>
                          <span>·</span>
                          <span>
                            <strong className="text-[#1f2328]">{github.repos.length}</strong> fetched public repos
                          </span>
                        </div>
                        <div className="text-[#1f2328] font-medium">
                          Technical skill coverage:{' '}
                          <span className="font-mono font-bold text-[#0969da]">
                            {github.coveragePercent}%
                          </span>{' '}
                          ({github.verifiedTechnicalCount}/{github.technicalSkillCount} verified)
                        </div>
                        <div className="text-[11px] text-[#57606a]">
                          {github.privateRepoNote}
                        </div>
                      </div>
                    </div>

                    <LightThemeGitHubHeatmap
                      contributions={github.contributions}
                      totalContributions={github.totalContributions}
                      unavailable={github.heatmapUnavailable}
                    />

                    {/* Aggregated Languages */}
                    {Object.keys(github.aggregatedLanguages).length > 0 && (
                      <div className="bg-white border border-[#d0d7de] rounded-xl p-4 space-y-2">
                        <h4 className="text-xs font-semibold text-[#1f2328]">
                          Detected GitHub Languages Across All Public Repos
                        </h4>
                        <div className="flex flex-wrap gap-3 text-xs text-[#57606a]">
                          {Object.entries(github.aggregatedLanguages)
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 12)
                            .map(([lang, bytes]) => (
                              <span key={lang} className="font-mono tabular-nums">
                                <strong className="text-[#1f2328]">{lang}</strong> ({Math.round(bytes / 1024)} KB)
                                {lang.toLowerCase() === 'jupyter notebook' && (
                                  <span className="text-[#0969da] font-sans"> · Python &amp; Data Science</span>
                                )}
                              </span>
                            ))}
                        </div>
                      </div>
                    )}

                    {/* Categorized Skill Verification */}
                    <div className="bg-white border border-[#d0d7de] rounded-xl p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#1f2328]">
                          Categorized Skill Evidence ({github.verifiedTechnicalCount}/{github.technicalSkillCount} technical skills verified)
                        </h4>
                        <span className="text-[11px] text-[#57606a]">
                          Soft skills, general tools &amp; coding platforms are excluded from technical coverage.
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        {/* Technical skills */}
                        <div className="border border-[#d0d7de] rounded-lg p-3 space-y-2">
                          <div className="font-semibold text-[#1f2328] flex items-center justify-between">
                            <span>Technical Skills</span>
                            <span className="font-mono tabular-nums text-[#0969da]">
                              {github.verifiedTechnicalCount}/{github.technicalSkillCount}
                            </span>
                          </div>
                          {github.skillChecks.filter((s) => s.category === 'technical').length === 0 ? (
                            <p className="text-[#57606a]">No technical skills listed on resume.</p>
                          ) : (
                            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                              {github.skillChecks
                                .filter((s) => s.category === 'technical')
                                .map((item) => (
                                  <div
                                    key={item.skill}
                                    className="flex items-start justify-between gap-2 py-1 border-b border-[#eaeef2] last:border-b-0"
                                  >
                                    <div>
                                      <span className="font-medium text-[#1f2328]">{item.skill}</span>
                                      {item.matchedSources.length > 0 && (
                                        <p className="text-[11px] text-[#57606a]">
                                          {item.matchedSources.slice(0, 2).join(' · ')}
                                        </p>
                                      )}
                                    </div>
                                    <span
                                      className={`shrink-0 text-[11px] font-semibold ${
                                        item.verified ? 'text-emerald-700' : 'text-[#57606a]'
                                      }`}
                                    >
                                      {item.statusLabel}
                                    </span>
                                  </div>
                                ))}
                            </div>
                          )}
                        </div>

                        {/* Non-GitHub categories: Soft, Tools, Coding Platforms */}
                        <div className="border border-[#d0d7de] rounded-lg p-3 space-y-3">
                          {(['soft', 'tool', 'coding_platform'] as const).map((cat) => {
                            const items = github.skillChecks.filter((s) => s.category === cat);
                            const heading =
                              cat === 'soft'
                                ? 'Soft Skills (Not applicable to GitHub)'
                                : cat === 'tool'
                                ? 'General Tools (Not verifiable from GitHub)'
                                : 'Coding Platforms';
                            return (
                              <div key={cat} className="space-y-1">
                                <div className="font-semibold text-[#1f2328] text-xs">{heading}</div>
                                {items.length === 0 ? (
                                  <p className="text-[11px] text-[#57606a]">None listed on resume.</p>
                                ) : (
                                  <div className="space-y-1">
                                    {items.map((item) => (
                                      <div
                                        key={item.skill}
                                        className="flex items-center justify-between gap-2 text-[11px]"
                                      >
                                        <span className="text-[#1f2328] font-medium truncate">
                                          {item.skill}
                                        </span>
                                        <span className="text-[#57606a] shrink-0">
                                          {item.statusLabel}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Public Repositories (including forks) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-[#1f2328]">
                          Public Repositories ({github.repos.length})
                        </h4>
                        {github.repos.length > 6 && (
                          <button
                            type="button"
                            onClick={() => setShowAllRepos((v) => !v)}
                            className="text-xs font-semibold text-[#0969da] hover:underline cursor-pointer"
                          >
                            {showAllRepos ? 'Show fewer' : `Show all ${github.repos.length} repositories`}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(showAllRepos ? github.repos : github.repos.slice(0, 6)).map((repo) => (
                          <div
                            key={repo.id}
                            className="bg-white border border-[#d0d7de] rounded-xl p-4 flex flex-col justify-between gap-2"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <a
                                    href={repo.html_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sm font-semibold text-[#0969da] hover:underline truncate"
                                  >
                                    {repo.name}
                                  </a>
                                  {repo.fork && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#eaeef2] text-[#57606a] text-[10px] font-semibold shrink-0">
                                      Fork
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] font-mono tabular-nums text-[#57606a] shrink-0">
                                  ★ {repo.stargazers_count}
                                </span>
                              </div>
                              {repo.description && (
                                <p className="text-xs text-[#57606a] mt-1 line-clamp-2">{repo.description}</p>
                              )}
                              {repo.inspectedFiles && repo.inspectedFiles.length > 0 && (
                                <p className="text-[11px] text-[#0969da] mt-1 font-mono truncate">
                                  Inspected: {repo.inspectedFiles.join(', ')}
                                </p>
                              )}
                              {repo.readmeSnippet && (
                                <pre className="mt-2 p-2 rounded-lg bg-[#f6f8fa] border border-[#d0d7de] text-[11px] font-mono text-[#24292f] whitespace-pre-wrap line-clamp-3">
                                  {repo.readmeSnippet}
                                </pre>
                              )}
                            </div>
                            <div className="text-[11px] text-[#57606a] flex items-center justify-between pt-1">
                              <span className="truncate">
                                {Object.keys(repo.languagesMap).join(', ') || repo.language || 'Unknown'}
                              </span>
                              <span className="shrink-0">
                                Updated {new Date(repo.updated_at).toLocaleDateString()}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Mastra AI LinkedIn + Portfolio */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-8 bg-[#111824] border border-[#222d40] rounded-2xl overflow-hidden">
                  <div className="bg-[#0A66C2]/15 border-b border-[#0A66C2]/30 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-[#0A66C2] flex items-center justify-center text-white font-bold">
                        in
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-bold text-white">LinkedIn Profile Verification</h2>
                          <span className="text-[11px] font-semibold text-[#14b8a6] border border-[#14b8a6]/40 bg-[#14b8a6]/10 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3" /> Mastra AI
                          </span>
                        </div>
                        <p className="text-xs text-[#94a3b8] mt-0.5">
                          {mastraReport?.linkedinSummary || linkedin.summaryMessage}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {safeLinkedinUrl && !noLinkedIn && (
                        <a
                          href={safeLinkedinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5"
                        >
                          Open LinkedIn <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="p-6 space-y-5">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="profile-linkedin-url" className="block text-xs font-semibold text-white">
                          LinkedIn profile URL {!noLinkedIn && <span className="text-[#14b8a6]">*</span>}
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-[#94a3b8] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(noLinkedIn)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              if (checked) {
                                setLinkedinUrlInput('');
                                onLinkedinUrlDraftChange?.('');
                              }
                              onSetNoLinkedIn?.(checked);
                            }}
                            className="rounded border-[#222d40] bg-[#182132] text-[#14b8a6]"
                          />
                          I don&apos;t have LinkedIn
                        </label>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <input
                          id="profile-linkedin-url"
                          type="url"
                          disabled={Boolean(noLinkedIn)}
                          value={noLinkedIn ? '' : linkedinUrlInput}
                          onChange={(e) => {
                            setLinkedinUrlInput(e.target.value);
                            onLinkedinUrlDraftChange?.(e.target.value);
                          }}
                          placeholder="https://www.linkedin.com/in/your-name"
                          className="flex-1 rounded-xl bg-[#0b0f17] border border-[#222d40] px-3.5 py-2.5 text-xs font-mono text-white placeholder-[#94a3b8]/50 focus:outline-none focus:ring-2 focus:ring-[#14b8a6] disabled:opacity-50"
                        />
                        <button
                          type="button"
                          disabled={
                            verifyingMastra ||
                            Boolean(noLinkedIn) ||
                            !linkedinUrlInput.trim() ||
                            Boolean(linkedinValidation && !linkedinValidation.ok)
                          }
                          onClick={() => onVerifyWithMastra(linkedinUrlInput, targetRoleId)}
                          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-50 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          {verifyingMastra ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Checking...
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              Verify URL
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-[#94a3b8]">
                        Paste your public profile link, for example https://www.linkedin.com/in/your-name
                      </p>
                      {!noLinkedIn && linkedinValidation && !linkedinValidation.ok && (
                        <p className="text-[11px] text-rose-300">{linkedinValidation.error}</p>
                      )}
                    </div>

                    {/* LinkedIn Profile PDF Uploader for Real Content Verification */}
                    {onVerifyLinkedInPdf && !noLinkedIn && (
                      <div className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold text-white">
                              Upload your LinkedIn profile PDF to complete verification (LinkedIn, More, Save to PDF)
                            </p>
                            <p className="text-[11px] text-[#94a3b8] mt-0.5">
                              Mastra AI compares your exported LinkedIn PDF against your resume name, roles, dates, education, and skills.
                            </p>
                          </div>
                          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#182132] hover:bg-[#212d42] border border-[#14b8a6]/40 text-xs font-semibold text-white cursor-pointer shrink-0">
                            {verifyingLinkedinPdf ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14b8a6]" />
                                Comparing PDF...
                              </>
                            ) : (
                              <>
                                <Upload className="w-3.5 h-3.5 text-[#14b8a6]" />
                                {linkedin.pdfUploaded ? 'Upload New LinkedIn PDF' : 'Upload LinkedIn PDF'}
                              </>
                            )}
                            <input
                              type="file"
                              accept=".pdf"
                              className="hidden"
                              disabled={verifyingLinkedinPdf}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) onVerifyLinkedInPdf(file, linkedinUrlInput);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>

                        {linkedin.pdfFileName && (
                          <p className="text-[11px] font-mono text-[#14b8a6]">
                            Compared PDF: {linkedin.pdfFileName}
                          </p>
                        )}

                        {((linkedin.pdfMatches && linkedin.pdfMatches.length > 0) ||
                          (linkedin.pdfMismatches && linkedin.pdfMismatches.length > 0)) && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3 space-y-1">
                              <div className="font-semibold text-emerald-300">
                                Confirmed Details ({linkedin.pdfMatches?.length ?? 0})
                              </div>
                              {linkedin.pdfMatches && linkedin.pdfMatches.length > 0 ? (
                                <ul className="space-y-1 text-slate-200 list-disc pl-4">
                                  {linkedin.pdfMatches.map((item, i) => (
                                    <li key={i}>{item}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-[#94a3b8]">No matching items recorded.</p>
                              )}
                            </div>

                            <div className="bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 space-y-1">
                              <div className="font-semibold text-rose-300">
                                Mismatches Found ({linkedin.pdfMismatches?.length ?? 0})
                              </div>
                              {linkedin.pdfMismatches && linkedin.pdfMismatches.length > 0 ? (
                                <ul className="space-y-1 text-rose-200 list-disc pl-4">
                                  {linkedin.pdfMismatches.map((item, i) => (
                                    <li key={i}>{item}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-emerald-200/80">No contradictions found against resume.</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3">
                        <span className="text-[#94a3b8]">Profile Handle</span>
                        <p className="text-white font-mono font-semibold mt-1 truncate">
                          {linkedin.handle ? `/in/${linkedin.handle}` : 'Not provided'}
                        </p>
                      </div>
                      <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3">
                        <span className="text-[#94a3b8]">URL Identity Check</span>
                        <p
                          className={`font-semibold mt-1 ${
                            linkedin.profileUrl
                              ? linkedin.nameSlugMatch
                                ? 'text-emerald-300'
                                : 'text-[#14b8a6]'
                              : 'text-slate-400'
                          }`}
                        >
                          {linkedin.profileUrl
                            ? linkedin.nameSlugMatch
                              ? 'Slug matches name'
                              : 'Personal /in/ URL valid'
                            : noLinkedIn
                            ? 'Confirmed no LinkedIn'
                            : 'Not provided'}
                        </p>
                      </div>
                      <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3">
                        <span className="text-[#94a3b8]">Verification Status</span>
                        <p
                          className={`font-semibold mt-1 ${
                            linkedin.status === 'Verified' || linkedin.status === 'Profile PDF verified'
                              ? 'text-emerald-300'
                              : linkedin.status === 'Mismatch found'
                              ? 'text-rose-300'
                              : linkedin.status === 'Invalid link'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {linkedin.status}
                        </p>
                      </div>
                    </div>

                    {matches.length > 0 && (
                      <div className="pt-2 flex flex-wrap items-center gap-3 text-xs">
                        <span className="text-[#94a3b8]">Target Role for Mastra Profile:</span>
                        <select
                          value={
                            selectedMatch
                              ? `${selectedMatch.company.id}::${selectedMatch.bestJd.id}`
                              : ''
                          }
                          onChange={(e) => {
                            onChangeTargetRole(e.target.value);
                            onVerifyWithMastra(linkedinUrlInput, e.target.value);
                          }}
                          className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-1.5 text-white max-w-full"
                        >
                          {matches.map((m) => {
                            const key = `${m.company.id}::${m.bestJd.id}`;
                            return (
                              <option key={key} value={key}>
                                {m.company.name} — {m.bestJd.title} ({m.score}%)
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                  </div>
                </section>

                {/* Portfolio Check */}
                <section className="lg:col-span-4 bg-[#111824] border border-[#222d40] rounded-2xl p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2.5">
                      <Globe className="w-5 h-5 text-[#14b8a6]" />
                      <h2 className="text-base font-bold text-white">Portfolio Check</h2>
                    </div>

                    {checkingPortfolio ? (
                      <p className="text-xs text-[#94a3b8] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14b8a6]" />
                        Checking portfolio URL (8s timeout)...
                      </p>
                    ) : !portfolio.url ? (
                      <p className="text-xs text-[#94a3b8]">No portfolio URL found in the resume.</p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        <p className="text-white font-mono break-all">{portfolio.url}</p>
                        <p className={portfolio.status === 'reachable' ? 'text-emerald-300' : 'text-amber-300'}>
                          {mastraReport?.portfolioSummary || portfolio.message}
                        </p>
                        {portfolio.title && <p className="text-[#94a3b8]">Page title: {portfolio.title}</p>}
                      </div>
                    )}
                  </div>

                  {safePortfolioUrl && (
                    <div className="space-y-2">
                      <a
                        href={safePortfolioUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 px-3 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                      >
                        Open live URL <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* TAB 4: INTERVIEWS */}
          {activeTab === 'interviews' && (
            <section className="space-y-5">
              {interviews.length === 0 ? (
                <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-white">No AI interviews scheduled or completed yet</p>
                  <p className="text-xs text-[#94a3b8]">
                    Click Apply on any role in the Matches table or Open Roles carousel to schedule your AI interview immediately.
                  </p>
                  {onOpenInterviewsPage && (
                    <button
                      type="button"
                      onClick={onOpenInterviewsPage}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer"
                    >
                      Go to My interviews
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  {interviews.map((item) =>
                    item.report ? (
                      <InterviewReportView
                        key={item.id}
                        interview={item}
                        localVideoUrl={localVideoUrls[item.id]}
                      />
                    ) : (
                      <div
                        key={item.id}
                        className="bg-[#111824] border border-[#222d40] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
                      >
                        <div>
                          <h3 className="text-sm font-bold text-white">
                            {item.companyName} — {item.roleTitle}
                          </h3>
                          <p className="text-xs text-[#94a3b8] mt-0.5">
                            {item.scheduledDate} · {item.startTime}–{item.endTime} ({item.timeZone}) · Mode: {item.mode} · Status: {item.status}
                          </p>
                        </div>
                        {onOpenInterviewsPage && (
                          <button
                            type="button"
                            onClick={onOpenInterviewsPage}
                            className="px-3.5 py-2 rounded-lg bg-[#182132] border border-[#222d40] text-xs font-semibold text-white cursor-pointer"
                          >
                            Open in My interviews
                          </button>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}
            </section>
          )}

          {/* TAB 5: RESUME (Full Extracted Resume Details & Raw Text) */}
          {activeTab === 'resume' && (
            <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-[#182132] border border-[#222d40] rounded-xl p-3.5">
                  <span className="text-[#94a3b8]">Candidate Name</span>
                  <p className="text-white font-semibold mt-1">{resume.name || 'Not found in resume'}</p>
                </div>
                <div className="bg-[#182132] border border-[#222d40] rounded-xl p-3.5">
                  <span className="text-[#94a3b8]">Email &amp; Phone</span>
                  <p className="text-white font-medium mt-1 truncate">
                    {resume.email || 'No email'} {resume.phone ? `· ${resume.phone}` : ''}
                  </p>
                </div>
                <div className="bg-[#182132] border border-[#222d40] rounded-xl p-3.5">
                  <span className="text-[#94a3b8]">Location &amp; Title</span>
                  <p className="text-white font-medium mt-1 truncate">
                    {resume.currentTitle || 'Title not listed'} {resume.location ? `· ${resume.location}` : ''}
                  </p>
                </div>
                <div className="bg-[#182132] border border-[#222d40] rounded-xl p-3.5">
                  <span className="text-[#94a3b8]">Experience</span>
                  <p className="text-white font-mono tabular-nums font-semibold mt-1">
                    {resume.yearsOfExperience !== null ? `${resume.yearsOfExperience} yrs` : 'Not specified'} ·{' '}
                    {resume.experience.length} role(s)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3 flex items-center justify-between gap-2">
                  <span className="text-[#94a3b8] flex items-center gap-1.5">
                    <Github className="w-3.5 h-3.5 text-white" /> GitHub
                  </span>
                  {safeGithubUrl ? (
                    <a href={safeGithubUrl} target="_blank" rel="noopener noreferrer" className="text-[#14b8a6] hover:underline truncate max-w-[180px]">
                      {safeGithubUrl}
                    </a>
                  ) : (
                    <span className="text-slate-400">No GitHub link found in the resume</span>
                  )}
                </div>

                <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3 flex items-center justify-between gap-2">
                  <span className="text-[#94a3b8] flex items-center gap-1.5">
                    <Linkedin className="w-3.5 h-3.5 text-[#0A66C2]" /> LinkedIn
                  </span>
                  {safeLinkedinUrl ? (
                    <a href={safeLinkedinUrl} target="_blank" rel="noopener noreferrer" className="text-[#14b8a6] hover:underline truncate max-w-[180px]">
                      {safeLinkedinUrl}
                    </a>
                  ) : (
                    <span className="text-slate-400">No LinkedIn link found in the resume</span>
                  )}
                </div>

                <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3 flex items-center justify-between gap-2">
                  <span className="text-[#94a3b8] flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-400" /> Portfolio
                  </span>
                  {safePortfolioUrl ? (
                    <a href={safePortfolioUrl} target="_blank" rel="noopener noreferrer" className="text-[#14b8a6] hover:underline truncate max-w-[180px]">
                      {safePortfolioUrl}
                    </a>
                  ) : (
                    <span className="text-slate-400">No portfolio link found in the resume</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="bg-[#0b0f17]/50 border border-[#222d40] rounded-xl p-4 space-y-2">
                  <h3 className="font-semibold text-white">Extracted Skills ({resume.skills.length})</h3>
                  <p className="text-slate-300 leading-relaxed">
                    {resume.skills.length > 0 ? resume.skills.join(' · ') : 'No skills extracted.'}
                  </p>
                  {resume.keywords && resume.keywords.length > 0 && (
                    <p className="text-[#94a3b8] pt-1">
                      <span className="text-white font-medium">Keywords:</span> {resume.keywords.join(' · ')}
                    </p>
                  )}
                  {resume.certifications.length > 0 && (
                    <p className="text-[#94a3b8] pt-1">
                      <span className="text-white font-medium">Certifications:</span> {resume.certifications.join(' · ')}
                    </p>
                  )}
                </div>

                <div className="bg-[#0b0f17]/50 border border-[#222d40] rounded-xl p-4 space-y-2">
                  <h3 className="font-semibold text-white">
                    Experience &amp; Education ({resume.experience.length} roles · {resume.education.length} degrees)
                  </h3>
                  <div className="space-y-1.5 text-slate-300 max-h-44 overflow-y-auto pr-1">
                    {resume.experience.map((e, i) => (
                      <div key={i}>
                        <span className="text-white font-medium">{e.title}</span> at {e.company}{' '}
                        <span className="text-[#94a3b8]">
                          ({[e.startDate, e.endDate].filter(Boolean).join(' – ') || e.duration || 'dates unlisted'})
                        </span>
                      </div>
                    ))}
                    {resume.education.map((ed, i) => (
                      <div key={`ed-${i}`} className="text-[#94a3b8]">
                        {ed.degree} — {ed.institution} {ed.year ? `(${ed.year})` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border border-[#222d40] rounded-xl overflow-hidden bg-[#0b0f17]/60">
                <button
                  type="button"
                  onClick={() => setShowRawText((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-white hover:bg-[#182132]/60 transition-colors cursor-pointer"
                >
                  <span>
                    Extracted text ({resume.sourceFileName} · {resume.rawText.length.toLocaleString()} chars
                    {resume.usedOcr ? ' · Gemini Scanned OCR' : ''})
                  </span>
                  {showRawText ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showRawText && (
                  <pre className="p-4 text-xs font-mono text-slate-300 whitespace-pre-wrap max-h-72 overflow-y-auto border-t border-[#222d40]">
                    {resume.rawText}
                  </pre>
                )}
              </div>
            </section>
          )}

          {/* TAB 6: MY DATA (Strictly user-scoped saved records) */}
          {activeTab === 'mydata' && <UserMyDataPanel userId={userId} />}

          {dossierPreviewBlob && (
            <PdfPreviewModal
              title={`${resume.name || 'Candidate Profile'} — Profile PDF`}
              subtitle={
                selectedMatch
                  ? `${selectedMatch.company.name} — ${selectedMatch.bestJd.title} (${selectedMatch.score}% match)`
                  : 'Verified by Mastra AI'
              }
              blob={dossierPreviewBlob}
              fileName={`${(resume.name || 'Candidate_Profile').replace(/[^a-zA-Z0-9_-]+/g, '_')}_Candidate_Profile.pdf`}
              onClose={() => setDossierPreviewBlob(null)}
            />
          )}
        </>
      )}
    </div>
  );
}

function UserMyDataLiveBridge({
  authId,
  onLiveData,
}: {
  authId: string;
  onLiveData: (data: {
    applications: Array<Record<string, unknown>>;
    matches: Array<Record<string, unknown>>;
    interviews: Array<Record<string, unknown>>;
    verification: Array<Record<string, unknown>>;
    aiDecisions?: Array<Record<string, unknown>>;
  }) => void;
}) {
  const live = useQuery(convexRefs.getUserMyData, { authId });
  useEffect(() => {
    if (live) {
      onLiveData(live);
    }
  }, [live, onLiveData]);
  return null;
}

function UserMyDataPanel({ userId }: { userId: string }) {
  const hasConvexProvider = useHasConvexProvider();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    applications: Array<Record<string, unknown>>;
    matches: Array<Record<string, unknown>>;
    interviews: Array<Record<string, unknown>>;
    verification: Array<Record<string, unknown>>;
    aiDecisions?: Array<Record<string, unknown>>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchUserMyDataApi()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (loading && !data) {
    return (
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-8 text-center text-xs text-[#94a3b8] flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#14b8a6]" />
        Loading your private saved records...
      </section>
    );
  }

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-6">
      {hasConvexProvider && (
        <UserMyDataLiveBridge
          authId={userId}
          onLiveData={(live) => {
            setData(live);
            setLoading(false);
          }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Database className="w-5 h-5 text-[#14b8a6]" />
          <div>
            <h2 className="text-lg font-bold text-white">My Saved Workspace Data</h2>
            <p className="text-xs text-[#94a3b8]">
              All rows below are strictly scoped to your authenticated user ID ({userId}).
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        {[
          { label: 'Applications', count: data?.applications.length ?? 0 },
          { label: 'Saved Role Matches', count: data?.matches.length ?? 0 },
          { label: 'Interviews', count: data?.interviews.length ?? 0 },
          { label: 'Verification Sources', count: data?.verification.length ?? 0 },
          { label: 'AI Decisions', count: data?.aiDecisions?.length ?? 0 },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-3.5"
          >
            <div className="text-[#94a3b8]">{stat.label}</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#14b8a6] mt-1">
              {stat.count}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-xl p-4 space-y-2.5">
          <h3 className="font-semibold text-white">Applications ({data?.applications.length ?? 0})</h3>
          {!data || data.applications.length === 0 ? (
            <p className="text-[#94a3b8]">No rows yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.applications.map((row, idx) => (
                <div key={String(row._id || row.applicationId || row.id || idx)} className="bg-[#111824] border border-[#222d40] rounded-lg p-3">
                  <div className="font-semibold text-white">
                    {String(row.companyName || '')} — {String(row.roleTitle || '')}
                  </div>
                  <div className="text-[#94a3b8] mt-0.5 flex flex-wrap justify-between gap-2">
                    <span>
                      Score: {String(row.matchScore ?? 0)}% · Status: {String(row.status || 'Applied')}
                    </span>
                    <span>{formatIstDisplay(row.appliedAtMs ?? row.appliedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-xl p-4 space-y-2.5">
          <h3 className="font-semibold text-white">Verification Reports ({data?.verification.length ?? 0})</h3>
          {!data || data.verification.length === 0 ? (
            <p className="text-[#94a3b8]">No rows yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.verification.map((row, idx) => (
                <div key={String(row._id || row.reportId || row.id || idx)} className="bg-[#111824] border border-[#222d40] rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white capitalize">
                      {String(row.source || 'Source')} · {String(row.status || '—')}
                    </span>
                    <span className="text-[#94a3b8]">
                      {formatIstDisplay(row.checkedAtMs ?? row.checkedAt)}
                    </span>
                  </div>
                  <div className="text-[#94a3b8] mt-1">
                    {String(row.evidence || '')}
                  </div>
                  {Boolean(row.reason) && (
                    <div className="text-slate-300 mt-0.5">{String(row.reason)}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-xl p-4 space-y-2.5">
          <h3 className="font-semibold text-white">Saved Role Matches ({data?.matches.length ?? 0})</h3>
          {!data || data.matches.length === 0 ? (
            <p className="text-[#94a3b8]">No rows yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.matches.slice(0, 15).map((row, idx) => (
                <div key={String(row._id || row.matchId || row.id || idx)} className="bg-[#111824] border border-[#222d40] rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {String(row.companyName || '')} — {String(row.roleTitle || '')}
                    </span>
                    <span className="font-mono font-bold text-[#14b8a6]">
                      {String(row.score ?? 0)}%
                    </span>
                  </div>
                  <div className="text-[#94a3b8] mt-0.5 flex flex-wrap justify-between gap-2">
                    <span>{row.matched ? 'Matched' : `Below ${String(row.threshold ?? row.minMatchScore ?? 0)}% threshold`}</span>
                    <span>{formatIstDisplay(row.evaluatedAtMs ?? row.evaluatedAt ?? row.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-xl p-4 space-y-2.5">
          <h3 className="font-semibold text-white">Interviews ({data?.interviews.length ?? 0})</h3>
          {!data || data.interviews.length === 0 ? (
            <p className="text-[#94a3b8]">No rows yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.interviews.map((row, idx) => (
                <div key={String(row._id || row.interviewId || row.id || idx)} className="bg-[#111824] border border-[#222d40] rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {String(row.companyName || '')} — {String(row.roleTitle || '')}
                    </span>
                    <span className="text-[#14b8a6] font-semibold">{String(row.status || '')}</span>
                  </div>
                  <div className="text-[#94a3b8] mt-0.5">
                    {formatIstDisplay(row.scheduledAtMs ?? row.scheduledAt ?? row.createdAt)} · Mode: {String(row.mode || '')}
                    {typeof row.overallScore === 'number' ? ` · Score: ${row.overallScore}/100` : ''}
                  </div>
                  {Boolean(row.recommendationReason) && (
                    <div className="text-slate-300 mt-1">{String(row.recommendationReason)}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-xl p-4 space-y-2.5 lg:col-span-2">
          <h3 className="font-semibold text-white">Automated AI Decisions ({data?.aiDecisions?.length ?? 0})</h3>
          {!data?.aiDecisions || data.aiDecisions.length === 0 ? (
            <p className="text-[#94a3b8]">No AI hiring decisions recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.aiDecisions.map((row, idx) => (
                <div key={String(row._id || row.decisionId || row.id || idx)} className="bg-[#111824] border border-[#222d40] rounded-lg p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {String(row.companyName || '')} — {String(row.roleTitle || '')}
                    </span>
                    <span
                      className={`font-semibold ${
                        row.decision === 'Shortlisted'
                          ? 'text-emerald-300'
                          : row.decision === 'Next round'
                          ? 'text-[#14b8a6]'
                          : 'text-rose-300'
                      }`}
                    >
                      {String(row.decision || '')}
                      {row.nextRound ? ` · ${String(row.nextRound)}` : ''}
                    </span>
                  </div>
                  <div className="text-[#94a3b8] mt-0.5 flex flex-wrap justify-between gap-2">
                    <span>
                      Match {String(row.matchScore ?? 0)}% (min {String(row.threshold ?? 75)}%) · Interview {String(row.interviewScore ?? '—')}
                    </span>
                    <span>{formatIstDisplay(row.decidedAtMs ?? row.decidedAt)}</span>
                  </div>
                  {Boolean(row.reason) && (
                    <div className="text-slate-300 mt-1">{String(row.reason)}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function MatchesResultsTable({
  resume,
  matches,
  aiOverallSummary,
  loadingAiReasons,
  resumeKeywordSet,
  appliedKeys,
  onApply,
  onNotifyToast,
}: {
  resume: ParsedResume;
  matches: CompanyMatchResult[];
  aiOverallSummary: string | null;
  loadingAiReasons: boolean;
  resumeKeywordSet: Set<string>;
  appliedKeys: Set<string>;
  onApply: (company: CompanyInfo, jd: JobDescription, matchScore: number) => void;
  onNotifyToast?: (msg: string) => void;
}) {
  const [drawerTarget, setDrawerTarget] = useState<{
    company: CompanyInfo;
    jd: JobDescription;
    match: CompanyMatchResult;
  } | null>(null);

  if (matches.length === 0) return null;

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-white">
            Open Role Matches Across 10 Companies ({matches.length} Roles)
          </h2>
          <p className="text-xs text-[#94a3b8]">
            Skills overlap, years of experience, and role alignment across TSIT Digital and 9 partner employers.
          </p>
        </div>
        {loadingAiReasons && (
          <span className="text-xs text-[#14b8a6] flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Enriching reasons...
          </span>
        )}
      </div>

      {aiOverallSummary && (
        <p className="text-xs text-slate-200 bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3.5 leading-relaxed">
          <strong className="text-[#14b8a6]">Overall AI Summary:</strong> {aiOverallSummary}
        </p>
      )}

      <div className="overflow-x-auto border border-[#222d40] rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
            <tr>
              <th className="py-3 px-4 font-medium">Company &amp; Role</th>
              <th className="py-3 px-4 font-medium">Department &amp; Location</th>
              <th className="py-3 px-4 font-medium">Score / Threshold</th>
              <th className="py-3 px-4 font-medium">Matched &amp; Missing Skills</th>
              <th className="py-3 px-4 font-medium">Reason</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222d40]/60">
            {matches.map((m) => {
              const key = `${m.company.id}::${m.bestJd.id}`;
              const threshold = m.bestJd.minMatchScore ?? m.company.minMatchScore;
              const meetsThreshold = m.score >= threshold;
              const alreadyApplied = appliedKeys.has(key);

              return (
                <tr key={key} className="hover:bg-[#182132]/40 align-top">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <CompanyLogo company={m.company} size="sm" />
                      <div>
                        <div className="text-[11px] font-semibold text-[#14b8a6]">
                          {m.company.name}
                        </div>
                        <div className="font-semibold text-white">{m.bestJd.title}</div>
                        <div className="text-[11px] text-[#94a3b8]">
                          {m.bestJd.experienceRange || `${m.bestJd.minYears}+ yrs`} · {m.bestJd.employmentType}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="py-3 px-4">
                    <div className="font-medium text-white">{m.bestJd.department || 'Engineering'}</div>
                    <div className="text-[11px] text-[#94a3b8] mt-0.5">
                      {m.bestJd.location || m.company.location} · {m.bestJd.workMode || 'Hybrid'}
                    </div>
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono tabular-nums font-bold text-[#14b8a6]">{m.score}%</div>
                    <div className="text-[11px] text-[#94a3b8] tabular-nums">
                      Req: {threshold}%
                    </div>
                    <div
                      className={`text-[11px] font-semibold mt-0.5 ${
                        meetsThreshold ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {meetsThreshold ? 'Matched' : 'Below threshold'}
                    </div>
                  </td>

                  <td className="py-3 px-4 space-y-1.5 min-w-[200px]">
                    <div className="flex flex-wrap gap-1">
                      {m.matchedSkills.length > 0 ? (
                        m.matchedSkills.map((sk) => {
                          const exactResumeHit = resumeKeywordSet.has(sk.toLowerCase());
                          return (
                            <span
                              key={sk}
                              className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                                exactResumeHit
                                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                                  : 'bg-emerald-500/10 text-emerald-300'
                              }`}
                            >
                              {sk}
                            </span>
                          );
                        })
                      ) : (
                        <span className="text-[#94a3b8]">No matched skills</span>
                      )}
                    </div>
                    {m.missingSkills.length > 0 && (
                      <div className="text-[11px] text-[#94a3b8]">
                        Missing: {m.missingSkills.join(', ')}
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-4 text-slate-300 max-w-xs leading-relaxed">
                    {m.aiReason ||
                      `${m.matchedSkills.length}/${m.bestJd.requiredSkills.length} required skills matched; ${m.yearsScore}% experience fit.`}
                  </td>

                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDrawerTarget({ company: m.company, jd: m.bestJd, match: m })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                        title="Preview JD & Learning Path"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#14b8a6]" />
                        JD
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadJdPdf(m.company, m.bestJd)}
                        className="p-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-white inline-flex items-center justify-center cursor-pointer"
                        title="Download JD PDF"
                        aria-label={`Download ${m.company.name} JD PDF`}
                      >
                        <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
                      </button>
                      <button
                        type="button"
                        disabled={alreadyApplied}
                        onClick={() => onApply(m.company, m.bestJd, m.score)}
                        className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {alreadyApplied ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Applied
                          </>
                        ) : (
                          <>
                            <Briefcase className="w-3.5 h-3.5" />
                            Apply
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {drawerTarget && (
        <JdPreviewDrawer
          company={drawerTarget.company}
          jd={drawerTarget.jd}
          resume={resume}
          match={drawerTarget.match}
          alreadyApplied={appliedKeys.has(`${drawerTarget.company.id}::${drawerTarget.jd.id}`)}
          onClose={() => setDrawerTarget(null)}
          onApply={onApply}
          onNotifyToast={onNotifyToast}
        />
      )}
    </section>
  );
}
