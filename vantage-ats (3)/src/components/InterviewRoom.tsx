import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Captions,
  CaptionsOff,
  Clock,
  Hand,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { runAdaptiveInterviewTurn } from '../lib/interviewAgent';
import { InterviewRecord, InterviewTranscriptEntry, ParsedResume } from '../types/ats';
import { TsitWordmarkTile } from './CompanyLogo';

interface InterviewRoomProps {
  interview: InterviewRecord;
  resume: ParsedResume;
  initialStream: MediaStream | null;
  textOnly: boolean;
  recordingConsent: boolean;
  onFinish: (result: {
    transcript: InterviewTranscriptEntry[];
    timeTakenSeconds: number;
    questionsAskedCount: number;
    localVideoUrl: string | null;
  }) => Promise<void>;
  onAbort: () => void;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function InterviewRoom({
  interview,
  resume,
  initialStream,
  textOnly,
  recordingConsent,
  onFinish,
  onAbort,
}: InterviewRoomProps) {
  const questions = interview.questions;

  const [currentIdx, setCurrentIdx] = useState(0);
  const [followUpCount, setFollowUpCount] = useState(0);
  const [transcript, setTranscript] = useState<InterviewTranscriptEntry[]>([]);
  const [activeCaption, setActiveCaption] = useState<string>(questions[0]?.question || '');

  const [sessionSecondsLeft, setSessionSecondsLeft] = useState(interview.durationMinutes * 60);
  const [questionSecondsLeft, setQuestionSecondsLeft] = useState(120);
  const elapsedSecondsRef = useRef(0);

  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [isProcessingTurn, setIsProcessingTurn] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);

  const [micMuted, setMicMuted] = useState(textOnly);
  const [cameraOn, setCameraOn] = useState(!textOnly && Boolean(initialStream?.getVideoTracks().length));
  const [showCaptions, setShowCaptions] = useState(true);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  const [textInput, setTextInput] = useState('');
  const [voiceInterim, setVoiceInterim] = useState('');
  const [isListening, setIsListening] = useState(false);

  const speechRecCtor = useMemo(() => getSpeechRecognitionCtor(), []);
  const speechRecognitionSupported = Boolean(speechRecCtor);

  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const finishedRef = useRef(false);

  // Attach user PiP stream & optional local-only MediaRecorder (ONLY if recordingConsent === true)
  useEffect(() => {
    if (pipVideoRef.current && initialStream) {
      pipVideoRef.current.srcObject = initialStream;
    }

    if (recordingConsent && initialStream && typeof MediaRecorder !== 'undefined') {
      try {
        const rec = new MediaRecorder(initialStream);
        recordedChunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
          }
        };
        rec.start(1000);
        recorderRef.current = rec;
      } catch {
        // Skip recording gracefully if codec unsupported
      }
    }

