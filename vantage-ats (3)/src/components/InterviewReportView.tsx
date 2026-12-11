import { Award, CheckCircle2, Clock, Download, Lightbulb, MessageSquare, TrendingUp } from 'lucide-react';
import { InterviewRecord } from '../types/ats';
import { downloadInterviewReportPdf } from '../lib/pdfExport';
import { TsitWordmarkTile } from './CompanyLogo';

interface InterviewReportViewProps {
  interview: InterviewRecord;
  localVideoUrl?: string | null;
}

export function InterviewReportView({ interview, localVideoUrl }: InterviewReportViewProps) {
  const report = interview.report;

  if (!report) {
    return (
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 text-sm text-[#94a3b8]">
        No evaluation report generated yet for this interview.
      </div>
    );
  }

  const mins = Math.floor(report.timeTakenSeconds / 60);
  const secs = report.timeTakenSeconds % 60;

  const badgeTone =
    report.recommendation === 'Strong'
      ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40'
      : report.recommendation === 'Good'
      ? 'text-[#14b8a6] bg-[#14b8a6]/15 border-[#14b8a6]/40'
      : 'text-amber-300 bg-amber-500/15 border-amber-500/40';

  return (
    <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#222d40] pb-4">
        <div className="flex items-center gap-3.5">
          <TsitWordmarkTile size="lg" />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-lg font-bold text-white">
                {interview.companyName} — {interview.roleTitle}
              </h3>
              <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${badgeTone}`}>
                {report.recommendation}
              </span>
            </div>
            <p className="text-xs text-[#94a3b8] mt-1 flex flex-wrap items-center gap-3">
              <span>Mode: {interview.mode}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-[#14b8a6]" /> Time taken: {mins}m {secs}s
              </span>
              <span>·</span>
              <span className="tabular-nums">Questions answered: {report.questionsAnswered}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {localVideoUrl && (
            <a
              href={localVideoUrl}
              download={`${interview.companyName.replace(/\s+/g, '_')}_Recording.webm`}
              className="px-3.5 py-2 rounded-lg bg-[#182132] border border-[#222d40] text-xs font-semibold text-white cursor-pointer"
            >
              Download Video
            </a>
          )}
          <button
            type="button"
            onClick={() => downloadInterviewReportPdf(interview)}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download interview report as PDF
          </button>
        </div>
      </div>

      {/* Scores Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="col-span-2 sm:col-span-1 bg-[#0b0f17] border border-[#14b8a6]/40 rounded-xl p-4 text-center">
          <div className="text-xs text-[#94a3b8] flex items-center justify-center gap-1">
            <Award className="w-3.5 h-3.5 text-[#14b8a6]" /> Overall
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
            {report.overallScore}/100
          </div>
        </div>
        {[
          { label: 'Technical', val: report.technicalKnowledge },
          { label: 'Communication', val: report.communication },
          { label: 'Problem Solving', val: report.problemSolving },
          { label: 'Role Fit', val: report.roleFit },
        ].map((metric) => (
          <div key={metric.label} className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-4 text-center">
            <div className="text-xs text-[#94a3b8]">{metric.label}</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#14b8a6] mt-1">
              {metric.val}/100
            </div>
          </div>
        ))}
      </div>

      {/* Strengths & Areas to Improve */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-4 space-y-2">
          <h4 className="font-semibold text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> Strengths
          </h4>
          <ul className="space-y-1.5 text-slate-200 list-disc list-inside">
            {report.strengths.map((s, i) => (
              <li key={i} className="leading-relaxed">{s}</li>
            ))}
          </ul>
        </div>
        <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-4 space-y-2">
          <h4 className="font-semibold text-amber-300 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4" /> Areas to Improve
          </h4>
          <ul className="space-y-1.5 text-slate-200 list-disc list-inside">
            {report.areasToImprove.map((a, i) => (
              <li key={i} className="leading-relaxed">{a}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Per-Question Feedback */}
      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
          <MessageSquare className="w-4 h-4 text-[#14b8a6]" /> Per-Question Feedback ({report.perQuestionFeedback.length})
        </h4>
        <div className="space-y-3">
          {report.perQuestionFeedback.map((item, idx) => (
            <div key={idx} className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-4 text-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-white">
                  Q{idx + 1}. {item.question}
                </p>
                <span className="font-mono tabular-nums font-bold text-[#14b8a6] shrink-0">
                  {item.score}/100
                </span>
              </div>
              <p className="text-slate-300">
                <span className="font-medium text-[#94a3b8]">Your answer:</span> {item.candidateAnswer}
              </p>
              <p className="text-slate-200">
                <span className="font-medium text-emerald-300">Feedback:</span> {item.feedback}
              </p>
              <p className="text-[#94a3b8] flex items-start gap-1.5 pt-1">
                <Lightbulb className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Ideal answer hint:</strong> {item.idealAnswerHint}
                </span>
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
