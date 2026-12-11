import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Play,
  ShieldCheck,
  Square,
  ThumbsUp,
  User,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { HIRING_COMPANIES } from '../data/companies';
import { AuthUser, UserRole } from '../types/ats';
import {
  fetchAdminExists,
  loginAccountApi,
  registerAccountApi,
  WelcomeEmailPreview,
} from '../lib/storage';
import { BuddyRobot3D } from './BuddyRobot3D';
import { TsitWordmarkTile } from './CompanyLogo';
import { TrustAndNumbersSection } from './TrustAndNumbersSection';

export type AuthPageRoute =
  | '/welcome'
  | '/user'
  | '/user/login'
  | '/user/register'
  | '/client'
  | '/admin';

interface WelcomeAuthPageProps {
  route: AuthPageRoute;
  onNavigate: (path: string) => void;
  onAuthenticated: (user: AuthUser) => void;
  pendingClientUser?: AuthUser | null;
  onLogout?: () => void;
}

const GENERAL_WELCOME_MESSAGE =
  "Hi! I'm Buddy. Welcome to Vantage ATS! Choose your workspace role to get started.";

const ROLE_CONFIG: Record<
  UserRole,
  {
    label: string;
    message: string;
    description: string;
    icon: typeof User;
  }
> = {
  user: {
    label: 'User',
    message:
      "Welcome, User! I'm Buddy. Sign in and upload your resume to match with 31 open roles across 10 hiring companies.",
    description:
      'Upload your resume, verify GitHub & LinkedIn, and match JDs across TSIT Digital and 9 partner employers.',
    icon: User,
  },
  client: {
    label: 'Client',
    message:
      'Welcome, Client partner! Register your company and see matched candidates once the admin approves you.',
    description: 'Post company JDs and review verified candidates after workspace approval.',
    icon: Building2,
  },
  admin: {
    label: 'Admin',
    message: "Welcome, Admin! Let's set up and manage your Vantage ATS workspace.",
    description: 'Approve partner companies, manage ATS verification rules, and monitor queues.',
    icon: ShieldCheck,
  },
};

