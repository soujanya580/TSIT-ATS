import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import {
  ALL_OPEN_ROLES,
  HIRING_COMPANIES,
  findCompanyByIdOrName,
} from './src/data/companies';
import {
  DECISION_THRESHOLDS,
  RULES_VERSION,
  evaluateDecisionRule,
  validatePersonalLinkedInUrl,
} from './shared/decisionRules';
import type {
  ActivityLogRow,
  AdminTableName,
  AiDecisionRow,
  ApplicationRecord,
  AuthEventRow,
  AuthUser,
  CandidateProfileRecord,
  ClientMatchedCandidateRow,
  ClientNotificationRow,
  CompanyInfo,
  InterviewRecord,
  JobDescription,
  LinkedInVerificationStatus,
  MatchResultRow,
  ParsedResume,
  PublicStatsData,
  UserDriveItem,
  UserGoogleDoc,
  UserInboxEmail,
  UserRole,
  VerificationReportRow,
} from './src/types/ats';
import {
  formatIstDateTime,
  getConvexHealthStatus,
  maskSensitiveRecord,
  mutationFromConvex,
  queryFromConvex,
  syncMutationToConvex,
  toTimestampBundle,
} from './serverConvexSync';
import {
  auth,
  countBetterAuthAdmins,
  ensureAuthReady,
  findBetterAuthUserByEmail,
  getAllowedOriginsAndHosts,
  getBetterAuthSessionFromRequest,
  listAllBetterAuthUsers,
  loginContextStorage,
  mapBetterAuthUserToAuthUser,
  registerContextStorage,
  revokeAllBetterAuthSessions,
  rewriteAdminCookieMaxAge,
  setAuthEventHooks,
  updateBetterAuthUserApproval,
  type AuthSessionRecord,
  type BetterAuthUserRecord,
} from './src/server/auth';

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = path.resolve(process.cwd(), '.vantage-data');
const FILES_DIR = path.resolve(DATA_DIR, 'files');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');

interface StoredUser extends AuthUser {}

interface StoredFileMeta {
  id: string;
  userId: string;
  originalName: string;
  mimeType: string;
  diskName?: string;
  storageId?: string;
  sizeBytes: number;
  uploadedAt: string;
}

interface StoredGitHubCacheRow {
  username: string;
  authId: string;
  profileUrl?: string;
  status: string;
  publicRepos: number;
  totalContributions: number;
  coveragePercent: number;
  fetchedAt: string;
  fetchedAtMs: number;
  fetchedAtIst: string;
}

interface StoredLinkedInProfileRow {
  authId: string;
  profileUrl: string;
  handle?: string;
  status: string;
  nameSlugMatch: boolean;
  pdfUploaded?: boolean;
  verifiedAt: string;
  verifiedAtMs: number;
  verifiedAtIst: string;
}

interface StoreShape {
  users: StoredUser[];
  resumesByUser: Record<string, ParsedResume>;
  filesMeta: Record<string, StoredFileMeta>;
  profilesByUser: Record<string, CandidateProfileRecord>;
  applications: ApplicationRecord[];
  interviews: InterviewRecord[];
  authEvents: AuthEventRow[];
  matchResults: MatchResultRow[];
  verificationReports: VerificationReportRow[];
  aiDecisions: AiDecisionRow[];
  clientNotifications: ClientNotificationRow[];
  activityLog: ActivityLogRow[];
  customRoles: JobDescription[];
  loginFailuresByKey: Record<string, number[]>;
  mailByUser: Record<string, UserInboxEmail[]>;
  driveByUser: Record<string, UserDriveItem[]>;
  docsByUser: Record<string, UserGoogleDoc[]>;
  githubCacheByUser: Record<string, StoredGitHubCacheRow>;
  linkedinProfilesByUser: Record<string, StoredLinkedInProfileRow>;
}

function createEmptyStore(): StoreShape {
  return {
    users: [],
    resumesByUser: {},
    filesMeta: {},
    profilesByUser: {},
    applications: [],
    interviews: [],
    authEvents: [],
    matchResults: [],
    verificationReports: [],
    aiDecisions: [],
    clientNotifications: [],
    activityLog: [],
    customRoles: [],
    loginFailuresByKey: {},
    mailByUser: {},
    driveByUser: {},
    docsByUser: {},
    githubCacheByUser: {},
    linkedinProfilesByUser: {},
  };
}

function ensureLocalDirs() {
  if (IS_VERCEL) return;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILES_DIR)) fs.mkdirSync(FILES_DIR, { recursive: true });
}

function normalizeVerificationReports(rawRows: unknown[]): VerificationReportRow[] {
  const out: VerificationReportRow[] = [];
  for (const item of rawRows) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (
      rec.source === 'github' ||
      rec.source === 'linkedin' ||
      rec.source === 'portfolio'
    ) {
      if (rec.source === 'linkedin') {
        const liRow = rec as unknown as VerificationReportRow;
        if ((liRow.status as string) === 'Link provided, content not verified') {
          out.push({
            ...liRow,
            status: 'Verified',
            reason: liRow.reason || 'Personal LinkedIn profile URL verified.',
          });
          continue;
        }
      }
      out.push(rec as unknown as VerificationReportRow);
      continue;
    }

    const authId = typeof rec.authId === 'string' ? rec.authId : '';
    const candidateId =
      typeof rec.candidateId === 'string'
        ? rec.candidateId
        : authId
        ? `cand_${authId}`
        : 'cand_legacy';
    const candidateName =
      typeof rec.candidateName === 'string' ? rec.candidateName : 'Candidate';
    const checkedAt =
      typeof rec.verifiedAt === 'string'
        ? rec.verifiedAt
        : typeof rec.checkedAt === 'string'
        ? rec.checkedAt
        : new Date().toISOString();
    const ts = toTimestampBundle(checkedAt);

    const ghUsername = typeof rec.githubUsername === 'string' ? rec.githubUsername : '';
    const ghRawStatus = typeof rec.githubStatus === 'string' ? rec.githubStatus : '';
    const ghCov =
      typeof rec.githubCoveragePercent === 'number' ? rec.githubCoveragePercent : 0;
    out.push({
      id: `vrep_${authId || candidateId}_github`,
      reportId: `vrep_${authId || candidateId}_github`,
      candidateId,
      authId,
      candidateName,
      source: 'github',
      url: ghUsername ? `https://github.com/${ghUsername}` : undefined,
      status: ghRawStatus === 'verified' ? 'Verified' : ghUsername ? 'Link found not checked' : 'Unverifiable',
      evidence: ghUsername ? `@${ghUsername} (${ghCov}% coverage)` : 'No GitHub URL found.',
      reason:
        ghRawStatus === 'verified'
          ? `GitHub profile verified (${ghCov}% skill coverage).`
          : 'GitHub profile requires verification.',
      coveragePercent: ghCov,
      checkedAt: ts.iso,
      checkedAtMs: ts.ms,
      checkedAtIst: ts.ist,
    });

    const liUrl = typeof rec.linkedinUrl === 'string' ? rec.linkedinUrl : undefined;
    const liValidation = liUrl
      ? validatePersonalLinkedInUrl(liUrl)
      : { ok: false, normalizedUrl: null, slug: null, error: undefined };
    out.push({
      id: `vrep_${authId || candidateId}_linkedin`,
      reportId: `vrep_${authId || candidateId}_linkedin`,
      candidateId,
      authId,
      candidateName,
      source: 'linkedin',
      url: liValidation.normalizedUrl || liUrl,
      status: liValidation.ok ? 'Verified' : liUrl ? 'Invalid link' : 'Not provided',
      evidence: liValidation.normalizedUrl || liUrl || 'No LinkedIn URL provided.',
      reason: liValidation.ok
        ? 'Personal LinkedIn URL verified.'
        : liUrl
        ? liValidation.error || 'Only personal linkedin.com/in/ links are accepted.'
        : 'LinkedIn URL not provided.',
      checkedAt: ts.iso,
      checkedAtMs: ts.ms,
      checkedAtIst: ts.ist,
    });

    const pfUrl = typeof rec.portfolioUrl === 'string' ? rec.portfolioUrl : undefined;
    const pfRawStatus = typeof rec.portfolioStatus === 'string' ? rec.portfolioStatus : '';
    out.push({
      id: `vrep_${authId || candidateId}_portfolio`,
      reportId: `vrep_${authId || candidateId}_portfolio`,
      candidateId,
      authId,
      candidateName,
      source: 'portfolio',
      url: pfUrl,
      status:
        pfRawStatus === 'reachable'
          ? 'Verified'
          : pfUrl
          ? 'Link found not checked'
          : 'Not provided',
      evidence: pfUrl ? `${pfUrl} (${pfRawStatus || 'recorded'})` : 'No portfolio URL provided.',
      reason:
        pfRawStatus === 'reachable'
          ? 'Portfolio URL reachable.'
          : pfUrl
          ? 'Portfolio link recorded; external check restricted.'
          : 'No portfolio URL provided.',
      checkedAt: ts.iso,
      checkedAtMs: ts.ms,
      checkedAtIst: ts.ist,
    });
  }
  return out;
}

function readLocalStoreFile(): StoreShape {
  if (IS_VERCEL) {
    return createEmptyStore();
  }
  ensureLocalDirs();
  try {
    if (!fs.existsSync(STORE_FILE)) {
      return createEmptyStore();
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      resumesByUser: parsed.resumesByUser && typeof parsed.resumesByUser === 'object' ? parsed.resumesByUser : {},
      filesMeta: parsed.filesMeta && typeof parsed.filesMeta === 'object' ? parsed.filesMeta : {},
      profilesByUser: parsed.profilesByUser && typeof parsed.profilesByUser === 'object' ? parsed.profilesByUser : {},
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
      interviews: Array.isArray(parsed.interviews) ? parsed.interviews : [],
      authEvents: Array.isArray(parsed.authEvents) ? parsed.authEvents : [],
      matchResults: Array.isArray(parsed.matchResults) ? parsed.matchResults : [],
      verificationReports: Array.isArray(parsed.verificationReports)
        ? normalizeVerificationReports(parsed.verificationReports)
        : [],
      aiDecisions: Array.isArray(parsed.aiDecisions) ? parsed.aiDecisions : [],
      clientNotifications: Array.isArray(parsed.clientNotifications) ? parsed.clientNotifications : [],
      activityLog: Array.isArray(parsed.activityLog) ? parsed.activityLog : [],
      customRoles: Array.isArray(parsed.customRoles) ? parsed.customRoles : [],
      loginFailuresByKey:
        parsed.loginFailuresByKey && typeof parsed.loginFailuresByKey === 'object'
          ? parsed.loginFailuresByKey
          : {},
      mailByUser: parsed.mailByUser && typeof parsed.mailByUser === 'object' ? parsed.mailByUser : {},
      driveByUser: parsed.driveByUser && typeof parsed.driveByUser === 'object' ? parsed.driveByUser : {},
      docsByUser: parsed.docsByUser && typeof parsed.docsByUser === 'object' ? parsed.docsByUser : {},
      githubCacheByUser:
        parsed.githubCacheByUser && typeof parsed.githubCacheByUser === 'object'
          ? parsed.githubCacheByUser
          : {},
      linkedinProfilesByUser:
        parsed.linkedinProfilesByUser && typeof parsed.linkedinProfilesByUser === 'object'
          ? parsed.linkedinProfilesByUser
          : {},
    };
  } catch {
    return createEmptyStore();
  }
}

function writeLocalStoreFile(store: StoreShape) {
  if (IS_VERCEL) return;
  ensureLocalDirs();
  // Strip any legacy password fields before writing store.json
  const sanitizedUsers = store.users.map((u) => toPublicUser(u));
  fs.writeFileSync(STORE_FILE, JSON.stringify({ ...store, users: sanitizedUsers }, null, 2), 'utf8');
}

interface ConvexSnapshotPayload {
  profiles?: Array<Record<string, unknown>>;
  candidates?: Array<Record<string, unknown>>;
  applications?: Array<Record<string, unknown>>;
  matchResults?: Array<Record<string, unknown>>;
  interviews?: Array<Record<string, unknown>>;
  verificationReports?: Array<Record<string, unknown>>;
  aiDecisions?: Array<Record<string, unknown>>;
  clientNotifications?: Array<Record<string, unknown>>;
  activityLog?: Array<Record<string, unknown>>;
  authEvents?: Array<Record<string, unknown>>;
  jobs?: Array<Record<string, unknown>>;
  mail?: Array<Record<string, unknown>>;
  drive?: Array<Record<string, unknown>>;
  docs?: Array<Record<string, unknown>>;
  githubCache?: Array<Record<string, unknown>>;
  linkedinProfiles?: Array<Record<string, unknown>>;
}

