import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronRight, Lightbulb, Sparkles, X } from 'lucide-react';
import { CompanyInfo, JobDescription } from '../types/ats';
import { CompanyLogo } from './CompanyLogo';

interface PracticeInterviewModalProps {
  company: CompanyInfo;
  jd: JobDescription;
  onClose: () => void;
  onScheduleRealInterview?: (company: CompanyInfo, jd: JobDescription) => void;
}

export function PracticeInterviewModal({
  company,
  jd,
  onClose,
  onScheduleRealInterview,
}: PracticeInterviewModalProps) {
  const questions = useMemo(() => {
    const skills = jd.requiredSkills.slice(0, 3);
    return [
      {
        id: 'p1',
        focus: skills[0] || 'Core Engineering',
        prompt: `Walk through a recent system or module where you used ${skills[0] || jd.title}. What design trade-offs did you make?`,
        hint: `Explain the concrete problem constraints, why you chose your ${skills[0] || 'technical'} approach over alternatives, and how you validated results.`,
      },
      {
        id: 'p2',
        focus: skills[1] || 'Architecture & Reliability',
        prompt: `How do you test, debug, and safeguard reliability in a ${skills[1] || jd.department} workflow for ${company.name}?`,
        hint: `Cover unit/integration assertions, observability metrics, edge-case handling, and rollback safety.`,
      },
      {
        id: 'p3',
        focus: skills[2] || 'Team Collaboration',
        prompt: `Tell me about a time you collaborated across product or engineering peers to deliver a tight deadline for a ${jd.title}-style deliverable.`,
        hint: `Use Situation, Action, Outcome: specify how you broke down tasks, communicated risks early, and delivered cleanly.`,
      },
    ];
  }, [company.name, jd.department, jd.requiredSkills, jd.title]);

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showHint, setShowHint] = useState<Record<string, boolean>>({});
  const [completed, setCompleted] = useState(false);

  const current = questions[step];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-2xl my-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#222d40] pb-4">
          <div className="flex items-center gap-3">
            <CompanyLogo company={company} size="md" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-white">Practice Interview</h2>
                <span className="text-[11px] font-semibold text-[#14b8a6] bg-[#14b8a6]/10 border border-[#14b8a6]/30 px-2 py-0.5 rounded-md">
                  Unscored Warmup
                </span>
              </div>
              <p className="text-xs text-[#94a3b8]">
                {company.name} — {jd.title} · Separate from official scheduled AI interviews
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#94a3b8] hover:text-white hover:bg-[#182132] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {completed ? (
          <div className="space-y-4">
            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-bold text-white">Practice warmup completed</p>
                <p className="text-slate-200 leading-relaxed">
                  This warmup is unscored and never affects your ATS profile or official interview evaluations. When ready, apply and schedule your scored AI interview.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2.5">
              {onScheduleRealInterview && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onScheduleRealInterview(company, jd);
                  }}
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer"
                >
                  Schedule Scored AI Interview
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#182132] border border-[#222d40] text-xs font-medium text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-[#94a3b8]">
              <span>
                Question {step + 1} of {questions.length} · Focus: <strong className="text-white">{current.focus}</strong>
              </span>
              <div className="flex items-center gap-1">
                {questions.map((q, idx) => (
                  <span
                    key={q.id}
                    className={`h-1.5 w-6 rounded-full ${
                      idx <= step ? 'bg-[#14b8a6]' : 'bg-[#222d40]'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="bg-[#0b0f17]/80 border border-[#222d40] rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium text-white leading-relaxed flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-[#14b8a6] shrink-0 mt-1" />
                <span>{current.prompt}</span>
              </p>

              <textarea
                rows={4}
                value={answers[current.id] || ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [current.id]: e.target.value }))}
                placeholder="Draft your practice answer here..."
                className="w-full rounded-lg bg-[#111824] border border-[#222d40] p-3 text-xs text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
              />

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowHint((prev) => ({ ...prev, [current.id]: !prev[current.id] }))}
                  className="text-xs font-semibold text-[#14b8a6] hover:underline flex items-center gap-1.5 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {showHint[current.id] ? 'Hide answer guide' : 'Show answer guide'}
                </button>
              </div>

              {showHint[current.id] && (
                <div className="text-xs text-slate-200 bg-[#111824] border border-[#14b8a6]/30 rounded-lg p-3 leading-relaxed">
                  <span className="font-semibold text-[#14b8a6]">Guidance:</span> {current.hint}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={step === 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="px-3.5 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-xs font-medium text-white disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => {
                  if (step < questions.length - 1) setStep((s) => s + 1);
                  else setCompleted(true);
                }}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] flex items-center gap-1.5 cursor-pointer"
              >
                {step < questions.length - 1 ? (
                  <>
                    Next Question
                    <ChevronRight className="w-3.5 h-3.5" />
                  </>
                ) : (
                  'Finish Practice'
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
