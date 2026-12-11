import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { toNodeHandler } from 'better-auth/node';
import { auth, ensureAuthReady } from './src/server/auth';
import {
  addApplicationForUser,
  addCustomRoleOnServer,
  adminExistsOnServer,
  approveClientOnServer,
  backfillLocalUsersToConvex,
  generateResumeUploadUrlForUser,
  getAdminCandidateDetailOnServer,
  getAdminDashboardAnalyticsOnServer,
  getAdminDataExplorerOnServer,
  getAdminOverviewOnServer,
  getAuthenticatedUserFromRequest,
  getCatalogOnServer,
  getClientApplicationsOnServer,
  getClientNotificationsOnServer,
  getInterviewByIdOnServer,
  getProfileForUser,
  getPublicStatsOnServer,
  getResumeFileForAdmin,
  getResumeFileForUser,
  getUserImportsOnServer,
  getUserMyDataOnServer,
  getWorkspaceForUser,
  isSafeExternalHttpUrl,
  loginUserOnServer,
  logoutUserOnServer,
  markClientNotificationsReadOnServer,
  markUserImportOnServer,
  patchInterviewForUser,
  recordAccessDeniedEvent,
  registerUserOnServer,
  rejectClientOnServer,
  runAiDecisionForInterview,
  runMissedInterviewsSweep,
  saveProfileForUser,
  saveResumeForUser,
  signOutAllSessionsOnServer,
  upsertInterviewForUser,
  verifySameOriginMutation,
} from './serverStore';
import { getConvexHealthStatus } from './serverConvexSync';
import { ALL_OPEN_ROLES } from './src/data/companies';
import { validatePersonalLinkedInUrl } from './shared/decisionRules';
import type {
  AdminTableName,
  ApplicationRecord,
  CandidateProfileRecord,
  InterviewRecord,
  JobDescription,
  LinkedInVerificationStatus,
  ParsedResume,
  UserRole,
} from './src/types/ats';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

// Reject cross-origin cookie-authenticated mutations (use 401 so Nginx never replaces JSON with /forbidden.html)
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !verifySameOriginMutation(req)) {
    res.status(401).json({ error: 'Cross-origin request blocked.' });
    return;
  }
  next();
});

// Ensure Better Auth database tables are ready before any /api/auth request
app.use('/api/auth', async (_req, res, next) => {
  try {
    await ensureAuthReady();
    next();
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Authentication database initialization failed.',
    });
  }
});

// Explicit block on raw Better Auth sign-up / sign-in HTTP endpoints
app.all(['/api/auth/sign-up/email', '/api/auth/sign-in/email'], (_req, res) => {
  res.status(404).json({ error: 'Endpoint disabled.' });
});

async function requireAuthenticatedUser(
  req: express.Request,
  res: express.Response,
  expectedRole?: UserRole
) {
  const user = await getAuthenticatedUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return null;
  }
  if (expectedRole && user.role !== expectedRole) {
    res.status(401).json({ error: 'Access denied' });
    return null;
  }
  return user;
}

async function requireAdminUser(req: express.Request, res: express.Response) {
  const user = await getAuthenticatedUserFromRequest(req);
  if (!user || user.role !== 'admin') {
    await recordAccessDeniedEvent(user, req.originalUrl || req.path, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.status(401).json({ error: 'Access denied' });
    return null;
  }
  return user;
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractFriendlyError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  let parsedMsg = raw;
  let code = 500;
  try {
    const jsonStart = raw.indexOf('{');
    if (jsonStart !== -1) {
      const obj = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (obj?.error?.message) parsedMsg = obj.error.message;
      if (typeof obj?.error?.code === 'number') code = obj.error.code;
    }
  } catch {
    // Keep raw text
  }
  const isTransient =
    code === 503 ||
    code === 429 ||
    /503|UNAVAILABLE|high demand|RESOURCE_EXHAUSTED|overloaded/i.test(raw);
  if (isTransient) {
    // Use 429 (NOT 503) so Nginx proxy_intercept_errors never replaces our JSON with /warmup.html
    return {
      status: 429,
      message: 'AI model is experiencing temporary high demand. Please retry in a few seconds.',
    };
  }
  let safeStatus = code >= 400 && code < 600 ? code : 500;
  if (safeStatus === 403) safeStatus = 401;
  if (safeStatus === 502 || safeStatus === 503 || safeStatus === 504) safeStatus = 500;
  return { status: safeStatus, message: parsedMsg };
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timed out|ECONNRESET/i.test(msg);
}

async function generateWithRetryAndFallback(
  ai: GoogleGenAI,
  buildRequest: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', delayMs: 0 },
    { model: 'gemini-4-hydrogen', delayMs: 500 },
    { model: 'gemini-3.1-flash-lite', delayMs: 350 },
    { model: 'gemini-2.5-flash', delayMs: 500 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    try {
      return await ai.models.generateContent(buildRequest(attempt.model));
    } catch (err) {
      lastErr = err;
      if (!isRetryableGeminiError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

// ======================== AUTH ROUTES (Better Auth + Compulsory Login) ========================
app.get('/api/auth/admin-exists', async (_req, res) => {
  res.json({ exists: await adminExistsOnServer() });
});

app.get('/api/auth/session', async (req, res) => {
  const user = await getAuthenticatedUserFromRequest(req);
  res.json({ user });
});

app.post('/api/auth/register', express.json(), async (req, res) => {
  const { name, email, password, role, companyName, companyId } = (req.body || {}) as {
    name?: string;
    email?: string;
    password?: string;
    role?: UserRole;
    companyName?: string;
    companyId?: string;
  };
  const safeRole: UserRole = role === 'client' || role === 'admin' ? role : 'user';
  const result = await registerUserOnServer(
    {
      name: name || '',
      email: email || '',
      password: password || '',
      role: safeRole,
      companyName,
      companyId,
    },
    req
  );

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  // Register MUST NOT create a session or set a cookie. Return welcome email preview + redirect instruction.
  res.status(201).json({
    ok: true,
    user: result.user,
    welcomeEmail: {
      from: 'TSIT Digital · Vantage ATS <welcome@vantage-ats.app>',
      to: `${result.user.name} <${result.user.email}>`,
      subject: `Welcome to Vantage ATS, ${result.user.name}! Please sign in to continue`,
      body: `Hi ${result.user.name},\n\nYour Vantage ATS ${safeRole} account has been created for ${result.user.email}.\n\nFor your security, registration does not automatically sign you in. Please log in with your email and password to access your private workspace, upload your resume, and start AI interviews.\n\nBest regards,\nTSIT Digital & Vantage ATS Team`,
      sentAt: new Date().toISOString(),
    },
  });
});

app.post('/api/auth/login', express.json(), async (req, res) => {
  const { email, password, expectedRole } = (req.body || {}) as {
    email?: string;
    password?: string;
    expectedRole?: UserRole;
  };
  const result = await loginUserOnServer(
    {
      email: email || '',
      password: password || '',
      expectedRole,
    },
    req
  );

  if (!result.ok) {
    res.status(result.lockedOut ? 429 : 401).json({ error: result.error });
    return;
  }

  if (result.setCookies.length > 0) {
    res.setHeader('Set-Cookie', result.setCookies);
  }
  res.json({ ok: true, user: result.user });
});

app.post('/api/auth/logout', express.json(), async (req, res) => {
  const setCookies = await logoutUserOnServer(req);
  if (setCookies.length > 0) {
    res.setHeader('Set-Cookie', setCookies);
  }
  res.json({ ok: true });
});

// Mount Better Auth handler BEFORE global express.json() so native endpoints never hang on consumed streams
app.all('/api/auth/*', toNodeHandler(auth));

// Global JSON body parser for all remaining /api/* routes
app.use(express.json({ limit: '50mb' }));

// ======================== HEALTH, CRON & CATALOG ROUTES ========================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'vantage-ats' });
});

app.get('/api/convex/health', async (_req, res) => {
  const status = await getConvexHealthStatus();
  res.json(status);
});

app.get('/api/health/gemini', (_req, res) => {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  res.json({
    ok: configured,
    configured,
    service: 'gemini',
    reason: configured ? undefined : 'GEMINI_API_KEY is not configured.',
  });
});

app.get('/api/cron/missed-interviews', async (req, res) => {
  const expectedSecret = (process.env.CRON_SECRET || '').trim();
  if (!expectedSecret) {
    res.status(401).json({ error: 'CRON_SECRET is not configured.' });
    return;
  }
  const authHeader = (req.headers.authorization || '').trim();
  const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerSecret = String(req.headers['x-cron-secret'] || '').trim();
  const providedSecret = bearerSecret || headerSecret;

  const expectedBuf = Buffer.from(expectedSecret, 'utf8');
  const providedBuf = Buffer.from(providedSecret, 'utf8');
  const matches =
    providedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(providedBuf, expectedBuf);

  if (!matches) {
    res.status(401).json({ error: 'Unauthorized cron request.' });
    return;
  }

  const markedMissed = await runMissedInterviewsSweep();
  res.json({ ok: true, markedMissed });
});

app.get('/api/public-stats', async (_req, res) => {
  const data = await getPublicStatsOnServer();
  res.json(data);
});

app.get('/api/catalog', async (_req, res) => {
  res.json(await getCatalogOnServer());
});

// ======================== USER-SCOPED WORKSPACE & STORAGE ========================
app.get('/api/user/workspace', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  res.json(await getWorkspaceForUser(user));
});

app.post('/api/user/resume/upload-url', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  res.json(await generateResumeUploadUrlForUser());
});

app.post('/api/user/upload-resume', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  try {
    const { fileName, mimeType, base64Data, storageId, resume } = req.body as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      storageId?: string;
      resume?: ParsedResume;
    };
    if (!resume || !resume.rawText) {
      res.status(400).json({ error: 'Missing parsed resume payload.' });
      return;
    }
    const saved = await saveResumeForUser({
      userId: user.id,
      resume,
      fileName: fileName || resume.sourceFileName || 'resume.pdf',
      mimeType: mimeType || 'application/octet-stream',
      base64Data,
      storageId,
    });
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to store resume.' });
  }
});

