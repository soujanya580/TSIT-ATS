import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, CheckCircle2, ChevronLeft, ChevronRight, Clock, Download, Mail, X } from 'lucide-react';
import { AuthUser, CompanyInfo, InterviewMode, InterviewRecord, JobDescription, ParsedResume } from '../types/ats';
import { buildInstantInterviewPlan, generateInterviewPlan } from '../lib/interviewAgent';
import { downloadInterviewIcs } from '../lib/pdfExport';
import { CompanyLogo } from './CompanyLogo';

interface InterviewSchedulerModalProps {
  user: AuthUser;
  company: CompanyInfo;
  jd: JobDescription;
  resume: ParsedResume;
  bookedSlotsByDate?: Record<string, string[]>;
  existingInterview?: InterviewRecord | null;
  onClose: () => void;
  onConfirm: (interview: InterviewRecord, isReschedule: boolean) => void;
  onQuestionsReady?: (interviewId: string, questions: InterviewRecord['questions']) => void;
}

const SLOTS: Array<{ start: string; end: string }> = [
  { start: '09:00', end: '09:30' },
  { start: '09:30', end: '10:00' },
  { start: '10:00', end: '10:30' },
  { start: '10:30', end: '11:00' },
  { start: '11:00', end: '11:30' },
  { start: '11:30', end: '12:00' },
  { start: '12:00', end: '12:30' },
  { start: '12:30', end: '13:00' },
  { start: '13:00', end: '13:30' },
  { start: '13:30', end: '14:00' },
  { start: '14:00', end: '14:30' },
  { start: '14:30', end: '15:00' },
  { start: '15:00', end: '15:30' },
  { start: '15:30', end: '16:00' },
  { start: '16:00', end: '16:30' },
  { start: '16:30', end: '17:00' },
  { start: '17:00', end: '17:30' },
  { start: '17:30', end: '18:00' },
];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function InterviewSchedulerModal({
  user,
  company,
  jd,
  resume,
  bookedSlotsByDate = {},
  existingInterview,
  onClose,
  onConfirm,
  onQuestionsReady,
}: InterviewSchedulerModalProps) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayStr = toYmd(today);

  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const base = existingInterview ? new Date(`${existingInterview.scheduledDate}T00:00:00`) : new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  const [selectedDate, setSelectedDate] = useState<string>(
    existingInterview?.scheduledDate || todayStr
  );
  const [selectedSlot, setSelectedSlot] = useState<{ start: string; end: string } | null>(
    existingInterview ? { start: existingInterview.startTime, end: existingInterview.endTime } : null
  );
  const [mode, setMode] = useState<InterviewMode>(existingInterview?.mode || 'Mixed');
  const [confirmedRecord, setConfirmedRecord] = useState<InterviewRecord | null>(null);

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time';

  const bookedSlots = useMemo(() => {
    const slots = bookedSlotsByDate[selectedDate] || [];
    if (existingInterview && existingInterview.scheduledDate === selectedDate) {
      return new Set(slots.filter((s) => s !== existingInterview.startTime));
    }
    return new Set(slots);
  }, [bookedSlotsByDate, existingInterview, selectedDate]);

  const isSlotInPast = (dateStr: string, startHHmm: string) => {
    if (dateStr > todayStr) return false;
    if (dateStr < todayStr) return true;
    const [hh, mm] = startHHmm.split(':').map(Number);
    const slotDate = new Date();
    slotDate.setHours(hh, mm, 0, 0);
    return slotDate.getTime() <= Date.now();
  };

  // Build calendar grid for viewMonth
  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateStr: string; dayNum: number; isPast: boolean } | null> = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const cellDate = new Date(year, month, d);
      const ymd = toYmd(cellDate);
      cells.push({
        dateStr: ymd,
        dayNum: d,
        isPast: ymd < todayStr,
      });
    }
    return cells;
  }, [viewMonth, todayStr]);

  const handleConfirmSchedule = () => {
    if (!selectedSlot) return;

    const hasExistingQuestions = existingInterview?.questions && existingInterview.questions.length >= 6;
    const instantQuestions = hasExistingQuestions
      ? existingInterview!.questions
      : buildInstantInterviewPlan({ company, jd, mode, resume });

    const scheduledForIso = new Date(`${selectedDate}T${selectedSlot.start}:00`).toISOString();
    const recordId = existingInterview?.id || `int_${Date.now()}`;

    const record: InterviewRecord = {
      id: recordId,
      userId: user.id,
      companyId: company.id,
      companyName: company.name,
      roleTitle: jd.title,
      requiredSkills: jd.requiredSkills,
      jdSummary: jd.summary,
      scheduledDate: selectedDate,
      startTime: selectedSlot.start,
      endTime: selectedSlot.end,
      timeZone,
      scheduledFor: scheduledForIso,
      durationMinutes: 30,
      mode,
      interviewerName: 'AI Interviewer',
      status: 'Scheduled',
      checklist: existingInterview?.checklist || {
        camera: false,
        microphone: false,
        quietPlace: false,
        resumeReady: true,
      },
      questions: instantQuestions,
      transcript: existingInterview?.transcript || [],
      report: null,
      recordingConsent: false,
      createdAt: existingInterview?.createdAt || new Date().toISOString(),
    };

    onConfirm(record, Boolean(existingInterview));
    setConfirmedRecord(record);

    if (!hasExistingQuestions && onQuestionsReady) {
      generateInterviewPlan({ company, jd, mode, resume })
        .then((refined) => {
          if (refined.length >= 6) {
            onQuestionsReady(recordId, refined);
          }
        })
        .catch(() => {
          // Instant questions already saved cleanly
        });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-3xl w-full p-6 space-y-6 my-8 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#222d40] pb-4">
          <div className="flex items-center gap-3.5">
            <CompanyLogo company={company} size="md" />
            <div>
              <h2 className="text-lg font-bold text-white">
                {confirmedRecord
                  ? 'Interview Confirmed'
                  : existingInterview
                  ? `Reschedule AI Interview — ${company.name}`
                  : `Schedule your AI interview — ${company.name}`}
              </h2>
              <p className="text-xs text-[#94a3b8]">{jd.title} · 30 minutes · {timeZone}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#94a3b8] hover:text-white hover:bg-[#182132] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmedRecord ? (
          /* Confirmation Screen with Gmail-style confirmation email preview */
          <div className="space-y-5">
            <div className="flex items-center gap-2.5 text-emerald-300 text-sm font-semibold">
              <CheckCircle2 className="w-5 h-5" />
              Your {confirmedRecord.mode} AI Interview is scheduled!
            </div>

            {/* Gmail-style Confirmation Email Preview */}
            <div className="bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden shadow-lg">
              <div className="bg-slate-50 border-b border-slate-200 px-5 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Mail className="w-4 h-4 text-rose-500" />
                  <span>Confirmation Email Preview</span>
                </div>
                <span className="text-[11px] text-slate-500">Inbox · Primary</span>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="space-y-1 border-b border-slate-100 pb-3">
                  <p className="text-sm font-bold text-slate-900">
                    Interview Confirmed: {confirmedRecord.companyName} — {confirmedRecord.roleTitle}
                  </p>
                  <p className="text-slate-600">
                    From: <span className="font-medium text-slate-800">Vantage ATS Scheduler &lt;interviews@vantage-ats.app&gt;</span>
                  </p>
                  <p className="text-slate-600">
                    To: <span className="font-medium text-slate-800">{user.name} &lt;{user.email}&gt;</span>
                  </p>
                </div>

                <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <CompanyLogo company={company} size="md" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-slate-900 text-sm">{confirmedRecord.roleTitle}</p>
                    <p className="text-slate-600">
                      {confirmedRecord.scheduledDate} · {confirmedRecord.startTime} – {confirmedRecord.endTime} ({confirmedRecord.timeZone})
                    </p>
                    <p className="text-slate-500">
                      Mode: {confirmedRecord.mode} · Interviewer: {confirmedRecord.interviewerName} · 30 minutes
                    </p>
                  </div>
                </div>

                <p className="text-slate-700 leading-relaxed">
                  Hi {user.name}, your AI practice interview tailored to {confirmedRecord.companyName}&apos;s JD ({confirmedRecord.requiredSkills.slice(0, 5).join(', ')}) is confirmed. You can open the session from &ldquo;My interviews&rdquo; 5 minutes before the start time, or launch immediately via &ldquo;Start now (demo)&rdquo;.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => downloadInterviewIcs(confirmedRecord)}
                className="px-4 py-2 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
                Add to calendar (.ics)
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* Calendar + 30-min Slot Picker + Mode Selector */
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              {/* Calendar (shadcn-style month grid, no past dates) */}
              <div className="md:col-span-6 bg-[#0b0f17] border border-[#222d40] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-[#14b8a6]" />
                    {viewMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))
                      }
                      className="p-1.5 rounded-md text-[#94a3b8] hover:text-white hover:bg-[#182132] cursor-pointer"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))
                      }
                      className="p-1.5 rounded-md text-[#94a3b8] hover:text-white hover:bg-[#182132] cursor-pointer"
                      aria-label="Next month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[#94a3b8] font-medium">
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {calendarDays.map((cell, idx) =>
                    cell ? (
                      <button
                        key={cell.dateStr}
                        type="button"
                        disabled={cell.isPast}
                        onClick={() => {
                          setSelectedDate(cell.dateStr);
                          setSelectedSlot(null);
                        }}
                        className={`h-9 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                          cell.isPast
                            ? 'text-slate-600 cursor-not-allowed'
                            : selectedDate === cell.dateStr
                            ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e] font-semibold cursor-pointer'
                            : 'text-slate-200 hover:bg-[#182132] cursor-pointer'
                        }`}
                      >
                        {cell.dayNum}
                      </button>
                    ) : (
                      <div key={`empty-${idx}`} />
                    )
                  )}
                </div>
              </div>

              {/* 30-min Time Slots + Mode Selector */}
              <div className="md:col-span-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-white mb-2">
                    Interview Mode
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Technical', 'HR', 'Mixed'] as InterviewMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          mode === m
                            ? 'bg-[#14b8a6]/20 border-[#14b8a6] text-white'
                            : 'bg-[#0b0f17] border-[#222d40] text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-2 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#14b8a6]" />
                    Select 30-minute Slot ({selectedDate})
                  </label>
                  <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                    {SLOTS.map((slot) => {
                      const booked = bookedSlots.has(slot.start);
                      const past = isSlotInPast(selectedDate, slot.start);
                      const disabled = booked || past;
                      const active = selectedSlot?.start === slot.start;
                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={disabled}
                          onClick={() => setSelectedSlot(slot)}
                          className={`py-2 px-2 rounded-lg text-xs font-mono tabular-nums border transition-colors ${
                            disabled
                              ? 'bg-[#0b0f17]/40 border-[#222d40]/40 text-slate-600 line-through cursor-not-allowed'
                              : active
                              ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] border-transparent text-[#042f2e] font-semibold cursor-pointer'
                              : 'bg-[#0b0f17] border-[#222d40] text-slate-200 hover:border-[#14b8a6]/60 cursor-pointer'
                          }`}
                        >
                          {slot.start}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#222d40]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#182132] border border-[#222d40] text-xs font-medium text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedSlot}
                onClick={handleConfirmSchedule}
                className="px-5 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-50 flex items-center gap-2 cursor-pointer"
              >
                {existingInterview ? 'Confirm Reschedule' : 'Confirm Interview'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