    return () => {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      initialStream?.getTracks().forEach((t) => t.stop());
    };
  }, [initialStream, recordingConsent]);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, voiceInterim]);

  // Countdown timers (30:00 total + 02:00 per question)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (finishedRef.current) return;
      elapsedSecondsRef.current += 1;
      setSessionSecondsLeft((prev) => Math.max(0, prev - 1));
      setQuestionSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const stopSpeechRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const startSpeechRecognition = useCallback(() => {
    if (!speechRecCtor || micMuted || textOnly || isAiSpeaking || isProcessingTurn || finishedRef.current) {
      return;
    }
    if (recognitionRef.current) return;

    try {
      const rec = new speechRecCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event) => {
        let finalSeg = '';
        let interimSeg = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalSeg += piece + ' ';
          } else {
            interimSeg += piece;
          }
        }
        if (finalSeg.trim()) {
          setTextInput((prev) => (prev ? `${prev.trim()} ${finalSeg.trim()}` : finalSeg.trim()));
        }
        setVoiceInterim(interimSeg);
      };

      rec.onerror = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
    }
  }, [isAiSpeaking, isProcessingTurn, micMuted, speechRecCtor, textOnly]);

  // Speak AI utterance via Web Speech API; start mic ONLY after AI finishes speaking
  const speakAiText = useCallback(
    (text: string) => {
      setActiveCaption(text);
      stopSpeechRecognition();

      if (!('speechSynthesis' in window)) {
        setIsAiSpeaking(false);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => /en/i.test(v.lang) && /natural|google|samantha|daniel|aria/i.test(v.name)) ||
          voices.find((v) => /en/i.test(v.lang));
        if (preferred) utter.voice = preferred;
        utter.rate = 1.0;
        utter.pitch = 1.0;

        utter.onstart = () => setIsAiSpeaking(true);
        utter.onend = () => {
          setIsAiSpeaking(false);
          window.setTimeout(() => {
            startSpeechRecognition();
          }, 150);
        };
        utter.onerror = () => {
          setIsAiSpeaking(false);
        };

        setIsAiSpeaking(true);
        window.speechSynthesis.speak(utter);
      } catch {
        setIsAiSpeaking(false);
      }
    },
    [startSpeechRecognition, stopSpeechRecognition]
  );

  // Opening question on mount
  useEffect(() => {
    const first = questions[0];
    if (!first) return;
    const entry: InterviewTranscriptEntry = {
      id: `tr_init_${Date.now()}`,
      speaker: 'AI Interviewer',
      text: first.question,
      timestamp: new Date().toISOString(),
      questionIndex: 0,
    };
    setTranscript([entry]);
    speakAiText(first.question);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-sync mic when mute toggles
  useEffect(() => {
    if (initialStream) {
      initialStream.getAudioTracks().forEach((t) => {
        t.enabled = !micMuted;
      });
    }
    if (micMuted) {
      stopSpeechRecognition();
    } else if (!isAiSpeaking && !isProcessingTurn && !textOnly) {
      startSpeechRecognition();
    }
  }, [initialStream, isAiSpeaking, isProcessingTurn, micMuted, startSpeechRecognition, stopSpeechRecognition, textOnly]);

  const finishInterviewSession = useCallback(
    async (finalTranscript: InterviewTranscriptEntry[]) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setIsFinalizing(true);
      stopSpeechRecognition();
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }

      let localVideoUrl: string | null = null;
      if (recordingConsent && recorderRef.current && recorderRef.current.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          const rec = recorderRef.current!;
          rec.onstop = () => {
            if (recordedChunksRef.current.length > 0) {
              const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
              localVideoUrl = URL.createObjectURL(blob);
            }
            resolve();
          };
          rec.stop();
        });
      }

      initialStream?.getTracks().forEach((t) => t.stop());

      const questionsAskedCount = Math.min(questions.length, currentIdx + 1);
      await onFinish({
        transcript: finalTranscript,
        timeTakenSeconds: Math.max(1, elapsedSecondsRef.current),
        questionsAskedCount,
        localVideoUrl,
      });
    },
    [currentIdx, initialStream, onFinish, questions.length, recordingConsent, stopSpeechRecognition]
  );

  // Auto-end when 30-minute timer hits 00:00
  useEffect(() => {
    if (sessionSecondsLeft === 0 && !finishedRef.current) {
      finishInterviewSession(transcript);
    }
  }, [finishInterviewSession, sessionSecondsLeft, transcript]);

  const handleToggleCamera = () => {
    if (!initialStream) return;
    const next = !cameraOn;
    initialStream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCameraOn(next);
  };

  const handleRepeatQuestion = () => {
    const qText = questions[currentIdx]?.question;
    if (qText) speakAiText(qText);
  };

  const handleRaiseHand = () => {
    const qText = questions[currentIdx]?.question;
    if (!qText) return;
    const repeatMsg = `Sure, let me repeat that question for you: ${qText}`;
    setTranscript((prev) => [
      ...prev,
      {
        id: `tr_hand_${Date.now()}`,
        speaker: 'AI Interviewer',
        text: repeatMsg,
        timestamp: new Date().toISOString(),
        questionIndex: currentIdx,
      },
    ]);
    speakAiText(repeatMsg);
  };

  const handleSkipQuestion = () => {
    const nextIdx = currentIdx + 1;
    if (nextIdx >= questions.length) {
      finishInterviewSession(transcript);
      return;
    }
    const nextQ = questions[nextIdx];
    const skipMsg = `Understood, let's skip ahead to the next question: ${nextQ.question}`;
    setCurrentIdx(nextIdx);
    setFollowUpCount(0);
    setQuestionSecondsLeft(120);
    setTextInput('');
    setVoiceInterim('');
    setTranscript((prev) => [
      ...prev,
      {
        id: `tr_skip_${Date.now()}`,
        speaker: 'AI Interviewer',
        text: skipMsg,
        timestamp: new Date().toISOString(),
        questionIndex: nextIdx,
      },
    ]);
    speakAiText(skipMsg);
  };

  const handleSubmitAnswer = async (via: 'voice' | 'text') => {
    const combined = `${textInput} ${voiceInterim}`.trim();
    if (!combined || isProcessingTurn || isFinalizing) return;

    stopSpeechRecognition();
    setTextInput('');
    setVoiceInterim('');

    const candidateEntry: InterviewTranscriptEntry = {
      id: `tr_cand_${Date.now()}`,
      speaker: 'Candidate',
      text: combined,
      timestamp: new Date().toISOString(),
      via,
      questionIndex: currentIdx,
    };

    const updatedTranscript = [...transcript, candidateEntry];
    setTranscript(updatedTranscript);
    setIsProcessingTurn(true);

    try {
      const nextQuestionObj = currentIdx + 1 < questions.length ? questions[currentIdx + 1] : null;
      const turn = await runAdaptiveInterviewTurn({
        companyName: interview.companyName,
        roleTitle: interview.roleTitle,
        mode: interview.mode,
        currentQuestion: questions[currentIdx]?.question || '',
        nextQuestion: nextQuestionObj ? nextQuestionObj.question : null,
        candidateAnswer: combined,
        followUpCount,
        candidateSkills: resume.skills.slice(0, 15),
      });

      const targetIdx = turn.action === 'follow_up' ? currentIdx : currentIdx + 1;
      const aiEntry: InterviewTranscriptEntry = {
        id: `tr_ai_${Date.now()}`,
        speaker: 'AI Interviewer',
        text: turn.aiReply,
        timestamp: new Date().toISOString(),
        questionIndex: Math.min(targetIdx, questions.length - 1),
      };

      const withAiTranscript = [...updatedTranscript, aiEntry];
      setTranscript(withAiTranscript);

      if (turn.action === 'follow_up') {
        setFollowUpCount((c) => c + 1);
        speakAiText(turn.aiReply);
      } else if (nextQuestionObj) {
        setCurrentIdx(currentIdx + 1);
        setFollowUpCount(0);
        setQuestionSecondsLeft(120);
        speakAiText(turn.aiReply);
      } else {
        // Completed all questions
        speakAiText(turn.aiReply);
        window.setTimeout(() => {
          finishInterviewSession(withAiTranscript);
        }, 1400);
      }
    } finally {
      setIsProcessingTurn(false);
    }
  };

  const currentQuestion = questions[currentIdx];

  return (
    <div className="fixed inset-0 z-50 bg-[#080B22] text-white flex flex-col">
      {/* Top Bar */}
      <header className="bg-[#0E1334] border-b border-[#222d40] px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <TsitWordmarkTile size="sm" />
          <div>
            <h1 className="text-sm font-bold text-white leading-tight">
              {interview.companyName} — {interview.roleTitle}
            </h1>
            <p className="text-[11px] text-[#94a3b8]">
              {interview.mode} Interview · {interview.interviewerName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <span className="px-3 py-1.5 rounded-lg bg-[#111824] border border-[#222d40] font-medium text-[#14b8a6] tabular-nums">
            Question {Math.min(currentIdx + 1, questions.length)} of {questions.length}
          </span>

          <div
            className={`px-3 py-1.5 rounded-lg border font-mono tabular-nums flex items-center gap-1.5 ${
              questionSecondsLeft <= 30
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                : 'bg-[#111824] border-[#222d40] text-slate-200'
            }`}
            title="2-minute soft pace timer for this question"
          >
            <Clock className="w-3.5 h-3.5" />
            Q pace: {formatClock(questionSecondsLeft)}
          </div>

          <div className="px-3 py-1.5 rounded-lg bg-[#111824] border border-[#222d40] font-mono tabular-nums font-semibold text-white flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#14b8a6]" />
            {formatClock(sessionSecondsLeft)}
          </div>
        </div>
      </header>

      {/* Main Split Stage: Video Stage + Transcript Panel */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Video Call Stage */}
        <div className="lg:col-span-8 flex flex-col justify-between p-4 md:p-6 gap-4 relative min-h-0">
          {questionSecondsLeft <= 30 && questionSecondsLeft > 0 && (
            <div className="bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs px-4 py-2 rounded-xl flex items-center justify-between">
              <span>30-second soft question pacing notice — feel free to summarize and send your answer.</span>
              <span className="font-mono tabular-nums font-bold">{formatClock(questionSecondsLeft)}</span>
            </div>
          )}

          {/* Large Main AI Interviewer Tile */}
          <div className="flex-1 min-h-[280px] relative rounded-2xl bg-gradient-to-br from-[#12183B] via-[#0b0f17] to-[#17204D] border border-[#222d40] overflow-hidden flex flex-col items-center justify-center p-6">
            {/* Status Pill */}
            <div className="absolute top-4 left-4 flex items-center gap-2 bg-[#0b0f17]/85 border border-[#222d40] px-3 py-1.5 rounded-lg text-xs">
              <Sparkles className="w-3.5 h-3.5 text-[#14b8a6]" />
              <span className="font-semibold text-white">{interview.interviewerName}</span>
              {isAiSpeaking ? (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-medium ml-1">
                  <Volume2 className="w-3.5 h-3.5 animate-pulse" /> Speaking...
                </span>
              ) : isProcessingTurn ? (
                <span className="inline-flex items-center gap-1 text-[#14b8a6] font-medium ml-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Evaluating...
                </span>
              ) : isListening ? (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-medium ml-1">
                  <Mic className="w-3.5 h-3.5 animate-pulse" /> Listening...
                </span>
              ) : (
                <span className="text-[#94a3b8] ml-1">Ready</span>
              )}
            </div>

            {/* Illustrated Animated AI Interviewer Avatar */}
            <div className="relative flex flex-col items-center justify-center">
              <div
                className={`w-36 h-36 md:w-44 md:h-44 rounded-full flex items-center justify-center border-2 transition-all duration-300 ${
                  isAiSpeaking
                    ? 'border-[#14b8a6] shadow-[0_0_45px_rgba(20,184,166,0.45)] scale-105'
                    : 'border-[#222d40] shadow-[0_0_24px_rgba(20,184,166,0.2)]'
                } bg-[#111824]`}
              >
                <svg viewBox="0 0 120 120" className="w-28 h-28 md:w-32 md:h-32">
                  {/* Subtle Halo */}
                  <circle cx="60" cy="60" r="54" fill="#0b0f17" stroke="#222d40" strokeWidth="2" />
                  {/* Antenna */}
                  <line x1="60" y1="10" x2="60" y2="24" stroke="#14b8a6" strokeWidth="3" strokeLinecap="round" />
                  <circle cx="60" cy="10" r="4" fill={isAiSpeaking ? '#34D399' : '#14b8a6'} />
                  {/* Head */}
                  <rect x="26" y="26" width="68" height="56" rx="18" fill="#1E2552" stroke="#14b8a6" strokeWidth="2.5" />
                  {/* Visor */}
                  <rect x="34" y="38" width="52" height="24" rx="10" fill="#090D24" />
                  {/* Eyes */}
                  <circle cx="48" cy="50" r="4.5" fill="#14b8a6" />
                  <circle cx="72" cy="50" r="4.5" fill="#14b8a6" />
                  {/* Expressive Voice Mouth */}
                  {isAiSpeaking ? (
                    <rect x="44" y="68" width="32" height="6" rx="3" fill="#34D399" />
                  ) : (
                    <path d="M48 71 Q60 76 72 71" stroke="#14b8a6" strokeWidth="2.8" fill="none" strokeLinecap="round" />
                  )}
                  {/* Shoulders */}
                  <path d="M32 98 C32 86, 88 86, 88 98" fill="#1E2552" stroke="#222d40" strokeWidth="2" />
                </svg>
              </div>

              {/* Speaking Waveform Bars */}
              <div className="mt-5 flex items-end justify-center gap-1.5 h-7">
                {[0.35, 0.75, 1, 0.65, 0.9, 0.45, 0.8].map((mult, idx) => (
                  <span
                    key={idx}
                    className={`w-1.5 rounded-full transition-all duration-150 ${
                      isAiSpeaking ? 'bg-[#14b8a6] animate-pulse' : 'bg-[#222d40]'
                    }`}
                    style={{
                      height: isAiSpeaking ? `${Math.round(mult * 26)}px` : '6px',
                      animationDelay: `${idx * 90}ms`,
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Live Captions Banner */}
            {showCaptions && activeCaption && (
              <div className="mt-6 max-w-2xl bg-[#080B22]/90 border border-[#222d40] rounded-xl px-5 py-3 text-center">
                <p className="text-xs md:text-sm text-slate-100 leading-relaxed">{activeCaption}</p>
              </div>
            )}

            {/* User PiP Tile */}
            <div className="absolute bottom-4 right-4 w-36 sm:w-44 aspect-video rounded-xl overflow-hidden border border-[#222d40] bg-[#080B22] shadow-xl flex items-center justify-center">
              {!textOnly && initialStream && cameraOn ? (
                <video
                  ref={pipVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-[#94a3b8] gap-1">
                  <CameraOff className="w-5 h-5" />
                  <span className="text-[10px]">{textOnly ? 'Text mode' : 'Camera off'}</span>
                </div>
              )}
              <span className="absolute bottom-1.5 left-2 bg-black/70 px-2 py-0.5 rounded text-[10px] font-medium text-white">
                You
              </span>
            </div>
          </div>

          {/* Bottom Control Bar */}
          <div className="bg-[#0E1334] border border-[#222d40] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {!textOnly && (
                <>
                  <button
                    type="button"
                    onClick={() => setMicMuted((m) => !m)}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 cursor-pointer ${
                      micMuted
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-[#111824] border-[#222d40] text-white hover:bg-[#182132]'
                    }`}
                  >
                    {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#14b8a6]" />}
                    {micMuted ? 'Unmute' : 'Mute'}
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleCamera}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 cursor-pointer ${
                      !cameraOn
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-[#111824] border-[#222d40] text-white hover:bg-[#182132]'
                    }`}
                  >
                    {cameraOn ? <Camera className="w-4 h-4 text-[#14b8a6]" /> : <CameraOff className="w-4 h-4" />}
                    {cameraOn ? 'Cam On' : 'Cam Off'}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setShowCaptions((c) => !c)}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-[#111824] border border-[#222d40] text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
              >
                {showCaptions ? <Captions className="w-4 h-4 text-[#14b8a6]" /> : <CaptionsOff className="w-4 h-4" />}
                {showCaptions ? 'Hide captions' : 'Show captions'}
              </button>

              <button
                type="button"
                onClick={handleRaiseHand}
                disabled={isProcessingTurn}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-[#111824] border border-[#222d40] text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
              >
                <Hand className="w-4 h-4 text-amber-300" />
                Raise hand
              </button>

              <button
                type="button"
                onClick={handleRepeatQuestion}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-[#111824] border border-[#222d40] text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-[#14b8a6]" />
                Repeat
              </button>

              <button
                type="button"
                onClick={handleSkipQuestion}
                disabled={isProcessingTurn || isFinalizing}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-[#111824] border border-[#222d40] text-white hover:bg-[#182132] flex items-center gap-1.5 cursor-pointer"
              >
                <SkipForward className="w-4 h-4 text-[#14b8a6]" />
                Skip
              </button>
            </div>

            <button
              type="button"
              onClick={() => setConfirmEndOpen(true)}
              disabled={isFinalizing}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              End interview
            </button>
          </div>
        </div>

        {/* Right: Chat Transcript & Answer Composer */}
        <aside className="lg:col-span-4 bg-[#0E1334] border-t lg:border-t-0 lg:border-l border-[#222d40] flex flex-col min-h-0">
          <div className="px-4 py-3 border-b border-[#222d40] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-white">Interview Transcript</h2>
              <p className="text-[11px] text-[#94a3b8]">
                {currentQuestion ? `${currentQuestion.category} · ${currentQuestion.focusArea}` : 'Session active'}
              </p>
            </div>
            {!speechRecognitionSupported && (
              <span className="text-[10px] text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 rounded">
                Text fallback
              </span>
            )}
          </div>

          {!speechRecognitionSupported && (
            <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/30 text-[11px] text-amber-200">
              Voice speech recognition is unavailable in this browser (for example Firefox). Type your responses below—everything is saved to your transcript.
            </div>
          )}

          {/* Transcript Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[200px]">
            {transcript.map((item) => {
              const isAi = item.speaker === 'AI Interviewer';
              return (
                <div key={item.id} className={`flex flex-col ${isAi ? 'items-start' : 'items-end'}`}>
                  <div className="flex items-center gap-1.5 text-[10px] text-[#94a3b8] mb-1">
                    <span className="font-semibold text-white">{item.speaker}</span>
                    {item.via && <span>({item.via})</span>}
                    <span>· {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <div
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isAi
                        ? 'bg-[#111824] border border-[#222d40] text-slate-100'
                        : 'bg-[#14b8a6]/25 border border-[#14b8a6]/40 text-white'
                    }`}
                  >
                    {item.text}
                  </div>
                </div>
              );
            })}

            {voiceInterim && (
              <div className="flex flex-col items-end">
                <div className="text-[10px] text-emerald-300 mb-1">Live voice transcription...</div>
                <div className="max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs bg-emerald-500/10 border border-emerald-500/30 text-emerald-100 italic">
                  {voiceInterim}
                </div>
              </div>
            )}

            <div ref={transcriptEndRef} />
          </div>

          {/* Input Controls */}
          <div className="p-4 border-t border-[#222d40] space-y-2.5 bg-[#0b0f17]">
            <textarea
              rows={3}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmitAnswer(voiceInterim ? 'voice' : 'text');
                }
              }}
              placeholder={
                isAiSpeaking
                  ? 'AI Interviewer is speaking... your mic unlocks when finished, or type here.'
                  : 'Type your answer or speak into your mic, then click Send...'
              }
              disabled={isProcessingTurn || isFinalizing}
              className="w-full rounded-xl bg-[#111824] border border-[#222d40] px-3 py-2 text-xs text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6] resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              {speechRecognitionSupported && !textOnly ? (
                <button
                  type="button"
                  disabled={isAiSpeaking || isProcessingTurn || micMuted}
                  onClick={() => (isListening ? stopSpeechRecognition() : startSpeechRecognition())}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                    isListening
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-[#111824] border-[#222d40] text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  {isListening ? 'Listening (Voice On)' : 'Start Voice'}
                </button>
              ) : (
                <span className="text-[11px] text-[#94a3b8]">Text answer mode</span>
              )}

              <button
                type="button"
                disabled={!(textInput.trim() || voiceInterim.trim()) || isProcessingTurn || isFinalizing}
                onClick={() => handleSubmitAnswer(isListening || voiceInterim ? 'voice' : 'text')}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
              >
                {isProcessingTurn ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Send Answer
                  </>
                )}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* End Interview Confirmation Modal */}
      {confirmEndOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white">End interview session?</h3>
            <p className="text-xs text-[#94a3b8] leading-relaxed">
              Ending now will save your transcript and generate your AI evaluation report based on the questions you answered.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#182132] border border-[#222d40] text-xs font-medium text-white cursor-pointer"
              >
                Continue Interview
              </button>
              {transcript.filter((t) => t.speaker === 'Candidate').length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    initialStream?.getTracks().forEach((t) => t.stop());
                    onAbort();
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-xs font-semibold text-white cursor-pointer"
                >
                  Leave Without Saving
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmEndOpen(false);
                    finishInterviewSession(transcript);
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-xs font-semibold text-white cursor-pointer"
                >
                  End & Generate Report
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Finalizing Report Overlay */}
      {isFinalizing && (
        <div className="fixed inset-0 z-50 bg-black/80 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#14b8a6]" />
          <p className="text-sm font-semibold text-white">Saving transcript & generating evaluation report...</p>
        </div>
      )}
    </div>
  );
}