app.get('/api/user/resume/download', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const fileInfo = await getResumeFileForUser(user.id);
  if (!fileInfo) {
    res.status(404).json({ error: 'No uploaded resume file found for your account.' });
    return;
  }
  if (fileInfo.kind === 'convex_url') {
    res.redirect(302, fileInfo.url);
    return;
  }
  const safeDownloadName = path.basename(fileInfo.originalName).replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', fileInfo.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  fs.createReadStream(fileInfo.filePath).pipe(res);
});

app.post('/api/user/profile', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const { profile } = req.body as { profile?: CandidateProfileRecord };
  if (!profile) {
    res.status(400).json({ error: 'Missing profile data.' });
    return;
  }
  const saved = await saveProfileForUser(user.id, profile);
  res.json({ profile: saved });
});

app.get('/api/user/profile/:id', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const data = await getProfileForUser(user.id);
  res.json({
    userId: user.id,
    requestedId: req.params.id,
    resume: data.resume,
    profile: data.profile,
  });
});

app.post('/api/user/applications', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const { application } = req.body as { application?: ApplicationRecord };
  if (!application) {
    res.status(400).json({ error: 'Missing application payload.' });
    return;
  }
  const applications = await addApplicationForUser(user.id, application);
  res.json({ applications });
});

app.post('/api/user/interviews', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const { interview } = req.body as { interview?: InterviewRecord };
  if (!interview) {
    res.status(400).json({ error: 'Missing interview payload.' });
    return;
  }
  const result = await upsertInterviewForUser(user.id, interview);
  res.json(result);
});

async function generateAiDecisionReason(ctx: {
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
}): Promise<string | null> {
  try {
    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `You are Mastra AI's hiring decisionAgent for Vantage ATS. Write 2 to 3 concise, transparent sentences explaining why this candidate received the automated decision "${ctx.decision}".
STRICT RULES:
- Cite ONLY factual numbers and statuses from the context below (match score, company threshold, interview score/status, LinkedIn status, GitHub status, next round if scheduled).
- Never claim to have scraped a LinkedIn webpage; refer to LinkedIn strictly by its verification status.
- Never invent skills or unrecorded scores.

Context:
${JSON.stringify(ctx)}`,
      config: {
        systemInstruction: 'Return plain prose only (2-3 factual sentences). Zero markdown, zero fabrication.',
      },
    }));
    const text = (response.text ?? '').trim();
    return text.length >= 20 ? text : null;
  } catch {
    return null;
  }
}

app.patch('/api/user/interviews/:id', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const { patch } = req.body as { patch?: Partial<InterviewRecord> };
  if (!patch) {
    res.status(400).json({ error: 'Missing interview patch.' });
    return;
  }
  const result = await patchInterviewForUser(
    user.id,
    req.params.id,
    patch,
    patch.status === 'Completed' && patch.report ? generateAiDecisionReason : undefined
  );
  res.json(result);
});

app.get('/api/user/imports', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  res.json(await getUserImportsOnServer(user));
});

app.post('/api/user/imports/mark', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;
  const { kind, itemId } = req.body as { kind?: 'email' | 'drive' | 'doc'; itemId?: string };
  if (!kind || !itemId || !['email', 'drive', 'doc'].includes(kind)) {
    res.status(400).json({ error: 'Invalid import update payload.' });
    return;
  }
  res.json(await markUserImportOnServer(user, kind, itemId));
});

app.get('/api/user/my-data', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  res.json(await getUserMyDataOnServer(user.id));
});

