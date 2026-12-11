import {
  AdminTableName,
  AiDecisionRow,
  ApplicationRecord,
  AuthUser,
  CandidateProfileRecord,
  ClientMatchedCandidateRow,
  ClientNotificationRow,
  CompanyInfo,
  InterviewRecord,
  JobDescription,
  LinkedInVerificationResult,
  ParsedResume,
  PublicStatsData,
  UserDriveItem,
  UserGoogleDoc,
  UserInboxEmail,
  UserRole,
} from '../types/ats';
import { safeParseJsonResponse, safeReadJsonOrThrow } from './utils';

export interface WelcomeEmailPreview {
  from: string;
  to: string;
  subject: string;
  body: string;
  sentAt: string;
}

export function clearLegacyClientAuthKeys() {
  try {
    localStorage.removeItem('vantage_auth_session_v1');
    localStorage.removeItem('vantage_auth_users_v1');
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (
        k &&
        (k.startsWith('vantage_pwd_') ||
          k.startsWith('vantage_user_inbox_') ||
          k.startsWith('vantage_user_drive_') ||
          k.startsWith('vantage_user_docs_'))
      ) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchPublicStatsApi(): Promise<{
  connected: boolean;
  stats: PublicStatsData | null;
}> {
  try {
    const res = await fetch('/api/public-stats', { credentials: 'include' });
    if (!res.ok) return { connected: false, stats: null };
    const parsed = await safeParseJsonResponse<{
      connected?: boolean;
      stats?: PublicStatsData | null;
    }>(res);
    if (!parsed.ok) return { connected: false, stats: null };
    return {
      connected: Boolean(parsed.data.connected),
      stats: parsed.data.stats ?? null,
    };
  } catch {
    return { connected: false, stats: null };
  }
}

export async function fetchCatalogApi(): Promise<{
  companies: CompanyInfo[];
  openRoles: Array<{ company: CompanyInfo; jd: JobDescription }>;
} | null> {
  try {
    const res = await fetch('/api/catalog', { credentials: 'include' });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      companies: CompanyInfo[];
      openRoles: Array<{ company: CompanyInfo; jd: JobDescription }>;
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchSessionUser(): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/session', { credentials: 'include' });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{ user?: AuthUser | null }>(res);
    return parsed.ok ? (parsed.data.user ?? null) : null;
  } catch {
    return null;
  }
}

export async function fetchAdminExists(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/admin-exists', { credentials: 'include' });
    if (!res.ok) return false;
    const parsed = await safeParseJsonResponse<{ exists?: boolean }>(res);
    return parsed.ok ? Boolean(parsed.data.exists) : false;
  } catch {
    return false;
  }
}

export async function registerAccountApi(params: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  companyName?: string;
  companyId?: string;
}): Promise<
  | { ok: true; user: AuthUser; welcomeEmail: WelcomeEmailPreview }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const parsed = await safeParseJsonResponse<{
      ok?: boolean;
      user?: AuthUser;
      welcomeEmail?: WelcomeEmailPreview;
      error?: string;
    }>(res);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    const data = parsed.data;
    if (!res.ok || !data.ok || !data.user || !data.welcomeEmail) {
      return { ok: false, error: data.error || 'Registration failed.' };
    }
    return { ok: true, user: data.user, welcomeEmail: data.welcomeEmail };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function loginAccountApi(params: {
  email: string;
  password: string;
  expectedRole?: UserRole;
}): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const parsed = await safeParseJsonResponse<{
      ok?: boolean;
      user?: AuthUser;
      error?: string;
    }>(res);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    const data = parsed.data;
    if (!res.ok || !data.ok || !data.user) {
      return { ok: false, error: data.error || 'Invalid credentials.' };
    }
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function logoutAccountApi(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // ignore
  }
}