function safeJsonParse<T>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function hydrateStoreFromConvexAndAuth(): Promise<StoreShape> {
  const store = createEmptyStore();
  const [snapshot, authUsers] = await Promise.all([
    queryFromConvex<ConvexSnapshotPayload>('ats:getServerStoreSnapshot', {}),
    listAllBetterAuthUsers().catch(() => [] as BetterAuthUserRecord[]),
  ]);

  const profileByAuthId = new Map<string, Record<string, unknown>>();
  for (const p of snapshot?.profiles || []) {
    if (typeof p.authId === 'string') {
      profileByAuthId.set(p.authId, p);
    }
  }

  // Merge Better Auth users + Convex profiles metadata
  const seenAuthIds = new Set<string>();
  for (const baUser of authUsers) {
    seenAuthIds.add(baUser.id);
    const prof = profileByAuthId.get(baUser.id);
    const mapped = mapBetterAuthUserToAuthUser(baUser, {
      companyId: (prof?.companyId as string | undefined) || undefined,
      companyName: (prof?.companyName as string | undefined) || undefined,
      decisionReason: (prof?.decisionReason as string | undefined) || undefined,
      decidedBy: (prof?.decidedBy as string | undefined) || undefined,
      decidedAt: (prof?.decidedAt as string | undefined) || undefined,
      lastLoginAt: (prof?.lastLoginAt as string | undefined) || undefined,
      lastLogoutAt: (prof?.lastLogoutAt as string | undefined) || undefined,
      loginCount: typeof prof?.loginCount === 'number' ? prof.loginCount : 0,
    });
    if (prof && typeof prof.approvalStatus === 'string') {
      mapped.approvalStatus = prof.approvalStatus as AuthUser['approvalStatus'];
      mapped.approved = Boolean(prof.approved);
    }
    store.users.push(mapped);
  }

  for (const p of snapshot?.profiles || []) {
    const authId = typeof p.authId === 'string' ? p.authId : '';
    if (!authId || seenAuthIds.has(authId)) continue;
    const role: UserRole = p.role === 'admin' || p.role === 'client' ? p.role : 'user';
    store.users.push({
      id: authId,
      name: typeof p.name === 'string' ? p.name : 'User',
      email: typeof p.email === 'string' ? p.email : '',
      role,
      companyId: typeof p.companyId === 'string' ? p.companyId : undefined,
      companyName: typeof p.companyName === 'string' ? p.companyName : undefined,
      approved: Boolean(p.approved),
      approvalStatus: (p.approvalStatus as AuthUser['approvalStatus']) || (p.approved ? 'approved' : 'pending'),
      decisionReason: typeof p.decisionReason === 'string' ? p.decisionReason : undefined,
      decidedBy: typeof p.decidedBy === 'string' ? p.decidedBy : undefined,
      decidedAt: typeof p.decidedAt === 'string' ? p.decidedAt : undefined,
      createdAt: typeof p.registeredAt === 'string' ? p.registeredAt : new Date().toISOString(),
      lastLoginAt: typeof p.lastLoginAt === 'string' ? p.lastLoginAt : undefined,
      lastLogoutAt: typeof p.lastLogoutAt === 'string' ? p.lastLogoutAt : undefined,
      loginCount: typeof p.loginCount === 'number' ? p.loginCount : 0,
    });
  }

  for (const c of snapshot?.candidates || []) {
    const authId = typeof c.authId === 'string' ? c.authId : '';
    if (!authId) continue;
    const parsedResume = safeJsonParse<ParsedResume>(c.resumeJson);
    const storageId = typeof c.storageId === 'string' ? c.storageId : undefined;
    if (parsedResume) {
      store.resumesByUser[authId] = {
        ...parsedResume,
        storedFileId: storageId || parsedResume.storedFileId,
        sourceMimeType:
          (typeof c.resumeMimeType === 'string' ? c.resumeMimeType : undefined) ||
          parsedResume.sourceMimeType,
      };
    } else {
      store.resumesByUser[authId] = {
        name: (c.name as string) || null,
        email: (c.email as string) || null,
        phone: null,
        location: null,
        currentTitle: (c.currentTitle as string) || null,
        summary: null,
        yearsOfExperience: typeof c.yearsOfExperience === 'number' ? c.yearsOfExperience : null,
        links: {
          github: (c.githubUrl as string) || null,
          linkedin: (c.linkedinUrl as string) || null,
          portfolio: (c.portfolioUrl as string) || null,
          other: [],
        },
        skills: Array.isArray(c.skills) ? (c.skills as string[]) : [],
        experience: [],
        education: [],
        projects: [],
        certifications: [],
        rawText: '',
        sourceFileName: (c.sourceFileName as string) || 'resume.pdf',
        sourceMimeType: typeof c.resumeMimeType === 'string' ? c.resumeMimeType : 'application/pdf',
        storedFileId: storageId,
        candidateId: typeof c.candidateId === 'string' ? c.candidateId : undefined,
        parsedAt: typeof c.parsedAt === 'string' ? c.parsedAt : new Date().toISOString(),
        usedOcr: false,
      };
    }
    if (storageId) {
      store.filesMeta[storageId] = {
        id: storageId,
        userId: authId,
        originalName: (c.sourceFileName as string) || 'resume.pdf',
        mimeType: (c.resumeMimeType as string) || 'application/octet-stream',
        storageId,
        sizeBytes: typeof c.resumeSizeBytes === 'number' ? c.resumeSizeBytes : 0,
        uploadedAt: (c.parsedAt as string) || new Date().toISOString(),
      };
    }
    const parsedProf = safeJsonParse<CandidateProfileRecord>(c.profileJson);
    if (parsedProf) {
      store.profilesByUser[authId] = parsedProf;
    }
  }

  for (const a of snapshot?.applications || []) {
    store.applications.push({
      id: (a.applicationId as string) || String(a._id || ''),
      userId: (a.userAuthId as string) || (a.authId as string) || '',
      candidateName: (a.candidateName as string) || 'Candidate',
      candidateEmail: (a.candidateEmail as string) || '',
      companyId: (a.companyId as string) || '',
      companyName: (a.companyName as string) || '',
      jdId: (a.jobId as string) || undefined,
      roleTitle: (a.roleTitle as string) || '',
      matchScore: Number(a.matchScore || 0),
      requiredThreshold: typeof a.requiredThreshold === 'number' ? a.requiredThreshold : undefined,
      verdict: (a.verdict as ApplicationRecord['verdict']) || 'Partially verified',
      status: (a.status as ApplicationRecord['status']) || 'Applied',
      interviewId: (a.interviewId as string) || undefined,
      interviewScore: typeof a.interviewScore === 'number' ? a.interviewScore : undefined,
      interviewRecommendation: (a.interviewRecommendation as string) || undefined,
      aiDecisionId: (a.aiDecisionId as string) || undefined,
      aiDecision: (a.aiDecision as ApplicationRecord['aiDecision']) || undefined,
      aiDecisionReason: (a.aiDecisionReason as string) || undefined,
      nextRound: (a.nextRound as string) || undefined,
      nextRoundAtIst: (a.nextRoundAtIst as string) || undefined,
      appliedAt: (a.appliedAt as string) || new Date().toISOString(),
      skills: Array.isArray(a.skills) ? (a.skills as string[]) : [],
    });
  }
  store.applications.sort((a, b) => new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime());

  for (const m of snapshot?.matchResults || []) {
    store.matchResults.push({
      id: (m.matchId as string) || String(m._id || ''),
      matchId: (m.matchId as string) || undefined,
      candidateId: (m.candidateId as string) || '',
      userAuthId: (m.userAuthId as string) || (m.authId as string) || '',
      authId: (m.authId as string) || '',
      candidateName: (m.candidateName as string) || 'Candidate',
      candidateEmail: (m.candidateEmail as string) || '',
      companyId: (m.companyId as string) || '',
      companyName: (m.companyName as string) || '',
      jobId: (m.jobId as string) || '',
      jdId: (m.jobId as string) || '',
      roleTitle: (m.roleTitle as string) || '',
      score: Number(m.score || 0),
      threshold: Number(m.threshold || 75),
      minMatchScore: Number(m.threshold || 75),
      matched: Boolean(m.matched),
      matchedSkills: Array.isArray(m.matchedSkills) ? (m.matchedSkills as string[]) : [],
      missingSkills: Array.isArray(m.missingSkills) ? (m.missingSkills as string[]) : [],
      reason: (m.reason as string) || undefined,
      aiSummary: (m.aiSummary as string) || undefined,
      evaluatedAt: (m.evaluatedAt as string) || new Date().toISOString(),
      evaluatedAtMs: Number(m.evaluatedAtMs || Date.now()),
      evaluatedAtIst: (m.evaluatedAtIst as string) || formatIstDateTime(),
      createdAt: (m.evaluatedAt as string) || new Date().toISOString(),
      createdAtIst: (m.evaluatedAtIst as string) || formatIstDateTime(),
    });
  }

  for (const iv of snapshot?.interviews || []) {
    const report = safeJsonParse<InterviewRecord['report']>(iv.reportJson);
    const questions = safeJsonParse<InterviewRecord['questions']>(iv.questionsJson) || [];
    const transcript = safeJsonParse<InterviewRecord['transcript']>(iv.transcriptJson) || [];
    const checklist = safeJsonParse<InterviewRecord['checklist']>(iv.checklistJson) || {
      camera: true,
      microphone: true,
      quietPlace: true,
      resumeReady: true,
    };
    store.interviews.push({
      id: (iv.interviewId as string) || String(iv._id || ''),
      applicationId: (iv.applicationId as string) || undefined,
      userId: (iv.userAuthId as string) || (iv.authId as string) || '',
      companyId: (iv.companyId as string) || '',
      companyName: (iv.companyName as string) || '',
      roleTitle: (iv.roleTitle as string) || '',
      requiredSkills: Array.isArray(iv.requiredSkills) ? (iv.requiredSkills as string[]) : [],
      jdSummary: (iv.jdSummary as string) || '',
      scheduledDate: (iv.scheduledDate as string) || '',
      startTime: (iv.startTime as string) || '',
      endTime: (iv.endTime as string) || '',
      timeZone: (iv.timeZone as string) || 'Asia/Kolkata',
      scheduledFor: (iv.scheduledAt as string) || new Date().toISOString(),
      durationMinutes: Number(iv.durationMin || 25),
      mode: (iv.mode as InterviewRecord['mode']) || 'Mixed',
      interviewerName: (iv.interviewerName as string) || 'Mastra AI Interviewer',
      status: (iv.status as InterviewRecord['status']) || 'Scheduled',
      startedAt: (iv.startedAt as string) || undefined,
      endedAt: (iv.endedAt as string) || undefined,
      checklist,
      questions,
      transcript,
      report,
      recordingConsent: Boolean(iv.recordingConsent),
      createdAt: (iv.createdAt as string) || new Date().toISOString(),
    });
  }
  store.interviews.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  store.verificationReports = normalizeVerificationReports(snapshot?.verificationReports || []);

  for (const d of snapshot?.aiDecisions || []) {
    store.aiDecisions.push({
      id: (d.decisionId as string) || String(d._id || ''),
      decisionId: (d.decisionId as string) || String(d._id || ''),
      applicationId: (d.applicationId as string) || undefined,
      interviewId: (d.interviewId as string) || undefined,
      candidateId: (d.candidateId as string) || '',
      authId: (d.authId as string) || '',
      candidateName: (d.candidateName as string) || 'Candidate',
      candidateEmail: (d.candidateEmail as string) || '',
      companyId: (d.companyId as string) || '',
      companyName: (d.companyName as string) || '',
      roleTitle: (d.roleTitle as string) || '',
      matchScore: Number(d.matchScore || 0),
      threshold: Number(d.threshold || 75),
      interviewScore: typeof d.interviewScore === 'number' ? d.interviewScore : undefined,
      interviewStatus: (d.interviewStatus as string) || undefined,
      linkedinStatus: (d.linkedinStatus as string) || undefined,
      githubStatus: (d.githubStatus as string) || undefined,
      portfolioStatus: (d.portfolioStatus as string) || undefined,
      decision: (d.decision as AiDecisionRow['decision']) || 'Next round',
      nextRound: (d.nextRound as string) || undefined,
      nextRoundAt: (d.nextRoundAt as string) || undefined,
      nextRoundAtIst: (d.nextRoundAtIst as string) || undefined,
      reason: (d.reason as string) || '',
      matchedRule: (d.matchedRule as string) || '',
      rulesVersion: (d.rulesVersion as string) || RULES_VERSION,
      decidedAt: (d.decidedAt as string) || new Date().toISOString(),
      decidedAtMs: Number(d.decidedAtMs || Date.now()),
      decidedAtIst: (d.decidedAtIst as string) || formatIstDateTime(),
      decidedByAgent: 'Mastra AI',
    });
  }
  store.aiDecisions.sort((a, b) => b.decidedAtMs - a.decidedAtMs);

  for (const n of snapshot?.clientNotifications || []) {
    store.clientNotifications.push({
      id: (n.notificationId as string) || String(n._id || ''),
      notificationId: (n.notificationId as string) || String(n._id || ''),
      companyId: (n.companyId as string) || '',
      companyName: (n.companyName as string) || '',
      authId: (n.authId as string) || '',
      candidateName: (n.candidateName as string) || 'Candidate',
      roleTitle: (n.roleTitle as string) || '',
      decision: (n.decision as ClientNotificationRow['decision']) || 'Next round',
      nextRound: (n.nextRound as string) || undefined,
      nextRoundAtIst: (n.nextRoundAtIst as string) || undefined,
      reason: (n.reason as string) || '',
      read: Boolean(n.read),
      createdAt: (n.createdAt as string) || new Date().toISOString(),
      createdAtMs: Number(n.createdAtMs || Date.now()),
      createdAtIst: (n.createdAtIst as string) || formatIstDateTime(),
    });
  }
  store.clientNotifications.sort((a, b) => b.createdAtMs - a.createdAtMs);

  for (const act of snapshot?.activityLog || []) {
    store.activityLog.push({
      id: (act.logId as string) || String(act._id || ''),
      logId: (act.logId as string) || undefined,
      actorAuthId: (act.actorAuthId as string) || '',
      authId: (act.authId as string) || '',
      actorName: (act.actorName as string) || 'System',
      actorRole: (act.actorRole as UserRole) || 'user',
      action: (act.action as string) || '',
      entityType: (act.entityType as string) || '',
      entityId: (act.entityId as string) || undefined,
      companyName: (act.companyName as string) || undefined,
      details: (act.details as string) || '',
      summary: (act.details as string) || '',
      at: (act.at as string) || new Date().toISOString(),
      atMs: Number(act.atMs || Date.now()),
      atIst: (act.atIst as string) || formatIstDateTime(),
      createdAt: (act.at as string) || new Date().toISOString(),
      createdAtIst: (act.atIst as string) || formatIstDateTime(),
    });
  }
  store.activityLog.sort((a, b) => b.atMs - a.atMs);

  for (const evt of snapshot?.authEvents || []) {
    const evRow: AuthEventRow = {
      id: (evt.eventId as string) || String(evt._id || ''),
      authId: (evt.authId as string) || '',
      role: (evt.role as UserRole) || 'user',
      name: (evt.name as string) || undefined,
      email: (evt.email as string) || '',
      companyId: (evt.companyId as string) || undefined,
      companyName: (evt.companyName as string) || undefined,
      event: (evt.event as AuthEventRow['event']) || 'login',
      eventType: (evt.eventType as AuthEventRow['eventType']) || 'login',
      at: (evt.at as string) || new Date().toISOString(),
      atMs: Number(evt.atMs || Date.now()),
      atIst: (evt.atIst as string) || formatIstDateTime(),
      ip: (evt.ip as string) || undefined,
      userAgent: (evt.userAgent as string) || undefined,
      sessionId: (evt.sessionId as string) || undefined,
      sessionDurationMs: typeof evt.sessionDurationMs === 'number' ? evt.sessionDurationMs : undefined,
      details: (evt.details as string) || undefined,
      createdAt: (evt.at as string) || new Date().toISOString(),
      createdAtIst: (evt.atIst as string) || formatIstDateTime(),
    };
    store.authEvents.push(evRow);

    if (evRow.event === 'login_failed' && evRow.email) {
      const key = `email:${evRow.email.toLowerCase()}`;
      if (!store.loginFailuresByKey[key]) store.loginFailuresByKey[key] = [];
      store.loginFailuresByKey[key].push(evRow.atMs);
    }
  }
  store.authEvents.sort((a, b) => b.atMs - a.atMs);

  for (const j of snapshot?.jobs || []) {
    if (j.isCustom) {
      store.customRoles.push({
        id: (j.jdId as string) || '',
        companyId: (j.companyId as string) || '',
        title: (j.title as string) || '',
        department: (j.department as string) || 'Engineering',
        location: (j.location as string) || '',
        workMode: (j.workMode as JobDescription['workMode']) || 'Hybrid',
        employmentType: (j.employmentType as JobDescription['employmentType']) || 'Full-time',
        experienceRange: (j.experienceRange as string) || '2–5 yrs',
        minYears: typeof j.minYears === 'number' ? j.minYears : 2,
        minMatchScore: Number(j.minMatchScore || 75),
        requiredSkills: Array.isArray(j.requiredSkills) ? (j.requiredSkills as string[]) : [],
        preferredSkills: Array.isArray(j.preferredSkills) ? (j.preferredSkills as string[]) : [],
        responsibilities: Array.isArray(j.responsibilities) ? (j.responsibilities as string[]) : [],
        qualifications: Array.isArray(j.qualifications) ? (j.qualifications as string[]) : [],
        summary: (j.summary as string) || '',
        isCustom: true,
      });
    }
  }

  for (const g of snapshot?.githubCache || []) {
    if (typeof g.authId === 'string') {
      store.githubCacheByUser[g.authId] = g as unknown as StoredGitHubCacheRow;
    }
  }

  for (const l of snapshot?.linkedinProfiles || []) {
    if (typeof l.authId === 'string') {
      store.linkedinProfilesByUser[l.authId] = l as unknown as StoredLinkedInProfileRow;
    }
  }

  return store;
}

async function loadStore(): Promise<StoreShape> {
  if (IS_VERCEL) {
    return await hydrateStoreFromConvexAndAuth();
  }
  const local = readLocalStoreFile();
  try {
    const baUsers = await listAllBetterAuthUsers();
    let changed = false;
    for (const ba of baUsers) {
      const idx = local.users.findIndex((u) => u.id === ba.id);
      const mapped = mapBetterAuthUserToAuthUser(ba, idx >= 0 ? local.users[idx] : undefined);
      if (idx === -1) {
        local.users.push(mapped);
        changed = true;
      } else {
        local.users[idx] = {
          ...local.users[idx],
          name: mapped.name,
          email: mapped.email,
          role: mapped.role,
          companyId: mapped.companyId ?? local.users[idx].companyId,
          companyName: mapped.companyName ?? local.users[idx].companyName,
          approvalStatus: mapped.approvalStatus,
          approved: mapped.approved,
        };
      }
    }
    if (changed) {
      writeLocalStoreFile(local);
    }
  } catch {
    // Allow read if Better Auth isn't initialized yet
  }
  return local;
}

function splitNameParts(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Candidate', lastName: 'Profile' };
  if (parts.length === 1) return { firstName: parts[0], lastName: 'Resume' };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
}

function toPublicUser(u: StoredUser): AuthUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    companyName: u.companyName,
    companyId: u.companyId,
    approved: u.approved,
    approvalStatus: u.approvalStatus ?? (u.approved ? 'approved' : 'pending'),
    decisionReason: u.decisionReason,
    decidedBy: u.decidedBy,
    decidedAt: u.decidedAt,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    lastLogoutAt: u.lastLogoutAt,
    loginCount: u.loginCount ?? 0,
  };
}

async function syncProfileToConvex(
  user: StoredUser,
  resume?: ParsedResume,
  verdict?: string
): Promise<boolean> {
  const regBundle = toTimestampBundle(user.createdAt);
  const loginBundle = user.lastLoginAt ? toTimestampBundle(user.lastLoginAt) : null;
  const logoutBundle = user.lastLogoutAt ? toTimestampBundle(user.lastLogoutAt) : null;
  const updBundle = toTimestampBundle();

  const res = await syncMutationToConvex('ats:upsertProfile', {
    authId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    companyId: user.companyId,
    companyName: user.companyName,
    approvalStatus: user.approvalStatus ?? (user.approved ? 'approved' : 'pending'),
    approved: user.approved,
    decisionReason: user.decisionReason,
    decidedBy: user.decidedBy,
    decidedAt: user.decidedAt,
    registeredAt: regBundle.iso,
    registeredAtMs: regBundle.ms,
    registeredAtIst: regBundle.ist,
    lastLoginAt: loginBundle?.iso,
    lastLoginAtMs: loginBundle?.ms,
    lastLoginAtIst: loginBundle?.ist,
    lastLogoutAt: logoutBundle?.iso,
    lastLogoutAtMs: logoutBundle?.ms,
    lastLogoutAtIst: logoutBundle?.ist,
    loginCount: user.loginCount ?? 0,
    resumeFileName: resume?.sourceFileName,
    skillsCount: resume?.skills.length,
    overallVerdict: verdict,
    updatedAt: updBundle.iso,
    updatedAtMs: updBundle.ms,
    updatedAtIst: updBundle.ist,
  });
  return res.ok;
}

function createAuthEventEntry(
  store: StoreShape,
  row: {
    authId: string;
    role: UserRole;
    name?: string;
    email: string;
    companyId?: string;
    companyName?: string;
    event: AuthEventRow['event'];
    ip?: string;
    userAgent?: string;
    sessionId?: string;
    sessionDurationMs?: number;
    details?: string;
  }
): AuthEventRow {
  const ts = toTimestampBundle();
  const entry: AuthEventRow = {
    id: `aevt_${ts.ms}_${crypto.randomBytes(3).toString('hex')}`,
    authId: row.authId,
    role: row.role,
    name: row.name,
    email: row.email,
    companyId: row.companyId,
    companyName: row.companyName,
    event: row.event,
    eventType: row.event,
    at: ts.iso,
    atMs: ts.ms,
    atIst: ts.ist,
    ip: row.ip,
    userAgent: row.userAgent,
    sessionId: row.sessionId,
    sessionDurationMs: row.sessionDurationMs,
    details: row.details,
    createdAt: ts.iso,
    createdAtIst: ts.ist,
  };
  store.authEvents.unshift(entry);
  if (store.authEvents.length > 800) store.authEvents.length = 800;
  return entry;
}

async function syncAuthEventToConvex(entry: AuthEventRow): Promise<boolean> {
  const res = await syncMutationToConvex('ats:recordAuthEvent', {
    eventId: entry.id,
    authId: entry.authId,
    role: entry.role,
    name: entry.name,
    email: entry.email,
    companyId: entry.companyId,
    companyName: entry.companyName,
    event: entry.event,
    eventType: entry.eventType,
    at: entry.at,
    atMs: entry.atMs,
    atIst: entry.atIst,
    ip: entry.ip,
    userAgent: entry.userAgent,
    sessionId: entry.sessionId,
    sessionDurationMs: entry.sessionDurationMs,
    details: entry.details,
  });
  return res.ok;
}

function createActivityLogEntry(
  store: StoreShape,
  row: {
    actorAuthId: string;
    actorName: string;
    actorRole: UserRole;
    action: string;
    entityType: string;
    entityId?: string;
    companyName?: string;
    details: string;
  }
): ActivityLogRow {
  const ts = toTimestampBundle();
  const entry: ActivityLogRow = {
    id: `act_${ts.ms}_${crypto.randomBytes(3).toString('hex')}`,
    logId: `act_${ts.ms}_${crypto.randomBytes(3).toString('hex')}`,
    actorAuthId: row.actorAuthId,
    authId: row.actorAuthId,
    actorName: row.actorName,
    actorRole: row.actorRole,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    companyName: row.companyName,
    details: row.details,
    summary: row.details,
    at: ts.iso,
    atMs: ts.ms,
    atIst: ts.ist,
    createdAt: ts.iso,
    createdAtIst: ts.ist,
  };
  store.activityLog.unshift(entry);
  if (store.activityLog.length > 1000) store.activityLog.length = 1000;
  return entry;
}

async function syncActivityLogToConvex(entry: ActivityLogRow): Promise<boolean> {
  const res = await syncMutationToConvex('ats:recordActivityLog', {
    logId: entry.id,
    actorAuthId: entry.actorAuthId,
    authId: entry.authId,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    companyName: entry.companyName,
    details: entry.details,
    at: entry.at,
    atMs: entry.atMs,
    atIst: entry.atIst,
  });
  return res.ok;
}

async function syncCandidateToConvex(
  userId: string,
  resume: ParsedResume,
  extra?: {
    storageId?: string;
    mimeType?: string;
    sizeBytes?: number;
    profile?: CandidateProfileRecord;
  }
): Promise<boolean> {
  const ts = toTimestampBundle(resume.parsedAt);
  const res = await syncMutationToConvex('ats:upsertCandidate', {
    candidateId: resume.candidateId || `cand_${userId}`,
    authId: userId,
    name: resume.name ?? undefined,
    email: resume.email ?? undefined,
    currentTitle: resume.currentTitle ?? undefined,
    yearsOfExperience: resume.yearsOfExperience ?? undefined,
    skills: resume.skills || [],
    githubUrl: resume.links.github ?? undefined,
    linkedinUrl: resume.links.linkedin ?? undefined,
    portfolioUrl: resume.links.portfolio ?? undefined,
    sourceFileName: resume.sourceFileName || 'resume.pdf',
    storageId: extra?.storageId || resume.storedFileId,
    resumeMimeType: extra?.mimeType || resume.sourceMimeType,
    resumeSizeBytes: extra?.sizeBytes,
    resumeJson: JSON.stringify(resume),
    profileJson: extra?.profile ? JSON.stringify(extra.profile) : undefined,
    parsedAt: ts.iso,
    parsedAtMs: ts.ms,
    parsedAtIst: ts.ist,
  });
  return res.ok;
}