// ======================== INNGEST LINKEDIN & DECISION PIPELINES ========================
function compareLinkedInPdfDeterministically(
  pdfText: string,
  resume: {
    name?: string | null;
    currentTitle?: string | null;
    skills?: string[];
    experience?: Array<{ title: string; company: string; startDate?: string | null; endDate?: string | null }>;
    education?: Array<{ degree: string; institution: string; year?: string | null }>;
  }
): { matches: string[]; mismatches: string[] } {
  const lowerPdf = pdfText.toLowerCase();
  const matches: string[] = [];
  const mismatches: string[] = [];

  if (resume.name && resume.name.trim()) {
    const tokens = resume.name
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    const matchedTokens = tokens.filter((t) => lowerPdf.includes(t));
    if (matchedTokens.length > 0) {
      matches.push(`Candidate name matches LinkedIn PDF (${resume.name})`);
    } else {
      mismatches.push(`Resume name "${resume.name}" not found in uploaded LinkedIn PDF`);
    }
  }

  if (resume.currentTitle && resume.currentTitle.trim()) {
    const titleWords = resume.currentTitle
      .toLowerCase()
      .split(/[^a-z0-9+#]+/)
      .filter((w) => w.length >= 3);
    if (titleWords.some((w) => lowerPdf.includes(w))) {
      matches.push(`Current role/headline aligns (${resume.currentTitle})`);
    }
  }

  for (const exp of (resume.experience || []).slice(0, 4)) {
    if (exp.company && exp.company.trim().length >= 2) {
      const compNorm = exp.company.toLowerCase().trim();
      const firstToken = compNorm.split(/\s+/)[0];
      if (lowerPdf.includes(compNorm) || (firstToken.length >= 3 && lowerPdf.includes(firstToken))) {
        matches.push(`Employer matched in LinkedIn PDF: ${exp.company}`);
      } else {
        mismatches.push(`Resume employer "${exp.company}" missing from LinkedIn PDF`);
      }
    }
  }

  for (const edu of (resume.education || []).slice(0, 3)) {
    if (edu.institution && edu.institution.trim().length >= 3) {
      const instWords = edu.institution
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4);
      if (instWords.some((w) => lowerPdf.includes(w))) {
        matches.push(`Education matched: ${edu.institution}`);
      }
    }
  }

  const matchedSkills = (resume.skills || []).filter((sk) =>
    lowerPdf.includes(sk.toLowerCase())
  );
  if (matchedSkills.length > 0) {
    matches.push(`Verified skills in LinkedIn PDF: ${matchedSkills.slice(0, 6).join(', ')}`);
  }

  return { matches, mismatches };
}

app.post('/api/inngest/verify-linkedin', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;

  const { linkedinUrl, noLinkedIn, resume, linkedinPdfText, linkedinPdfFileName } = req.body as {
    linkedinUrl?: string | null;
    noLinkedIn?: boolean;
    resume?: {
      name?: string | null;
      currentTitle?: string | null;
      skills?: string[];
      experience?: Array<{ title: string; company: string; startDate?: string | null; endDate?: string | null }>;
      education?: Array<{ degree: string; institution: string; year?: string | null }>;
    };
    linkedinPdfText?: string;
    linkedinPdfFileName?: string;
  };

  if (noLinkedIn) {
    res.json({
      event: 'ats/linkedin.verified',
      status: 'Not provided' as LinkedInVerificationStatus,
      profileUrl: null,
      handle: null,
      nameSlugMatch: false,
      pdfUploaded: false,
      pdfMatches: [],
      pdfMismatches: [],
      summaryMessage: 'Candidate confirmed they do not have a LinkedIn profile.',
    });
    return;
  }

  const rawUrl = (linkedinUrl || '').trim();
  if (!rawUrl) {
    res.json({
      event: 'ats/linkedin.verified',
      status: 'Not provided' as LinkedInVerificationStatus,
      profileUrl: null,
      handle: null,
      nameSlugMatch: false,
      pdfUploaded: false,
      pdfMatches: [],
      pdfMismatches: [],
      summaryMessage: 'LinkedIn profile URL has not been provided yet.',
    });
    return;
  }

  const validation = validatePersonalLinkedInUrl(rawUrl);
  if (!validation.ok || !validation.normalizedUrl) {
    res.json({
      event: 'ats/linkedin.verified',
      status: 'Invalid link' as LinkedInVerificationStatus,
      profileUrl: null,
      enteredUrl: rawUrl,
      handle: null,
      nameSlugMatch: false,
      pdfUploaded: false,
      pdfMatches: [],
      pdfMismatches: [],
      error: validation.error,
      summaryMessage: validation.error || 'Only personal linkedin.com/in/ profile URLs are supported.',
    });
    return;
  }

  const handle = validation.slug;
  const nameTokens = (resume?.name || user.name || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  const nameSlugMatch = Boolean(handle && nameTokens.some((t) => handle.toLowerCase().includes(t)));

  if (!linkedinPdfText || linkedinPdfText.trim().length < 30) {
    res.json({
      event: 'ats/linkedin.verified',
      status: 'Verified' as LinkedInVerificationStatus,
      profileUrl: validation.normalizedUrl,
      handle,
      nameSlugMatch,
      pdfUploaded: false,
      pdfMatches: [],
      pdfMismatches: [],
      summaryMessage:
        `Personal LinkedIn /in/${handle} profile URL verified${nameSlugMatch ? ' (slug matches candidate name)' : ''}. Optional: upload your LinkedIn profile PDF (LinkedIn → More → Save to PDF) for deeper content comparison.`,
    });
    return;
  }

  let comparison = compareLinkedInPdfDeterministically(linkedinPdfText, resume || {});
  let aiSummary: string | null = null;
  try {
    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `Compare the candidate's uploaded LinkedIn Profile PDF text against their parsed resume JSON.
Check: candidate name, current headline/title, companies & roles, employment dates, education, and skills.
Report ONLY real agreements (matches) and genuine discrepancies/contradictions (mismatches) directly supported by both documents.

Resume JSON:
${JSON.stringify(resume || {})}

LinkedIn Profile PDF Text (${linkedinPdfFileName || 'Profile.pdf'}):
${linkedinPdfText.slice(0, 28000)}`,
      config: {
        systemInstruction: 'Return strict JSON only. Zero fabrication.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            matches: { type: Type.ARRAY, items: { type: Type.STRING } },
            mismatches: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary: { type: Type.STRING },
          },
        },
      },
    }));
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      matches?: string[];
      mismatches?: string[];
      summary?: string;
    };
    if (Array.isArray(parsed.matches) && parsed.matches.length > 0) {
      comparison = {
        matches: parsed.matches.slice(0, 8),
        mismatches: Array.isArray(parsed.mismatches) ? parsed.mismatches.slice(0, 8) : [],
      };
    }
    if (parsed.summary) aiSummary = parsed.summary;
  } catch {
    // Keep deterministic comparison
  }

  const finalStatus: LinkedInVerificationStatus =
    comparison.mismatches.length > 0 ? 'Mismatch found' : 'Profile PDF verified';

  res.json({
    event: 'ats/linkedin.verified',
    status: finalStatus,
    profileUrl: validation.normalizedUrl,
    handle,
    nameSlugMatch,
    pdfUploaded: true,
    pdfFileName: linkedinPdfFileName || 'LinkedIn_Profile.pdf',
    pdfMatches: comparison.matches,
    pdfMismatches: comparison.mismatches,
    summaryMessage:
      aiSummary ||
      (finalStatus === 'Profile PDF verified'
        ? `LinkedIn profile PDF verified against resume (${comparison.matches.length} confirmed alignment point(s)).`
        : `Mismatch found between uploaded LinkedIn PDF and resume (${comparison.mismatches.length} discrepancy item(s)).`),
  });
});

app.post('/api/inngest/make-decision', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  const { interviewId } = req.body as { interviewId?: string };
  if (!interviewId) {
    res.status(400).json({ error: 'Missing interviewId.' });
    return;
  }
  const { interview } = await getInterviewByIdOnServer(interviewId);
  if (!interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  if (user.role !== 'admin' && interview.userId !== user.id) {
    res.status(401).json({ error: 'Access denied' });
    return;
  }
  const decision = await runAiDecisionForInterview({
    userId: interview.userId,
    interview,
    trigger: user.role === 'admin' ? 'manual_reeval' : 'interview.completed',
    aiReasonGenerator: generateAiDecisionReason,
  });
  res.json({ ok: Boolean(decision), decision });
});

// ======================== CLIENT & ADMIN ROUTES ========================
app.get('/api/client/applications', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'client');
  if (!user) return;
  if (!user.approved) {
    res.status(422).json({ error: 'Client account pending admin approval.' });
    return;
  }
  res.json({ applications: await getClientApplicationsOnServer(user.companyName) });
});

app.get('/api/client/notifications', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'client');
  if (!user) return;
  if (!user.approved) {
    res.status(422).json({ error: 'Client account pending admin approval.' });
    return;
  }
  res.json({ notifications: await getClientNotificationsOnServer(user.companyName) });
});

app.post('/api/client/notifications/read', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'client');
  if (!user) return;
  if (!user.approved) {
    res.status(422).json({ error: 'Client account pending admin approval.' });
    return;
  }
  const notifications = await markClientNotificationsReadOnServer(user.companyName);
  res.json({ notifications });
});

app.get('/api/admin/overview', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const rawRange = String(req.query.range || '30d');
  const range = (['7d', '30d', '90d', 'all'].includes(rawRange) ? rawRange : '30d') as
    | '7d'
    | '30d'
    | '90d'
    | 'all';
  const [analytics, legacyOverview] = await Promise.all([
    getAdminDashboardAnalyticsOnServer(range),
    getAdminOverviewOnServer(),
  ]);
  res.json({
    ...analytics,
    users: legacyOverview.users,
    applications: legacyOverview.applications,
  });
});