export async function fetchUserWorkspaceApi(_userId?: string): Promise<{
  resume: ParsedResume | null;
  profile: CandidateProfileRecord | null;
  applications: ApplicationRecord[];
  interviews: InterviewRecord[];
  bookedSlotsByDate: Record<string, string[]>;
} | null> {
  try {
    const res = await fetch('/api/user/workspace', { credentials: 'include' });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      resume: ParsedResume | null;
      profile: CandidateProfileRecord | null;
      applications: ApplicationRecord[];
      interviews: InterviewRecord[];
      bookedSlotsByDate: Record<string, string[]>;
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function uploadResumeToStorageApi(params: {
  userId?: string;
  fileName: string;
  mimeType: string;
  base64Data?: string;
  resume: ParsedResume;
}): Promise<{ resume: ParsedResume; storedFileId: string }> {
  let storageId: string | undefined;

  if (params.base64Data) {
    try {
      const urlRes = await fetch('/api/user/resume/upload-url', {
        method: 'POST',
        credentials: 'include',
      });
      if (urlRes.ok) {
        const parsedUrl = await safeParseJsonResponse<{ uploadUrl?: string | null }>(urlRes);
        const uploadUrl = parsedUrl.ok ? parsedUrl.data.uploadUrl : null;
        if (uploadUrl) {
          const binaryStr = atob(params.base64Data);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          const uploadResp = await fetch(uploadUrl, {
            method: 'POST',
            headers: {
              'Content-Type': params.mimeType || 'application/octet-stream',
            },
            body: bytes,
          });
          if (uploadResp.ok) {
            const uploadedJson = (await uploadResp.json()) as { storageId?: string };
            if (uploadedJson.storageId) {
              storageId = uploadedJson.storageId;
            }
          }
        }
      }
    } catch {
      // Fallback to server-side upload if direct Convex upload is unavailable
    }
  }

  const res = await fetch('/api/user/upload-resume', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: params.fileName,
      mimeType: params.mimeType,
      ...(storageId ? { storageId } : { base64Data: params.base64Data }),
      resume: params.resume,
    }),
  });
  return safeReadJsonOrThrow<{ resume: ParsedResume; storedFileId: string }>(
    res,
    'Failed to store uploaded resume.'
  );
}

export async function downloadOriginalResumeApi(
  fallbackFileName: string,
  _userId?: string,
  _storedFileId?: string
): Promise<string> {
  const res = await fetch('/api/user/resume/download', { credentials: 'include' });
  if (!res.ok) {
    const parsed = await safeParseJsonResponse<{ error?: string }>(res);
    throw new Error((parsed.ok && parsed.data.error) || 'Unable to download resume file.');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const fileName = match?.[1] || fallbackFileName || 'Resume.pdf';

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return fileName;
}

export async function downloadAdminCandidateResumeApi(
  authId: string,
  fallbackFileName: string
): Promise<string> {
  const res = await fetch(`/api/admin/candidate/${encodeURIComponent(authId)}/resume/download`, {
    credentials: 'include',
  });
  if (!res.ok) {
    const parsed = await safeParseJsonResponse<{ error?: string }>(res);
    throw new Error((parsed.ok && parsed.data.error) || 'Unable to download candidate resume.');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const fileName = match?.[1] || fallbackFileName || 'Resume.pdf';

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return fileName;
}

export async function saveProfileToServerApi(profile: CandidateProfileRecord): Promise<void> {
  await fetch('/api/user/profile', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile }),
  }).catch(() => undefined);
}

export async function fetchProfileForTabApi(
  profileId: string
): Promise<{
  userId: string;
  resume: ParsedResume | null;
  profile: CandidateProfileRecord | null;
} | null> {
  try {
    const res = await fetch(`/api/user/profile/${encodeURIComponent(profileId)}`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      userId: string;
      resume: ParsedResume | null;
      profile: CandidateProfileRecord | null;
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function verifyLinkedInWithInngestApi(params: {
  linkedinUrl: string | null;
  noLinkedIn?: boolean;
  resume: ParsedResume;
  linkedinPdfText?: string;
  linkedinPdfFileName?: string;
}): Promise<LinkedInVerificationResult & { error?: string }> {
  const res = await fetch('/api/inngest/verify-linkedin', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      linkedinUrl: params.linkedinUrl,
      noLinkedIn: params.noLinkedIn,
      resume: {
        name: params.resume.name,
        currentTitle: params.resume.currentTitle,
        skills: params.resume.skills,
        experience: params.resume.experience,
        education: params.resume.education,
      },
      linkedinPdfText: params.linkedinPdfText,
      linkedinPdfFileName: params.linkedinPdfFileName,
    }),
  });
  return safeReadJsonOrThrow<LinkedInVerificationResult & { error?: string }>(
    res,
    'Failed to verify LinkedIn profile.'
  );
}

