import { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Download,
  GraduationCap,
  Loader2,
  MapPin,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { generateSkillGapLearningPath, scoreSingleRole } from '../lib/jdMatcher';
import { downloadJdPdf } from '../lib/pdfExport';
import { CompanyInfo, CompanyMatchResult, JobDescription, ParsedResume } from '../types/ats';
import { CompanyLogo } from './CompanyLogo';

interface JdPreviewDrawerProps {
  company: CompanyInfo;
  jd: JobDescription;
  resume: ParsedResume | null;
  match?: CompanyMatchResult | null;
  alreadyApplied: boolean;
  onClose: () => void;
  onApply: (company: CompanyInfo, jd: JobDescription, matchScore: number) => void;
  onTriggerUploadResume?: () => void;
  onNotifyToast?: (msg: string) => void;
}

export function JdPreviewDrawer({
  company,
  jd,
  resume,
  match: initialMatch,
  alreadyApplied,
  onClose,
  onApply,
  onTriggerUploadResume,
  onNotifyToast,
}: JdPreviewDrawerProps) {
  const [fitChecked, setFitChecked] = useState(Boolean(initialMatch));
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const computedMatch: CompanyMatchResult | null = resume
    ? initialMatch || scoreSingleRole(resume, company, jd)
    : null;

  const learningPath =
    computedMatch && computedMatch.missingSkills.length > 0
      ? generateSkillGapLearningPath(
          computedMatch.missingSkills,
          computedMatch.matchedSkills.length,
          jd.requiredSkills.length
        )
      : computedMatch
      ? generateSkillGapLearningPath([], computedMatch.matchedSkills.length, jd.requiredSkills.length)
      : null;

  const handleDownloadPdf = () => {
    setDownloadingPdf(true);
    try {
      downloadJdPdf(company, jd);
      onNotifyToast?.(`Downloaded JD PDF for ${company.name} — ${jd.title}.`);
    } finally {
      window.setTimeout(() => setDownloadingPdf(false), 350);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex justify-end">
      <div
        className="flex-1"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative w-full max-w-2xl bg-[#0E1334] border-l border-[#222d40] h-full flex flex-col shadow-2xl">
        {/* Sticky Top Header */}
        <div className="p-5 sm:p-6 border-b border-[#222d40] bg-[#0b0f17]/95 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <CompanyLogo company={company} size="lg" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#14b8a6]">{company.name}</div>
              <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">{jd.title}</h2>
              <p className="text-xs text-[#94a3b8] mt-1 flex flex-wrap items-center gap-1.5">
                <span>{jd.department}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#14b8a6]" />
                  {jd.location}
                </span>
                <span>·</span>
                <span>{jd.workMode || 'Hybrid'}</span>
                <span>·</span>
                <span>{jd.employmentType}</span>
                <span>·</span>
                <span className="tabular-nums">{jd.experienceRange}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-[#111824] hover:bg-[#182132] border border-[#222d40] text-[#94a3b8] hover:text-white cursor-pointer"
            aria-label="Close JD drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sticky Action Strip */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-[#222d40] bg-[#111824] flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="px-3.5 py-2 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {downloadingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14b8a6]" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
            )}
            Download PDF
          </button>

          <button
            type="button"
            onClick={() => setFitChecked(true)}
            className="px-3.5 py-2 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#14b8a6]/40 text-xs font-semibold text-[#14b8a6] flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Check my fit
          </button>

          <button
            type="button"
            disabled={!resume || alreadyApplied}
            onClick={() => {
              if (!resume) {
                onTriggerUploadResume?.();
                return;
              }
              onApply(company, jd, computedMatch?.score ?? 0);
            }}
            className="ml-auto px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer"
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

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Check My Fit & Suggested Learning Path */}
          {fitChecked && (
            <section className="bg-[#111824] border border-[#14b8a6]/40 rounded-xl p-5 space-y-4">
              {!resume ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Upload your resume to check your fit</h3>
                    <p className="text-xs text-[#94a3b8] mt-0.5">
                      We match your real parsed skills, projects, and experience against {company.name}&apos;s {jd.title} JD.
                    </p>
                  </div>
                  {onTriggerUploadResume && (
                    <button
                      type="button"
                      onClick={onTriggerUploadResume}
                      className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload resume
                    </button>
                  )}
                </div>
              ) : computedMatch && learningPath ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-[#94a3b8]">Your fit for {company.name} — {jd.title}</div>
                      <div className="flex items-baseline gap-2.5 mt-0.5">
                        <span
                          className={`text-2xl font-mono font-bold tabular-nums ${
                            computedMatch.matched ? 'text-emerald-300' : 'text-[#14b8a6]'
                          }`}
                        >
                          {computedMatch.score}%
                        </span>
                        <span className="text-xs text-[#94a3b8]">
                          Target threshold: <strong className="text-white tabular-nums">{jd.minMatchScore}%</strong>
                        </span>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-semibold px-3 py-1 rounded-md border ${
                        computedMatch.matched
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      {computedMatch.matched ? 'Matched' : 'Skill gap identified'}
                    </span>
                  </div>

                  {computedMatch.aiReason && (
                    <p className="text-xs text-slate-200 leading-relaxed bg-[#0b0f17]/70 border border-[#222d40] rounded-lg p-3">
                      {computedMatch.aiReason}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-lg p-3 space-y-1.5">
                      <div className="font-semibold text-emerald-300">
                        Matched skills ({computedMatch.matchedSkills.length})
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {computedMatch.matchedSkills.join(', ') || 'None yet'}
                      </p>
                    </div>
                    <div className="bg-[#0b0f17]/65 border border-[#222d40] rounded-lg p-3 space-y-1.5">
                      <div className="font-semibold text-amber-300">
                        Missing skills ({computedMatch.missingSkills.length})
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {computedMatch.missingSkills.join(', ') || 'Zero required gaps'}
                      </p>
                    </div>
                  </div>

                  {/* Skill-Gap Learning Path */}
                  <div className="bg-[#0b0f17]/80 border border-[#222d40] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-white flex items-center gap-2">
                        <GraduationCap className="w-4 h-4 text-[#14b8a6]" />
                        Suggested learning path
                      </h4>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-[#94a3b8] inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-[#14b8a6]" />
                          ~{learningPath.totalHours}h total
                        </span>
                        <span className="font-semibold text-white tabular-nums">
                          Readiness: <span className="text-[#14b8a6] font-mono">{learningPath.readinessPercent}%</span>
                        </span>
                      </div>
                    </div>

                    {/* Readiness Meter */}
                    <div className="h-2 w-full rounded-full bg-[#111824] overflow-hidden border border-[#222d40]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#14b8a6] to-emerald-400 transition-all duration-500"
                        style={{ width: `${learningPath.readinessPercent}%` }}
                      />
                    </div>

                    {learningPath.items.length === 0 ? (
                      <p className="text-xs text-emerald-300">
                        You already satisfy 100% of the core required skills for this JD. Focus on reviewing preferred skills or running a practice interview.
                      </p>
                    ) : (
                      <div className="space-y-3 pt-1">
                        {learningPath.items.map((item) => (
                          <div
                            key={item.skill}
                            className="bg-[#111824] border border-[#222d40] rounded-lg p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-white">{item.skill}</span>
                              <span className="font-mono text-[11px] text-[#14b8a6] tabular-nums">
                                ~{item.hours} hrs
                              </span>
                            </div>
                            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300">
                              {item.steps.map((step, i) => (
                                <li key={i} className="leading-relaxed">
                                  {step}
                                </li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </section>
          )}

          {/* Full Formatted JD */}
          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider font-semibold text-[#14b8a6]">
              Role Summary
            </h3>
            <p className="text-sm text-slate-200 leading-relaxed">{jd.summary}</p>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider font-semibold text-[#14b8a6]">
              Required Skills
            </h3>
            <div className="flex flex-wrap gap-2 text-xs">
              {jd.requiredSkills.map((skill) => {
                const hit = computedMatch?.matchedSkills.includes(skill);
                return (
                  <span
                    key={skill}
                    className={
                      hit
                        ? 'px-2.5 py-1 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 font-medium'
                        : 'px-2.5 py-1 rounded-md bg-[#111824] border border-[#222d40] text-slate-200'
                    }
                  >
                    {skill}
                  </span>
                );
              })}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider font-semibold text-[#14b8a6]">
              Preferred Skills
            </h3>
            <div className="flex flex-wrap gap-2 text-xs">
              {jd.preferredSkills.map((skill) => (
                <span
                  key={skill}
                  className="px-2.5 py-1 rounded-md bg-[#0b0f17] border border-[#222d40] text-[#94a3b8]"
                >
                  {skill}
                </span>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider font-semibold text-[#14b8a6]">
              Responsibilities
            </h3>
            <ul className="list-disc list-inside space-y-1.5 text-sm text-slate-200">
              {jd.responsibilities.map((item, idx) => (
                <li key={idx} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider font-semibold text-[#14b8a6]">
              Qualifications
            </h3>
            <ul className="list-disc list-inside space-y-1.5 text-sm text-slate-200">
              {jd.qualifications.map((item, idx) => (
                <li key={idx} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </section>

          <section className="bg-[#111824] border border-[#222d40] rounded-xl p-4 space-y-1.5 text-xs">
            <div className="font-semibold text-white">About {company.name}</div>
            <p className="text-[#94a3b8] leading-relaxed">{company.about}</p>
            <p className="text-[11px] text-slate-400 pt-1">
              Illustrative job description for demonstration.
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
}