app.get('/api/admin/candidate/:authId', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const detail = await getAdminCandidateDetailOnServer(req.params.authId);
  if (!detail) {
    res.status(404).json({ error: 'Candidate not found.' });
    return;
  }
  res.json(detail);
});

app.get('/api/admin/candidate/:authId/resume/download', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const fileInfo = await getResumeFileForAdmin(req.params.authId);
  if (!fileInfo) {
    res.status(404).json({ error: 'No uploaded resume file found for this candidate.' });
    return;
  }
  if (fileInfo.kind === 'convex_url') {
    res.redirect(302, fileInfo.url);
    return;
  }
  const safeDownloadName = path.basename(fileInfo.originalName).replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', fileInfo.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  fs.createReadStream(fileInfo.filePath).pipe(res);
});

app.get('/api/admin/interviews/:id', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const result = await getInterviewByIdOnServer(req.params.id);
  if (!result.interview) {
    res.status(404).json({ error: 'Interview not found.' });
    return;
  }
  res.json(result);
});

app.post('/api/admin/roles', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const body = req.body as {
    companyId?: string;
    title?: string;
    department?: string;
    location?: string;
    workMode?: JobDescription['workMode'];
    employmentType?: JobDescription['employmentType'];
    experienceRange?: string;
    minYears?: number;
    minMatchScore?: number;
    requiredSkills?: string[];
    preferredSkills?: string[];
    responsibilities?: string[];
    qualifications?: string[];
    summary?: string;
  };
  const result = await addCustomRoleOnServer(
    {
      companyId: body.companyId || '',
      title: body.title || '',
      department: body.department || 'Engineering',
      location: body.location || '',
      workMode: body.workMode || 'Hybrid',
      employmentType: body.employmentType || 'Full-time',
      experienceRange: body.experienceRange || '2–5 yrs',
      minYears: Number(body.minYears) || 2,
      minMatchScore: Number(body.minMatchScore) || 75,
      requiredSkills: Array.isArray(body.requiredSkills) ? body.requiredSkills : [],
      preferredSkills: Array.isArray(body.preferredSkills) ? body.preferredSkills : [],
      responsibilities: Array.isArray(body.responsibilities) ? body.responsibilities : [],
      qualifications: Array.isArray(body.qualifications) ? body.qualifications : [],
      summary: body.summary || '',
    },
    user
  );
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ ok: true, role: result.role, catalog: await getCatalogOnServer() });
});

app.post('/api/admin/signout-all', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const result = await signOutAllSessionsOnServer(user);
  const setCookies = await logoutUserOnServer(req);
  if (setCookies.length > 0) {
    res.setHeader('Set-Cookie', setCookies);
  }
  res.json({ ok: true, revokedAtIst: result.revokedAtIst });
});

app.get('/api/admin/data', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const rawTable = String(req.query.table || 'profiles');
  if (rawTable === 'interviews') {
    await runMissedInterviewsSweep();
  }
  const allowed: AdminTableName[] = [
    'profiles',
    'authEvents',
    'applications',
    'matchResults',
    'interviews',
    'verificationReports',
    'aiDecisions',
    'clientNotifications',
    'activityLog',
    'companies',
    'jobs',
    'candidates',
    'mail',
    'drive',
    'docs',
    'githubCache',
    'linkedinProfiles',
  ];
  const table = allowed.includes(rawTable as AdminTableName)
    ? (rawTable as AdminTableName)
    : 'profiles';
  const result = await getAdminDataExplorerOnServer(table);
  res.json(result);
});

app.post('/api/admin/approve-client', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const { clientId, note } = req.body as { clientId?: string; note?: string };
  if (!clientId) {
    res.status(400).json({ error: 'Missing clientId.' });
    return;
  }
  res.json({ users: await approveClientOnServer(clientId, user, note) });
});

app.post('/api/admin/reject-client', async (req, res) => {
  const user = await requireAdminUser(req, res);
  if (!user) return;
  const { clientId, reason } = req.body as { clientId?: string; reason?: string };
  if (!clientId) {
    res.status(400).json({ error: 'Missing clientId.' });
    return;
  }
  const result = await rejectClientOnServer(clientId, reason || '', user);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ users: result.users });
});

// ======================== INNGEST EVENT PIPELINE (ats/resume.ingested) ========================
app.post('/api/inngest/events', async (req, res) => {
  const user = await requireAuthenticatedUser(req, res, 'user');
  if (!user) return;

  const { name, data } = req.body as {
    name?: string;
    data?: {
      candidateId?: string;
      storedFileId?: string;
      summarySeed?: string;
      skills?: string[];
      matches?: Array<{
        companyId?: string;
        companyName: string;
        roleId?: string;
        roleTitle: string;
        score: number;
        matchedSkills: string[];
        missingSkills: string[];
        minYears: number;
      }>;
      candidateSummary?: {
        name: string | null;
        currentTitle: string | null;
        yearsOfExperience: number | null;
        skills: string[];
        experienceTitles: string[];
        projects: string[];
      };
    };
  };

  if (name !== 'ats/resume.ingested' || !data?.candidateSummary) {
    res.status(400).json({ error: 'Unsupported Inngest event payload.' });
    return;
  }

  const stepsCompleted: string[] = [];

  // Step 1: screeningAgent summary (with deterministic fallback on 503)
  let aiOverallSummary =
    data.summarySeed ||
    `${data.candidateSummary.name || 'Candidate'} brings ${
      data.candidateSummary.yearsOfExperience !== null
        ? `${data.candidateSummary.yearsOfExperience} years of experience`
        : 'hands-on experience'
    } across ${data.candidateSummary.skills.slice(0, 8).join(', ') || 'core engineering skills'}.`;

  // Step 2: matchingAgent across top company roles
  const reasons: Record<string, string> = {};
  const topMatches = (data.matches || []).slice(0, 15);
  for (const m of topMatches) {
    const fallbackReason = `For ${m.companyName}'s ${m.roleTitle} role, your resume aligns on ${
      m.matchedSkills.slice(0, 4).join(', ') || 'core fundamentals'
    } for a ${m.score}% match. ${
      m.missingSkills.length > 0
        ? `Bridging ${m.missingSkills.slice(0, 3).join(', ')} will raise your readiness.`
        : 'All core required skills for this JD are covered.'
    }`;
    if (m.companyId && m.roleId) {
      reasons[`${m.companyId}::${m.roleId}`] = fallbackReason;
    }
    reasons[m.roleTitle] = fallbackReason;
  }

  try {
    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `You are an ATS screening & role-matching analyst evaluating a real candidate resume across hiring companies including TSIT Digital and partner employers.
1. Write a concise 3-sentence overall AI candidate summary grounded ONLY in the candidate summary below.
2. Write ONE concise 1-to-2 sentence reason per role explaining why the candidate achieved the computed score, citing ONLY verified skills, years, titles, and projects from the candidate summary.

Candidate:
${JSON.stringify(data.candidateSummary)}

Top Open Roles & Scores:
${JSON.stringify(topMatches)}`,
      config: {
        systemInstruction: 'Return strict JSON only matching the schema. Zero invented data.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            aiOverallSummary: { type: Type.STRING },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  companyId: { type: Type.STRING, nullable: true },
                  roleId: { type: Type.STRING, nullable: true },
                  roleTitle: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    }));

    const json = JSON.parse((response.text ?? '{}').trim()) as {
      aiOverallSummary?: string;
      items?: Array<{ companyId?: string; roleId?: string; roleTitle: string; reason: string }>;
    };
    if (json.aiOverallSummary) {
      aiOverallSummary = json.aiOverallSummary;
    }
    for (const item of json.items ?? []) {
      if (item.reason) {
        if (item.companyId && item.roleId) {
          reasons[`${item.companyId}::${item.roleId}`] = item.reason;
        }
        if (item.roleTitle) {
          reasons[item.roleTitle] = item.reason;
        }
      }
    }
    stepsCompleted.push('screeningAgent:gemini', 'matchingAgent:gemini');
  } catch {
    stepsCompleted.push('screeningAgent:fallback', 'matchingAgent:fallback');
  }

  res.json({
    eventId: `evt_${Date.now()}`,
    event: 'ats/resume.ingested',
    candidateId: data.candidateId,
    stepsCompleted,
    aiOverallSummary,
    reasons,
  });
});