export async function makeAiDecisionApi(interviewId: string): Promise<{
  ok: boolean;
  decision: AiDecisionRow | null;
}> {
  const res = await fetch('/api/inngest/make-decision', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ interviewId }),
  });
  return safeReadJsonOrThrow<{ ok: boolean; decision: AiDecisionRow | null }>(
    res,
    'Failed to trigger AI decision evaluation.'
  );
}

export async function submitApplicationApi(application: ApplicationRecord): Promise<ApplicationRecord[]> {
  const res = await fetch('/api/user/applications', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ application }),
  });
  const data = await safeReadJsonOrThrow<{ applications: ApplicationRecord[] }>(
    res,
    'Failed to submit application.'
  );
  return data.applications;
}

export async function saveInterviewApi(interview: InterviewRecord): Promise<{
  interviews: InterviewRecord[];
  applications: ApplicationRecord[];
}> {
  const res = await fetch('/api/user/interviews', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ interview }),
  });
  return safeReadJsonOrThrow<{
    interviews: InterviewRecord[];
    applications: ApplicationRecord[];
  }>(res, 'Failed to schedule interview.');
}

export async function patchInterviewApi(
  interviewId: string,
  patch: Partial<InterviewRecord>,
  _userId?: string
): Promise<{
  interviews: InterviewRecord[];
  applications: ApplicationRecord[];
}> {
  const res = await fetch(`/api/user/interviews/${encodeURIComponent(interviewId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ patch }),
  });
  return safeReadJsonOrThrow<{
    interviews: InterviewRecord[];
    applications: ApplicationRecord[];
  }>(res, 'Failed to update interview.');
}

export async function fetchUserImportsApi(): Promise<{
  emails: UserInboxEmail[];
  drive: UserDriveItem[];
  docs: UserGoogleDoc[];
} | null> {
  try {
    const res = await fetch('/api/user/imports', { credentials: 'include' });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      emails: UserInboxEmail[];
      drive: UserDriveItem[];
      docs: UserGoogleDoc[];
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function markUserImportApi(
  kind: 'email' | 'drive' | 'doc',
  itemId: string
): Promise<{
  emails: UserInboxEmail[];
  drive: UserDriveItem[];
  docs: UserGoogleDoc[];
} | null> {
  try {
    const res = await fetch('/api/user/imports/mark', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, itemId }),
    });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      emails: UserInboxEmail[];
      drive: UserDriveItem[];
      docs: UserGoogleDoc[];
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchUserMyDataApi(): Promise<{
  applications: Array<Record<string, unknown>>;
  matches: Array<Record<string, unknown>>;
  interviews: Array<Record<string, unknown>>;
  verification: Array<Record<string, unknown>>;
  aiDecisions?: Array<Record<string, unknown>>;
  activity?: Array<Record<string, unknown>>;
} | null> {
  try {
    const res = await fetch('/api/user/my-data', { credentials: 'include' });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      applications: Array<Record<string, unknown>>;
      matches: Array<Record<string, unknown>>;
      interviews: Array<Record<string, unknown>>;
      verification: Array<Record<string, unknown>>;
      aiDecisions?: Array<Record<string, unknown>>;
      activity?: Array<Record<string, unknown>>;
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchClientApplicationsApi(): Promise<ClientMatchedCandidateRow[]> {
  try {
    const res = await fetch('/api/client/applications', { credentials: 'include' });
    if (!res.ok) return [];
    const parsed = await safeParseJsonResponse<{ applications?: ClientMatchedCandidateRow[] }>(res);
    return parsed.ok ? (parsed.data.applications ?? []) : [];
  } catch {
    return [];
  }
}

export async function fetchClientNotificationsApi(): Promise<ClientNotificationRow[]> {
  try {
    const res = await fetch('/api/client/notifications', { credentials: 'include' });
    if (!res.ok) return [];
    const parsed = await safeParseJsonResponse<{ notifications?: ClientNotificationRow[] }>(res);
    return parsed.ok ? (parsed.data.notifications ?? []) : [];
  } catch {
    return [];
  }
}

export async function markClientNotificationsReadApi(): Promise<ClientNotificationRow[]> {
  try {
    const res = await fetch('/api/client/notifications/read', {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return [];
    const parsed = await safeParseJsonResponse<{ notifications?: ClientNotificationRow[] }>(res);
    return parsed.ok ? (parsed.data.notifications ?? []) : [];
  } catch {
    return [];
  }
}

export interface AdminOverviewAnalyticsPayload {
  range: '7d' | '30d' | '90d' | 'all';
  convexConnected: boolean;
  convexReason?: string;
  kpis: {
    totalUsers: number;
    totalClients: number;
    pendingClients: number;
    activeSessions24h: number;
    resumesUploaded: number;
    verifiedProfiles: number;
    interviewsTotal: number;
    interviewsCompleted: number;
    aiDecisionsTotal: number;
    decisionCounts: {
      Shortlisted: number;
      'Next round': number;
      Rejected: number;
    };
  };
  charts: {
    registrationsSeries: Array<{ date: string; dayKey: string; users: number; clients: number }>;
    loginsSeries: Array<{
      date: string;
      dayKey: string;
      logins: number;
      logouts: number;
      failedLogins: number;
    }>;
    activityHeatmap: number[][];
    funnel: Array<{ stage: string; count: number }>;
    matchScoreHistogram: Array<{ band: string; count: number }>;
    aiDecisionsByCompany: Array<{
      company: string;
      Shortlisted: number;
      NextRound: number;
      Rejected: number;
    }>;
    decisionCounts: {
      Shortlisted: number;
      'Next round': number;
      Rejected: number;
    };
    interviewVsMatchScatter: Array<{
      candidateName: string;
      companyName: string;
      roleTitle: string;
      matchScore: number;
      interviewScore: number;
      decision: string;
    }>;
    verificationBreakdown: Array<{
      source: string;
      Verified: number;
      PartialOrPending: number;
      UnverifiedOrMismatch: number;
    }>;
  };
  liveActivityFeed: Array<Record<string, unknown>>;
  clients: Array<
    AuthUser & {
      registeredAtIst: string;
      lastLoginAtIst: string;
      lastLogoutAtIst: string;
      decidedAtIst: string;
    }
  >;
  candidates: Array<{
    authId: string;
    name: string;
    email: string;
    currentTitle: string;
    resumeUploaded: boolean;
    resumeFileName: string;
    skillsCount: number;
    bestMatchScore: number | null;
    bestMatchCompany: string;
    applicationsCount: number;
    linkedinStatus: string;
    githubStatus: string;
    verdict: string;
    latestInterviewScore: number | null;
    latestInterviewStatus: string;
    latestAiDecision: 'Shortlisted' | 'Next round' | 'Rejected' | null;
    latestAiDecisionReason: string | null;
    registeredAtIst: string;
    lastLoginAtIst: string;
  }>;
  sessions: Array<{
    sessionId: string;
    authId: string;
    name: string;
    email: string;
    role: UserRole;
    companyName: string;
    status: 'Active' | 'Ended';
    loginAtMs: number;
    loginAtIst: string;
    logoutAtIst: string;
    durationSec: number | null;
    dayName: string;
    failedAttempts: number;
    ip: string;
  }>;
  activity: Array<Record<string, unknown>>;
  interviews: Array<{
    id: string;
    userId: string;
    candidateName: string;
    candidateEmail: string;
    companyId: string;
    companyName: string;
    roleTitle: string;
    mode: string;
    scheduledDate: string;
    startTime: string;
    scheduledAtIst: string;
    status: string;
    overallScore: number | null;
    recommendation: string | null;
    aiDecision: 'Shortlisted' | 'Next round' | 'Rejected' | null;
    createdAtIst: string;
  }>;
  aiDecisions: AiDecisionRow[];
  authEvents: Array<Record<string, unknown>>;
  companies: Array<
    CompanyInfo & {
      matchedCount: number;
      appliedCount: number;
      interviewCount: number;
      shortlistedCount: number;
      jds: Array<JobDescription & { isCustom?: boolean }>;
    }
  >;
  roles: Array<
    JobDescription & {
      companyId: string;
      companyName: string;
      isCustom?: boolean;
    }
  >;
  rulesConfig: {
    rulesVersion: string;
    thresholds: Record<string, number>;
    nextRoundSequence: string[];
    rulesSummary: string[];
  };
  users: AuthUser[];
  applications: ApplicationRecord[];
}

export async function fetchAdminOverviewAnalyticsApi(
  range: '7d' | '30d' | '90d' | 'all' = '30d'
): Promise<AdminOverviewAnalyticsPayload | null> {
  try {
    const res = await fetch(`/api/admin/overview?range=${encodeURIComponent(range)}`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<AdminOverviewAnalyticsPayload>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchAdminOverviewApi(): Promise<{
  users: AuthUser[];
  applications: ApplicationRecord[];
  interviews?: Array<{
    id: string;
    userId: string;
    companyId: string;
    companyName: string;
    roleTitle: string;
    scheduledDate: string;
    startTime: string;
    mode: string;
    status: string;
    overallScore?: number;
    recommendation?: string;
  }>;
}> {
  try {
    const res = await fetch('/api/admin/overview', { credentials: 'include' });
    if (!res.ok) return { users: [], applications: [], interviews: [] };
    const parsed = await safeParseJsonResponse<{
      users: AuthUser[];
      applications: ApplicationRecord[];
      interviews?: Array<{
        id: string;
        userId: string;
        companyId: string;
        companyName: string;
        roleTitle: string;
        scheduledDate: string;
        startTime: string;
        mode: string;
        status: string;
        overallScore?: number;
        recommendation?: string;
      }>;
    }>(res);
    return parsed.ok ? parsed.data : { users: [], applications: [], interviews: [] };
  } catch {
    return { users: [], applications: [], interviews: [] };
  }
}

export interface AdminCandidateDetailPayload {
  user: AuthUser;
  registeredAtIst: string;
  lastLoginAtIst: string;
  lastLogoutAtIst: string;
  resume: ParsedResume | null;
  profile: CandidateProfileRecord | null;
  matches: Array<Record<string, unknown>>;
  applications: ApplicationRecord[];
  verificationReports: Array<Record<string, unknown>>;
  interviews: Array<InterviewRecord & { scheduledAtIst: string; createdAtIst: string }>;
  aiDecisions: AiDecisionRow[];
  activity: Array<Record<string, unknown>>;
  authEvents: Array<Record<string, unknown>>;
}

export async function fetchAdminCandidateDetailApi(
  authId: string
): Promise<AdminCandidateDetailPayload | null> {
  try {
    const res = await fetch(`/api/admin/candidate/${encodeURIComponent(authId)}`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<AdminCandidateDetailPayload>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchAdminInterviewDetailApi(id: string): Promise<{
  interview: (InterviewRecord & {
    candidateName: string;
    candidateEmail: string;
    scheduledAtIst: string;
  }) | null;
} | null> {
  try {
    const res = await fetch(`/api/admin/interviews/${encodeURIComponent(id)}`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      interview: (InterviewRecord & {
        candidateName: string;
        candidateEmail: string;
        scheduledAtIst: string;
      }) | null;
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function addAdminCustomRoleApi(payload: {
  companyId: string;
  title: string;
  department: string;
  location: string;
  workMode: JobDescription['workMode'];
  employmentType: JobDescription['employmentType'];
  experienceRange: string;
  minYears: number;
  minMatchScore: number;
  requiredSkills: string[];
  preferredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  summary: string;
}): Promise<{
  ok: boolean;
  error?: string;
  role?: JobDescription;
  catalog?: {
    companies: CompanyInfo[];
    openRoles: Array<{ company: CompanyInfo; jd: JobDescription }>;
  };
}> {
  const res = await fetch('/api/admin/roles', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const parsed = await safeParseJsonResponse<{
    ok?: boolean;
    error?: string;
    role?: JobDescription;
    catalog?: {
      companies: CompanyInfo[];
      openRoles: Array<{ company: CompanyInfo; jd: JobDescription }>;
    };
  }>(res);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  if (!res.ok || !parsed.data.ok) {
    return { ok: false, error: parsed.data.error || 'Failed to add custom role.' };
  }
  return { ok: true, role: parsed.data.role, catalog: parsed.data.catalog };
}

export async function signOutAllSessionsApi(): Promise<{
  ok: boolean;
  revokedAtIst?: string;
  error?: string;
}> {
  const res = await fetch('/api/admin/signout-all', {
    method: 'POST',
    credentials: 'include',
  });
  const parsed = await safeParseJsonResponse<{
    ok?: boolean;
    revokedAtIst?: string;
    error?: string;
  }>(res);
  if (!parsed.ok || !res.ok) {
    return { ok: false, error: (parsed.ok && parsed.data.error) || 'Failed to revoke sessions.' };
  }
  return { ok: true, revokedAtIst: parsed.data.revokedAtIst };
}

export async function fetchAdminDataExplorerApi(table: AdminTableName): Promise<{
  table: AdminTableName;
  counts: Record<AdminTableName, number>;
  rows: Array<Record<string, unknown>>;
  convexConnected?: boolean;
} | null> {
  try {
    const res = await fetch(`/api/admin/data?table=${encodeURIComponent(table)}`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{
      table: AdminTableName;
      counts: Record<AdminTableName, number>;
      rows: Array<Record<string, unknown>>;
      convexConnected?: boolean;
    }>(res);
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function approveClientAccountApi(
  clientId: string,
  note?: string
): Promise<AuthUser[]> {
  try {
    const res = await fetch('/api/admin/approve-client', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, note }),
    });
    if (!res.ok) return [];
    const parsed = await safeParseJsonResponse<{ users?: AuthUser[] }>(res);
    return parsed.ok ? (parsed.data.users ?? []) : [];
  } catch {
    return [];
  }
}

export async function rejectClientAccountApi(
  clientId: string,
  reason = 'Rejected by administrator'
): Promise<AuthUser[]> {
  try {
    const res = await fetch('/api/admin/reject-client', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, reason }),
    });
    if (!res.ok) return [];
    const parsed = await safeParseJsonResponse<{ users?: AuthUser[] }>(res);
    return parsed.ok ? (parsed.data.users ?? []) : [];
  } catch {
    return [];
  }
}

export async function rejectClientAccountWithResultApi(
  clientId: string,
  reason: string
): Promise<{ ok: boolean; users: AuthUser[]; error?: string }> {
  try {
    const res = await fetch('/api/admin/reject-client', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, reason }),
    });
    const parsed = await safeParseJsonResponse<{ users?: AuthUser[]; error?: string }>(res);
    if (!parsed.ok) return { ok: false, users: [], error: parsed.error };
    if (!res.ok) return { ok: false, users: [], error: parsed.data.error || 'Rejection failed.' };
    return { ok: true, users: parsed.data.users ?? [] };
  } catch {
    return { ok: false, users: [], error: 'Unable to reach server.' };
  }
}
