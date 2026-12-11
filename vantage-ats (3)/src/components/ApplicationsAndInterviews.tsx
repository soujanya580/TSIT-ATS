import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Play,
  RefreshCw,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { ALL_OPEN_ROLES, TSIT_COMPANY, findCompanyByIdOrName } from '../data/companies';
import { formatIstDisplay } from '../lib/convexClient';
import { downloadInterviewIcs } from '../lib/pdfExport';
import { ApplicationRecord, CompanyInfo, InterviewRecord, JobDescription } from '../types/ats';
import { CompanyLogo } from './CompanyLogo';
import { InterviewReportView } from './InterviewReportView';

export function ApplicationsListView({
  applications,
  onScheduleForApplication,
  onOpenInterviews,
}: {
  applications: ApplicationRecord[];
  onScheduleForApplication?: (app: ApplicationRecord) => void;
  onOpenInterviews?: () => void;
}) {
  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-white">My applications ({applications.length})</h2>
        <p className="text-xs text-[#94a3b8] mt-0.5">
          Track each application through scheduling, completion, and automated AI hiring decisions.
        </p>
      </div>

      {applications.length === 0 ? (
        <div className="border border-dashed border-[#222d40] rounded-xl p-8 text-center text-sm text-[#94a3b8]">
          You haven&apos;t applied to any roles yet. Click Apply on any role in Matches or Open Roles to begin.
        </div>
      ) : (
        <div className="divide-y divide-[#222d40]/60 border border-[#222d40] rounded-xl overflow-hidden">
          {applications.map((app) => {
            const finalOutcome =
              app.aiDecision ||
              (app.status === 'Shortlisted' || app.status === 'Next round' || app.status === 'Rejected'
                ? app.status
                : null);

            const stages = [
              'Applied',
              'Interview scheduled',
              'Interview completed',
              finalOutcome || 'AI Decision',
            ];

            let currentStageIdx = 0;
            if (finalOutcome || app.status === 'Result') currentStageIdx = 3;
            else if (app.status === 'Interview completed') currentStageIdx = 2;
            else if (app.status === 'Interview scheduled') currentStageIdx = 1;

            return (
              <div
                key={app.id}
                className="p-5 bg-[#0b0f17]/40 flex flex-col gap-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <CompanyLogo
                      company={findCompanyByIdOrName(app.companyId || app.companyName)}
                      size="md"
                    />
                    <div>
                      <h3 className="text-sm font-semibold text-white">{app.companyName || TSIT_COMPANY.name}</h3>
                      <p className="text-xs text-[#94a3b8]">{app.roleTitle}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Applied {formatIstDisplay(app.appliedAt)} · Verification: {app.verdict}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-mono tabular-nums font-bold text-[#14b8a6]">
                      {app.matchScore}% JD match
                      {typeof app.requiredThreshold === 'number' ? ` (min ${app.requiredThreshold}%)` : ''}
                    </span>
                    {typeof app.interviewScore === 'number' && (
                      <span className="font-mono tabular-nums font-bold text-emerald-300">
                        Interview: {app.interviewScore}/100 ({app.interviewRecommendation})
                      </span>
                    )}
                    {finalOutcome && (
                      <span
                        className={`px-2.5 py-1 rounded-lg border font-semibold ${
                          finalOutcome === 'Shortlisted'
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : finalOutcome === 'Next round'
                            ? 'bg-[#14b8a6]/15 border-[#14b8a6]/40 text-[#5eead4]'
                            : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        }`}
                      >
                        {finalOutcome}
                        {finalOutcome === 'Next round' && app.nextRound ? ` · ${app.nextRound}` : ''}
                      </span>
                    )}
                    {app.status === 'Applied' && onScheduleForApplication ? (
                      <button
                        type="button"
                        onClick={() => onScheduleForApplication(app)}
                        className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer"
                      >
                        Schedule AI interview
                      </button>
                    ) : onOpenInterviews ? (
                      <button
                        type="button"
                        onClick={onOpenInterviews}
                        className="px-3 py-1.5 rounded-lg bg-[#182132] border border-[#222d40] text-xs font-semibold text-white cursor-pointer"
                      >
                        {app.status === 'Result' || finalOutcome ? 'View Interview Result' : 'View Interview'}
                      </button>
                    ) : null}
                  </div>
                </div>

                {(app.aiDecisionReason || app.nextRoundAtIst) && (
                  <div className="bg-[#111824] border border-[#222d40] rounded-xl px-4 py-3 text-xs space-y-1">
                    {app.nextRoundAtIst && (
                      <div className="text-[#14b8a6] font-medium">
                        Next round ({app.nextRound || 'Scheduled'}): {app.nextRoundAtIst}
                      </div>
                    )}
                    {app.aiDecisionReason && (
                      <div className="text-slate-200 leading-relaxed">
                        <span className="font-semibold text-white">AI Decision Reason: </span>
                        {app.aiDecisionReason}
                      </div>
                    )}
                  </div>
                )}

                {/* Status Progression Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                  {stages.map((stage, idx) => {
                    const reached = idx <= currentStageIdx;
                    const active = idx === currentStageIdx;
                    return (
                      <div
                        key={`${app.id}-${stage}-${idx}`}
                        className={`px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${
                          active
                            ? stage === 'Rejected'
                              ? 'bg-rose-500/15 border-rose-500/40 text-rose-200 font-semibold'
                              : 'bg-[#14b8a6]/15 border-[#14b8a6] text-white font-semibold'
                            : reached
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-[#111824]/60 border-[#222d40] text-[#94a3b8]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{stage}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function formatCountdown(scheduledForIso: string, nowMs: number): string {
  const target = new Date(scheduledForIso).getTime();
  const diff = target - nowMs;
  if (diff <= 0 && diff >= -30 * 60_000) return 'In progress / Starting now';
  if (diff < 0) return 'Window elapsed';
  const totalMins = Math.floor(diff / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  const secs = Math.floor((diff % 60_000) / 1000);
  if (days > 0) return `Starts in ${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `Starts in ${hours}h ${mins}m`;
  return `Starts in ${mins}m ${String(secs).padStart(2, '0')}s`;
}

function statusStyle(status: InterviewRecord['status']): string {
  switch (status) {
    case 'Live':
      return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40';
    case 'Scheduled':
      return 'text-[#14b8a6] bg-[#14b8a6]/15 border-[#14b8a6]/40';
    case 'Completed':
      return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40';
    case 'Missed':
      return 'text-amber-300 bg-amber-500/15 border-amber-500/40';
    case 'Cancelled':
      return 'text-rose-300 bg-rose-500/15 border-rose-500/40';
  }
}

interface InterviewsListViewProps {
  interviews: InterviewRecord[];
  companies?: CompanyInfo[];
  hasResume: boolean;
  localVideoUrls: Record<string, string>;
  onStartDeviceCheck: (interview: InterviewRecord) => void;
  onReschedule: (interview: InterviewRecord) => void;
  onUpdateInterview: (interviewId: string, patch: Partial<InterviewRecord>) => void;
  onQuickSchedule: (company: CompanyInfo, jd: JobDescription) => void;
}

export function InterviewsListView({
  interviews,
  companies,
  hasResume,
  localVideoUrls,
  onStartDeviceCheck,
  onReschedule,
  onUpdateInterview,
  onQuickSchedule,
}: InterviewsListViewProps) {
  const openRolesList = useMemo(
    () =>
      companies && companies.length > 0
        ? companies.flatMap((company) => company.jds.map((jd) => ({ company, jd })))
        : ALL_OPEN_ROLES,
    [companies]
  );
  const [tab, setTab] = useState<'Upcoming' | 'Past'>('Upcoming');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showQuickScheduler, setShowQuickScheduler] = useState(false);
  const [quickKey, setQuickKey] = useState(
    `${ALL_OPEN_ROLES[0].company.id}::${ALL_OPEN_ROLES[0].jd.id}`
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const upcoming = useMemo(
    () =>
      interviews
        .filter((i) => i.status === 'Scheduled' || i.status === 'Live')
        .sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime()),
    [interviews]
  );

  const past = useMemo(
    () =>
      interviews
        .filter((i) => i.status === 'Completed' || i.status === 'Missed' || i.status === 'Cancelled')
        .sort((a, b) => new Date(b.scheduledFor).getTime() - new Date(a.scheduledFor).getTime()),
    [interviews]
  );

  const selectedInterview = useMemo(
    () => interviews.find((i) => i.id === selectedId) || null,
    [interviews, selectedId]
  );

  if (selectedInterview) {
    const startMs = new Date(selectedInterview.scheduledFor).getTime();
    const endMs = startMs + selectedInterview.durationMinutes * 60_000;
    const withinStartWindow = nowMs >= startMs - 5 * 60_000 && nowMs <= endMs;
    const isUpcoming = selectedInterview.status === 'Scheduled' || selectedInterview.status === 'Live';

    return (
      <section className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="px-3.5 py-2 rounded-xl bg-[#111824] border border-[#222d40] text-xs font-medium text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to My interviews
          </button>

          <span
            className={`text-xs font-semibold px-3 py-1 rounded-lg border ${statusStyle(
              selectedInterview.status
            )}`}
          >
            {selectedInterview.status}
          </span>
        </div>

        {/* Detail Header */}
        <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#222d40] pb-5">
            <div className="flex items-center gap-4">
              <CompanyLogo
                company={findCompanyByIdOrName(selectedInterview.companyId || selectedInterview.companyName)}
                size="lg"
              />
              <div>
                <h2 className="text-xl font-bold text-white">
                  {selectedInterview.companyName} — {selectedInterview.roleTitle}
                </h2>
                <p className="text-xs text-[#94a3b8] mt-1 flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5 text-[#14b8a6]" />
                    {selectedInterview.scheduledDate} · {selectedInterview.startTime} – {selectedInterview.endTime} ({selectedInterview.timeZone})
                  </span>
                  <span>·</span>
                  <span>{selectedInterview.durationMinutes} minutes</span>
                  <span>·</span>
                  <span>Mode: {selectedInterview.mode}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-300" />
                    {selectedInterview.interviewerName}
                  </span>
                </p>
                {isUpcoming && (
                  <p className="text-xs font-mono tabular-nums text-[#14b8a6] mt-1.5">
                    {formatCountdown(selectedInterview.scheduledFor, nowMs)}
                  </p>
                )}
              </div>
            </div>

            {isUpcoming && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => downloadInterviewIcs(selectedInterview)}
                  className="px-3.5 py-2 rounded-xl bg-[#0b0f17] border border-[#222d40] text-xs font-medium text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
                  Add to calendar
                </button>
                <button
                  type="button"
                  onClick={() => onReschedule(selectedInterview)}
                  className="px-3.5 py-2 rounded-xl bg-[#0b0f17] border border-[#222d40] text-xs font-medium text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#14b8a6]" />
                  Reschedule
                </button>
                <button
                  type="button"
                  onClick={() => setCancelConfirmId(selectedInterview.id)}
                  className="px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs font-medium text-rose-300 hover:bg-rose-500/20 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            )}
          </div>

          {cancelConfirmId === selectedInterview.id && (
            <div className="bg-rose-500/10 border border-rose-500/40 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-rose-200">
                Cancel this interview? You can schedule a new slot anytime.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCancelConfirmId(null)}
                  className="px-3 py-1.5 rounded-lg bg-[#182132] text-white cursor-pointer"
                >
                  Keep Interview
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateInterview(selectedInterview.id, { status: 'Cancelled' });
                    setCancelConfirmId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                >
                  Confirm Cancel
                </button>
              </div>
            </div>
          )}

          {/* Prep Checklist + Covered JD Topics */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white">Preparation Checklist</h3>
              <div className="space-y-2.5 text-xs">
                {(
                  [
                    { key: 'camera', label: 'Camera positioned & lighting ready' },
                    { key: 'microphone', label: 'Microphone & speaker audio tested' },
                    { key: 'quietPlace', label: 'Quiet place with stable internet' },
                    { key: 'resumeReady', label: 'Real parsed resume reviewed & ready' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2.5 text-slate-200 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={selectedInterview.checklist[item.key]}
                      onChange={(e) =>
                        onUpdateInterview(selectedInterview.id, {
                          checklist: {
                            ...selectedInterview.checklist,
                            [item.key]: e.target.checked,
                          },
                        })
                      }
                      className="rounded border-[#222d40] bg-[#182132] text-[#14b8a6]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white">Topics Covered (from JD)</h3>
              <p className="text-xs text-[#94a3b8] leading-relaxed">
                {selectedInterview.jdSummary}
              </p>
              <p className="text-xs text-slate-200">
                <span className="font-semibold text-[#14b8a6]">JD Focus Skills:</span>{' '}
                {selectedInterview.requiredSkills.join(', ')}
              </p>
              <p className="text-[11px] text-[#94a3b8]">
                8 adaptive questions: Project-Based, Technical, Scenario, and Behavioral with 2-minute per-question pacing.
              </p>
            </div>
          </div>

          {isUpcoming && (
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#222d40]">
              <p className="text-xs text-[#94a3b8]">
                {withinStartWindow
                  ? 'Your interview window is open.'
                  : 'Standard Start opens 5 minutes before scheduled start time. Use Start now (demo) to test anytime.'}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onStartDeviceCheck(selectedInterview)}
                  className="px-4 py-2.5 rounded-xl bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-[#14b8a6]" />
                  Start now (demo)
                </button>
                <button
                  type="button"
                  disabled={!withinStartWindow}
                  onClick={() => onStartDeviceCheck(selectedInterview)}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start interview
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Evaluation Report & Transcript (if Completed) */}
        {selectedInterview.report && (
          <InterviewReportView
            interview={selectedInterview}
            localVideoUrl={localVideoUrls[selectedInterview.id]}
          />
        )}

        {selectedInterview.transcript.length > 0 && (
          <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#14b8a6]" />
              Saved Interview Transcript ({selectedInterview.transcript.length} messages)
            </h3>
            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {selectedInterview.transcript.map((entry) => (
                <div
                  key={entry.id}
                  className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px] text-[#94a3b8]">
                    <span className="font-semibold text-white">
                      {entry.speaker} {entry.via ? `(${entry.via})` : ''}
                    </span>
                    <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{entry.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  const displayed = tab === 'Upcoming' ? upcoming : past;
  const quickEntry =
    openRolesList.find(({ company, jd }) => `${company.id}::${jd.id}` === quickKey) ??
    openRolesList[0];

  return (
    <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">My interviews</h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            AI mock &amp; role-tailored interviews grounded strictly in your real resume and selected company JD.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('Upcoming')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
              tab === 'Upcoming'
                ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e]'
                : 'bg-[#0b0f17] border border-[#222d40] text-[#94a3b8] hover:text-white'
            }`}
          >
            Upcoming ({upcoming.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('Past')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
              tab === 'Past'
                ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e]'
                : 'bg-[#0b0f17] border border-[#222d40] text-[#94a3b8] hover:text-white'
            }`}
          >
            Past ({past.length})
          </button>
          {hasResume && (
            <button
              type="button"
              onClick={() => setShowQuickScheduler((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[#14b8a6]" />
              Schedule
            </button>
          )}
        </div>
      </div>

      {showQuickScheduler && hasResume && (
        <div className="bg-[#0b0f17]/80 border border-[#222d40] rounded-xl p-4 flex flex-wrap items-center gap-3 text-xs">
          <span className="text-[#94a3b8] font-medium">Pick company &amp; role:</span>
          <select
            value={quickKey}
            onChange={(e) => setQuickKey(e.target.value)}
            className="bg-[#111824] border border-[#222d40] rounded-lg px-3 py-2 text-white max-w-full"
          >
            {openRolesList.map(({ company, jd }) => {
              const k = `${company.id}::${jd.id}`;
              return (
                <option key={k} value={k}>
                  {company.name} — {jd.title} ({jd.department})
                </option>
              );
            })}
          </select>
          <button
            type="button"
            onClick={() => {
              setShowQuickScheduler(false);
              onQuickSchedule(quickEntry.company, quickEntry.jd);
            }}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e] font-semibold cursor-pointer"
          >
            Choose Date &amp; Time
          </button>
        </div>
      )}

      {displayed.length === 0 ? (
        <div className="border border-dashed border-[#222d40] rounded-xl p-8 text-center text-sm text-[#94a3b8]">
          {tab === 'Upcoming'
            ? 'No upcoming interviews scheduled. Open any TSIT role card or click Schedule above to pick a 30-minute slot.'
            : 'No past interviews yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {displayed.map((item) => {
            return (
              <div
                key={item.id}
                className="bg-[#0b0f17]/70 border border-[#222d40] hover:border-[#14b8a6]/50 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <CompanyLogo
                        company={findCompanyByIdOrName(item.companyId || item.companyName)}
                        size="md"
                      />
                      <div>
                        <h3 className="text-sm font-bold text-white">{item.companyName || TSIT_COMPANY.name}</h3>
                        <p className="text-xs text-[#94a3b8]">{item.roleTitle}</p>
                      </div>
                    </div>
                    <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${statusStyle(item.status)}`}>
                      {item.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-300 bg-[#111824] border border-[#222d40] rounded-lg p-3">
                    <div>
                      <span className="text-[11px] text-[#94a3b8] block">Date &amp; Time</span>
                      <span className="font-medium text-white">
                        {item.scheduledDate} · {item.startTime}–{item.endTime}
                      </span>
                      <span className="text-[10px] text-[#94a3b8] block">{item.timeZone}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#94a3b8] block">Format</span>
                      <span className="font-medium text-white">
                        {item.mode} · {item.durationMinutes} mins
                      </span>
                      <span className="text-[10px] text-[#94a3b8] block">{item.interviewerName}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  {(item.status === 'Scheduled' || item.status === 'Live') ? (
                    <span className="text-xs font-mono tabular-nums text-[#14b8a6] flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {formatCountdown(item.scheduledFor, nowMs)}
                    </span>
                  ) : item.report ? (
                    <span className="text-xs font-mono tabular-nums font-bold text-emerald-300">
                      Score: {item.report.overallScore}/100 ({item.report.recommendation})
                    </span>
                  ) : (
                    <span className="text-xs text-[#94a3b8]">No score recorded</span>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="px-3.5 py-2 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white cursor-pointer"
                  >
                    {item.status === 'Completed' ? 'View Report' : 'Open Details'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