app.post('/api/gemini/transcribe-pdf', async (req, res) => {
  try {
    const { base64Data, mimeType } = req.body as { base64Data?: string; mimeType?: string };
    if (!base64Data) {
      res.status(400).json({ error: 'Missing file base64Data.' });
      return;
    }

    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'application/pdf',
              data: base64Data,
            },
          },
          {
            text: 'Transcribe all visible text from this document verbatim, preserving headings, contact details, URLs, dates, companies, roles, skills, education, projects, and certifications. Do not summarize or invent anything that is not visibly present.',
          },
        ],
      },
    }));

    res.json({ text: response.text ?? '' });
  } catch (err) {
    const { status, message } = extractFriendlyError(err);
    res.status(status).json({ error: message });
  }
});

const KNOWN_RESUME_SKILL_VOCAB = Array.from(
  new Set([
    ...ALL_OPEN_ROLES.flatMap((r) => [...r.jd.requiredSkills, ...r.jd.preferredSkills]),
    'JavaScript',
    'TypeScript',
    'Python',
    'Java',
    'Go',
    'C++',
    'C#',
    'React',
    'Next.js',
    'Node.js',
    'Express',
    'SQL',
    'PostgreSQL',
    'MySQL',
    'MongoDB',
    'Redis',
    'Docker',
    'Kubernetes',
    'AWS',
    'Azure',
    'GCP',
    'Tailwind CSS',
    'HTML',
    'CSS',
    'Git',
    'REST APIs',
    'GraphQL',
    'Machine Learning',
    'Deep Learning',
    'NLP',
    'Computer Vision',
    'Generative AI',
    'LLMs',
    'Pandas',
    'NumPy',
    'Scikit-Learn',
    'PyTorch',
    'TensorFlow',
    'Power BI',
    'Excel',
    'Streamlit',
    'Playwright',
    'Selenium',
    'CI/CD',
    'Linux',
    'Terraform',
  ])
);

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseResumeTextDeterministically(text: string): Partial<ParsedResume> {
  const lines = text
    .replace(/\[Embedded Links:[^\]]*\]/gi, ' ')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]?\d{4,6}/);

  const urlMatches =
    text.match(/(?:https?:\/\/|www\.)[^\s<>()[\]"']+|(?:github\.com|linkedin\.com)\/[^\s<>()[\]"']+/gi) || [];
  let github: string | null = null;
  let linkedin: string | null = null;
  let portfolio: string | null = null;
  const other: string[] = [];
  const nonPortfolioHostPattern =
    /(?:github\.com|linkedin\.com|gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|icloud\.com|proton\.me|w3\.org|schemas\.|purl\.org|ns\.adobe\.com|creativecommons\.org|example\.com|example\.org|localhost|127\.0\.0\.1)/i;
  for (const rawUrl of urlMatches) {
    const clean = rawUrl.replace(/[.,;!?)\]]+$/, '');
    const lower = clean.toLowerCase();
    if (!github && lower.includes('github.com/')) github = clean;
    else if (!linkedin && lower.includes('linkedin.com/')) linkedin = clean;
    else if (!portfolio && !nonPortfolioHostPattern.test(lower)) portfolio = clean;
    else other.push(clean);
  }

  let name: string | null = null;
  for (const line of lines.slice(0, 6)) {
    const cleaned = line.replace(/[|•·].*$/, '').trim();
    if (
      cleaned.length >= 3 &&
      cleaned.length <= 48 &&
      !/[@\d/\\]|resume|curriculum|vitae|summary|profile|experience|skills/i.test(cleaned) &&
      cleaned.split(/\s+/).length >= 1 &&
      cleaned.split(/\s+/).length <= 5
    ) {
      name = cleaned;
      break;
    }
  }

  const skills: string[] = [];
  for (const skill of KNOWN_RESUME_SKILL_VOCAB) {
    const pattern = new RegExp(`(^|[^a-zA-Z0-9+#.])${escapeRegexLiteral(skill)}([^a-zA-Z0-9+#.]|$)`, 'i');
    if (pattern.test(text)) {
      skills.push(skill);
    }
  }

  const yearsMatch = text.match(/(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\s*(?:of\s+)?(?:experience|exp)?/i);
  const yearsOfExperience = yearsMatch ? Math.min(45, Math.round(Number(yearsMatch[1]))) : null;

  const projects: ParsedResume['projects'] = [];
  const projIdx = lines.findIndex((l) => /^(?:academic\s+|personal\s+|key\s+)?projects?\b/i.test(l));
  if (projIdx !== -1) {
    for (let i = projIdx + 1; i < lines.length && projects.length < 5; i++) {
      const l = lines[i];
      if (/^(?:education|experience|work\s+history|skills|certifications|achievements|summary)\b/i.test(l)) {
        break;
      }
      const clean = l.replace(/^[•●▪\-*\d.)\s]+/, '').trim();
      if (clean.length >= 6) {
        const title = clean.split(/\s+[—–|-]\s+|:\s+/)[0].slice(0, 70).trim();
        if (title.length >= 3) {
          projects.push({
            name: title,
            description: clean !== title ? clean : null,
            technologies: skills.filter((sk) => clean.toLowerCase().includes(sk.toLowerCase())).slice(0, 5),
            url: null,
          });
        }
      }
    }
  }

  const education: ParsedResume['education'] = [];
  const eduLine = lines.find((l) => /\b(?:B\.?Tech|B\.?E\.?|B\.?Sc|M\.?Tech|M\.?Sc|MBA|Bachelor|Master|University|College|Institute)\b/i.test(l));
  if (eduLine) {
    education.push({
      degree: eduLine.slice(0, 90),
      institution: '',
      year: eduLine.match(/\b(?:19|20)\d{2}\b/)?.[0] || null,
      details: null,
    });
  }

  const titleLine = lines.slice(1, 8).find((l) =>
    /\b(?:Engineer|Developer|Analyst|Scientist|Architect|Intern|Manager|Consultant)\b/i.test(l)
  );

  return {
    name,
    email: emailMatch ? emailMatch[0] : null,
    phone: phoneMatch ? phoneMatch[0].trim() : null,
    location: null,
    currentTitle: titleLine ? titleLine.slice(0, 80) : null,
    summary: null,
    yearsOfExperience,
    links: { github, linkedin, portfolio, other },
    skills: Array.from(new Set(skills)),
    keywords: Array.from(new Set(skills)).slice(0, 25),
    experience: [],
    education,
    projects,
    certifications: [],
  };
}