async function syncApplicationToConvex(app: ApplicationRecord): Promise<boolean> {
  const applied = toTimestampBundle(app.appliedAt);
  const updated = toTimestampBundle();
  const res = await syncMutationToConvex('ats:upsertApplication', {
    applicationId: app.id,
    candidateId: `cand_${app.userId}`,
    userAuthId: app.userId,
    authId: app.userId,
    candidateName: app.candidateName,
    candidateEmail: app.candidateEmail,
    companyId: app.companyId,
    companyName: app.companyName,
    jobId: app.jdId || `${app.companyId}_role`,
    roleTitle: app.roleTitle,
    matchScore: app.matchScore,
    requiredThreshold: app.requiredThreshold,
    verdict: app.verdict,
    status: app.status,
    interviewId: app.interviewId,
    interviewScore: app.interviewScore,
    interviewRecommendation: app.interviewRecommendation,
    aiDecisionId: app.aiDecisionId,
    aiDecision: app.aiDecision,
    aiDecisionReason: app.aiDecisionReason,
    nextRound: app.nextRound,
    nextRoundAtIst: app.nextRoundAtIst,
    skills: app.skills || [],
    appliedAt: applied.iso,
    appliedAtMs: applied.ms,
    appliedAtIst: applied.ist,
    updatedAt: updated.iso,
    updatedAtMs: updated.ms,
    updatedAtIst: updated.ist,
  });
  return res.ok;
}

async function syncAiDecisionToConvex(row: AiDecisionRow): Promise<boolean> {
  const res = await syncMutationToConvex('ats:insertAiDecision', {
    decisionId: row.decisionId,
    applicationId: row.applicationId,
    interviewId: row.interviewId,
    candidateId: row.candidateId,
    authId: row.authId,
    candidateName: row.candidateName,
    candidateEmail: row.candidateEmail,
    companyId: row.companyId,
    companyName: row.companyName,
    roleTitle: row.roleTitle,
    matchScore: row.matchScore,
    threshold: row.threshold,
    interviewScore: row.interviewScore,
    interviewStatus: row.interviewStatus,
    linkedinStatus: row.linkedinStatus,
    githubStatus: row.githubStatus,
    portfolioStatus: row.portfolioStatus,
    decision: row.decision,
    nextRound: row.nextRound,
    nextRoundAt: row.nextRoundAt,
    nextRoundAtIst: row.nextRoundAtIst,
    reason: row.reason,
    matchedRule: row.matchedRule,
    rulesVersion: row.rulesVersion,
    decidedByAgent: row.decidedByAgent,
    decidedAt: row.decidedAt,
    decidedAtMs: row.decidedAtMs,
    decidedAtIst: row.decidedAtIst,
  });
  return res.ok;
}

async function syncClientNotificationToConvex(row: ClientNotificationRow): Promise<boolean> {
  const res = await syncMutationToConvex('ats:insertClientNotification', {
    notificationId: row.notificationId,
    companyId: row.companyId,
    companyName: row.companyName,
    authId: row.authId,
    candidateName: row.candidateName,
    roleTitle: row.roleTitle,
    decision: row.decision,
    nextRound: row.nextRound,
    nextRoundAtIst: row.nextRoundAtIst,
    reason: row.reason,
    read: row.read,
    createdAt: row.createdAt,
    createdAtMs: row.createdAtMs,
    createdAtIst: row.createdAtIst,
  });
  return res.ok;
}

function buildRecommendationReason(iv: InterviewRecord): string | undefined {
  if (!iv.report) return undefined;
  const strengths = iv.report.strengths?.slice(0, 2).join('; ');
  const gaps = iv.report.areasToImprove?.slice(0, 2).join('; ');
  if (strengths && gaps) {
    return `${iv.report.recommendation}: Strengths in ${strengths}. Areas to improve: ${gaps}.`;
  }
  return strengths || gaps || `Overall score ${iv.report.overallScore}/100 (${iv.report.recommendation}).`;
}

async function syncInterviewToConvex(iv: InterviewRecord): Promise<boolean> {
  const sched = toTimestampBundle(iv.scheduledFor);
  const created = toTimestampBundle(iv.createdAt);
  const startedAtMs = iv.startedAt ? toTimestampBundle(iv.startedAt).ms : undefined;
  const endedAtMs = iv.endedAt ? toTimestampBundle(iv.endedAt).ms : undefined;

  const res = await syncMutationToConvex('ats:upsertInterview', {
    interviewId: iv.id,
    applicationId: iv.applicationId,
    candidateId: `cand_${iv.userId}`,
    userAuthId: iv.userId,
    authId: iv.userId,
    candidateName: undefined,
    companyId: iv.companyId,
    companyName: iv.companyName,
    roleTitle: iv.roleTitle,
    mode: iv.mode,
    scheduledAt: sched.iso,
    scheduledAtMs: sched.ms,
    scheduledAtIst: sched.ist,
    scheduledDate: iv.scheduledDate,
    startTime: iv.startTime,
    endTime: iv.endTime,
    timeZone: iv.timeZone,
    durationMin: iv.durationMinutes,
    interviewerName: iv.interviewerName,
    status: iv.status,
    startedAt: iv.startedAt,
    startedAtMs,
    endedAt: iv.endedAt,
    endedAtMs,
    overallScore: iv.report?.overallScore,
    recommendation: iv.report?.recommendation,
    recommendationReason: buildRecommendationReason(iv),
    reportJson: iv.report ? JSON.stringify(iv.report) : undefined,
    requiredSkills: iv.requiredSkills || [],
    jdSummary: iv.jdSummary,
    recordingConsent: iv.recordingConsent,
    checklistJson: iv.checklist ? JSON.stringify(iv.checklist) : undefined,
    questionsJson: iv.questions ? JSON.stringify(iv.questions) : undefined,
    transcriptJson: iv.transcript ? JSON.stringify(iv.transcript) : undefined,
    createdAt: created.iso,
    createdAtMs: created.ms,
    createdAtIst: created.ist,
  });
  return res.ok;
}

// Register Better Auth lifecycle callbacks for authEvents & activityLog
setAuthEventHooks({
  onSessionCreated: async (session: AuthSessionRecord, dbUser: BetterAuthUserRecord, meta) => {
    const store = await loadStore();
    const nowIso = new Date().toISOString();
    const idx = store.users.findIndex((u) => u.id === dbUser.id);
    const baseUser = mapBetterAuthUserToAuthUser(dbUser, idx >= 0 ? store.users[idx] : undefined);
    const updatedUser: StoredUser = {
      ...baseUser,
      lastLoginAt: nowIso,
      loginCount: (baseUser.loginCount ?? 0) + 1,
    };
    if (idx >= 0) store.users[idx] = updatedUser;
    else store.users.push(updatedUser);

    const loginEvt = createAuthEventEntry(store, {
      authId: updatedUser.id,
      role: updatedUser.role,
      name: updatedUser.name,
      email: updatedUser.email,
      companyId: updatedUser.companyId,
      companyName: updatedUser.companyName,
      event: 'login',
      ip: meta?.ip || session.ipAddress || undefined,
      userAgent: meta?.userAgent || session.userAgent || undefined,
      sessionId: session.id,
      details:
        updatedUser.role === 'client'
          ? `Client logged in for ${updatedUser.companyName || 'partner company'}`
          : 'Signed in with email and password',
    });
    const actEntry = createActivityLogEntry(store, {
      actorAuthId: updatedUser.id,
      actorName: updatedUser.name,
      actorRole: updatedUser.role,
      action: 'login',
      entityType: 'session',
      entityId: session.id,
      companyName: updatedUser.companyName,
      details: `${updatedUser.name} logged in (${updatedUser.role})`,
    });

    writeLocalStoreFile(store);
    await Promise.all([
      syncProfileToConvex(
        updatedUser,
        store.resumesByUser[updatedUser.id],
        store.profilesByUser[updatedUser.id]?.verdict?.verdict
      ),
      syncAuthEventToConvex(loginEvt),
      syncActivityLogToConvex(actEntry),
    ]);
  },
  onSessionDeleted: async (session: AuthSessionRecord, dbUser?: BetterAuthUserRecord | null) => {
    if (!session?.userId) return;
    const store = await loadStore();
    const idx = store.users.findIndex((u) => u.id === session.userId);
    const existing = idx >= 0 ? store.users[idx] : null;
    const user = dbUser
      ? mapBetterAuthUserToAuthUser(dbUser, existing ?? undefined)
      : existing;
    if (!user) return;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const createdMs = session.createdAt ? new Date(session.createdAt).getTime() : NaN;
    let sessionDurationMs: number | undefined =
      !Number.isNaN(createdMs) && nowMs >= createdMs ? nowMs - createdMs : undefined;

    if (sessionDurationMs === undefined && existing?.lastLoginAt) {
      const diff = nowMs - new Date(existing.lastLoginAt).getTime();
      if (diff >= 0) sessionDurationMs = diff;
    }

    const updatedProfileUser: StoredUser = { ...user, lastLogoutAt: nowIso };
    if (idx >= 0) store.users[idx] = updatedProfileUser;

    const logoutEvt = createAuthEventEntry(store, {
      authId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      companyId: user.companyId,
      companyName: user.companyName,
      event: 'logout',
      ip: session.ipAddress || undefined,
      userAgent: session.userAgent || undefined,
      sessionId: session.id,
      sessionDurationMs,
      details:
        sessionDurationMs !== undefined
          ? `Logged out after ${Math.max(1, Math.round(sessionDurationMs / 1000))}s session`
          : 'Logged out',
    });
    const actEntry = createActivityLogEntry(store, {
      actorAuthId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'logout',
      entityType: 'session',
      entityId: session.id || user.id,
      companyName: user.companyName,
      details: `${user.name} signed out`,
    });

    writeLocalStoreFile(store);
    await Promise.all([
      syncProfileToConvex(
        updatedProfileUser,
        store.resumesByUser[updatedProfileUser.id],
        store.profilesByUser[updatedProfileUser.id]?.verdict?.verdict
      ),
      syncAuthEventToConvex(logoutEvt),
      syncActivityLogToConvex(actEntry),
    ]);
  },
});

export async function getCatalogOnServer(): Promise<{
  companies: CompanyInfo[];
  openRoles: Array<{ company: CompanyInfo; jd: JobDescription }>;
}> {
  const store = await loadStore();
  const companies: CompanyInfo[] = HIRING_COMPANIES.map((c) => {
    const extras = store.customRoles.filter((r) => r.companyId === c.id);
    const mergedJds = [...c.jds, ...extras];
    return {
      ...c,
      openRoles: mergedJds.length,
      jds: mergedJds,
    };
  });
  const openRoles: Array<{ company: CompanyInfo; jd: JobDescription }> = [];
  for (const company of companies) {
    for (const jd of company.jds) {
      openRoles.push({ company, jd });
    }
  }
  return { companies, openRoles };
}

export async function syncCatalogWithCustomRoles(): Promise<boolean> {
  const { companies, openRoles } = await getCatalogOnServer();
  const res = await syncMutationToConvex('ats:syncCatalogToConvex', {
    companies: companies.map((c) => ({
      companyId: c.id,
      name: c.name,
      domain: c.domain,
      industry: c.industry,
      location: c.location,
      openRoles: c.jds.length,
      minMatchScore: c.minMatchScore,
    })),
    jobs: openRoles.map(({ company, jd }) => ({
      jdId: jd.id,
      companyId: company.id,
      companyName: company.name,
      title: jd.title,
      department: jd.department,
      location: jd.location,
      workMode: jd.workMode || 'Hybrid',
      employmentType: jd.employmentType,
      experienceRange: jd.experienceRange,
      minMatchScore: jd.minMatchScore,
      isCustom: Boolean(jd.isCustom),
      minYears: jd.minYears,
      requiredSkills: jd.requiredSkills,
      preferredSkills: jd.preferredSkills,
      responsibilities: jd.responsibilities,
      qualifications: jd.qualifications,
      summary: jd.summary,
    })),
  });
  return res.ok;
}