export function WelcomeAuthPage({
  route,
  onNavigate,
  onAuthenticated,
  pendingClientUser,
  onLogout,
}: WelcomeAuthPageProps) {
  const activeRole: UserRole | null =
    route === '/user' || route === '/user/login' || route === '/user/register'
      ? 'user'
      : route === '/client'
      ? 'client'
      : route === '/admin'
      ? 'admin'
      : null;

  const [hasAdmin, setHasAdmin] = useState(false);
  const [authMode, setAuthMode] = useState<'register' | 'login'>(() => {
    if (route === '/user/register') return 'register';
    if (route === '/user/login' || route === '/user') return 'login';
    return 'login';
  });

  useEffect(() => {
    fetchAdminExists().then((exists) => {
      setHasAdmin(exists);
      if (activeRole === 'admin') {
        setAuthMode(exists ? 'login' : 'register');
      }
    });
  }, [activeRole]);

  useEffect(() => {
    if (route === '/user/register') setAuthMode('register');
    else if (route === '/user/login' || route === '/user') setAuthMode('login');
    else if (activeRole === 'client') setAuthMode('register');
    setError(null);
  }, [route, activeRole]);

  const fullBubbleText = activeRole
    ? ROLE_CONFIG[activeRole].message
    : GENERAL_WELCOME_MESSAGE;

  const [typedText, setTypedText] = useState('');
  const [waveDone, setWaveDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liked, setLiked] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);

  const lastSpokenKeyRef = useRef<string | null>(null);
  const pendingWelcomeSpeechRef = useRef<string | null>(null);
  const speechAttemptIdRef = useRef(0);

  // Form states
  const [name, setName] = useState('');
  const [companyId, setCompanyId] = useState(HIRING_COMPANIES[0].id);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcomeEmailPreview, setWelcomeEmailPreview] = useState<WelcomeEmailPreview | null>(null);
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setTypedText(fullBubbleText);
      return;
    }
    if (!waveDone) {
      setTypedText('');
      return;
    }
    let idx = 0;
    setTypedText('');
    const interval = window.setInterval(() => {
      idx += 1;
      setTypedText(fullBubbleText.slice(0, idx));
      if (idx >= fullBubbleText.length) {
        window.clearInterval(interval);
      }
    }, 22);
    return () => window.clearInterval(interval);
  }, [waveDone, fullBubbleText]);

  const stopBuddyVoice = useCallback(() => {
    speechAttemptIdRef.current += 1;
    pendingWelcomeSpeechRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech synthesis errors
      }
    }
    setIsSpeaking(false);
  }, []);

  const speakBuddyWelcome = useCallback(
    (text: string, options?: { force?: boolean }) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (voiceMuted && !options?.force) return;
      if (options?.force && voiceMuted) {
        setVoiceMuted(false);
      }

      const attemptId = speechAttemptIdRef.current + 1;
      speechAttemptIdRef.current = attemptId;
      pendingWelcomeSpeechRef.current = null;

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find(
            (v) =>
              /en/i.test(v.lang) &&
              /natural|google|samantha|daniel|aria|microsoft/i.test(v.name)
          ) || voices.find((v) => /en/i.test(v.lang));
        if (preferred) utter.voice = preferred;
        utter.rate = 1.02;
        utter.pitch = 1.06;

        let started = false;
        utter.onstart = () => {
          if (speechAttemptIdRef.current !== attemptId) return;
          started = true;
          pendingWelcomeSpeechRef.current = null;
          setIsSpeaking(true);
        };
        utter.onend = () => {
          if (speechAttemptIdRef.current !== attemptId) return;
          setIsSpeaking(false);
        };
        utter.onerror = () => {
          if (speechAttemptIdRef.current !== attemptId) return;
          setIsSpeaking(false);
          if (!started) {
            pendingWelcomeSpeechRef.current = text;
          }
        };

        window.speechSynthesis.speak(utter);

        // If browser autoplay policy blocks initial speech before first user interaction,
        // queue it to play seamlessly on the next tap/keypress.
        window.setTimeout(() => {
          if (speechAttemptIdRef.current !== attemptId) return;
          if (!started && !window.speechSynthesis.speaking) {
            pendingWelcomeSpeechRef.current = text;
            setIsSpeaking(false);
          }
        }, 350);
      } catch {
        setIsSpeaking(false);
      }
    },
    [voiceMuted]
  );

  // Welcome voice when arriving on /welcome or directly on /user, /client, /admin
  useEffect(() => {
    if (welcomeEmailPreview || (pendingClientUser && !pendingClientUser.approved)) {
      stopBuddyVoice();
      return;
    }
    if (!waveDone) return;

    const welcomeKey = activeRole ?? 'welcome';
    if (lastSpokenKeyRef.current === welcomeKey) return;
    lastSpokenKeyRef.current = welcomeKey;

    const text = activeRole ? ROLE_CONFIG[activeRole].message : GENERAL_WELCOME_MESSAGE;
    speakBuddyWelcome(text);
  }, [
    activeRole,
    waveDone,
    welcomeEmailPreview,
    pendingClientUser,
    speakBuddyWelcome,
    stopBuddyVoice,
  ]);

  // If browser blocked autoplay before user interaction, speak pending welcome on first click/keypress
  useEffect(() => {
    const unlock = (ev: Event) => {
      const pending = pendingWelcomeSpeechRef.current;
      if (!pending || voiceMuted || welcomeEmailPreview || (pendingClientUser && !pendingClientUser.approved)) {
        return;
      }
      const target = ev.target as HTMLElement | null;
      if (target?.closest('[data-role-card]') || target?.closest('[data-buddy-voice-control]')) {
        return;
      }
      pendingWelcomeSpeechRef.current = null;
      speakBuddyWelcome(pending);
    };
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [voiceMuted, welcomeEmailPreview, pendingClientUser, speakBuddyWelcome]);

  // Cancel speech cleanly on unmount (e.g., when navigating into workspace after login)
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  // Automatic countdown from Welcome Email screen -> Login page (NO session created!)
  useEffect(() => {
    if (!welcomeEmailPreview || redirectCountdown === null) return;
    if (redirectCountdown <= 0) {
      setWelcomeEmailPreview(null);
      setRedirectCountdown(null);
      setPassword('');
      setAuthMode('login');
      if (activeRole === 'user') onNavigate('/user/login');
      return;
    }
    const timer = window.setTimeout(() => {
      setRedirectCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [welcomeEmailPreview, redirectCountdown, activeRole, onNavigate]);

  const handleCopyBubble = () => {
    navigator.clipboard?.writeText(fullBubbleText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleProceedToLoginAfterWelcome = () => {
    setWelcomeEmailPreview(null);
    setRedirectCountdown(null);
    setPassword('');
    setAuthMode('login');
    if (activeRole === 'user') {
      onNavigate('/user/login');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!activeRole || submitting) return;

    if (authMode === 'register') {
      if (!name.trim()) {
        setError('Please enter your full name.');
        return;
      }
      const chosenCompany = HIRING_COMPANIES.find((c) => c.id === companyId) || HIRING_COMPANIES[0];
      if (activeRole === 'client' && !chosenCompany) {
        setError('Please select a company.');
        return;
      }
      if (!email.trim() || !email.includes('@')) {
        setError('Please enter a valid email address.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please accept the Terms of Service and Privacy Policy.');
        return;
      }

      setSubmitting(true);
      const res = await registerAccountApi({
        name,
        email,
        password,
        role: activeRole,
        companyId: activeRole === 'client' ? chosenCompany.id : undefined,
        companyName: activeRole === 'client' ? chosenCompany.name : undefined,
      });
      setSubmitting(false);

      if (!res.ok) {
        setError(res.error);
        return;
      }

      // Compulsory Login: Register NEVER logs in automatically. Show Welcome Email -> redirect to Login.
      setWelcomeEmailPreview(res.welcomeEmail);
      setRedirectCountdown(6);
      setPassword('');
    } else {
      if (!email.trim() || !password) {
        setError('Please enter your email and password.');
        return;
      }
      setSubmitting(true);
      const res = await loginAccountApi({
        email,
        password,
        expectedRole: activeRole,
      });
      setSubmitting(false);

      if (!res.ok) {
        setError(res.error);
        return;
      }
      onAuthenticated(res.user);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col justify-between px-4 py-6 md:px-10 md:py-10"
      style={{
        background: 'linear-gradient(135deg, #0b0f17 0%, #111824 100%)',
      }}
    >
      {/* Top minimal navigation */}
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate('/welcome')}
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-white hover:text-[#14b8a6] transition-colors cursor-pointer"
        >
          <TsitWordmarkTile size="sm" />
          <span>TSIT · Vantage ATS</span>
        </button>
        {activeRole && (
          <button
            type="button"
            data-role-card
            onClick={() => {
              setWelcomeEmailPreview(null);
              setRedirectCountdown(null);
              lastSpokenKeyRef.current = 'welcome';
              speakBuddyWelcome(GENERAL_WELCOME_MESSAGE);
              onNavigate('/welcome');
            }}
            className="text-sm text-[#94a3b8] hover:text-white transition-colors cursor-pointer"
          >
            All Roles
          </button>
        )}
      </header>

      {/* Main Split Layout */}
      <main className="max-w-6xl w-full mx-auto my-auto py-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left: Buddy 3D Robot + Dual Outline Circles + Chat Bubbles */}
        <div className="lg:col-span-6 flex flex-col items-center relative">
          <div className="relative w-full max-w-md flex flex-col items-center">
            <div
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 md:w-80 md:h-80 rounded-full border border-teal-400/20"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 md:w-[24rem] md:h-[24rem] rounded-full border border-cyan-400/15"
              aria-hidden="true"
            />

            <div className="relative z-10 w-full">
              <BuddyRobot3D onWaveFinished={() => setWaveDone(true)} isSpeaking={isSpeaking} />
            </div>

            <div className="relative z-20 w-full max-w-sm mt-2 bg-[#111824] border border-[#222d40] rounded-2xl px-4 py-3.5 shadow-lg">
              <p className="text-sm text-slate-100 leading-relaxed min-h-[2.5rem]">
                {typedText || (waveDone ? fullBubbleText : 'Buddy is waving hello...')}
              </p>
            </div>

            <div className="relative z-20 w-full max-w-sm mt-2.5 flex items-center justify-between bg-[#111824]/90 border border-[#222d40] rounded-xl px-3.5 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-medium text-[#94a3b8] truncate">Buddy · ATS Guide</span>
                {isSpeaking && (
                  <span className="text-[11px] font-medium text-[#14b8a6] animate-pulse shrink-0">
                    Speaking…
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-buddy-voice-control
                  onClick={() => {
                    if (isSpeaking) {
                      stopBuddyVoice();
                    } else {
                      speakBuddyWelcome(fullBubbleText, { force: true });
                    }
                  }}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    isSpeaking
                      ? 'text-[#14b8a6] bg-[#182132]'
                      : 'text-[#94a3b8] hover:text-white hover:bg-[#182132]'
                  }`}
                  title={isSpeaking ? 'Stop welcome voice' : 'Play welcome voice'}
                  aria-label={isSpeaking ? 'Stop Buddy welcome voice' : 'Play Buddy welcome voice'}
                >
                  {isSpeaking ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  data-buddy-voice-control
                  onClick={() => {
                    if (voiceMuted) {
                      setVoiceMuted(false);
                      speakBuddyWelcome(fullBubbleText, { force: true });
                    } else {
                      setVoiceMuted(true);
                      stopBuddyVoice();
                    }
                  }}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    voiceMuted
                      ? 'text-rose-400 bg-[#182132]'
                      : 'text-[#94a3b8] hover:text-white hover:bg-[#182132]'
                  }`}
                  title={voiceMuted ? 'Unmute Buddy voice' : 'Mute Buddy voice'}
                  aria-label={voiceMuted ? 'Unmute Buddy voice' : 'Mute Buddy voice'}
                >
                  {voiceMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleCopyBubble}
                  className="p-1.5 rounded-md text-[#94a3b8] hover:text-white hover:bg-[#182132] transition-colors cursor-pointer"
                  title="Copy message"
                  aria-label="Copy Buddy message"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setLiked((v) => !v)}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    liked ? 'text-[#14b8a6] bg-[#182132]' : 'text-[#94a3b8] hover:text-white hover:bg-[#182132]'
                  }`}
                  title="Thumbs up"
                  aria-label="Like Buddy message"
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!(pendingClientUser && !pendingClientUser.approved) && (
              <div className="relative z-20 w-full flex justify-center">
                <TrustAndNumbersSection />
              </div>
            )}
          </div>
        </div>

        {/* Right: Role Selection OR Welcome Email Preview OR Register / Login Card */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto">
          {pendingClientUser && !pendingClientUser.approved ? (
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-7 shadow-2xl text-center space-y-5">
              <div className="w-12 h-12 rounded-xl bg-[#182132] border border-[#222d40] flex items-center justify-center mx-auto text-[#14b8a6]">
                <Clock className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl font-bold text-white">
                  {pendingClientUser.approvalStatus === 'rejected'
                    ? 'Partner account not approved'
                    : 'Waiting for approval'}
                </h1>
                <p className="text-sm text-[#94a3b8] leading-relaxed">
                  {pendingClientUser.approvalStatus === 'rejected' ? (
                    <>
                      Your partner company request for{' '}
                      <span className="text-white font-medium">
                        {pendingClientUser.companyName || pendingClientUser.name}
                      </span>{' '}
                      was declined by the workspace admin.
                      {pendingClientUser.decisionReason && (
                        <span className="block mt-2 text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2 text-xs">
                          Reason: {pendingClientUser.decisionReason}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      Your partner company account for{' '}
                      <span className="text-white font-medium">
                        {pendingClientUser.companyName || pendingClientUser.name}
                      </span>{' '}
                      is pending admin review. Once approved, you will immediately access matched candidates.
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full py-2.5 px-4 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-sm font-medium text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Switch account
              </button>
            </div>
          ) : welcomeEmailPreview ? (
            /* Welcome Email Preview after Registration -> redirects to Login */
            <div className="bg-[#111824] border border-[#14b8a6]/40 rounded-2xl p-6 shadow-2xl space-y-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-lg font-bold text-white">Account Created — Welcome Email Sent</h1>
                  <p className="text-xs text-[#94a3b8] mt-1">
                    No active session was started. Please sign in with your email and password to enter the portal.
                  </p>
                </div>
              </div>

              {/* Gmail-style Welcome Email Card */}
              <div className="bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden shadow-md">
                <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-rose-500" />
                    Welcome Email Preview
                  </span>
                  <span className="text-[11px] text-slate-500">Just now</span>
                </div>
                <div className="p-4 space-y-2.5 text-xs">
                  <p className="font-bold text-slate-900 text-sm">{welcomeEmailPreview.subject}</p>
                  <p className="text-slate-600">
                    From: <span className="font-medium text-slate-800">{welcomeEmailPreview.from}</span>
                  </p>
                  <p className="text-slate-600">
                    To: <span className="font-medium text-slate-800">{welcomeEmailPreview.to}</span>
                  </p>
                  <pre className="pt-2 border-t border-slate-100 whitespace-pre-wrap font-sans text-slate-700 leading-relaxed">
                    {welcomeEmailPreview.body}
                  </pre>
                </div>
              </div>

              <button
                type="button"
                onClick={handleProceedToLoginAfterWelcome}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-[#042f2e] bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] flex items-center justify-center gap-2 cursor-pointer"
              >
                Continue to Login
                {redirectCountdown !== null && <span className="tabular-nums">({redirectCountdown}s)</span>}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : !activeRole ? (
            /* /welcome Role Cards */
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-7 shadow-2xl space-y-5">
              <div>
                <h1 className="text-2xl font-bold text-white">
                  Welcome to <span className="text-[#14b8a6]">ATS!</span>
                </h1>
                <p className="text-sm text-[#94a3b8] mt-1">
                  Select your workspace role to register or sign in.
                </p>
              </div>

              <div className="space-y-3">
                {(['user', 'client', 'admin'] as UserRole[]).map((roleKey) => {
                  const cfg = ROLE_CONFIG[roleKey];
                  const Icon = cfg.icon;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      data-role-card
                      onClick={() => {
                        lastSpokenKeyRef.current = roleKey;
                        speakBuddyWelcome(ROLE_CONFIG[roleKey].message);
                        onNavigate(roleKey === 'user' ? '/user/login' : `/${roleKey}`);
                      }}
                      className="w-full text-left p-4 rounded-xl bg-[#182132] hover:bg-[#1f2a3e] border border-[#222d40] hover:border-[#14b8a6]/60 transition-all flex items-start gap-3.5 group cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-lg bg-[#111824] border border-[#222d40] flex items-center justify-center text-[#14b8a6] shrink-0 group-hover:scale-105 transition-transform">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{cfg.label}</span>
                          <span className="text-xs text-[#14b8a6] font-medium">Continue →</span>
                        </div>
                        <p className="text-xs text-[#94a3b8] mt-1 leading-relaxed">{cfg.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* /user/login, /user/register, /client, /admin Auth Form Card */
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-7 shadow-2xl space-y-5 transition-all">
              <div>
                <h1 className="text-2xl font-bold text-white">
                  Welcome to ATS, <span className="text-[#14b8a6]">{ROLE_CONFIG[activeRole].label}!</span>
                </h1>
                <p className="text-sm text-[#94a3b8] mt-1">
                  {authMode === 'register'
                    ? 'Create your account, then sign in with email and password'
                    : 'Sign in with your email and password to access your private workspace'}
                </p>
              </div>

              {/* Register / Login Segmented Switcher */}
              {!(activeRole === 'admin' && hasAdmin) && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0b0f17] border border-[#222d40]">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setError(null);
                      if (activeRole === 'user') onNavigate('/user/login');
                    }}
                    className={`py-2 text-sm font-medium rounded-lg transition-all cursor-pointer ${
                      authMode === 'login'
                        ? 'bg-[#182132] text-white shadow-sm'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setError(null);
                      if (activeRole === 'user') onNavigate('/user/register');
                    }}
                    className={`py-2 text-sm font-medium rounded-lg transition-all cursor-pointer ${
                      authMode === 'register'
                        ? 'bg-[#182132] text-white shadow-sm'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    Register
                  </button>
                </div>
              )}

              {activeRole === 'admin' && hasAdmin && (
                <div className="text-xs text-[#94a3b8] bg-[#182132]/70 border border-[#222d40] rounded-lg px-3 py-2 flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#14b8a6] shrink-0" />
                  <span>Workspace admin already configured. Sign in with your admin credentials.</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {authMode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">Full Name</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Enter your full name"
                        className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#182132] border border-[#222d40] text-sm text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
                      />
                    </div>
                  </div>
                )}

                {authMode === 'register' && activeRole === 'client' && (
                  <div>
                    <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                      Company (10 Hiring Partners)
                    </label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        value={companyId}
                        onChange={(e) => setCompanyId(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#182132] border border-[#222d40] text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
                      >
                        {HIRING_COMPANIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.industry})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@domain.com"
                      className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#182132] border border-[#222d40] text-sm text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-[#182132] border border-[#222d40] text-sm text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-white cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authMode === 'register' && (
                  <label className="flex items-start gap-2.5 text-xs text-[#94a3b8] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 rounded border-[#222d40] bg-[#182132] text-[#14b8a6] focus:ring-[#14b8a6]"
                    />
                    <span>
                      I agree to the{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModal('terms')}
                        className="text-[#14b8a6] hover:underline cursor-pointer"
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModal('privacy')}
                        className="text-[#14b8a6] hover:underline cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                      .
                    </span>
                  </label>
                )}

                {error && (
                  <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-[#042f2e] bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] hover:shadow-[0_0_22px_rgba(20,184,166,0.45)] transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {authMode === 'register' ? 'Create Account' : 'Sign In'}
                </button>
              </form>

              {!(activeRole === 'admin' && hasAdmin) && (
                <p className="text-center text-xs text-[#94a3b8]">
                  {authMode === 'register' ? (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setError(null);
                          if (activeRole === 'user') onNavigate('/user/login');
                        }}
                        className="text-[#14b8a6] font-medium hover:underline cursor-pointer"
                      >
                        Sign in
                      </button>
                    </>
                  ) : (
                    <>
                      Need an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('register');
                          setError(null);
                          if (activeRole === 'user') onNavigate('/user/register');
                        }}
                        className="text-[#14b8a6] font-medium hover:underline cursor-pointer"
                      >
                        Register
                      </button>
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Quiet Legal Footer */}
      <footer className="max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#94a3b8] pt-4 border-t border-[#222d40]/50">
        <span>Vantage ATS · Verified Career &amp; AI Interview Platform</span>
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="text-[#14b8a6] hover:underline cursor-pointer"
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="text-[#14b8a6] hover:underline cursor-pointer"
          >
            Privacy Policy
          </button>
        </div>
      </footer>

      {legalModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-md w-full p-6 space-y-4">
            <h2 className="text-lg font-semibold text-white">
              {legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
            </h2>
            <p className="text-sm text-[#94a3b8] leading-relaxed">
              {legalModal === 'terms'
                ? 'Vantage ATS processes only the resume and profile data you explicitly provide and performs real-time checks.'
                : 'Every user query, resume file, verification, match score, and interview is strictly isolated to your authenticated user ID. No other candidates are ever shown to user accounts.'}
            </p>
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-sm font-medium text-[#042f2e] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