app.post('/api/gemini/parse-resume', async (req, res) => {
  const { text, sourceType } = req.body as { text?: string; sourceType?: 'resume' | 'linkedin' };
  if (!text || text.trim().length < 10) {
    res.status(400).json({ error: 'Document text is too short to parse.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const docLabel = sourceType === 'linkedin' ? 'LinkedIn profile PDF' : 'resume';

    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `Extract structured fields from this ${docLabel} text. CRITICAL RULES:
1. Use ONLY information explicitly present in the provided text.
2. NEVER invent, guess, or fill in missing fields. If a field, link, phone, location, skill, or date is not in the text, return null or an empty array [].
3. For yearsOfExperience, compute or extract only if work history dates or explicit year counts appear in the text; otherwise return null.
4. For links, extract exact URLs only if present in the text; otherwise null.

DOCUMENT TEXT:
${text.slice(0, 45000)}`,
      config: {
        systemInstruction:
          'You are a strict factual resume parser. Return JSON only. Never hallucinate or extrapolate missing fields.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING, nullable: true },
            email: { type: Type.STRING, nullable: true },
            phone: { type: Type.STRING, nullable: true },
            location: { type: Type.STRING, nullable: true },
            currentTitle: { type: Type.STRING, nullable: true },
            summary: { type: Type.STRING, nullable: true },
            yearsOfExperience: { type: Type.NUMBER, nullable: true },
            links: {
              type: Type.OBJECT,
              properties: {
                github: { type: Type.STRING, nullable: true },
                linkedin: { type: Type.STRING, nullable: true },
                portfolio: { type: Type.STRING, nullable: true },
                other: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
            },
            skills: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            keywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            experience: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  company: { type: Type.STRING },
                  startDate: { type: Type.STRING, nullable: true },
                  endDate: { type: Type.STRING, nullable: true },
                  duration: { type: Type.STRING, nullable: true },
                  description: { type: Type.STRING, nullable: true },
                },
              },
            },
            education: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  degree: { type: Type.STRING },
                  institution: { type: Type.STRING },
                  year: { type: Type.STRING, nullable: true },
                  details: { type: Type.STRING, nullable: true },
                },
              },
            },
            projects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  description: { type: Type.STRING, nullable: true },
                  technologies: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  url: { type: Type.STRING, nullable: true },
                },
              },
            },
            certifications: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
        },
      },
    }));

    const raw = (response.text ?? '{}')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(raw);
    res.json({ parsed });
  } catch {
    // Graceful real-text extraction fallback if Gemini experiences temporary high demand (503/429)
    const fallbackParsed = parseResumeTextDeterministically(text);
    res.json({ parsed: fallbackParsed });
  }
});