export async function backfillLocalUsersToConvex(): Promise<void> {
  if (IS_VERCEL) return;
  const health = await getConvexHealthStatus();
  if (!health.connected) return;
  const store = await loadStore();
  await syncCatalogWithCustomRoles();

  for (const user of store.users) {
    const resume = store.resumesByUser[user.id];
    const profile = store.profilesByUser[user.id];
    await syncProfileToConvex(user, resume, profile?.verdict?.verdict);
    if (resume) {
      await syncCandidateToConvex(user.id, resume, { profile });
    }
  }

  for (const app of store.applications) {
    await syncApplicationToConvex(app);
  }
  for (const iv of store.interviews) {
    await syncInterviewToConvex(iv);
  }
  for (const dec of store.aiDecisions) {
    await syncAiDecisionToConvex(dec);
  }
  for (const notif of store.clientNotifications) {
    await syncClientNotificationToConvex(notif);
  }
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function getAuthenticatedUserFromRequest(req: Request): Promise<AuthUser | null> {
  try {
    const sess = await getBetterAuthSessionFromRequest(req);
    if (!sess) return null;
    const store = await loadStore();
    const existing = store.users.find((u) => u.id === sess.user.id);
    return mapBetterAuthUserToAuthUser(sess.user, existing);
  } catch {
    return null;
  }
}

export function verifySameOriginMutation(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const originHost = parsedOrigin.host.toLowerCase();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim()
      ?.toLowerCase();
    const expectedHost = (forwardedHost || req.headers.host || '').toLowerCase();
    if (expectedHost && originHost === expectedHost) return true;

    const { trustedOrigins } = getAllowedOriginsAndHosts();
    for (const pattern of trustedOrigins) {
      if (pattern.includes('*')) {
        const suffix = pattern.replace(/^https?:\/\/\*/i, '').toLowerCase();
        if (parsedOrigin.protocol === 'https:' && originHost.endsWith(suffix)) {
          return true;
        }
      } else {
        try {
          if (new URL(pattern).origin === parsedOrigin.origin) return true;
        } catch {
          // ignore
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function adminExistsOnServer(): Promise<boolean> {
  try {
    const count = await countBetterAuthAdmins();
    if (count > 0) return true;
  } catch {
    // Fallback to Convex check
  }
  const convexExists = Boolean(await queryFromConvex<boolean>('ats:adminExists', {}));
  return convexExists;
}

export async function signOutAllSessionsOnServer(adminUser: AuthUser): Promise<{ revokedAtIst: string }> {
  await revokeAllBetterAuthSessions();
  const store = await loadStore();
  const nowMs = Date.now();
  const actEntry = createActivityLogEntry(store, {
    actorAuthId: adminUser.id,
    actorName: adminUser.name,
    actorRole: 'admin',
    action: 'sessions_revoked_all',
    entityType: 'session',
    entityId: adminUser.id,
    details: `${adminUser.name} signed out all active sessions across the platform`,
  });
  writeLocalStoreFile(store);
  await syncActivityLogToConvex(actEntry);
  return { revokedAtIst: formatIstDateTime(nowMs) };
}

export async function recordAccessDeniedEvent(
  user: AuthUser | null,
  reqPath: string,
  meta?: { ip?: string; userAgent?: string }
): Promise<void> {
  const store = await loadStore();
  const authEvt = createAuthEventEntry(store, {
    authId: user?.id || 'anonymous',
    role: user?.role || 'user',
    name: user?.name || 'Anonymous',
    email: user?.email || 'unauthenticated',
    companyId: user?.companyId,
    companyName: user?.companyName,
    event: 'access_denied',
    ip: meta?.ip,
    userAgent: meta?.userAgent,
    details: `Access denied on ${reqPath}`,
  });
  const actEntry = createActivityLogEntry(store, {
    actorAuthId: user?.id || 'anonymous',
    actorName: user?.name || 'Anonymous',
    actorRole: user?.role || 'user',
    action: 'access_denied',
    entityType: 'admin',
    entityId: reqPath,
    companyName: user?.companyName,
    details: `Unauthorized access attempt to ${reqPath} (${user ? `${user.role}: ${user.email}` : 'unauthenticated'})`,
  });
  writeLocalStoreFile(store);
  await Promise.all([syncAuthEventToConvex(authEvt), syncActivityLogToConvex(actEntry)]);
}

export async function registerUserOnServer(
  params: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    companyName?: string;
    companyId?: string;
  },
  req: Request
): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string }> {
  await ensureAuthReady();
  const normalizedEmail = params.email.trim().toLowerCase();

  if (!params.name.trim()) {
    return { ok: false, error: 'Please enter your full name.' };
  }
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (!params.password || params.password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' };
  }
  if (params.role === 'client' && !params.companyName?.trim()) {
    return { ok: false, error: 'Please select your company.' };
  }
  if (params.role === 'admin') {
    const adminExists = await adminExistsOnServer();
    if (adminExists) {
      return {
        ok: false,
        error: 'An Admin account already exists for this workspace. Please sign in.',
      };
    }
  }

  const existingAuthUser = await findBetterAuthUserByEmail(normalizedEmail);
  if (existingAuthUser) {
    return { ok: false, error: 'An account with this email already exists.' };
  }

  const matchedCompany =
    params.role === 'client' ? findCompanyByIdOrName(params.companyId || params.companyName) : null;
  const approvalStatus: AuthUser['approvalStatus'] =
    params.role === 'client' ? 'pending' : 'approved';
  const companyId = matchedCompany?.id || params.companyId;
  const organization = matchedCompany?.name || params.companyName?.trim();

  let createdUser: BetterAuthUserRecord;
  try {
    const response = await registerContextStorage.run(
      {
        role: params.role,
        approvalStatus,
        companyId,
        organization,
      },
      () =>
        auth.api.signUpEmail({
          body: {
            name: params.name.trim(),
            email: normalizedEmail,
            password: params.password,
          },
          headers: fromNodeHeaders(req.headers),
        })
    );
    createdUser = response.user as unknown as BetterAuthUserRecord;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Registration failed.';
    return { ok: false, error: msg };
  }

  const newUser: StoredUser = mapBetterAuthUserToAuthUser(createdUser, {
    companyId,
    companyName: organization,
    approvalStatus,
    approved: params.role !== 'client',
  });

  const store = await loadStore();
  if (!store.users.some((u) => u.id === newUser.id)) {
    store.users.push(newUser);
  }
  const authEvt = createAuthEventEntry(store, {
    authId: newUser.id,
    role: newUser.role,
    name: newUser.name,
    email: newUser.email,
    companyId: newUser.companyId,
    companyName: newUser.companyName,
    event: 'register',
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    details:
      params.role === 'client'
        ? `Client registered for ${newUser.companyName} (approvalStatus: pending)`
        : `${params.role} registered`,
  });
  const actEntry = createActivityLogEntry(store, {
    actorAuthId: newUser.id,
    actorName: newUser.name,
    actorRole: newUser.role,
    action: params.role === 'client' ? 'client_registered' : 'user_registered',
    entityType: 'profile',
    entityId: newUser.id,
    companyName: newUser.companyName,
    details: `Registered ${newUser.role} account (${newUser.email})`,
  });
  writeLocalStoreFile(store);

  await Promise.all([
    syncProfileToConvex(newUser),
    syncAuthEventToConvex(authEvt),
    syncActivityLogToConvex(actEntry),
  ]);

  return { ok: true, user: toPublicUser(newUser) };
}

function recordLoginFailure(store: StoreShape, key: string, nowMs: number): number {
  const windowStart = nowMs - DECISION_THRESHOLDS.loginLockoutWindowMs;
  const recent = (store.loginFailuresByKey[key] || []).filter((t) => t >= windowStart);
  recent.push(nowMs);
  store.loginFailuresByKey[key] = recent;
  return recent.length;
}

export async function loginUserOnServer(
  params: {
    email: string;
    password: string;
    expectedRole?: UserRole;
  },
  req: Request
): Promise<
  | { ok: true; user: AuthUser; setCookies: string[] }
  | { ok: false; lockedOut?: boolean; error: string }
> {
  await ensureAuthReady();
  const store = await loadStore();
  const nowMs = Date.now();
  const normalizedEmail = params.email.trim().toLowerCase();
  const failureKey = `email:${normalizedEmail || 'empty'}`;
  const windowStart = nowMs - DECISION_THRESHOLDS.loginLockoutWindowMs;
  const recentFailures = (store.loginFailuresByKey[failureKey] || []).filter(
    (t) => t >= windowStart
  );

  if (recentFailures.length >= DECISION_THRESHOLDS.loginLockoutMaxAttempts) {
    const oldestRelevant =
      recentFailures[recentFailures.length - DECISION_THRESHOLDS.loginLockoutMaxAttempts];
    const unlockAt = oldestRelevant + DECISION_THRESHOLDS.loginLockoutWindowMs;
    const waitMin = Math.max(1, Math.ceil((unlockAt - nowMs) / 60_000));
    const lockEvt = createAuthEventEntry(store, {
      authId: 'lockout',
      role: params.expectedRole || 'user',
      email: normalizedEmail,
      event: 'login_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      details: `Account temporarily locked after ${recentFailures.length} failed login attempts`,
    });
    writeLocalStoreFile(store);
    await syncAuthEventToConvex(lockEvt);
    return {
      ok: false,
      lockedOut: true,
      error: `Too many failed login attempts. Try again in ${waitMin} minute(s).`,
    };
  }

  const foundAuthUser = await findBetterAuthUserByEmail(normalizedEmail);
  if (!foundAuthUser) {
    const count = recordLoginFailure(store, failureKey, nowMs);
    const failedEvt = createAuthEventEntry(store, {
      authId: 'unknown',
      role: params.expectedRole || 'user',
      email: normalizedEmail,
      event: 'login_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      details: `No account found with this email (attempt ${count}/${DECISION_THRESHOLDS.loginLockoutMaxAttempts})`,
    });
    writeLocalStoreFile(store);
    await syncAuthEventToConvex(failedEvt);
    return { ok: false, error: 'No account found with this email.' };
  }

  const mappedExisting = mapBetterAuthUserToAuthUser(
    foundAuthUser,
    store.users.find((u) => u.id === foundAuthUser.id)
  );

  if (params.expectedRole && mappedExisting.role !== params.expectedRole) {
    const count = recordLoginFailure(store, failureKey, nowMs);
    const failedEvt = createAuthEventEntry(store, {
      authId: mappedExisting.id,
      role: mappedExisting.role,
      name: mappedExisting.name,
      email: mappedExisting.email,
      companyId: mappedExisting.companyId,
      companyName: mappedExisting.companyName,
      event: 'login_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      details: `Role mismatch (attempted ${params.expectedRole}, attempt ${count}/${DECISION_THRESHOLDS.loginLockoutMaxAttempts})`,
    });
    writeLocalStoreFile(store);
    await syncAuthEventToConvex(failedEvt);
    return {
      ok: false,
      error: `This email is registered as ${mappedExisting.role}. Please sign in on the ${mappedExisting.role} portal.`,
    };
  }

  let authRes: globalThis.Response;
  try {
    authRes = await loginContextStorage.run(
      {
        expectedRole: params.expectedRole,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      },
      () =>
        auth.api.signInEmail({
          body: {
            email: normalizedEmail,
            password: params.password,
          },
          headers: fromNodeHeaders(req.headers),
          asResponse: true,
        })
    );
  } catch (err) {
    const count = recordLoginFailure(store, failureKey, nowMs);
    const failedEvt = createAuthEventEntry(store, {
      authId: mappedExisting.id,
      role: mappedExisting.role,
      name: mappedExisting.name,
      email: mappedExisting.email,
      companyId: mappedExisting.companyId,
      companyName: mappedExisting.companyName,
      event: 'login_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      details: `Invalid password (attempt ${count}/${DECISION_THRESHOLDS.loginLockoutMaxAttempts})`,
    });
    writeLocalStoreFile(store);
    await syncAuthEventToConvex(failedEvt);
    if (count >= DECISION_THRESHOLDS.loginLockoutMaxAttempts) {
      return {
        ok: false,
        lockedOut: true,
        error: 'Too many failed login attempts. Try again in 15 minute(s).',
      };
    }
    const errMsg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      error: /role|portal/i.test(errMsg) ? errMsg : 'Invalid password.',
    };
  }

  if (!authRes.ok) {
    const count = recordLoginFailure(store, failureKey, nowMs);
    const failedEvt = createAuthEventEntry(store, {
      authId: mappedExisting.id,
      role: mappedExisting.role,
      name: mappedExisting.name,
      email: mappedExisting.email,
      companyId: mappedExisting.companyId,
      companyName: mappedExisting.companyName,
      event: 'login_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      details: `Invalid password (attempt ${count}/${DECISION_THRESHOLDS.loginLockoutMaxAttempts})`,
    });
    writeLocalStoreFile(store);
    await syncAuthEventToConvex(failedEvt);
    if (count >= DECISION_THRESHOLDS.loginLockoutMaxAttempts) {
      return {
        ok: false,
        lockedOut: true,
        error: 'Too many failed login attempts. Try again in 15 minute(s).',
      };
    }
    return { ok: false, error: 'Invalid password.' };
  }

  delete store.loginFailuresByKey[failureKey];
  writeLocalStoreFile(store);

  const rawSetCookies =
    typeof authRes.headers.getSetCookie === 'function'
      ? authRes.headers.getSetCookie()
      : [];
  const setCookies = rewriteAdminCookieMaxAge(rawSetCookies, mappedExisting.role);

  const refreshedStore = await loadStore();
  const refreshedUser =
    refreshedStore.users.find((u) => u.id === mappedExisting.id) || mappedExisting;

  return { ok: true, user: toPublicUser(refreshedUser), setCookies };
}

export async function logoutUserOnServer(req: Request): Promise<string[]> {
  await ensureAuthReady();
  try {
    const authRes = await auth.api.signOut({
      headers: fromNodeHeaders(req.headers),
      asResponse: true,
    });
    return typeof authRes.headers.getSetCookie === 'function'
      ? authRes.headers.getSetCookie()
      : [];
  } catch {
    return [];
  }
}

function computeNextRoundSlot(fromMs: number): { iso: string; ist: string } {
  const slotDate = new Date(fromMs + 48 * 60 * 60 * 1000);
  slotDate.setUTCHours(5, 30, 0, 0);
  return {
    iso: slotDate.toISOString(),
    ist: formatIstDateTime(slotDate.getTime()),
  };
}

export async function runAiDecisionForInterview(params: {
  userId: string;
  interview: InterviewRecord;
  trigger: 'interview.completed' | 'interview.missed' | 'manual_reeval';
  aiReasonGenerator?: (context: {
    candidateName: string;
    companyName: string;
    roleTitle: string;
    matchScore: number;
    threshold: number;
    interviewScore: number | null;
    interviewStatus: InterviewRecord['status'];
    linkedinStatus: string;
    githubStatus: string;
    decision: 'Shortlisted' | 'Next round' | 'Rejected';
    nextRound?: string;
    matchedRule: string;
  }) => Promise<string | null>;
}): Promise<AiDecisionRow | null> {
  const store = await loadStore();
  const { userId, interview, trigger } = params;

  if (trigger !== 'manual_reeval') {
    const alreadyForInterview = store.aiDecisions.some((d) => d.interviewId === interview.id);
    if (alreadyForInterview) {
      return store.aiDecisions.find((d) => d.interviewId === interview.id) || null;
    }
  }

  const user = store.users.find((u) => u.id === userId);
  const resume = store.resumesByUser[userId];
  const profile = store.profilesByUser[userId];
  const candidateId = resume?.candidateId || `cand_${userId}`;
  const candidateName = resume?.name || user?.name || 'Candidate';
  const candidateEmail = resume?.email || user?.email || '';

  const matchRow = store.matchResults.find(
    (m) =>
      m.authId === userId &&
      (m.companyId.toLowerCase() === interview.companyId.toLowerCase() ||
        m.companyName.toLowerCase() === interview.companyName.toLowerCase()) &&
      m.roleTitle.toLowerCase() === interview.roleTitle.toLowerCase()
  );
  const appRow = store.applications.find(
    (a) =>
      a.userId === userId &&
      (a.id === interview.applicationId ||
        (a.companyId.toLowerCase() === interview.companyId.toLowerCase() &&
          a.roleTitle.toLowerCase() === interview.roleTitle.toLowerCase()))
  );

  const companyMeta = findCompanyByIdOrName(interview.companyId || interview.companyName);
  const matchScore = matchRow?.score ?? appRow?.matchScore ?? 0;
  const threshold = matchRow?.threshold ?? appRow?.requiredThreshold ?? companyMeta.minMatchScore;
  const interviewScore = interview.report?.overallScore;

  const userVReports = store.verificationReports.filter((r) => r.authId === userId);
  const liReport = userVReports.find((r) => r.source === 'linkedin');
  const ghReport = userVReports.find((r) => r.source === 'github');
  const pfReport = userVReports.find((r) => r.source === 'portfolio');

  const linkedinStatus =
    liReport?.status ||
    profile?.linkedin?.status ||
    (resume?.links.linkedin
      ? validatePersonalLinkedInUrl(resume.links.linkedin).ok
        ? 'Verified'
        : 'Invalid link'
      : 'Not provided');
  const githubStatus =
    ghReport?.status ||
    (profile?.github?.status === 'verified'
      ? 'Verified'
      : resume?.links.github
      ? 'Link found not checked'
      : 'Unverifiable');
  const portfolioStatus =
    pfReport?.status ||
    (profile?.portfolio?.status === 'reachable'
      ? 'Verified'
      : profile?.portfolio?.url || resume?.links.portfolio
      ? 'Link found not checked'
      : 'Not provided');

  const priorNextRoundCount = store.aiDecisions.filter(
    (d) =>
      d.authId === userId &&
      d.companyId.toLowerCase() === interview.companyId.toLowerCase() &&
      d.roleTitle.toLowerCase() === interview.roleTitle.toLowerCase() &&
      d.decision === 'Next round'
  ).length;

  const evaluation = evaluateDecisionRule({
    matchScore,
    threshold,
    interviewScore,
    interviewStatus: interview.status,
    linkedinStatus,
    githubStatus,
    portfolioStatus,
    hasContradiction:
      linkedinStatus === 'Mismatch found' ||
      (profile?.linkedin?.pdfMismatches && profile.linkedin.pdfMismatches.length > 0),
    previousNextRoundCount: priorNextRoundCount,
  });

  const ts = toTimestampBundle();
  const nextRoundSlot =
    evaluation.decision === 'Next round' ? computeNextRoundSlot(ts.ms) : undefined;

  let reason = '';
  if (params.aiReasonGenerator) {
    try {
      const generated = await params.aiReasonGenerator({
        candidateName,
        companyName: interview.companyName,
        roleTitle: interview.roleTitle,
        matchScore,
        threshold,
        interviewScore: typeof interviewScore === 'number' ? interviewScore : null,
        interviewStatus: interview.status,
        linkedinStatus,
        githubStatus,
        decision: evaluation.decision,
        nextRound: evaluation.nextRound,
        matchedRule: evaluation.matchedRule,
      });
      if (generated && generated.trim().length > 12) {
        reason = generated.trim();
      }
    } catch {
      // Fallback below
    }
  }

  if (!reason) {
    if (interview.status === 'Missed') {
      reason = `${candidateName} was marked Rejected for ${interview.roleTitle} at ${interview.companyName} because the scheduled interview was missed (no interview score recorded; JD match ${matchScore}% vs ${threshold}% threshold). Verification recorded LinkedIn as "${linkedinStatus}" and GitHub as "${githubStatus}".`;
    } else if (evaluation.decision === 'Shortlisted') {
      reason = `${candidateName} achieved an interview score of ${interviewScore ?? 0}/100 and a JD match of ${matchScore}% (threshold ${threshold}%) for ${interview.roleTitle} at ${interview.companyName}. Profile checks passed cleanly (LinkedIn: ${linkedinStatus}; GitHub: ${githubStatus}), meeting all rules for automatic Shortlisted status.`;
    } else if (evaluation.decision === 'Next round') {
      reason = `${candidateName} scored ${interviewScore ?? 0}/100 in the AI interview with a ${matchScore}% JD match (threshold ${threshold}%) for ${interview.roleTitle} at ${interview.companyName}. Because ${evaluation.verificationIncomplete ? `verification status is currently "${linkedinStatus}" (LinkedIn) / "${githubStatus}" (GitHub)` : 'interview performance sits in the 50–74 progression band'}, Mastra AI scheduled "${evaluation.nextRound}" for ${nextRoundSlot?.ist}.`;
    } else {
      reason = `${candidateName} was evaluated as Rejected for ${interview.roleTitle} at ${interview.companyName} under rule: ${evaluation.matchedRule}. Recorded signals were JD match ${matchScore}% (threshold ${threshold}%), interview score ${interviewScore ?? 0}/100, LinkedIn "${linkedinStatus}", and GitHub "${githubStatus}".`;
    }
  }

  const decisionId = `aidec_${ts.ms}_${crypto.randomBytes(4).toString('hex')}`;
  const decisionRow: AiDecisionRow = {
    id: decisionId,
    decisionId,
    applicationId: appRow?.id || interview.applicationId,
    interviewId: interview.id,
    candidateId,
    authId: userId,
    candidateName,
    candidateEmail,
    companyId: interview.companyId,
    companyName: interview.companyName,
    roleTitle: interview.roleTitle,
    matchScore,
    threshold,
    interviewScore,
    interviewStatus: interview.status,
    linkedinStatus,
    githubStatus,
    portfolioStatus,
    decision: evaluation.decision,
    nextRound: evaluation.nextRound,
    nextRoundAt: nextRoundSlot?.iso,
    nextRoundAtIst: nextRoundSlot?.ist,
    reason,
    matchedRule: evaluation.matchedRule,
    rulesVersion: RULES_VERSION,
    decidedAt: ts.iso,
    decidedAtMs: ts.ms,
    decidedAtIst: ts.ist,
    decidedByAgent: 'Mastra AI',
  };

  store.aiDecisions.unshift(decisionRow);

  const updatedApps: ApplicationRecord[] = [];
  let foundApp = false;
  store.applications = store.applications.map((app) => {
    if (
      app.userId === userId &&
      (app.id === interview.applicationId ||
        (app.companyId.toLowerCase() === interview.companyId.toLowerCase() &&
          app.roleTitle.toLowerCase() === interview.roleTitle.toLowerCase()))
    ) {
      foundApp = true;
      const nextApp: ApplicationRecord = {
        ...app,
        status: evaluation.decision,
        interviewId: interview.id,
        interviewScore,
        interviewRecommendation: interview.report?.recommendation,
        aiDecisionId: decisionId,
        aiDecision: evaluation.decision,
        aiDecisionReason: reason,
        nextRound: evaluation.nextRound,
        nextRoundAt: nextRoundSlot?.iso,
        nextRoundAtIst: nextRoundSlot?.ist,
        aiDecisionRecord: decisionRow,
      };
      updatedApps.push(nextApp);
      return nextApp;
    }
    return app;
  });

  if (!foundApp) {
    const newApp: ApplicationRecord = {
      id: interview.applicationId || `app_${ts.ms}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      candidateName,
      candidateEmail,
      companyId: interview.companyId,
      companyName: interview.companyName,
      roleTitle: interview.roleTitle,
      matchScore,
      requiredThreshold: threshold,
      verdict: profile?.verdict?.verdict || 'Partially verified',
      status: evaluation.decision,
      interviewId: interview.id,
      interviewScore,
      interviewRecommendation: interview.report?.recommendation,
      aiDecisionId: decisionId,
      aiDecision: evaluation.decision,
      aiDecisionReason: reason,
      nextRound: evaluation.nextRound,
      nextRoundAt: nextRoundSlot?.iso,
      nextRoundAtIst: nextRoundSlot?.ist,
      aiDecisionRecord: decisionRow,
      appliedAt: interview.createdAt || ts.iso,
      skills: resume?.skills || interview.requiredSkills || [],
      reason,
    };
    store.applications.unshift(newApp);
    updatedApps.push(newApp);
  }

  const notifId = `cnotif_${ts.ms}_${crypto.randomBytes(3).toString('hex')}`;
  const notifRow: ClientNotificationRow = {
    id: notifId,
    notificationId: notifId,
    companyId: companyMeta.id,
    companyName: companyMeta.name,
    authId: userId,
    candidateName,
    roleTitle: interview.roleTitle,
    decision: evaluation.decision,
    nextRound: evaluation.nextRound,
    nextRoundAtIst: nextRoundSlot?.ist,
    reason,
    read: false,
    createdAt: ts.iso,
    createdAtMs: ts.ms,
    createdAtIst: ts.ist,
  };
  store.clientNotifications.unshift(notifRow);
  if (store.clientNotifications.length > 500) store.clientNotifications.length = 500;

  const actEntry = createActivityLogEntry(store, {
    actorAuthId: 'mastra_decision_agent',
    actorName: 'Mastra AI',
    actorRole: 'admin',
    action: 'ai_decision_made',
    entityType: 'aiDecisions',
    entityId: decisionId,
    companyName: interview.companyName,
    details: `Mastra AI decided "${evaluation.decision}" for ${candidateName} (${interview.companyName} — ${interview.roleTitle})`,
  });

  writeLocalStoreFile(store);

  await Promise.all([
    syncAiDecisionToConvex(decisionRow),
    syncClientNotificationToConvex(notifRow),
    syncActivityLogToConvex(actEntry),
    ...updatedApps.map((a) => syncApplicationToConvex(a)),
  ]);

  return decisionRow;
}

export async function runMissedInterviewsSweep(): Promise<number> {
  const store = await loadStore();
  const now = Date.now();
  const missedToSync: Array<{ interview: InterviewRecord; activity: ActivityLogRow }> = [];

  store.interviews = store.interviews.map((item) => {
    if (item.status === 'Scheduled') {
      const startMs = new Date(item.scheduledFor).getTime();
      if (!Number.isNaN(startMs) && now > startMs + 15 * 60_000) {
        const missedItem: InterviewRecord = { ...item, status: 'Missed' };
        const ownerUser = store.users.find((u) => u.id === item.userId);
        const activity = createActivityLogEntry(store, {
          actorAuthId: item.userId,
          actorName: ownerUser?.name || 'Candidate',
          actorRole: 'user',
          action: 'interview_missed',
          entityType: 'interview',
          entityId: item.id,
          companyName: item.companyName,
          details: `Interview marked Missed 15 minutes after slot (${item.companyName} — ${item.roleTitle})`,
        });
        missedToSync.push({ interview: missedItem, activity });
        return missedItem;
      }
    }
    return item;
  });

  if (missedToSync.length > 0) {
    writeLocalStoreFile(store);
    await Promise.all(
      missedToSync.flatMap(({ interview, activity }) => [
        syncInterviewToConvex(interview),
        syncActivityLogToConvex(activity),
      ])
    );
    for (const { interview } of missedToSync) {
      await runAiDecisionForInterview({
        userId: interview.userId,
        interview,
        trigger: 'interview.missed',
      });
    }
  }
  return missedToSync.length;
}

export function buildBookedSlotsByDate(interviews: InterviewRecord[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const item of interviews) {
    if (item.status === 'Cancelled') continue;
    if (!map[item.scheduledDate]) map[item.scheduledDate] = [];
    if (!map[item.scheduledDate].includes(item.startTime)) {
      map[item.scheduledDate].push(item.startTime);
    }
  }
  return map;
}

export async function getWorkspaceForUser(user: AuthUser) {
  await runMissedInterviewsSweep();
  const store = await loadStore();

  const resume = store.resumesByUser[user.id] || null;
  const profile = store.profilesByUser[user.id] || null;
  const applications = store.applications.filter((a) => a.userId === user.id);
  const interviews = store.interviews.filter((i) => i.userId === user.id);

  return {
    resume,
    profile,
    applications,
    interviews,
    bookedSlotsByDate: buildBookedSlotsByDate(store.interviews),
  };
}

export async function generateResumeUploadUrlForUser(): Promise<{
  uploadUrl: string | null;
}> {
  const res = await mutationFromConvex<string>('ats:generateResumeUploadUrl', {});
  if (res.ok && res.data) {
    return { uploadUrl: res.data };
  }
  return { uploadUrl: null };
}

export async function saveResumeForUser(params: {
  userId: string;
  resume: ParsedResume;
  fileName: string;
  mimeType: string;
  base64Data?: string;
  storageId?: string;
}): Promise<{ resume: ParsedResume; storedFileId: string }> {
  const store = await loadStore();
  const candidateId =
    params.resume.candidateId || `cand_${params.userId.slice(-8)}_${Date.now().toString(36)}`;
  const safeOriginalName = path.basename(
    params.fileName || params.resume.sourceFileName || 'resume.pdf'
  );
  const mimeType = params.mimeType || 'application/octet-stream';

  let resolvedStorageId = params.storageId?.trim() || undefined;
  let storedFileId = resolvedStorageId || params.resume.storedFileId || '';
  let sizeBytes = 0;

  if (resolvedStorageId) {
    store.filesMeta[resolvedStorageId] = {
      id: resolvedStorageId,
      userId: params.userId,
      originalName: safeOriginalName,
      mimeType,
      storageId: resolvedStorageId,
      sizeBytes: 0,
      uploadedAt: new Date().toISOString(),
    };
  } else {
    const buffer = params.base64Data
      ? Buffer.from(params.base64Data, 'base64')
      : Buffer.from(params.resume.rawText || '', 'utf8');
    sizeBytes = buffer.length;

    if (IS_VERCEL) {
      // On Vercel never write local files; upload server-side via Convex upload URL if needed
      const urlRes = await generateResumeUploadUrlForUser();
      if (urlRes.uploadUrl) {
        const uploadResp = await fetch(urlRes.uploadUrl, {
          method: 'POST',
          headers: { 'Content-Type': mimeType },
          body: new Uint8Array(buffer),
        });
        if (uploadResp.ok) {
          const uploadedJson = (await uploadResp.json()) as { storageId?: string };
          if (uploadedJson.storageId) {
            resolvedStorageId = uploadedJson.storageId;
            storedFileId = uploadedJson.storageId;
          }
        }
      }
      if (!storedFileId) {
        storedFileId = `cvx_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      }
    } else {
      ensureLocalDirs();
      const fileId = `file_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const diskName = `${fileId}.bin`;
      const targetPath = path.resolve(FILES_DIR, diskName);
      if (!targetPath.startsWith(FILES_DIR + path.sep)) {
        throw new Error('Invalid storage path.');
      }
      fs.writeFileSync(targetPath, buffer);
      storedFileId = fileId;
      store.filesMeta[fileId] = {
        id: fileId,
        userId: params.userId,
        originalName: safeOriginalName,
        mimeType,
        diskName,
        sizeBytes,
        uploadedAt: new Date().toISOString(),
      };
    }
  }

  const savedResume: ParsedResume = {
    ...params.resume,
    sourceFileName: safeOriginalName,
    sourceMimeType: mimeType,
    storedFileId: storedFileId || undefined,
    candidateId,
  };
  store.resumesByUser[params.userId] = savedResume;

  const ownerUser = store.users.find((u) => u.id === params.userId);
  let actEntry: ActivityLogRow | null = null;
  if (ownerUser) {
    actEntry = createActivityLogEntry(store, {
      actorAuthId: params.userId,
      actorName: ownerUser.name,
      actorRole: ownerUser.role,
      action: 'resume_uploaded',
      entityType: 'candidate',
      entityId: candidateId,
      details: `Uploaded resume "${safeOriginalName}" (${savedResume.skills.length} skills extracted)`,
    });
  }

  writeLocalStoreFile(store);

  const syncTasks: Array<Promise<boolean>> = [
    syncCandidateToConvex(params.userId, savedResume, {
      storageId: resolvedStorageId,
      mimeType,
      sizeBytes,
    }),
  ];
  if (ownerUser) {
    syncTasks.push(
      syncProfileToConvex(
        ownerUser,
        savedResume,
        store.profilesByUser[params.userId]?.verdict?.verdict
      )
    );
  }
  if (actEntry) {
    syncTasks.push(syncActivityLogToConvex(actEntry));
  }
  await Promise.all(syncTasks);

  return { resume: savedResume, storedFileId };
}

export async function getResumeFileForUser(userId: string): Promise<
  | {
      kind: 'convex_url';
      url: string;
      originalName: string;
      mimeType: string;
    }
  | {
      kind: 'local_file';
      filePath: string;
      originalName: string;
      mimeType: string;
    }
  | null
> {
  const store = await loadStore();
  const resume = store.resumesByUser[userId];
  if (!resume) return null;

  const fileId = resume.storedFileId;
  const meta = fileId ? store.filesMeta[fileId] : undefined;
  const originalName = meta?.originalName || resume.sourceFileName || 'Resume.pdf';
  const mimeType = meta?.mimeType || resume.sourceMimeType || 'application/octet-stream';

  const storageId = meta?.storageId || (fileId && !fileId.startsWith('file_') ? fileId : undefined);
  if (storageId) {
    const url = await queryFromConvex<string | null>('ats:getResumeDownloadUrl', {
      storageId,
    });
    if (url) {
      return { kind: 'convex_url', url, originalName, mimeType };
    }
  }

  if (!IS_VERCEL && meta && meta.userId === userId && meta.diskName) {
    const resolved = path.resolve(FILES_DIR, meta.diskName);
    if (resolved.startsWith(FILES_DIR + path.sep) && fs.existsSync(resolved)) {
      return {
        kind: 'local_file',
        filePath: resolved,
        originalName,
        mimeType,
      };
    }
  }
  return null;
}

export async function getResumeFileForAdmin(authId: string) {
  return await getResumeFileForUser(authId);
}

export async function saveProfileForUser(
  userId: string,
  profile: CandidateProfileRecord
): Promise<CandidateProfileRecord> {
  const store = await loadStore();
  const ts = toTimestampBundle();
  const candidateId = profile.resume.candidateId || `cand_${userId}`;

  const scoped: CandidateProfileRecord = {
    ...profile,
    userId,
    updatedAt: ts.iso,
  };
  store.profilesByUser[userId] = scoped;

  const othersMatches = store.matchResults.filter((m) => m.authId !== userId);
  const newMatches: MatchResultRow[] = (profile.matches || []).map((m) => ({
    id: `m_${userId}_${m.company.id}_${m.bestJd.id}`,
    matchId: `m_${userId}_${m.company.id}_${m.bestJd.id}`,
    candidateId,
    userAuthId: userId,
    authId: userId,
    candidateName: profile.resume.name || 'Candidate',
    candidateEmail: profile.resume.email || '',
    companyId: m.company.id,
    companyName: m.company.name,
    jobId: m.bestJd.id,
    jdId: m.bestJd.id,
    roleTitle: m.bestJd.title,
    score: m.score,
    threshold: m.bestJd.minMatchScore,
    minMatchScore: m.bestJd.minMatchScore,
    matched: m.matched,
    matchedSkills: m.matchedSkills,
    missingSkills: m.missingSkills,
    reason: m.aiReason,
    aiSummary: profile.aiOverallSummary,
    evaluatedAt: ts.iso,
    evaluatedAtMs: ts.ms,
    evaluatedAtIst: ts.ist,
    createdAt: ts.iso,
    createdAtIst: ts.ist,
  }));
  store.matchResults = [...newMatches, ...othersMatches];

  const candName = profile.resume.name || 'Candidate';
  const gh = profile.github;
  const ghUrl = gh?.username ? `https://github.com/${gh.username}` : profile.resume.links.github || undefined;
  const ghStatus =
    gh?.status === 'verified'
      ? 'Verified'
      : gh?.status === 'no_link'
      ? 'Unverifiable'
      : ghUrl
      ? 'Link found not checked'
      : 'Unverifiable';
  const ghEvidence =
    gh?.status === 'verified'
      ? `@${gh.username} · ${gh.repos.length} public repos · ${gh.totalContributions} yearly contributions`
      : gh?.errorMessage || 'No GitHub URL found in resume.';
  const ghReason =
    gh?.status === 'verified'
      ? `Verified ${gh.verifiedTechnicalCount}/${gh.technicalSkillCount} technical skills (${gh.coveragePercent}% coverage).`
      : gh?.errorMessage || 'GitHub profile could not be verified.';

  const li = profile.linkedin;
  const rawLiUrl = li.profileUrl || profile.resume.links.linkedin || '';
  let liUrl: string | undefined = rawLiUrl || undefined;
  let liStatus: LinkedInVerificationStatus = 'Not provided';
  if (li.noLinkedInConfirmed || li.status === 'Not provided') {
    liStatus = 'Not provided';
    liUrl = undefined;
  } else if (
    li.status === 'Verified' ||
    li.status === 'Profile PDF verified' ||
    li.status === 'Mismatch found' ||
    li.status === 'Invalid link'
  ) {
    liStatus = li.status;
  } else if (rawLiUrl) {
    const check = validatePersonalLinkedInUrl(rawLiUrl);
    if (check.ok && check.normalizedUrl) {
      liUrl = check.normalizedUrl;
      liStatus = 'Verified';
    } else {
      liStatus = 'Invalid link';
    }
  }

  const liEvidence = liUrl
    ? `${li.handle ? `/in/${li.handle}` : liUrl} · ${
        li.pdfUploaded
          ? 'Profile PDF inspected'
          : li.nameSlugMatch
          ? 'Name slug matches · URL verified'
          : 'Personal /in/ URL verified'
      }`
    : liStatus === 'Invalid link'
    ? 'Non-personal or invalid LinkedIn URL'
    : 'Not provided by candidate.';
  const liReason = profile.mastraReport?.linkedinSummary || li.summaryMessage;

  const pf = profile.portfolio;
  const pfUrl = pf.url || profile.resume.links.portfolio || undefined;
  const pfStatus =
    pf.status === 'reachable' ? 'Verified' : pfUrl ? 'Link found not checked' : 'Not provided';
  const pfEvidence = pfUrl
    ? `${pf.title ? `${pf.title} · ` : ''}${pf.status === 'reachable' ? 'HTTP reachable' : 'Link recorded'}`
    : 'No portfolio URL provided.';
  const pfReason = profile.mastraReport?.portfolioSummary || pf.message;

  const newVerificationRows: VerificationReportRow[] = [
    {
      id: `vrep_${userId}_github`,
      reportId: `vrep_${userId}_github`,
      candidateId,
      authId: userId,
      candidateName: candName,
      source: 'github',
      url: ghUrl,
      status: ghStatus,
      evidence: ghEvidence,
      reason: ghReason,
      coveragePercent: gh?.coveragePercent ?? 0,
      checkedAt: ts.iso,
      checkedAtMs: ts.ms,
      checkedAtIst: ts.ist,
    },
    {
      id: `vrep_${userId}_linkedin`,
      reportId: `vrep_${userId}_linkedin`,
      candidateId,
      authId: userId,
      candidateName: candName,
      source: 'linkedin',
      url: liUrl,
      status: liStatus,
      evidence: liEvidence,
      reason: liReason,
      checkedAt: ts.iso,
      checkedAtMs: ts.ms,
      checkedAtIst: ts.ist,
    },
    {
      id: `vrep_${userId}_portfolio`,
      reportId: `vrep_${userId}_portfolio`,
      candidateId,
      authId: userId,
      candidateName: candName,
      source: 'portfolio',
      url: pfUrl,
      status: pfStatus,
      evidence: pfEvidence,
      reason: pfReason,
      checkedAt: ts.iso,
      checkedAtMs: ts.ms,
      checkedAtIst: ts.ist,
    },
  ];
  store.verificationReports = [
    ...newVerificationRows,
    ...store.verificationReports.filter((r) => r.authId !== userId),
  ];

  let githubCacheRow: StoredGitHubCacheRow | undefined;
  if (gh?.username) {
    githubCacheRow = {
      username: gh.username,
      authId: userId,
      profileUrl: ghUrl,
      status: gh.status,
      publicRepos: gh.repos.length,
      totalContributions: gh.totalContributions,
      coveragePercent: gh.coveragePercent,
      fetchedAt: ts.iso,
      fetchedAtMs: ts.ms,
      fetchedAtIst: ts.ist,
    };
    store.githubCacheByUser[userId] = githubCacheRow;
  }

  let linkedinProfileRow: StoredLinkedInProfileRow | undefined;
  if (liUrl) {
    linkedinProfileRow = {
      authId: userId,
      profileUrl: liUrl,
      handle: li.handle ?? undefined,
      status: liStatus,
      nameSlugMatch: li.nameSlugMatch,
      pdfUploaded: Boolean(li.pdfUploaded),
      verifiedAt: ts.iso,
      verifiedAtMs: ts.ms,
      verifiedAtIst: ts.ist,
    };
    store.linkedinProfilesByUser[userId] = linkedinProfileRow;
  }

  const ownerUser = store.users.find((u) => u.id === userId);
  let actEntry: ActivityLogRow | null = null;
  if (ownerUser) {
    actEntry = createActivityLogEntry(store, {
      actorAuthId: userId,
      actorName: ownerUser.name,
      actorRole: ownerUser.role,
      action: 'verification_and_matching_saved',
      entityType: 'verificationReports',
      entityId: candidateId,
      details: `Saved GitHub (${ghStatus}), LinkedIn (${liStatus}), Portfolio (${pfStatus}) & scored ${newMatches.length} role(s)`,
    });
  }

  writeLocalStoreFile(store);

  const tasks: Array<Promise<boolean>> = [
    syncCandidateToConvex(userId, profile.resume, { profile: scoped }),
    syncMutationToConvex('ats:saveMatchResultsBatch', {
      authId: userId,
      rows: newMatches.map((row) => ({
        matchId: row.id,
        candidateId: row.candidateId,
        userAuthId: row.userAuthId,
        authId: row.authId,
        candidateName: row.candidateName,
        candidateEmail: row.candidateEmail,
        companyId: row.companyId,
        companyName: row.companyName,
        jobId: row.jobId,
        roleTitle: row.roleTitle,
        score: row.score,
        threshold: row.threshold,
        matched: row.matched,
        matchedSkills: row.matchedSkills,
        missingSkills: row.missingSkills,
        reason: row.reason,
        aiSummary: row.aiSummary,
        evaluatedAt: row.evaluatedAt,
        evaluatedAtMs: row.evaluatedAtMs,
        evaluatedAtIst: row.evaluatedAtIst,
      })),
    }).then((r) => r.ok),
    syncMutationToConvex('ats:saveVerificationReportsBatch', {
      authId: userId,
      rows: newVerificationRows.map((row) => ({
        reportId: row.id,
        candidateId: row.candidateId,
        authId: row.authId,
        candidateName: row.candidateName,
        source: row.source,
        url: row.url,
        status: row.status,
        evidence: row.evidence,
        reason: row.reason,
        matches: row.source === 'linkedin' ? li.pdfMatches : undefined,
        mismatches: row.source === 'linkedin' ? li.pdfMismatches : undefined,
        coveragePercent: row.coveragePercent,
        checkedAt: row.checkedAt,
        checkedAtMs: row.checkedAtMs,
        checkedAtIst: row.checkedAtIst,
      })),
      githubCache: githubCacheRow,
      linkedinProfile: linkedinProfileRow,
    }).then((r) => r.ok),
  ];

  if (ownerUser) {
    tasks.push(syncProfileToConvex(ownerUser, profile.resume, profile.verdict.verdict));
  }
  if (actEntry) {
    tasks.push(syncActivityLogToConvex(actEntry));
  }

  await Promise.all(tasks);
  return scoped;
}

export async function getProfileForUser(userId: string): Promise<{
  resume: ParsedResume | null;
  profile: CandidateProfileRecord | null;
}> {
  const store = await loadStore();
  return {
    resume: store.resumesByUser[userId] || null,
    profile: store.profilesByUser[userId] || null,
  };
}

export async function addApplicationForUser(
  userId: string,
  record: ApplicationRecord
): Promise<ApplicationRecord[]> {
  const store = await loadStore();
  const scoped: ApplicationRecord = {
    ...record,
    userId,
    status: record.status || 'Applied',
  };
  const existsIdx = store.applications.findIndex(
    (a) => a.userId === userId && a.companyId === scoped.companyId && a.roleTitle === scoped.roleTitle
  );
  if (existsIdx >= 0) {
    store.applications[existsIdx] = { ...store.applications[existsIdx], ...scoped };
  } else {
    store.applications.unshift(scoped);
  }

  const ownerUser = store.users.find((u) => u.id === userId);
  const actEntry = createActivityLogEntry(store, {
    actorAuthId: userId,
    actorName: ownerUser?.name || scoped.candidateName,
    actorRole: 'user',
    action: 'application_created',
    entityType: 'application',
    entityId: scoped.id,
    companyName: scoped.companyName,
    details: `Applied to ${scoped.companyName} — ${scoped.roleTitle} (${scoped.matchScore}% fit)`,
  });

  writeLocalStoreFile(store);

  await Promise.all([syncApplicationToConvex(scoped), syncActivityLogToConvex(actEntry)]);

  return store.applications.filter((a) => a.userId === userId);
}

export async function upsertInterviewForUser(
  userId: string,
  record: InterviewRecord
): Promise<{
  interviews: InterviewRecord[];
  applications: ApplicationRecord[];
}> {
  const store = await loadStore();
  const scoped: InterviewRecord = { ...record, userId };
  const idx = store.interviews.findIndex((i) => i.id === scoped.id && i.userId === userId);
  if (idx >= 0) {
    store.interviews[idx] = scoped;
  } else {
    store.interviews.unshift(scoped);
  }

  const updatedAppsToSync: ApplicationRecord[] = [];
  store.applications = store.applications.map((app) => {
    if (
      app.userId === userId &&
      app.companyId === scoped.companyId &&
      app.roleTitle === scoped.roleTitle
    ) {
      const updatedApp: ApplicationRecord = {
        ...app,
        status:
          scoped.status === 'Completed'
            ? 'Interview completed'
            : scoped.status === 'Cancelled'
            ? 'Applied'
            : 'Interview scheduled',
        interviewId: scoped.id,
        interviewScore: scoped.report?.overallScore,
        interviewRecommendation: scoped.report?.recommendation,
      };
      updatedAppsToSync.push(updatedApp);
      return updatedApp;
    }
    return app;
  });

  const ownerUser = store.users.find((u) => u.id === userId);
  const actEntry = createActivityLogEntry(store, {
    actorAuthId: userId,
    actorName: ownerUser?.name || 'Candidate',
    actorRole: 'user',
    action: idx >= 0 ? 'interview_rescheduled' : 'interview_scheduled',
    entityType: 'interview',
    entityId: scoped.id,
    companyName: scoped.companyName,
    details: `${idx >= 0 ? 'Rescheduled' : 'Scheduled'} ${scoped.mode} AI interview at ${scoped.companyName} (${scoped.scheduledDate} ${scoped.startTime})`,
  });

  writeLocalStoreFile(store);

  await Promise.all([
    syncInterviewToConvex(scoped),
    syncActivityLogToConvex(actEntry),
    ...updatedAppsToSync.map((a) => syncApplicationToConvex(a)),
  ]);

  return {
    interviews: store.interviews.filter((i) => i.userId === userId),
    applications: store.applications.filter((a) => a.userId === userId),
  };
}

export async function patchInterviewForUser(
  userId: string,
  interviewId: string,
  patch: Partial<InterviewRecord>,
  aiReasonGenerator?: Parameters<typeof runAiDecisionForInterview>[0]['aiReasonGenerator']
): Promise<{
  interviews: InterviewRecord[];
  applications: ApplicationRecord[];
  latestDecision?: AiDecisionRow | null;
}> {
  const store = await loadStore();
  let updatedInterview: InterviewRecord | null = null;
  const nowIso = new Date().toISOString();

  store.interviews = store.interviews.map((item) => {
    if (item.id === interviewId && item.userId === userId) {
      const merged: InterviewRecord = { ...item, ...patch, userId };
      if (patch.status === 'Live' && !merged.startedAt) {
        merged.startedAt = nowIso;
      }
      if (patch.status === 'Completed' && !merged.endedAt) {
        merged.endedAt = nowIso;
      }
      updatedInterview = merged;
      return merged;
    }
    return item;
  });

  const updatedAppsToSync: ApplicationRecord[] = [];
  let actEntry: ActivityLogRow | null = null;

  if (updatedInterview) {
    const iv = updatedInterview as InterviewRecord;
    store.applications = store.applications.map((app) => {
      if (
        app.userId === userId &&
        app.companyId === iv.companyId &&
        app.roleTitle === iv.roleTitle
      ) {
        const nextStatus: ApplicationRecord['status'] =
          app.aiDecision ||
          (iv.status === 'Completed' || iv.report
            ? 'Interview completed'
            : iv.status === 'Cancelled'
            ? 'Applied'
            : 'Interview scheduled');
        const nextApp: ApplicationRecord = {
          ...app,
          status: nextStatus,
          interviewId: iv.id,
          interviewScore: iv.report?.overallScore,
          interviewRecommendation: iv.report?.recommendation,
        };
        updatedAppsToSync.push(nextApp);
        return nextApp;
      }
      return app;
    });

    if (patch.status || patch.report) {
      const ownerUser = store.users.find((u) => u.id === userId);
      const actionMap: Record<string, string> = {
        Live: 'interview_started',
        Completed: 'interview_completed',
        Cancelled: 'interview_cancelled',
        Missed: 'interview_missed',
      };
      const action = (patch.status && actionMap[patch.status]) || 'interview_evaluated';
      actEntry = createActivityLogEntry(store, {
        actorAuthId: userId,
        actorName: ownerUser?.name || 'Candidate',
        actorRole: 'user',
        action,
        entityType: 'interview',
        entityId: iv.id,
        companyName: iv.companyName,
        details: `${iv.companyName} interview status -> ${iv.status}${iv.report ? ` (${iv.report.overallScore}/100, ${iv.report.recommendation})` : ''}`,
      });
    }
  }

  writeLocalStoreFile(store);

  if (updatedInterview) {
    const tasks: Array<Promise<boolean>> = [
      syncInterviewToConvex(updatedInterview),
      ...updatedAppsToSync.map((a) => syncApplicationToConvex(a)),
    ];
    if (actEntry) tasks.push(syncActivityLogToConvex(actEntry));
    await Promise.all(tasks);
  }

  let latestDecision: AiDecisionRow | null = null;
  if (
    updatedInterview &&
    (updatedInterview as InterviewRecord).status === 'Completed' &&
    (updatedInterview as InterviewRecord).report
  ) {
    latestDecision = await runAiDecisionForInterview({
      userId,
      interview: updatedInterview as InterviewRecord,
      trigger: 'interview.completed',
      aiReasonGenerator,
    });
  }

  const refreshed = await loadStore();
  return {
    interviews: refreshed.interviews.filter((i) => i.userId === userId),
    applications: refreshed.applications.filter((a) => a.userId === userId),
    latestDecision,
  };
}

export async function getAdminOverviewOnServer() {
  const store = await loadStore();
  return {
    users: store.users.map(toPublicUser),
    applications: store.applications,
    aiDecisions: store.aiDecisions,
    interviews: store.interviews.map((i) => ({
      id: i.id,
      userId: i.userId,
      companyId: i.companyId,
      companyName: i.companyName,
      roleTitle: i.roleTitle,
      scheduledDate: i.scheduledDate,
      startTime: i.startTime,
      mode: i.mode,
      status: i.status,
      overallScore: i.report?.overallScore,
      recommendation: i.report?.recommendation,
    })),
  };
}

export async function approveClientOnServer(
  clientId: string,
  adminUser?: AuthUser,
  note?: string
): Promise<AuthUser[]> {
  await updateBetterAuthUserApproval(clientId, 'approved').catch(() => undefined);
  const store = await loadStore();
  let targetClient: StoredUser | null = null;
  const decidedAt = new Date().toISOString();
  store.users = store.users.map((u) => {
    if (u.id === clientId && u.role === 'client') {
      targetClient = {
        ...u,
        approved: true,
        approvalStatus: 'approved',
        decisionReason: note?.trim() || undefined,
        decidedBy: adminUser?.email || 'admin',
        decidedAt,
      };
      return targetClient;
    }
    return u;
  });

  if (targetClient) {
    const tc = targetClient as StoredUser;
    const authEvt = createAuthEventEntry(store, {
      authId: tc.id,
      role: 'client',
      name: tc.name,
      email: tc.email,
      companyId: tc.companyId,
      companyName: tc.companyName,
      event: 'client_approved',
      details: `Approved by admin ${adminUser?.email || 'system'}${note?.trim() ? ` (${note.trim()})` : ''}`,
    });
    const actEntry = createActivityLogEntry(store, {
      actorAuthId: adminUser?.id || 'admin',
      actorName: adminUser?.name || 'Admin',
      actorRole: 'admin',
      action: 'client_approved',
      entityType: 'profile',
      entityId: tc.id,
      companyName: tc.companyName,
      details: `Approved partner company ${tc.companyName || tc.name} (${tc.email})${note?.trim() ? ` — ${note.trim()}` : ''}`,
    });
    writeLocalStoreFile(store);
    await Promise.all([
      syncProfileToConvex(tc),
      syncAuthEventToConvex(authEvt),
      syncActivityLogToConvex(actEntry),
    ]);
  } else {
    writeLocalStoreFile(store);
  }

  return store.users.map(toPublicUser);
}

export async function rejectClientOnServer(
  clientId: string,
  reason: string,
  adminUser?: AuthUser
): Promise<{ ok: true; users: AuthUser[] } | { ok: false; error: string }> {
  const cleanReason = (reason || '').trim();
  if (!cleanReason || cleanReason.length < 3) {
    return { ok: false, error: 'A rejection reason is required.' };
  }
  await updateBetterAuthUserApproval(clientId, 'rejected').catch(() => undefined);
  const store = await loadStore();
  let targetClient: StoredUser | null = null;
  const decidedAt = new Date().toISOString();
  store.users = store.users.map((u) => {
    if (u.id === clientId && u.role === 'client') {
      targetClient = {
        ...u,
        approved: false,
        approvalStatus: 'rejected',
        decisionReason: cleanReason,
        decidedBy: adminUser?.email || 'admin',
        decidedAt,
      };
      return targetClient;
    }
    return u;
  });

  if (targetClient) {
    const tc = targetClient as StoredUser;
    const authEvt = createAuthEventEntry(store, {
      authId: tc.id,
      role: 'client',
      name: tc.name,
      email: tc.email,
      companyId: tc.companyId,
      companyName: tc.companyName,
      event: 'client_rejected',
      details: `Rejected by admin ${adminUser?.email || 'system'}: ${cleanReason}`,
    });
    const actEntry = createActivityLogEntry(store, {
      actorAuthId: adminUser?.id || 'admin',
      actorName: adminUser?.name || 'Admin',
      actorRole: 'admin',
      action: 'client_rejected',
      entityType: 'profile',
      entityId: tc.id,
      companyName: tc.companyName,
      details: `Rejected partner company ${tc.companyName || tc.name} (${tc.email}) — Reason: ${cleanReason}`,
    });
    writeLocalStoreFile(store);
    await Promise.all([
      syncProfileToConvex(tc),
      syncAuthEventToConvex(authEvt),
      syncActivityLogToConvex(actEntry),
    ]);
  } else {
    writeLocalStoreFile(store);
  }

  return { ok: true, users: store.users.map(toPublicUser) };
}

export async function getClientApplicationsOnServer(
  companyName?: string
): Promise<ClientMatchedCandidateRow[]> {
  const store = await loadStore();
  if (!companyName) return [];
  const targetCompany = findCompanyByIdOrName(companyName);
  const targetId = targetCompany.id.toLowerCase();
  const targetNameLower = targetCompany.name.toLowerCase();

  const rowsByKey = new Map<string, ClientMatchedCandidateRow>();

  for (const app of store.applications) {
    if (
      app.companyId.toLowerCase() === targetId ||
      app.companyName.toLowerCase() === targetNameLower
    ) {
      const iv = store.interviews.find(
        (i) =>
          i.userId === app.userId &&
          (i.id === app.interviewId || i.companyId.toLowerCase() === targetId)
      );
      const matchRow = store.matchResults.find(
        (m) =>
          m.authId === app.userId &&
          m.companyId.toLowerCase() === targetId &&
          m.roleTitle === app.roleTitle
      );
      const latestDecision = store.aiDecisions.find(
        (d) =>
          d.authId === app.userId &&
          d.companyId.toLowerCase() === targetId &&
          d.roleTitle === app.roleTitle
      );
      const liRep = store.verificationReports.find(
        (r) => r.authId === app.userId && r.source === 'linkedin'
      );
      const ghRep = store.verificationReports.find(
        (r) => r.authId === app.userId && r.source === 'github'
      );
      const key = `${app.userId}::${app.roleTitle}`;
      rowsByKey.set(key, {
        id: app.id,
        userId: app.userId,
        candidateName: app.candidateName,
        candidateEmail: app.candidateEmail,
        companyId: targetCompany.id,
        companyName: targetCompany.name,
        roleTitle: app.roleTitle,
        matchScore: app.matchScore,
        requiredThreshold: app.requiredThreshold ?? targetCompany.minMatchScore,
        matched: app.matchScore >= (app.requiredThreshold ?? targetCompany.minMatchScore),
        verdict: app.verdict,
        status: latestDecision?.decision || app.aiDecision || app.status,
        interviewScore: app.interviewScore ?? iv?.report?.overallScore,
        interviewRecommendation: app.interviewRecommendation ?? iv?.report?.recommendation,
        interviewStatus: iv?.status,
        aiDecision: latestDecision?.decision ?? app.aiDecision ?? null,
        aiDecisionReason: latestDecision?.reason ?? app.aiDecisionReason,
        nextRound: latestDecision?.nextRound ?? app.nextRound,
        nextRoundAtIst: latestDecision?.nextRoundAtIst ?? app.nextRoundAtIst,
        decidedAtIst: latestDecision?.decidedAtIst,
        linkedinStatus: liRep?.status,
        githubStatus: ghRep?.status,
        reason: latestDecision?.reason || matchRow?.reason || app.reason,
        skills: app.skills,
        appliedAt: app.appliedAt,
        source: 'applied',
      });
    }
  }

  for (const m of store.matchResults) {
    if (m.companyId.toLowerCase() === targetId && m.matched) {
      const key = `${m.authId}::${m.roleTitle}`;
      if (rowsByKey.has(key)) continue;
      const profile = store.profilesByUser[m.authId];
      const iv = store.interviews.find(
        (i) =>
          i.userId === m.authId &&
          i.companyId.toLowerCase() === targetId &&
          i.roleTitle === m.roleTitle
      );
      const latestDecision = store.aiDecisions.find(
        (d) =>
          d.authId === m.authId &&
          d.companyId.toLowerCase() === targetId &&
          d.roleTitle === m.roleTitle
      );
      const liRep = store.verificationReports.find(
        (r) => r.authId === m.authId && r.source === 'linkedin'
      );
      const ghRep = store.verificationReports.find(
        (r) => r.authId === m.authId && r.source === 'github'
      );
      rowsByKey.set(key, {
        id: m.id,
        userId: m.authId,
        candidateName: m.candidateName,
        candidateEmail: m.candidateEmail,
        companyId: targetCompany.id,
        companyName: targetCompany.name,
        roleTitle: m.roleTitle,
        matchScore: m.score,
        requiredThreshold: m.minMatchScore,
        matched: m.matched,
        verdict: profile?.verdict?.verdict || 'Partially verified',
        status:
          latestDecision?.decision ||
          (iv?.report || iv?.status === 'Completed'
            ? 'Interview completed'
            : iv
            ? 'Interview scheduled'
            : 'Matched'),
        interviewScore: iv?.report?.overallScore,
        interviewRecommendation: iv?.report?.recommendation,
        interviewStatus: iv?.status,
        aiDecision: latestDecision?.decision ?? null,
        aiDecisionReason: latestDecision?.reason,
        nextRound: latestDecision?.nextRound,
        nextRoundAtIst: latestDecision?.nextRoundAtIst,
        decidedAtIst: latestDecision?.decidedAtIst,
        linkedinStatus: liRep?.status,
        githubStatus: ghRep?.status,
        reason: latestDecision?.reason || m.reason,
        skills: profile?.resume?.skills || m.matchedSkills,
        source: 'matched',
      });
    }
  }

  return Array.from(rowsByKey.values()).sort((a, b) => b.matchScore - a.matchScore);
}

export async function getClientNotificationsOnServer(
  companyName?: string
): Promise<ClientNotificationRow[]> {
  if (!companyName) return [];
  const store = await loadStore();
  const target = findCompanyByIdOrName(companyName);
  return store.clientNotifications.filter(
    (n) =>
      n.companyId.toLowerCase() === target.id.toLowerCase() ||
      n.companyName.toLowerCase() === target.name.toLowerCase()
  );
}

export async function markClientNotificationsReadOnServer(
  companyName?: string
): Promise<ClientNotificationRow[]> {
  if (!companyName) return [];
  const store = await loadStore();
  const target = findCompanyByIdOrName(companyName);
  let changed = false;
  store.clientNotifications = store.clientNotifications.map((n) => {
    if (
      (n.companyId.toLowerCase() === target.id.toLowerCase() ||
        n.companyName.toLowerCase() === target.name.toLowerCase()) &&
      !n.read
    ) {
      changed = true;
      return { ...n, read: true };
    }
    return n;
  });
  if (changed) {
    writeLocalStoreFile(store);
    await syncMutationToConvex('ats:markClientNotificationsRead', { companyId: target.id });
  }
  return await getClientNotificationsOnServer(companyName);
}

function buildDefaultImportsForUser(
  user: AuthUser,
  resume: ParsedResume | null
): {
  emails: UserInboxEmail[];
  drive: UserDriveItem[];
  docs: UserGoogleDoc[];
} {
  const { firstName, lastName } = splitNameParts(user.name);
  const pdfFileName = `${firstName}_${lastName}_Resume.pdf`;
  const docxFileName = `${firstName}_${lastName}_CV_2026.docx`;

  const emails: UserInboxEmail[] = [
    {
      id: `mail_${user.id}_1`,
      userId: user.id,
      tab: 'Primary',
      fromName: user.name,
      fromEmail: user.email,
      subject: 'My updated resume',
      snippet: `Hi ${firstName}, attaching my updated resume (${pdfFileName}) for engineering roles.`,
      body: `Hi ${firstName},\n\nAttaching my latest resume (${pdfFileName}) sent from my personal account (${user.email}) so I can import it into my ATS workspace.\n\nBest,\n${user.name}`,
      time: '10:24 AM',
      hasAttachment: true,
      attachment: {
        fileName: pdfFileName,
        fileType: 'pdf',
        sizeLabel: '184 KB',
      },
      imported: false,
    },
    {
      id: `mail_${user.id}_2`,
      userId: user.id,
      tab: 'Primary',
      fromName: user.name,
      fromEmail: user.email,
      subject: 'Resume for 2026 role applications',
      snippet: `Backup DOCX copy (${docxFileName}) saved for open role matching.`,
      body: `Backup copy of my resume (${docxFileName}) archived in my own mailbox (${user.email}). Ready for ATS parsing and role matching.`,
      time: 'Yesterday',
      hasAttachment: true,
      attachment: {
        fileName: docxFileName,
        fileType: 'docx',
        sizeLabel: '142 KB',
      },
      imported: false,
    },
    {
      id: `mail_${user.id}_3`,
      userId: user.id,
      tab: 'Updates',
      fromName: 'TSIT Digital Talent Team',
      fromEmail: 'careers@tsitdigital.com',
      subject: '31 open roles across 10 hiring companies',
      snippet: 'Explore roles at TSIT Digital, Ofofo, Zoho, Flipkart, Bosch, Infosys, and more.',
      body: `Hello ${firstName},\n\nExplore open engineering, AI, data, cloud, and QA automation roles across TSIT Digital and 9 partner employers.`,
      time: 'Dec 8',
      hasAttachment: false,
      imported: false,
    },
  ];

  const drive: UserDriveItem[] = [
    {
      id: `drv_${user.id}_1`,
      userId: user.id,
      folder: 'Resumes',
      name: `${firstName}_${lastName}_Resume.pdf`,
      fileType: 'pdf',
      sizeLabel: '196 KB',
      modifiedAt: 'Dec 7, 2026',
      owner: 'me',
      importable: true,
      imported: false,
    },
    {
      id: `drv_${user.id}_2`,
      userId: user.id,
      folder: 'Resumes',
      name: `${firstName}_Resume_v2.docx`,
      fileType: 'docx',
      sizeLabel: '148 KB',
      modifiedAt: 'Dec 4, 2026',
      owner: 'me',
      importable: true,
      imported: false,
    },
    {
      id: `drv_${user.id}_3`,
      userId: user.id,
      folder: 'Job Search 2026',
      name: `${firstName}_${lastName}_Career_Notes.docx`,
      fileType: 'docx',
      sizeLabel: '64 KB',
      modifiedAt: 'Dec 2, 2026',
      owner: 'me',
      importable: false,
      imported: false,
    },
    {
      id: `drv_${user.id}_4`,
      userId: user.id,
      folder: 'Certificates',
      name: 'Certificates.pdf',
      fileType: 'pdf',
      sizeLabel: '412 KB',
      modifiedAt: 'Nov 28, 2026',
      owner: 'me',
      importable: false,
      imported: false,
    },
  ];

  const resumeBody = resume
    ? [
        resume.name || user.name,
        `${resume.email || user.email}${resume.location ? ` · ${resume.location}` : ''}`,
        '',
        'SUMMARY',
        resume.summary || 'Profile summary from uploaded resume.',
        '',
        'SKILLS',
        resume.skills.join(', ') || 'No skills extracted yet.',
        '',
        'EXPERIENCE',
        ...resume.experience.map(
          (e) => `${e.title} — ${e.company} (${[e.startDate, e.endDate].filter(Boolean).join(' - ')})`
        ),
      ].join('\n')
    : `${user.name}\n${user.email}\n\nUpload your resume first to populate this Google Doc preview with your actual skills, experience, and links.`;

  const coverLetterBody = `Dear Hiring Team,\n\nI am writing to express my interest in open engineering roles. My background${
    resume?.currentTitle ? ` as ${resume.currentTitle}` : ''
  }${
    resume && resume.skills.length > 0 ? ` spans ${resume.skills.slice(0, 6).join(', ')}` : ''
  }.\n\nSincerely,\n${user.name}\n${user.email}`;

  const docs: UserGoogleDoc[] = [
    {
      id: `doc_${user.id}_1`,
      userId: user.id,
      title: `${firstName} - Resume`,
      updatedAt: 'Edited today',
      owner: 'me',
      content: resumeBody,
      importable: true,
      imported: false,
    },
    {
      id: `doc_${user.id}_2`,
      userId: user.id,
      title: `${firstName} - Cover Letter`,
      updatedAt: 'Edited Dec 5',
      owner: 'me',
      content: coverLetterBody,
      importable: false,
      imported: false,
    },
  ];

  return { emails, drive, docs };
}

async function syncUserImportsToConvex(
  userId: string,
  emails: UserInboxEmail[],
  drive: UserDriveItem[],
  docs: UserGoogleDoc[]
): Promise<boolean> {
  const ts = toTimestampBundle();
  const res = await syncMutationToConvex('ats:syncUserImportsBatch', {
    authId: userId,
    mail: emails.map((m) => ({
      mailId: m.id,
      authId: userId,
      tab: m.tab,
      fromName: m.fromName,
      fromEmail: m.fromEmail,
      subject: m.subject,
      snippet: m.snippet,
      hasAttachment: m.hasAttachment,
      attachmentName: m.attachment?.fileName,
      imported: m.imported,
      updatedAt: ts.iso,
      updatedAtMs: ts.ms,
      updatedAtIst: ts.ist,
    })),
    drive: drive.map((d) => ({
      driveId: d.id,
      authId: userId,
      fileName: d.name,
      fileType: d.fileType,
      folder: d.folder,
      sizeLabel: d.sizeLabel,
      imported: d.imported,
      updatedAt: ts.iso,
      updatedAtMs: ts.ms,
      updatedAtIst: ts.ist,
    })),
    docs: docs.map((doc) => ({
      docId: doc.id,
      authId: userId,
      title: doc.title,
      imported: doc.imported,
      updatedAt: ts.iso,
      updatedAtMs: ts.ms,
      updatedAtIst: ts.ist,
    })),
  });
  return res.ok;
}

export async function getUserImportsOnServer(user: AuthUser): Promise<{
  emails: UserInboxEmail[];
  drive: UserDriveItem[];
  docs: UserGoogleDoc[];
}> {
  const store = await loadStore();
  const resume = store.resumesByUser[user.id] || null;
  const defaults = buildDefaultImportsForUser(user, resume);

  // Also check Convex mail/drive/docs state if on Vercel
  if (IS_VERCEL) {
    const snap = await queryFromConvex<ConvexSnapshotPayload>('ats:getServerStoreSnapshot', {});
    const mailRows = (snap?.mail || []).filter((m) => m.authId === user.id);
    const driveRows = (snap?.drive || []).filter((d) => d.authId === user.id);
    const docRows = (snap?.docs || []).filter((d) => d.authId === user.id);

    const emails = defaults.emails.map((e) => {
      const m = mailRows.find((r) => r.mailId === e.id);
      return m ? { ...e, imported: Boolean(m.imported) } : e;
    });
    const drive = defaults.drive.map((d) => {
      const dr = driveRows.find((r) => r.driveId === d.id);
      return dr ? { ...d, imported: Boolean(dr.imported) } : d;
    });
    const docs = defaults.docs.map((doc) => {
      const dc = docRows.find((r) => r.docId === doc.id);
      return dc ? { ...doc, imported: Boolean(dc.imported) } : doc;
    });
    if (mailRows.length === 0 && driveRows.length === 0 && docRows.length === 0) {
      await syncUserImportsToConvex(user.id, emails, drive, docs);
    }
    return { emails, drive, docs };
  }

  let changed = false;
  if (!store.mailByUser[user.id] || store.mailByUser[user.id].length === 0) {
    store.mailByUser[user.id] = defaults.emails;
    changed = true;
  }
  if (!store.driveByUser[user.id] || store.driveByUser[user.id].length === 0) {
    store.driveByUser[user.id] = defaults.drive;
    changed = true;
  }
  if (!store.docsByUser[user.id] || store.docsByUser[user.id].length === 0) {
    store.docsByUser[user.id] = defaults.docs;
    changed = true;
  } else {
    store.docsByUser[user.id] = defaults.docs.map((d) => {
      const existing = store.docsByUser[user.id]?.find((x) => x.id === d.id);
      return existing ? { ...d, imported: existing.imported } : d;
    });
  }

  if (changed) {
    writeLocalStoreFile(store);
    await syncUserImportsToConvex(
      user.id,
      store.mailByUser[user.id],
      store.driveByUser[user.id],
      store.docsByUser[user.id]
    );
  }

  return {
    emails: store.mailByUser[user.id],
    drive: store.driveByUser[user.id],
    docs: store.docsByUser[user.id],
  };
}

export async function markUserImportOnServer(
  user: AuthUser,
  kind: 'email' | 'drive' | 'doc',
  itemId: string
): Promise<{
  emails: UserInboxEmail[];
  drive: UserDriveItem[];
  docs: UserGoogleDoc[];
}> {
  const current = await getUserImportsOnServer(user);
  const store = await loadStore();

  const updatedEmails =
    kind === 'email'
      ? current.emails.map((m) => (m.id === itemId ? { ...m, imported: true } : m))
      : current.emails;
  const updatedDrive =
    kind === 'drive'
      ? current.drive.map((d) => (d.id === itemId ? { ...d, imported: true } : d))
      : current.drive;
  const updatedDocs =
    kind === 'doc'
      ? current.docs.map((d) => (d.id === itemId ? { ...d, imported: true } : d))
      : current.docs;

  store.mailByUser[user.id] = updatedEmails;
  store.driveByUser[user.id] = updatedDrive;
  store.docsByUser[user.id] = updatedDocs;

  writeLocalStoreFile(store);
  await syncUserImportsToConvex(user.id, updatedEmails, updatedDrive, updatedDocs);

  return {
    emails: updatedEmails,
    drive: updatedDrive,
    docs: updatedDocs,
  };
}

export async function getUserMyDataOnServer(userId: string) {
  const store = await loadStore();
  const convexData = await queryFromConvex<{
    applications: Array<Record<string, unknown>>;
    matches: Array<Record<string, unknown>>;
    interviews: Array<Record<string, unknown>>;
    verification: Array<Record<string, unknown>>;
    aiDecisions?: Array<Record<string, unknown>>;
  }>('ats:getUserMyData', { authId: userId });

  const localApplications = store.applications
    .filter((a) => a.userId === userId)
    .map((a) => maskSensitiveRecord({ ...a, appliedAtIst: formatIstDateTime(a.appliedAt) }));
  const localMatches = store.matchResults
    .filter((m) => m.authId === userId)
    .map((m) => maskSensitiveRecord(m as unknown as Record<string, unknown>));
  const localInterviews = store.interviews
    .filter((i) => i.userId === userId)
    .map((i) =>
      maskSensitiveRecord({
        id: i.id,
        companyName: i.companyName,
        roleTitle: i.roleTitle,
        scheduledDate: i.scheduledDate,
        startTime: i.startTime,
        endTime: i.endTime,
        mode: i.mode,
        status: i.status,
        overallScore: i.report?.overallScore ?? null,
        recommendation: i.report?.recommendation ?? null,
        recommendationReason: buildRecommendationReason(i) ?? null,
        scheduledAtIst: formatIstDateTime(i.scheduledFor),
        createdAtIst: formatIstDateTime(i.createdAt),
      })
    );
  const localVerification = store.verificationReports
    .filter((v) => v.authId === userId)
    .map((v) => maskSensitiveRecord(v as unknown as Record<string, unknown>));
  const localDecisions = store.aiDecisions
    .filter((d) => d.authId === userId)
    .map((d) => maskSensitiveRecord(d as unknown as Record<string, unknown>));
  const localActivity = store.activityLog
    .filter((a) => a.actorAuthId === userId || a.authId === userId)
    .map((a) => maskSensitiveRecord(a as unknown as Record<string, unknown>));

  return {
    applications:
      convexData?.applications && convexData.applications.length > 0
        ? convexData.applications.map((r) => maskSensitiveRecord(r))
        : localApplications,
    matches:
      convexData?.matches && convexData.matches.length > 0
        ? convexData.matches.map((r) => maskSensitiveRecord(r))
        : localMatches,
    interviews:
      convexData?.interviews && convexData.interviews.length > 0
        ? convexData.interviews.map((r) => maskSensitiveRecord(r))
        : localInterviews,
    verification:
      convexData?.verification && convexData.verification.length > 0
        ? convexData.verification.map((r) => maskSensitiveRecord(r))
        : localVerification,
    aiDecisions:
      convexData?.aiDecisions && convexData.aiDecisions.length > 0
        ? convexData.aiDecisions.map((r) => maskSensitiveRecord(r))
        : localDecisions,
    activity: localActivity,
  };
}

export async function getAdminDataExplorerOnServer(table: AdminTableName) {
  const store = await loadStore();
  const health = await getConvexHealthStatus();
  const { companies, openRoles } = await getCatalogOnServer();

  const localTables: Record<AdminTableName, Array<Record<string, unknown>>> = {
    profiles: store.users.map((u) => {
      const res = store.resumesByUser[u.id];
      const prof = store.profilesByUser[u.id];
      return maskSensitiveRecord({
        id: u.id,
        authId: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        companyId: u.companyId || '—',
        companyName: u.companyName || '—',
        approvalStatus: u.approvalStatus ?? (u.approved ? 'approved' : 'pending'),
        approved: u.approved,
        decisionReason: u.decisionReason || '—',
        decidedBy: u.decidedBy || '—',
        decidedAtIst: formatIstDateTime(u.decidedAt),
        loginCount: u.loginCount ?? 0,
        lastLoginAt: u.lastLoginAt || '',
        lastLoginAtIst: formatIstDateTime(u.lastLoginAt),
        lastLogoutAt: u.lastLogoutAt || '',
        lastLogoutAtIst: formatIstDateTime(u.lastLogoutAt),
        resumeFileName: res?.sourceFileName || 'None',
        overallVerdict: prof?.verdict?.verdict || '—',
        registeredAt: u.createdAt,
        registeredAtIst: formatIstDateTime(u.createdAt),
      });
    }),
    authEvents: store.authEvents.map((e) => maskSensitiveRecord({ ...e })),
    applications: store.applications.map((a) =>
      maskSensitiveRecord({
        ...a,
        applicationId: a.id,
        candidateId: `cand_${a.userId}`,
        userAuthId: a.userId,
        jobId: a.jdId,
        appliedAtIst: formatIstDateTime(a.appliedAt),
      })
    ),
    matchResults: store.matchResults.map((m) => maskSensitiveRecord({ ...m })),
    interviews: store.interviews.map((i) =>
      maskSensitiveRecord({
        id: i.id,
        interviewId: i.id,
        candidateId: `cand_${i.userId}`,
        userAuthId: i.userId,
        authId: i.userId,
        companyId: i.companyId,
        companyName: i.companyName,
        roleTitle: i.roleTitle,
        mode: i.mode,
        scheduledAt: i.scheduledFor,
        scheduledAtIst: formatIstDateTime(i.scheduledFor),
        scheduledDate: i.scheduledDate,
        startTime: i.startTime,
        endTime: i.endTime,
        durationMin: i.durationMinutes,
        status: i.status,
        startedAt: i.startedAt || null,
        endedAt: i.endedAt || null,
        overallScore: i.report?.overallScore ?? null,
        recommendation: i.report?.recommendation ?? null,
        recommendationReason: buildRecommendationReason(i) ?? null,
        reportJson: i.report ? JSON.stringify(i.report) : null,
        createdAt: i.createdAt,
        createdAtIst: formatIstDateTime(i.createdAt),
      })
    ),
    verificationReports: store.verificationReports.map((v) => maskSensitiveRecord({ ...v })),
    aiDecisions: store.aiDecisions.map((d) => maskSensitiveRecord({ ...d })),
    clientNotifications: store.clientNotifications.map((n) => maskSensitiveRecord({ ...n })),
    activityLog: store.activityLog.map((a) => maskSensitiveRecord({ ...a })),
    companies: companies.map((c) => ({
      companyId: c.id,
      name: c.name,
      domain: c.domain,
      industry: c.industry,
      location: c.location,
      openRoles: c.jds.length,
      minMatchScore: c.minMatchScore,
    })),
    jobs: openRoles.map(({ company, jd }) => ({
      jdId: jd.id,
      companyId: company.id,
      companyName: company.name,
      title: jd.title,
      department: jd.department,
      location: jd.location,
      workMode: jd.workMode || 'Hybrid',
      employmentType: jd.employmentType,
      experienceRange: jd.experienceRange,
      minMatchScore: jd.minMatchScore,
    })),
    candidates: Object.entries(store.resumesByUser).map(([uid, r]) =>
      maskSensitiveRecord({
        candidateId: r.candidateId || uid,
        authId: uid,
        name: r.name || 'Candidate',
        email: r.email || '—',
        currentTitle: r.currentTitle || '—',
        yearsOfExperience: r.yearsOfExperience ?? null,
        skillsCount: r.skills.length,
        sourceFileName: r.sourceFileName,
        parsedAt: r.parsedAt,
        parsedAtIst: formatIstDateTime(r.parsedAt),
      })
    ),
    mail: Object.values(store.mailByUser)
      .flat()
      .map((m) =>
        maskSensitiveRecord({
          mailId: m.id,
          authId: m.userId,
          tab: m.tab,
          fromName: m.fromName,
          fromEmail: m.fromEmail,
          subject: m.subject,
          hasAttachment: m.hasAttachment,
          attachmentName: m.attachment?.fileName || '—',
          imported: m.imported,
        })
      ),
    drive: Object.values(store.driveByUser)
      .flat()
      .map((d) =>
        maskSensitiveRecord({
          driveId: d.id,
          authId: d.userId,
          fileName: d.name,
          fileType: d.fileType,
          folder: d.folder,
          sizeLabel: d.sizeLabel,
          imported: d.imported,
        })
      ),
    docs: Object.values(store.docsByUser)
      .flat()
      .map((doc) =>
        maskSensitiveRecord({
          docId: doc.id,
          authId: doc.userId,
          title: doc.title,
          imported: doc.imported,
          updatedAt: doc.updatedAt,
        })
      ),
    githubCache: Object.values(store.githubCacheByUser).map((g) => maskSensitiveRecord({ ...g })),
    linkedinProfiles: Object.values(store.linkedinProfilesByUser).map((l) =>
      maskSensitiveRecord({ ...l })
    ),
  };

  let convexRows: Array<Record<string, unknown>> | null = null;
  let convexCounts: Record<string, number> | null = null;

  if (health.connected) {
    [convexRows, convexCounts] = await Promise.all([
      queryFromConvex<Array<Record<string, unknown>>>('ats:adminGetTableRows', { table }),
      queryFromConvex<Record<string, number>>('ats:adminGetTableCounts', {}),
    ]);
  }

  const counts: Record<AdminTableName, number> = {
    profiles: convexCounts?.profiles ?? localTables.profiles.length,
    authEvents: convexCounts?.authEvents ?? localTables.authEvents.length,
    applications: convexCounts?.applications ?? localTables.applications.length,
    matchResults: convexCounts?.matchResults ?? localTables.matchResults.length,
    interviews: convexCounts?.interviews ?? localTables.interviews.length,
    verificationReports: convexCounts?.verificationReports ?? localTables.verificationReports.length,
    aiDecisions: convexCounts?.aiDecisions ?? localTables.aiDecisions.length,
    clientNotifications: convexCounts?.clientNotifications ?? localTables.clientNotifications.length,
    activityLog: convexCounts?.activityLog ?? localTables.activityLog.length,
    companies: convexCounts?.companies ?? localTables.companies.length,
    jobs: convexCounts?.jobs ?? localTables.jobs.length,
    candidates: convexCounts?.candidates ?? localTables.candidates.length,
    mail: convexCounts?.mail ?? localTables.mail.length,
    drive: convexCounts?.drive ?? localTables.drive.length,
    docs: convexCounts?.docs ?? localTables.docs.length,
    githubCache: convexCounts?.githubCache ?? localTables.githubCache.length,
    linkedinProfiles: convexCounts?.linkedinProfiles ?? localTables.linkedinProfiles.length,
  };

  const rows =
    health.connected && convexRows !== null
      ? convexRows.map((r) => maskSensitiveRecord(r))
      : localTables[table] || [];

  return { table, counts, rows, convexConnected: health.connected };
}

export async function getPublicStatsOnServer(): Promise<{
  connected: boolean;
  stats: PublicStatsData | null;
}> {
  const store = await loadStore();
  const catalogCompanies = (await getCatalogOnServer()).companies.length;
  const localStats: PublicStatsData = {
    companies: catalogCompanies,
    approvedClients: store.users.filter(
      (u) => u.role === 'client' && u.approvalStatus !== 'rejected'
    ).length,
    resumesUploaded: Object.keys(store.resumesByUser).length,
    registeredCandidates: store.users.filter((u) => u.role === 'user').length,
    fetchedAt: formatIstDateTime(),
  };

  const health = await getConvexHealthStatus();
  if (!health.connected) {
    return { connected: false, stats: localStats };
  }
  const convexStats = await queryFromConvex<PublicStatsData>('ats:publicStats', {});
  if (!convexStats) {
    return { connected: false, stats: localStats };
  }
  return {
    connected: true,
    stats: {
      companies: Math.max(convexStats.companies || 0, localStats.companies),
      approvedClients: Math.max(convexStats.approvedClients || 0, localStats.approvedClients),
      resumesUploaded: Math.max(convexStats.resumesUploaded || 0, localStats.resumesUploaded),
      registeredCandidates: Math.max(
        convexStats.registeredCandidates || 0,
        localStats.registeredCandidates
      ),
      fetchedAt: formatIstDateTime(),
    },
  };
}

export async function addCustomRoleOnServer(
  input: {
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
  },
  adminUser: AuthUser
): Promise<{ ok: true; role: JobDescription } | { ok: false; error: string }> {
  const company = HIRING_COMPANIES.find((c) => c.id === input.companyId);
  if (!company) {
    return { ok: false, error: 'Selected hiring company not found.' };
  }
  if (!input.title.trim()) {
    return { ok: false, error: 'Role title is required.' };
  }
  const store = await loadStore();
  const role: JobDescription = {
    id: `${company.id}-custom-${Date.now().toString(36)}`,
    companyId: company.id,
    title: input.title.trim(),
    department: input.department.trim() || 'Engineering',
    location: input.location.trim() || company.location,
    workMode: input.workMode || 'Hybrid',
    employmentType: input.employmentType || 'Full-time',
    experienceRange: input.experienceRange.trim() || '2–5 yrs',
    minYears: Math.max(0, Number(input.minYears) || 0),
    minMatchScore: Math.max(40, Math.min(95, Number(input.minMatchScore) || company.minMatchScore)),
    requiredSkills: input.requiredSkills.filter(Boolean),
    preferredSkills: input.preferredSkills.filter(Boolean),
    responsibilities:
      input.responsibilities.filter(Boolean).length > 0
        ? input.responsibilities.filter(Boolean)
        : [`Deliver high-quality engineering outcomes as ${input.title.trim()} at ${company.name}.`],
    qualifications:
      input.qualifications.filter(Boolean).length > 0
        ? input.qualifications.filter(Boolean)
        : ['Proven experience matching the required technical skills above.'],
    summary: input.summary.trim() || `${input.title.trim()} opening at ${company.name}.`,
    isCustom: true,
  };
  store.customRoles.push(role);
  const actEntry = createActivityLogEntry(store, {
    actorAuthId: adminUser.id,
    actorName: adminUser.name,
    actorRole: 'admin',
    action: 'role_created',
    entityType: 'jobs',
    entityId: role.id,
    companyName: company.name,
    details: `Added role "${role.title}" for ${company.name} (min match ${role.minMatchScore}%)`,
  });
  writeLocalStoreFile(store);

  // Sync custom role directly to Convex jobs table
  await Promise.all([
    syncMutationToConvex('ats:syncCatalogToConvex', {
      companies: HIRING_COMPANIES.map((c) => ({
        companyId: c.id,
        name: c.name,
        domain: c.domain,
        industry: c.industry,
        location: c.location,
        openRoles: c.jds.length + store.customRoles.filter((r) => r.companyId === c.id).length,
        minMatchScore: c.minMatchScore,
      })),
      jobs: [
        ...ALL_OPEN_ROLES.map(({ company: comp, jd }) => ({
          jdId: jd.id,
          companyId: comp.id,
          companyName: comp.name,
          title: jd.title,
          department: jd.department,
          location: jd.location,
          workMode: jd.workMode || 'Hybrid',
          employmentType: jd.employmentType,
          experienceRange: jd.experienceRange,
          minMatchScore: jd.minMatchScore,
          isCustom: false,
        })),
        ...store.customRoles.map((cr) => {
          const comp = findCompanyByIdOrName(cr.companyId || '');
          return {
            jdId: cr.id,
            companyId: cr.companyId || comp.id,
            companyName: comp.name,
            title: cr.title,
            department: cr.department,
            location: cr.location,
            workMode: cr.workMode || 'Hybrid',
            employmentType: cr.employmentType,
            experienceRange: cr.experienceRange,
            minMatchScore: cr.minMatchScore,
            isCustom: true,
            minYears: cr.minYears,
            requiredSkills: cr.requiredSkills,
            preferredSkills: cr.preferredSkills,
            responsibilities: cr.responsibilities,
            qualifications: cr.qualifications,
            summary: cr.summary,
          };
        }),
      ],
    }),
    syncActivityLogToConvex(actEntry),
  ]);
  return { ok: true, role };
}

export async function getInterviewByIdOnServer(interviewId: string): Promise<{
  interview:
    | (InterviewRecord & { candidateName: string; candidateEmail: string; scheduledAtIst: string })
    | null;
}> {
  const store = await loadStore();
  const iv = store.interviews.find((i) => i.id === interviewId);
  if (!iv) return { interview: null };
  const owner = store.users.find((u) => u.id === iv.userId);
  const res = store.resumesByUser[iv.userId];
  return {
    interview: {
      ...iv,
      candidateName: res?.name || owner?.name || 'Candidate',
      candidateEmail: res?.email || owner?.email || '',
      scheduledAtIst: formatIstDateTime(iv.scheduledFor),
    },
  };
}

export async function getAdminCandidateDetailOnServer(authId: string) {
  const store = await loadStore();
  const user = store.users.find((u) => u.id === authId);
  if (!user) return null;

  const resume = store.resumesByUser[authId] || null;
  const profile = store.profilesByUser[authId] || null;
  const matches = store.matchResults.filter((m) => m.authId === authId);
  const applications = store.applications.filter((a) => a.userId === authId);
  const verificationReports = store.verificationReports.filter((v) => v.authId === authId);
  const interviews = store.interviews
    .filter((i) => i.userId === authId)
    .map((i) => ({
      ...i,
      scheduledAtIst: formatIstDateTime(i.scheduledFor),
      createdAtIst: formatIstDateTime(i.createdAt),
    }));
  const aiDecisions = store.aiDecisions.filter((d) => d.authId === authId);
  const activity = store.activityLog.filter((a) => a.actorAuthId === authId || a.authId === authId);
  const authEvents = store.authEvents.filter((e) => e.authId === authId);

  return {
    user: toPublicUser(user),
    registeredAtIst: formatIstDateTime(user.createdAt),
    lastLoginAtIst: formatIstDateTime(user.lastLoginAt),
    lastLogoutAtIst: formatIstDateTime(user.lastLogoutAt),
    resume,
    profile,
    matches,
    applications,
    verificationReports,
    interviews,
    aiDecisions,
    activity,
    authEvents,
  };
}

function getIstDayKey(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

function getIstDateLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 6, 0, 0));
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  }).format(dt);
}