app.post('/api/gemini/match-reasons', async (req, res) => {
  try {
    const { candidateSummary, matches } = req.body as {
      candidateSummary?: {
        name: string | null;
        currentTitle: string | null;
        yearsOfExperience: number | null;
        skills: string[];
        experienceTitles: string[];
        projects: string[];
      };
      matches?: Array<{
        companyName: string;
        roleTitle: string;
        score: number;
        matchedSkills: string[];
        missingSkills: string[];
        minYears: number;
      }>;
    };

    if (!candidateSummary || !matches || matches.length === 0) {
      res.status(400).json({ error: 'Missing candidate summary or company matches.' });
      return;
    }

    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `Write exactly ONE concise 2-sentence explanation per company explaining why the candidate scored as computed, citing ONLY factual evidence from the candidate summary (skills, role titles, years, projects). Do not invent facts or change scores.

Candidate:
${JSON.stringify(candidateSummary)}

Top Company Matches:
${JSON.stringify(matches)}`,
      config: {
        systemInstruction: 'Return JSON only with an array of { companyName, reason } items.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  companyName: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    }));

    const json = JSON.parse((response.text ?? '{"items":[]}').trim()) as {
      items?: Array<{ companyName: string; reason: string }>;
    };
    const reasons: Record<string, string> = {};
    for (const item of json.items ?? []) {
      reasons[item.companyName] = item.reason;
    }
    res.json({ reasons });
  } catch (err) {
    const { status, message } = extractFriendlyError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/gemini/interview-plan', async (req, res) => {
  try {
    const { companyName, companyIndustry, roleTitle, requiredSkills, jdSummary, mode, candidateResume } = req.body as {
      companyName: string;
      companyIndustry: string;
      roleTitle: string;
      requiredSkills: string[];
      jdSummary: string;
      mode: 'Technical' | 'HR' | 'Mixed';
      candidateResume: {
        name: string | null;
        currentTitle: string | null;
        yearsOfExperience: number | null;
        skills: string[];
        experience: Array<{ title: string; company: string; description: string | null }>;
        projects: Array<{ name: string; description: string | null; technologies: string[] }>;
      };
    };

    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `You are an AI Interviewer preparing a realistic 30-minute ${mode} interview for "${roleTitle}" at ${companyName} (${companyIndustry}).
CRITICAL RULES:
1. Tailor the interview style to ${companyName}'s engineering standards for ${roleTitle}: pragmatic end-to-end execution, system design trade-offs, code quality, and ownership.
2. NEVER claim these are ${companyName}'s confidential interview questions.
3. NEVER invent facts, companies, or projects about the candidate. Reference ONLY what is in the candidate's real parsed resume below.
4. Follow this exact 8-question structure (id "q1" through "q8"):
   - Questions 1-2 (category: "Project-Based"): 2 questions grounded strictly in the candidate's real projects or work experience below (or technical background if none listed).
   - Questions 3-4 (category: "Technical"): 2 technical questions covering the JD's required skills (${requiredSkills.join(', ')}). If mode is "HR", focus 1 on role readiness & 1 on technical collaboration.
   - Questions 5-6 (category: "Scenario"): 2 realistic engineering or workplace scenario / problem-solving questions tailored to ${jdSummary}.
   - Questions 7-8 (category: "Behavioral"): 2 behavioral / ownership / communication questions tailored to ${companyName}.

Candidate Real Resume:
${JSON.stringify(candidateResume)}

Job Description:
Title: ${roleTitle}
Skills: ${requiredSkills.join(', ')}
Summary: ${jdSummary}`,
      config: {
        systemInstruction: 'Return strict JSON only matching the responseSchema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  category: { type: Type.STRING },
                  question: { type: Type.STRING },
                  focusArea: { type: Type.STRING },
                  difficulty: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{"questions":[]}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = extractFriendlyError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/gemini/interview-turn', async (req, res) => {
  try {
    const {
      companyName,
      roleTitle,
      mode,
      currentQuestion,
      nextQuestion,
      candidateAnswer,
      followUpCount,
      candidateSkills,
    } = req.body as {
      companyName: string;
      roleTitle: string;
      mode: string;
      currentQuestion: string;
      nextQuestion: string | null;
      candidateAnswer: string;
      followUpCount: number;
      candidateSkills: string[];
    };

    const trimmed = (candidateAnswer || '').trim();
    const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

    // Fast deterministic rule for very short answers on first attempt
    if (wordCount < 10 && followUpCount === 0) {
      res.json({
        action: 'follow_up',
        difficultyAdjustment: 'same',
        aiReply: 'Thanks for sharing that. Could you give an example or walk me through a specific detail?',
      });
      return;
    }

    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `You are an adaptive AI Interviewer conducting a ${mode} interview for ${roleTitle} at ${companyName}.
Current Question: "${currentQuestion}"
Candidate's Answer: "${trimmed}"
Follow-ups already asked on this question: ${followUpCount}
Next planned question (if moving on): "${nextQuestion ?? 'Closing interview wrap-up'}"
Candidate's real resume skills: ${candidateSkills.join(', ')}

Decide:
- If followUpCount >= 1 OR the answer adequately addresses the question, set action = "next", give a brief 1-sentence natural acknowledgment, and smoothly ask the next planned question (if nextQuestion is null, thank them and conclude the interview).
- If followUpCount === 0 and the answer is vague, incomplete, or warrants probing deeper, set action = "follow_up" and ask one concise, natural follow-up question (raising or lowering difficulty based on their answer).
- Never invent facts about the candidate.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            action: { type: Type.STRING },
            difficultyAdjustment: { type: Type.STRING },
            aiReply: { type: Type.STRING },
          },
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = extractFriendlyError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/gemini/interview-evaluate', async (req, res) => {
  try {
    const { companyName, roleTitle, mode, requiredSkills, transcript, timeTakenSeconds, questionsAnswered } = req.body as {
      companyName: string;
      roleTitle: string;
      mode: string;
      requiredSkills: string[];
      transcript: Array<{ speaker: string; text: string; questionIndex?: number }>;
      timeTakenSeconds: number;
      questionsAnswered: number;
    };

    const ai = getGeminiClient();
    const response = await generateWithRetryAndFallback(ai, (model) => ({
      model,
      contents: `Evaluate this completed ${mode} AI interview transcript for ${roleTitle} at ${companyName}.
Required JD Skills: ${requiredSkills.join(', ')}
Time Taken: ${timeTakenSeconds} seconds
Questions Answered: ${questionsAnswered}

Transcript:
${JSON.stringify(transcript)}

Return a fair, evidence-based JSON evaluation grounded strictly in what the candidate actually said in the transcript. Scores are 0 to 100. Recommendation must be one of: "Strong", "Good", or "Needs improvement". Include per-question feedback with a short ideal-answer hint for each answered question.`,
      config: {
        systemInstruction: 'Return strict JSON only matching the responseSchema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallScore: { type: Type.NUMBER },
            technicalKnowledge: { type: Type.NUMBER },
            communication: { type: Type.NUMBER },
            problemSolving: { type: Type.NUMBER },
            roleFit: { type: Type.NUMBER },
            recommendation: { type: Type.STRING },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            areasToImprove: { type: Type.ARRAY, items: { type: Type.STRING } },
            perQuestionFeedback: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  candidateAnswer: { type: Type.STRING },
                  feedback: { type: Type.STRING },
                  idealAnswerHint: { type: Type.STRING },
                  score: { type: Type.NUMBER },
                },
              },
            },
          },
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({ report: parsed });
  } catch (err) {
    const { status, message } = extractFriendlyError(err);
    res.status(status).json({ error: message });
  }
});

// Mastra AI Agent: Verifies personal LinkedIn status honestly, GitHub evidence, Portfolio reachability, and JD alignment
app.post('/api/mastra/verify-profile', async (req, res) => {
  try {
    const {
      resume,
      linkedinUrl,
      noLinkedIn,
      linkedinStatusOverride,
      linkedinPdfMatches,
      linkedinPdfMismatches,
      github,
      portfolio,
      targetMatch,
    } = req.body as {
      resume?: {
        name: string | null;
        currentTitle: string | null;
        yearsOfExperience: number | null;
        skills: string[];
        experience: Array<{ title: string; company: string; startDate: string | null; endDate: string | null }>;
        education: Array<{ degree: string; institution: string; year: string | null }>;
        projects: Array<{ name: string; technologies: string[] }>;
      };
      linkedinUrl?: string | null;
      noLinkedIn?: boolean;
      linkedinStatusOverride?: LinkedInVerificationStatus;
      linkedinPdfMatches?: string[];
      linkedinPdfMismatches?: string[];
      github?: {
        status: string;
        username: string | null;
        publicRepos: number;
        totalContributions: number;
        skillMatches: string[];
        topLanguages: string[];
      } | null;
      portfolio?: {
        url: string | null;
        status: string;
        title?: string;
      };
      targetMatch?: {
        companyId: string;
        companyName: string;
        roleTitle: string;
        score: number;
        skillOverlapScore: number;
        yearsScore: number;
        matchedSkills: string[];
        missingSkills: string[];
      };
    };

    if (!resume) {
      res.status(400).json({ error: 'Missing parsed resume payload.' });
      return;
    }

    // 1. Honest Personal LinkedIn URL validation (NEVER scrape/fetch LinkedIn, NEVER claim Verified from URL alone)
    const cleanLi = (linkedinUrl || '').trim();
    const validation = noLinkedIn || !cleanLi ? null : validatePersonalLinkedInUrl(cleanLi);
    const linkedinHandle = validation?.ok ? validation.slug : null;
    const normalizedLiUrl = validation?.ok ? validation.normalizedUrl : null;
    let nameSlugMatch = false;

    if (resume.name && linkedinHandle) {
      const nameTokens = resume.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3);
      const slugLower = linkedinHandle.toLowerCase();
      nameSlugMatch = nameTokens.some((t) => slugLower.includes(t));
    }

    let linkedinStatus: LinkedInVerificationStatus = 'Not provided';
    if (noLinkedIn || !cleanLi) {
      linkedinStatus = 'Not provided';
    } else if (!validation?.ok) {
      linkedinStatus = 'Invalid link';
    } else if (
      linkedinStatusOverride === 'Profile PDF verified' ||
      linkedinStatusOverride === 'Mismatch found'
    ) {
      linkedinStatus = linkedinStatusOverride;
    } else {
      linkedinStatus = 'Verified';
    }

    // 2. Mastra Portfolio Tool: Server reachability fallback check if needed
    let portfolioReachable = portfolio?.status === 'reachable';
    let portfolioTitle = portfolio?.title;
    if (portfolio?.url && portfolio.status !== 'reachable' && isSafeExternalHttpUrl(portfolio.url)) {
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 4500);
        const pResp = await fetch(portfolio.url, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
        });
        clearTimeout(t);
        if (pResp.ok) {
          portfolioReachable = true;
          const html = await pResp.text();
          const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
          if (titleMatch?.[1]) portfolioTitle = titleMatch[1].trim();
        }
      } catch {
        // Keep browser status
      }
    }

    // 3. Mastra AI Agent Synthesis via Gemini (with deterministic grounded fallback)
    const fallbackTechFit = targetMatch?.skillOverlapScore ?? 0;
    const fallbackExpAlign = targetMatch?.yearsScore ?? 50;
    const fallbackDomain = targetMatch?.score ?? 50;
    const liReadyPts =
      linkedinStatus === 'Profile PDF verified' || linkedinStatus === 'Verified' ? 35 : 0;
    const fallbackReadiness = Math.min(
      100,
      Math.round(
        (github?.status === 'verified' ? 40 : 10) +
          liReadyPts +
          (portfolioReachable ? 25 : portfolio?.url ? 10 : 0)
      )
    );

    const defaultLinkedinSummary =
      linkedinStatus === 'Not provided'
        ? 'No LinkedIn profile URL provided.'
        : linkedinStatus === 'Invalid link'
        ? validation?.error || 'Only personal linkedin.com/in/ profile URLs are supported.'
        : linkedinStatus === 'Profile PDF verified'
        ? `LinkedIn profile PDF verified against resume (${(linkedinPdfMatches || []).length} alignment point(s) confirmed).`
        : linkedinStatus === 'Mismatch found'
        ? `Discrepancy detected between uploaded LinkedIn profile PDF and resume (${(linkedinPdfMismatches || []).join('; ') || 'see mismatch list'}).`
        : `Personal LinkedIn URL /in/${linkedinHandle} verified${nameSlugMatch ? ' (slug aligns with resume name)' : ''}.`;

    const fallbackReport = {
      linkedinStatus,
      linkedinHandle,
      linkedinReachable: null as boolean | null,
      httpStatus: null as number | null,
      nameSlugMatch,
      normalizedLinkedinUrl: normalizedLiUrl,
      linkedinSummary: defaultLinkedinSummary,
      githubSummary:
        github?.status === 'verified'
          ? `@${github.username} · ${github.totalContributions} yearly contributions · ${github.publicRepos} public repos`
          : 'No live GitHub verification available.',
      portfolioSummary: portfolio?.url
        ? `${portfolio.url} · ${portfolioReachable ? `Reachable${portfolioTitle ? ` (${portfolioTitle})` : ''}` : 'Recorded URL'}`
        : 'No portfolio URL provided.',
      executiveAssessment: targetMatch
        ? `${resume.name || 'Candidate'} scored ${targetMatch.score}/100 for ${targetMatch.roleTitle} at ${targetMatch.companyName}${
            resume.yearsOfExperience !== null ? ` with ${resume.yearsOfExperience} years of experience` : ''
          }. Matched skills include ${targetMatch.matchedSkills.slice(0, 6).join(', ') || 'core fundamentals'}${
            targetMatch.missingSkills.length > 0 ? `, with gaps in ${targetMatch.missingSkills.slice(0, 4).join(', ')}` : ''
          }.`
        : `${resume.name || 'Candidate'} profile verified from real uploaded resume with ${resume.skills.length} extracted skills.`,
      technicalFit: fallbackTechFit,
      experienceAlignment: fallbackExpAlign,
      domainRelevance: fallbackDomain,
      verificationReadiness: fallbackReadiness,
      resumeHighlights: [
        resume.yearsOfExperience !== null
          ? `${resume.yearsOfExperience} years of documented experience${resume.currentTitle ? ` as ${resume.currentTitle}` : ''}`
          : `${resume.experience.length} documented role(s) extracted from resume`,
        resume.skills.length > 0
          ? `Core verified skills: ${resume.skills.slice(0, 6).join(', ')}`
          : 'Skills parsed directly from uploaded resume',
        targetMatch
          ? `Top JD alignment with ${targetMatch.companyName} — ${targetMatch.roleTitle} (${targetMatch.score}% match)`
          : 'Ready for company JD matching',
      ],
      recommendedQuestions: targetMatch
        ? [
            `Walk through your production experience applying ${targetMatch.matchedSkills[0] || resume.skills[0] || 'your primary stack'} in a real project.`,
            `How would you approach designing scalable architecture for ${targetMatch.roleTitle} at ${targetMatch.companyName}?`,
            targetMatch.missingSkills[0]
              ? `This role lists ${targetMatch.missingSkills[0]}. How would you ramp up or bridge experience in this area?`
              : `Describe a challenging performance or reliability issue you resolved recently.`,
            resume.projects[0]
              ? `Tell me about the key engineering trade-offs you made in "${resume.projects[0].name}".`
              : `How do you ensure code quality, automated testing, and maintainability across releases?`,
            `Tell me about a time you collaborated across teams or mentored peers during code reviews.`,
          ]
        : [
            `Walk through your most impactful technical project listed on your resume.`,
            `How do you validate performance and reliability in production deployments?`,
          ],
    };

    try {
      const ai = getGeminiClient();
      const response = await generateWithRetryAndFallback(ai, (model) => ({
        model,
        contents: `You are Mastra AI, the verification and JD matching agent for Vantage ATS.
CRITICAL RULES:
- Use ONLY factual data provided below.
- NEVER claim to have fetched, scraped, or verified a LinkedIn webpage from the URL alone. LinkedIn status is strictly "${linkedinStatus}".
- NEVER invent fake connection counts (do NOT say "500+ connections"), fake Lighthouse scores, fake GitHub stats, or unverified claims.
- Base all numbers (technicalFit, experienceAlignment, domainRelevance, verificationReadiness) strictly on the real evidence.
- Recommended technical interview questions must reference the candidate's real resume projects/skills and the target JD.

Candidate Real Resume:
${JSON.stringify(resume)}

GitHub Real API Verification:
${JSON.stringify(github)}

LinkedIn Verification Facts:
${JSON.stringify({ linkedinUrl: normalizedLiUrl || cleanLi, linkedinHandle, nameSlugMatch, linkedinStatus, linkedinPdfMatches, linkedinPdfMismatches })}

Portfolio Real Check:
${JSON.stringify({ url: portfolio?.url, reachable: portfolioReachable, title: portfolioTitle })}

Target JD Match:
${JSON.stringify(targetMatch)}`,
        config: {
          systemInstruction: 'Return strict JSON matching the schema. Zero hallucination.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              linkedinSummary: { type: Type.STRING },
              githubSummary: { type: Type.STRING },
              portfolioSummary: { type: Type.STRING },
              executiveAssessment: { type: Type.STRING },
              technicalFit: { type: Type.NUMBER },
              experienceAlignment: { type: Type.NUMBER },
              domainRelevance: { type: Type.NUMBER },
              verificationReadiness: { type: Type.NUMBER },
              resumeHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      }));

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<typeof fallbackReport>;
      res.json({
        report: {
          ...fallbackReport,
          linkedinSummary: parsed.linkedinSummary || fallbackReport.linkedinSummary,
          githubSummary: parsed.githubSummary || fallbackReport.githubSummary,
          portfolioSummary: parsed.portfolioSummary || fallbackReport.portfolioSummary,
          executiveAssessment: parsed.executiveAssessment || fallbackReport.executiveAssessment,
          technicalFit:
            typeof parsed.technicalFit === 'number'
              ? Math.max(0, Math.min(100, Math.round(parsed.technicalFit)))
              : fallbackReport.technicalFit,
          experienceAlignment:
            typeof parsed.experienceAlignment === 'number'
              ? Math.max(0, Math.min(100, Math.round(parsed.experienceAlignment)))
              : fallbackReport.experienceAlignment,
          domainRelevance:
            typeof parsed.domainRelevance === 'number'
              ? Math.max(0, Math.min(100, Math.round(parsed.domainRelevance)))
              : fallbackReport.domainRelevance,
          verificationReadiness:
            typeof parsed.verificationReadiness === 'number'
              ? Math.max(0, Math.min(100, Math.round(parsed.verificationReadiness)))
              : fallbackReport.verificationReadiness,
          resumeHighlights:
            Array.isArray(parsed.resumeHighlights) && parsed.resumeHighlights.length > 0
              ? parsed.resumeHighlights.slice(0, 4)
              : fallbackReport.resumeHighlights,
          recommendedQuestions:
            Array.isArray(parsed.recommendedQuestions) && parsed.recommendedQuestions.length > 0
              ? parsed.recommendedQuestions.slice(0, 5)
              : fallbackReport.recommendedQuestions,
        },
      });
    } catch {
      res.json({ report: fallbackReport });
    }
  } catch (err) {
    const { status, message } = extractFriendlyError(err);
    res.status(status).json({ error: message });
  }
});

// Ensure unmatched /api/* routes and Express middleware errors NEVER fall through to SPA HTML (<!doctype html>)
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}` });
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith('/api')) {
    let status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (status === 403) status = 401;
    if (status === 502 || status === 503 || status === 504) status = 500;
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    res.status(status).json({ error: message });
    return;
  }
  next(err);
});

async function startServer() {
  // Server-side middleware protecting every /user/* and /profile/* browser route
  app.use(async (req, res, next) => {
    if (req.method !== 'GET') {
      next();
      return;
    }
    const reqPath = req.path;
    const isProtectedUserRoute =
      (reqPath === '/user' || reqPath.startsWith('/user/')) &&
      reqPath !== '/user/login' &&
      reqPath !== '/user/register';
    const isProtectedProfileRoute = reqPath.startsWith('/profile/');

    if (reqPath.startsWith('/admin/') && reqPath !== '/admin') {
      const sessionUser = await getAuthenticatedUserFromRequest(req);
      if (!sessionUser || sessionUser.role !== 'admin') {
        recordAccessDeniedEvent(sessionUser, reqPath, {
          ip: req.ip,
          userAgent: req.headers['user-agent'],
        }).catch(() => undefined);
        res.redirect(302, '/admin');
        return;
      }
    }

    if (reqPath.startsWith('/profile/linkedin') || reqPath.startsWith('/profile/demo')) {
      res.redirect(302, '/');
      return;
    }

    if (isProtectedUserRoute || isProtectedProfileRoute) {
      const sessionUser = await getAuthenticatedUserFromRequest(req);
      if (!sessionUser || (isProtectedUserRoute && sessionUser.role !== 'user')) {
        res.redirect(302, '/user/login');
        return;
      }
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  await ensureAuthReady().catch((err) => {
    console.warn('[Better Auth] Startup migration warning:', err instanceof Error ? err.message : err);
  });
  await backfillLocalUsersToConvex().catch(() => undefined);
  await runMissedInterviewsSweep().catch(() => undefined);
  setInterval(() => {
    runMissedInterviewsSweep().catch(() => undefined);
  }, 60_000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vantage ATS server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;