function getIstWeekdayAndHour(ms: number): { dayIdx: number; hour: number; dayName: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dayName = map.weekday || 'Mon';
  const dayIdx = Math.max(0, order.indexOf(dayName.slice(0, 3)));
  const hour = Math.max(0, Math.min(23, Number(map.hour === '24' ? '0' : map.hour) || 0));
  return { dayIdx, hour, dayName };
}

export async function getAdminDashboardAnalyticsOnServer(
  range: '7d' | '30d' | '90d' | 'all' = '30d'
) {
  await runMissedInterviewsSweep();
  const store = await loadStore();
  const health = await getConvexHealthStatus();
  const { companies, openRoles } = await getCatalogOnServer();

  const nowMs = Date.now();
  const rangeDaysMap: Record<'7d' | '30d' | '90d' | 'all', number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
    all: 0,
  };
  const daysBack = rangeDaysMap[range] ?? 30;
  const cutoffMs = daysBack > 0 ? nowMs - daysBack * 24 * 60 * 60 * 1000 : 0;

  const candidateUsers = store.users.filter((u) => u.role === 'user');
  const clientUsers = store.users.filter((u) => u.role === 'client');
  const pendingClients = clientUsers.filter(
    (u) => (u.approvalStatus ?? (u.approved ? 'approved' : 'pending')) === 'pending'
  );

  const resumesUploaded = Object.keys(store.resumesByUser).length;
  const verifiedProfilesCount = candidateUsers.filter((u) => {
    const prof = store.profilesByUser[u.id];
    const liRep = store.verificationReports.find((r) => r.authId === u.id && r.source === 'linkedin');
    return (
      prof?.verdict?.verdict === 'Verified' ||
      liRep?.status === 'Verified' ||
      liRep?.status === 'Profile PDF verified'
    );
  }).length;

  const last24hMs = nowMs - 24 * 60 * 60 * 1000;
  const activeSessions24h = new Set(
    store.authEvents
      .filter((e) => e.event === 'login' && e.atMs >= last24hMs)
      .map((e) => e.sessionId || e.authId)
  ).size;

  const completedInterviews = store.interviews.filter((i) => i.status === 'Completed');

  const filteredDecisions = store.aiDecisions.filter((d) => !cutoffMs || d.decidedAtMs >= cutoffMs);
  const decisionCounts = {
    Shortlisted: filteredDecisions.filter((d) => d.decision === 'Shortlisted').length,
    'Next round': filteredDecisions.filter((d) => d.decision === 'Next round').length,
    Rejected: filteredDecisions.filter((d) => d.decision === 'Rejected').length,
  };

  const bucketCount = daysBack > 0 ? Math.min(daysBack, 30) : 14;
  const dayBuckets: string[] = [];
  for (let i = bucketCount - 1; i >= 0; i--) {
    dayBuckets.push(getIstDayKey(nowMs - i * 24 * 60 * 60 * 1000));
  }

  const registrationsSeries = dayBuckets.map((dk) => {
    const usersOnDay = store.users.filter(
      (u) => u.role === 'user' && getIstDayKey(new Date(u.createdAt).getTime()) === dk
    ).length;
    const clientsOnDay = store.users.filter(
      (u) => u.role === 'client' && getIstDayKey(new Date(u.createdAt).getTime()) === dk
    ).length;
    return { date: getIstDateLabel(dk), dayKey: dk, users: usersOnDay, clients: clientsOnDay };
  });

  const loginsSeries = dayBuckets.map((dk) => {
    const evs = store.authEvents.filter((e) => getIstDayKey(e.atMs) === dk);
    return {
      date: getIstDateLabel(dk),
      dayKey: dk,
      logins: evs.filter((e) => e.event === 'login').length,
      logouts: evs.filter((e) => e.event === 'logout').length,
      failedLogins: evs.filter((e) => e.event === 'login_failed').length,
    };
  });

  const heatmapMatrix: number[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => 0)
  );
  for (const act of store.activityLog) {
    if (cutoffMs && act.atMs < cutoffMs) continue;
    const { dayIdx, hour } = getIstWeekdayAndHour(act.atMs);
    heatmapMatrix[dayIdx][hour] += 1;
  }

  const matchedUsersCount = new Set(
    store.matchResults.filter((m) => m.matched).map((m) => m.authId)
  ).size;
  const appliedUsersCount = new Set(store.applications.map((a) => a.userId)).size;
  const scheduledUsersCount = new Set(store.interviews.map((i) => i.userId)).size;
  const completedUsersCount = new Set(completedInterviews.map((i) => i.userId)).size;
  const funnel = [
    { stage: 'Registered', count: candidateUsers.length },
    { stage: 'Resume Uploaded', count: resumesUploaded },
    { stage: 'Matched (>=75%)', count: matchedUsersCount },
    { stage: 'Applied', count: appliedUsersCount },
    { stage: 'Interview Scheduled', count: scheduledUsersCount },
    { stage: 'Interview Completed', count: completedUsersCount },
  ];

  const filteredMatches = store.matchResults.filter((m) => !cutoffMs || m.evaluatedAtMs >= cutoffMs);
  const scoreBands = [
    { band: '0–39', min: 0, max: 39 },
    { band: '40–59', min: 40, max: 59 },
    { band: '60–74', min: 60, max: 74 },
    { band: '75–89', min: 75, max: 89 },
    { band: '90–100', min: 90, max: 100 },
  ];
  const matchScoreHistogram = scoreBands.map((b) => ({
    band: b.band,
    count: filteredMatches.filter((m) => m.score >= b.min && m.score <= b.max).length,
  }));

  const aiDecisionsByCompany = companies.map((c) => {
    const rows = filteredDecisions.filter((d) => d.companyId === c.id || d.companyName === c.name);
    return {
      company: c.name,
      Shortlisted: rows.filter((r) => r.decision === 'Shortlisted').length,
      NextRound: rows.filter((r) => r.decision === 'Next round').length,
      Rejected: rows.filter((r) => r.decision === 'Rejected').length,
    };
  });

  const interviewVsMatchScatter = completedInterviews.map((iv) => {
    const owner = store.users.find((u) => u.id === iv.userId);
    const res = store.resumesByUser[iv.userId];
    const matchRow = store.matchResults.find(
      (m) => m.authId === iv.userId && m.companyId === iv.companyId && m.roleTitle === iv.roleTitle
    );
    const dec = store.aiDecisions.find((d) => d.interviewId === iv.id);
    return {
      candidateName: res?.name || owner?.name || 'Candidate',
      companyName: iv.companyName,
      roleTitle: iv.roleTitle,
      matchScore: matchRow?.score ?? 0,
      interviewScore: iv.report?.overallScore ?? 0,
      decision: dec?.decision || 'Pending',
    };
  });

  const vBreakdown = (['github', 'linkedin', 'portfolio'] as const).map((src) => {
    const rows = store.verificationReports.filter((r) => r.source === src);
    const verified = rows.filter(
      (r) => r.status === 'Verified' || r.status === 'Profile PDF verified'
    ).length;
    const partial = rows.filter(
      (r) => r.status === 'Partially verified' || r.status === 'Link found not checked'
    ).length;
    const rejectedOrMissing = rows.filter(
      (r) =>
        r.status === 'Mismatch found' ||
        r.status === 'Invalid link' ||
        r.status === 'Not provided' ||
        r.status === 'Unverifiable' ||
        r.status === 'Needs review'
    ).length;
    return {
      source: src === 'github' ? 'GitHub' : src === 'linkedin' ? 'LinkedIn' : 'Portfolio',
      Verified: verified,
      PartialOrPending: partial,
      UnverifiedOrMismatch: rejectedOrMissing,
    };
  });

  const failedCountByEmail = new Map<string, number>();
  for (const evt of store.authEvents) {
    if (evt.event === 'login_failed') {
      const k = (evt.email || '').toLowerCase();
      failedCountByEmail.set(k, (failedCountByEmail.get(k) || 0) + 1);
    }
  }
  const logoutBySessionId = new Map<string, AuthEventRow>();
  for (const evt of store.authEvents) {
    if (evt.event === 'logout' && evt.sessionId) {
      logoutBySessionId.set(evt.sessionId, evt);
    }
  }
  const sessions = store.authEvents
    .filter((e) => e.event === 'login')
    .map((loginEvt) => {
      const logoutEvt = loginEvt.sessionId ? logoutBySessionId.get(loginEvt.sessionId) : undefined;
      const durationMs =
        logoutEvt?.sessionDurationMs ??
        (logoutEvt ? Math.max(0, logoutEvt.atMs - loginEvt.atMs) : undefined);
      const isActive = !logoutEvt;
      return {
        sessionId: loginEvt.sessionId || loginEvt.id,
        authId: loginEvt.authId,
        name: loginEvt.name || 'User',
        email: loginEvt.email,
        role: loginEvt.role,
        companyName: loginEvt.companyName || '—',
        status: isActive ? ('Active' as const) : ('Ended' as const),
        loginAtMs: loginEvt.atMs,
        loginAtIst: loginEvt.atIst,
        logoutAtIst: logoutEvt ? logoutEvt.atIst : '—',
        durationSec: durationMs !== undefined ? Math.max(1, Math.round(durationMs / 1000)) : null,
        dayName: getIstWeekdayAndHour(loginEvt.atMs).dayName,
        failedAttempts: failedCountByEmail.get((loginEvt.email || '').toLowerCase()) || 0,
        ip: loginEvt.ip || '—',
      };
    });

  const candidates = candidateUsers.map((u) => {
    const res = store.resumesByUser[u.id];
    const prof = store.profilesByUser[u.id];
    const uMatches = store.matchResults.filter((m) => m.authId === u.id);
    const bestMatch = uMatches.slice().sort((a, b) => b.score - a.score)[0];
    const uApps = store.applications.filter((a) => a.userId === u.id);
    const uInterviews = store.interviews.filter((i) => i.userId === u.id);
    const latestIv = uInterviews.find((i) => i.report) || uInterviews[0];
    const latestDec = store.aiDecisions.find((d) => d.authId === u.id);
    const liRep = store.verificationReports.find((r) => r.authId === u.id && r.source === 'linkedin');
    const ghRep = store.verificationReports.find((r) => r.authId === u.id && r.source === 'github');
    return {
      authId: u.id,
      name: res?.name || u.name,
      email: u.email,
      currentTitle: res?.currentTitle || '—',
      resumeUploaded: Boolean(res),
      resumeFileName: res?.sourceFileName || 'None',
      skillsCount: res?.skills.length ?? 0,
      bestMatchScore: bestMatch?.score ?? null,
      bestMatchCompany: bestMatch?.companyName || '—',
      applicationsCount: uApps.length,
      linkedinStatus: liRep?.status || 'Not provided',
      githubStatus: ghRep?.status || 'Unverifiable',
      verdict: prof?.verdict?.verdict || '—',
      latestInterviewScore: latestIv?.report?.overallScore ?? null,
      latestInterviewStatus: latestIv?.status || '—',
      latestAiDecision: latestDec?.decision || null,
      latestAiDecisionReason: latestDec?.reason || null,
      registeredAtIst: formatIstDateTime(u.createdAt),
      lastLoginAtIst: formatIstDateTime(u.lastLoginAt),
    };
  });

  const clients = clientUsers.map((u) => ({
    ...toPublicUser(u),
    registeredAtIst: formatIstDateTime(u.createdAt),
    lastLoginAtIst: formatIstDateTime(u.lastLoginAt),
    lastLogoutAtIst: formatIstDateTime(u.lastLogoutAt),
    decidedAtIst: formatIstDateTime(u.decidedAt),
  }));

  const interviews = store.interviews.map((i) => {
    const owner = store.users.find((u) => u.id === i.userId);
    const res = store.resumesByUser[i.userId];
    const dec = store.aiDecisions.find((d) => d.interviewId === i.id);
    return {
      id: i.id,
      userId: i.userId,
      candidateName: res?.name || owner?.name || 'Candidate',
      candidateEmail: res?.email || owner?.email || '',
      companyId: i.companyId,
      companyName: i.companyName,
      roleTitle: i.roleTitle,
      mode: i.mode,
      scheduledDate: i.scheduledDate,
      startTime: i.startTime,
      scheduledAtIst: formatIstDateTime(i.scheduledFor),
      status: i.status,
      overallScore: i.report?.overallScore ?? null,
      recommendation: i.report?.recommendation ?? null,
      aiDecision: dec?.decision || null,
      createdAtIst: formatIstDateTime(i.createdAt),
    };
  });

  const enrichedCompanies = companies.map((c) => {
    const compMatches = store.matchResults.filter((m) => m.companyId === c.id && m.matched);
    const compApps = store.applications.filter((a) => a.companyId === c.id);
    const compInterviews = store.interviews.filter((i) => i.companyId === c.id);
    const compDecs = store.aiDecisions.filter((d) => d.companyId === c.id);
    return {
      ...c,
      matchedCount: compMatches.length,
      appliedCount: compApps.length,
      interviewCount: compInterviews.length,
      shortlistedCount: compDecs.filter((d) => d.decision === 'Shortlisted').length,
      jds: c.jds.map((jd) => ({
        ...jd,
        isCustom: store.customRoles.some((cr) => cr.id === jd.id),
      })),
    };
  });

  return {
    range,
    convexConnected: health.connected,
    convexReason: health.reason,
    kpis: {
      totalUsers: candidateUsers.length,
      totalClients: clientUsers.length,
      pendingClients: pendingClients.length,
      activeSessions24h,
      resumesUploaded,
      verifiedProfiles: verifiedProfilesCount,
      interviewsTotal: store.interviews.length,
      interviewsCompleted: completedInterviews.length,
      aiDecisionsTotal: filteredDecisions.length,
      decisionCounts,
    },
    charts: {
      registrationsSeries,
      loginsSeries,
      activityHeatmap: heatmapMatrix,
      funnel,
      matchScoreHistogram,
      aiDecisionsByCompany,
      decisionCounts,
      interviewVsMatchScatter,
      verificationBreakdown: vBreakdown,
    },
    liveActivityFeed: store.activityLog.slice(0, 15),
    clients,
    candidates,
    sessions,
    activity: store.activityLog,
    interviews,
    aiDecisions: store.aiDecisions,
    authEvents: store.authEvents,
    companies: enrichedCompanies,
    roles: openRoles.map(({ company, jd }) => ({
      companyId: company.id,
      companyName: company.name,
      ...jd,
      isCustom: store.customRoles.some((cr) => cr.id === jd.id),
    })),
    rulesConfig: {
      rulesVersion: RULES_VERSION,
      thresholds: DECISION_THRESHOLDS,
      nextRoundSequence: ['HR round', 'Technical round 2', 'Manager round', 'Offer discussion'],
      rulesSummary: [
        'Rejected when matchScore < company threshold OR interviewScore < 50 OR LinkedIn/GitHub mismatch OR interview Missed.',
        'Next round (HR round → Technical round 2 → Manager round → Offer discussion) when interviewScore is 50–74 OR verification is incomplete.',
        'Shortlisted when interviewScore >= 75 AND matchScore >= threshold AND GitHub + LinkedIn verification pass with zero contradictions.',
      ],
    },
  };
}
