import {
  mutationGeneric,
  queryGeneric,
  type DataModelFromSchemaDefinition,
  type MutationBuilder,
  type QueryBuilder,
} from 'convex/server';
import { v } from 'convex/values';
import type schema from './schema';

type DataModel = DataModelFromSchemaDefinition<typeof schema>;
const mutation = mutationGeneric as MutationBuilder<DataModel, 'public'>;
const query = queryGeneric as QueryBuilder<DataModel, 'public'>;

function assertServiceKey(providedKey: string | undefined) {
  const expected = process.env.SERVICE_KEY || process.env.CONVEX_SERVICE_KEY;
  if (expected) {
    if (!providedKey || providedKey !== expected) {
      throw new Error('Unauthorized Convex mutation: invalid SERVICE_KEY.');
    }
    return;
  }
  if (!providedKey) {
    throw new Error('Unauthorized Convex mutation: SERVICE_KEY is required.');
  }
}

const ALL_TABLE_NAMES = [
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
] as const;

type TableName = (typeof ALL_TABLE_NAMES)[number];

const ALLOWED_TABLE_SET = new Set<string>(ALL_TABLE_NAMES);

export const ping = query({
  args: {},
  handler: async () => ({ ok: true, ts: Date.now() }),
});

export const adminExists = query({
  args: {},
  handler: async (ctx) => {
    const existingAdmin = await ctx.db
      .query('profiles')
      .withIndex('by_role', (q) => q.eq('role', 'admin'))
      .first();
    return Boolean(existingAdmin);
  },
});

// Public aggregate counts ONLY — zero names, emails, or personal records
export const publicStats = query({
  args: {},
  handler: async (ctx) => {
    const [companiesRows, profilesRows, candidatesRows] = await Promise.all([
      ctx.db.query('companies').collect(),
      ctx.db.query('profiles').collect(),
      ctx.db.query('candidates').collect(),
    ]);
    const approvedClients = profilesRows.filter(
      (p) => p.role === 'client' && p.approvalStatus !== 'rejected'
    ).length;
    const registeredCandidates = profilesRows.filter((p) => p.role === 'user').length;
    return {
      companies: companiesRows.length,
      approvedClients,
      resumesUploaded: candidatesRows.length,
      registeredCandidates,
    };
  },
});

export const upsertProfile = mutation({
  args: {
    serviceKey: v.string(),
    authId: v.string(),
    role: v.union(v.literal('user'), v.literal('client'), v.literal('admin')),
    name: v.string(),
    email: v.string(),
    companyId: v.optional(v.string()),
    companyName: v.optional(v.string()),
    approvalStatus: v.string(),
    approved: v.boolean(),
    decisionReason: v.optional(v.string()),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.string()),
    registeredAt: v.string(),
    registeredAtMs: v.number(),
    registeredAtIst: v.string(),
    lastLoginAt: v.optional(v.string()),
    lastLoginAtMs: v.optional(v.number()),
    lastLoginAtIst: v.optional(v.string()),
    lastLogoutAt: v.optional(v.string()),
    lastLogoutAtMs: v.optional(v.number()),
    lastLogoutAtIst: v.optional(v.string()),
    loginCount: v.number(),
    resumeFileName: v.optional(v.string()),
    skillsCount: v.optional(v.number()),
    overallVerdict: v.optional(v.string()),
    updatedAt: v.string(),
    updatedAtMs: v.number(),
    updatedAtIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    const existing = await ctx.db
      .query('profiles')
      .withIndex('by_authId', (q) => q.eq('authId', doc.authId))
      .first();

    if (doc.role === 'admin') {
      const existingAdmins = await ctx.db
        .query('profiles')
        .withIndex('by_role', (q) => q.eq('role', 'admin'))
        .collect();
      const otherAdmin = existingAdmins.find((a) => a.authId !== doc.authId);
      if (otherAdmin) {
        throw new Error('Only one admin account is allowed on this platform.');
      }
    }

    if (existing) {
      await ctx.db.patch(existing._id, doc);
      return existing._id;
    }
    return await ctx.db.insert('profiles', doc);
  },
});

export const recordAuthEvent = mutation({
  args: {
    serviceKey: v.string(),
    eventId: v.string(),
    authId: v.string(),
    role: v.string(),
    name: v.optional(v.string()),
    email: v.string(),
    companyId: v.optional(v.string()),
    companyName: v.optional(v.string()),
    event: v.string(),
    eventType: v.string(),
    at: v.string(),
    atMs: v.number(),
    atIst: v.string(),
    ip: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    sessionId: v.optional(v.string()),
    sessionDurationMs: v.optional(v.number()),
    details: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    let computedDuration = doc.sessionDurationMs;
    if (doc.event === 'logout' && computedDuration === undefined && doc.sessionId) {
      const loginEvents = await ctx.db
        .query('authEvents')
        .withIndex('by_sessionId', (q) => q.eq('sessionId', doc.sessionId))
        .collect();
      const loginRow = loginEvents.find((e) => e.event === 'login');
      if (loginRow && doc.atMs >= loginRow.atMs) {
        computedDuration = doc.atMs - loginRow.atMs;
      }
    }
    return await ctx.db.insert('authEvents', {
      ...doc,
      sessionDurationMs: computedDuration,
    });
  },
});

export const recordActivityLog = mutation({
  args: {
    serviceKey: v.string(),
    logId: v.string(),
    actorAuthId: v.string(),
    authId: v.string(),
    actorName: v.string(),
    actorRole: v.string(),
    action: v.string(),
    entityType: v.string(),
    entityId: v.optional(v.string()),
    companyName: v.optional(v.string()),
    details: v.string(),
    at: v.string(),
    atMs: v.number(),
    atIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    return await ctx.db.insert('activityLog', doc);
  },
});

export const upsertCandidate = mutation({
  args: {
    serviceKey: v.string(),
    candidateId: v.string(),
    authId: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    currentTitle: v.optional(v.string()),
    yearsOfExperience: v.optional(v.number()),
    skills: v.array(v.string()),
    githubUrl: v.optional(v.string()),
    linkedinUrl: v.optional(v.string()),
    portfolioUrl: v.optional(v.string()),
    sourceFileName: v.string(),
    storageId: v.optional(v.string()),
    resumeMimeType: v.optional(v.string()),
    resumeSizeBytes: v.optional(v.number()),
    resumeJson: v.optional(v.string()),
    profileJson: v.optional(v.string()),
    parsedAt: v.string(),
    parsedAtMs: v.number(),
    parsedAtIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    const existing = await ctx.db
      .query('candidates')
      .withIndex('by_authId', (q) => q.eq('authId', doc.authId))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        ...doc,
        storageId: doc.storageId ?? existing.storageId,
        resumeMimeType: doc.resumeMimeType ?? existing.resumeMimeType,
        resumeSizeBytes: doc.resumeSizeBytes ?? existing.resumeSizeBytes,
        resumeJson: doc.resumeJson ?? existing.resumeJson,
        profileJson: doc.profileJson ?? existing.profileJson,
      });
      return existing._id;
    }
    return await ctx.db.insert('candidates', doc);
  },
});

export const generateResumeUploadUrl = mutation({
  args: {
    serviceKey: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    return await ctx.storage.generateUploadUrl();
  },
});

export const getResumeDownloadUrl = query({
  args: {
    serviceKey: v.string(),
    storageId: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    return await ctx.storage.getUrl(args.storageId as never);
  },
});

export const upsertApplication = mutation({
  args: {
    serviceKey: v.string(),
    applicationId: v.string(),
    candidateId: v.string(),
    userAuthId: v.string(),
    authId: v.string(),
    candidateName: v.string(),
    candidateEmail: v.string(),
    companyId: v.string(),
    companyName: v.string(),
    jobId: v.string(),
    roleTitle: v.string(),
    matchScore: v.number(),
    requiredThreshold: v.optional(v.number()),
    verdict: v.string(),
    status: v.string(),
    interviewId: v.optional(v.string()),
    interviewScore: v.optional(v.number()),
    interviewRecommendation: v.optional(v.string()),
    aiDecisionId: v.optional(v.string()),
    aiDecision: v.optional(v.string()),
    aiDecisionReason: v.optional(v.string()),
    nextRound: v.optional(v.string()),
    nextRoundAtIst: v.optional(v.string()),
    skills: v.array(v.string()),
    appliedAt: v.string(),
    appliedAtMs: v.number(),
    appliedAtIst: v.string(),
    updatedAt: v.string(),
    updatedAtMs: v.number(),
    updatedAtIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    const existing = await ctx.db
      .query('applications')
      .withIndex('by_authId', (q) => q.eq('authId', doc.authId))
      .collect();
    const match = existing.find(
      (a) =>
        a.applicationId === doc.applicationId ||
        (a.companyId === doc.companyId && a.roleTitle === doc.roleTitle)
    );
    if (match) {
      await ctx.db.patch(match._id, doc);
      return match._id;
    }
    return await ctx.db.insert('applications', doc);
  },
});

export const saveMatchResultsBatch = mutation({
  args: {
    serviceKey: v.string(),
    authId: v.string(),
    rows: v.array(
      v.object({
        matchId: v.string(),
        candidateId: v.string(),
        userAuthId: v.string(),
        authId: v.string(),
        candidateName: v.string(),
        candidateEmail: v.string(),
        companyId: v.string(),
        companyName: v.string(),
        jobId: v.string(),
        roleTitle: v.string(),
        score: v.number(),
        threshold: v.number(),
        matched: v.boolean(),
        matchedSkills: v.array(v.string()),
        missingSkills: v.array(v.string()),
        reason: v.optional(v.string()),
        aiSummary: v.optional(v.string()),
        evaluatedAt: v.string(),
        evaluatedAtMs: v.number(),
        evaluatedAtIst: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const existing = await ctx.db
      .query('matchResults')
      .withIndex('by_authId', (q) => q.eq('authId', args.authId))
      .collect();
    for (const item of existing) {
      await ctx.db.delete(item._id);
    }
    for (const row of args.rows) {
      await ctx.db.insert('matchResults', row);
    }
    return args.rows.length;
  },
});

export const upsertInterview = mutation({
  args: {
    serviceKey: v.string(),
    interviewId: v.string(),
    applicationId: v.optional(v.string()),
    candidateId: v.string(),
    userAuthId: v.string(),
    authId: v.string(),
    candidateName: v.optional(v.string()),
    companyId: v.string(),
    companyName: v.string(),
    roleTitle: v.string(),
    mode: v.string(),
    scheduledAt: v.string(),
    scheduledAtMs: v.number(),
    scheduledAtIst: v.string(),
    scheduledDate: v.string(),
    startTime: v.string(),
    endTime: v.string(),
    timeZone: v.string(),
    durationMin: v.number(),
    interviewerName: v.string(),
    status: v.string(),
    startedAt: v.optional(v.string()),
    startedAtMs: v.optional(v.number()),
    endedAt: v.optional(v.string()),
    endedAtMs: v.optional(v.number()),
    overallScore: v.optional(v.number()),
    recommendation: v.optional(v.string()),
    recommendationReason: v.optional(v.string()),
    reportJson: v.optional(v.string()),
    requiredSkills: v.optional(v.array(v.string())),
    jdSummary: v.optional(v.string()),
    recordingConsent: v.optional(v.boolean()),
    checklistJson: v.optional(v.string()),
    questionsJson: v.optional(v.string()),
    transcriptJson: v.optional(v.string()),
    createdAt: v.string(),
    createdAtMs: v.number(),
    createdAtIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    const existing = await ctx.db
      .query('interviews')
      .withIndex('by_interviewId', (q) => q.eq('interviewId', doc.interviewId))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, doc);
      return existing._id;
    }
    return await ctx.db.insert('interviews', doc);
  },
});

export const saveVerificationReportsBatch = mutation({
  args: {
    serviceKey: v.string(),
    authId: v.string(),
    rows: v.array(
      v.object({
        reportId: v.string(),
        candidateId: v.string(),
        authId: v.string(),
        candidateName: v.string(),
        source: v.string(),
        url: v.optional(v.string()),
        status: v.string(),
        evidence: v.string(),
        reason: v.string(),
        matches: v.optional(v.array(v.string())),
        mismatches: v.optional(v.array(v.string())),
        coveragePercent: v.optional(v.number()),
        checkedAt: v.string(),
        checkedAtMs: v.number(),
        checkedAtIst: v.string(),
      })
    ),
    githubCache: v.optional(
      v.object({
        username: v.string(),
        authId: v.string(),
        profileUrl: v.optional(v.string()),
        status: v.string(),
        publicRepos: v.number(),
        totalContributions: v.number(),
        coveragePercent: v.number(),
        fetchedAt: v.string(),
        fetchedAtMs: v.number(),
        fetchedAtIst: v.string(),
      })
    ),
    linkedinProfile: v.optional(
      v.object({
        authId: v.string(),
        profileUrl: v.string(),
        handle: v.optional(v.string()),
        status: v.string(),
        nameSlugMatch: v.boolean(),
        pdfUploaded: v.optional(v.boolean()),
        verifiedAt: v.string(),
        verifiedAtMs: v.number(),
        verifiedAtIst: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const existing = await ctx.db
      .query('verificationReports')
      .withIndex('by_authId', (q) => q.eq('authId', args.authId))
      .collect();
    for (const item of existing) {
      await ctx.db.delete(item._id);
    }
    for (const row of args.rows) {
      await ctx.db.insert('verificationReports', row);
    }

    if (args.githubCache) {
      const gh = await ctx.db
        .query('githubCache')
        .withIndex('by_authId', (q) => q.eq('authId', args.authId))
        .first();
      if (gh) await ctx.db.patch(gh._id, args.githubCache);
      else await ctx.db.insert('githubCache', args.githubCache);
    }

    if (args.linkedinProfile) {
      const li = await ctx.db
        .query('linkedinProfiles')
        .withIndex('by_authId', (q) => q.eq('authId', args.authId))
        .first();
      if (li) await ctx.db.patch(li._id, args.linkedinProfile);
      else await ctx.db.insert('linkedinProfiles', args.linkedinProfile);
    }

    return args.rows.length;
  },
});

export const syncCatalogToConvex = mutation({
  args: {
    serviceKey: v.string(),
    companies: v.array(
      v.object({
        companyId: v.string(),
        name: v.string(),
        domain: v.string(),
        industry: v.string(),
        location: v.string(),
        openRoles: v.number(),
        minMatchScore: v.number(),
      })
    ),
    jobs: v.array(
      v.object({
        jdId: v.string(),
        companyId: v.string(),
        companyName: v.string(),
        title: v.string(),
        department: v.string(),
        location: v.string(),
        workMode: v.string(),
        employmentType: v.string(),
        experienceRange: v.string(),
        minMatchScore: v.number(),
        isCustom: v.optional(v.boolean()),
        minYears: v.optional(v.number()),
        requiredSkills: v.optional(v.array(v.string())),
        preferredSkills: v.optional(v.array(v.string())),
        responsibilities: v.optional(v.array(v.string())),
        qualifications: v.optional(v.array(v.string())),
        summary: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    for (const c of args.companies) {
      const existing = await ctx.db
        .query('companies')
        .withIndex('by_companyId', (q) => q.eq('companyId', c.companyId))
        .first();
      if (existing) await ctx.db.patch(existing._id, c);
      else await ctx.db.insert('companies', c);
    }
    for (const j of args.jobs) {
      const existing = await ctx.db
        .query('jobs')
        .withIndex('by_jdId', (q) => q.eq('jdId', j.jdId))
        .first();
      if (existing) await ctx.db.patch(existing._id, j);
      else await ctx.db.insert('jobs', j);
    }
    return { companies: args.companies.length, jobs: args.jobs.length };
  },
});

export const syncUserImportsBatch = mutation({
  args: {
    serviceKey: v.string(),
    authId: v.string(),
    mail: v.array(
      v.object({
        mailId: v.string(),
        authId: v.string(),
        tab: v.string(),
        fromName: v.string(),
        fromEmail: v.string(),
        subject: v.string(),
        snippet: v.string(),
        hasAttachment: v.boolean(),
        attachmentName: v.optional(v.string()),
        imported: v.boolean(),
        updatedAt: v.string(),
        updatedAtMs: v.number(),
        updatedAtIst: v.string(),
      })
    ),
    drive: v.array(
      v.object({
        driveId: v.string(),
        authId: v.string(),
        fileName: v.string(),
        fileType: v.string(),
        folder: v.string(),
        sizeLabel: v.string(),
        imported: v.boolean(),
        updatedAt: v.string(),
        updatedAtMs: v.number(),
        updatedAtIst: v.string(),
      })
    ),
    docs: v.array(
      v.object({
        docId: v.string(),
        authId: v.string(),
        title: v.string(),
        imported: v.boolean(),
        updatedAt: v.string(),
        updatedAtMs: v.number(),
        updatedAtIst: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    for (const m of args.mail) {
      const ex = await ctx.db.query('mail').withIndex('by_mailId', (q) => q.eq('mailId', m.mailId)).first();
      if (ex) await ctx.db.patch(ex._id, m);
      else await ctx.db.insert('mail', m);
    }
    for (const d of args.drive) {
      const ex = await ctx.db.query('drive').withIndex('by_driveId', (q) => q.eq('driveId', d.driveId)).first();
      if (ex) await ctx.db.patch(ex._id, d);
      else await ctx.db.insert('drive', d);
    }
    for (const doc of args.docs) {
      const ex = await ctx.db.query('docs').withIndex('by_docId', (q) => q.eq('docId', doc.docId)).first();
      if (ex) await ctx.db.patch(ex._id, doc);
      else await ctx.db.insert('docs', doc);
    }
    return true;
  },
});

// Append-only AI decision row (never edits existing rows)
export const insertAiDecision = mutation({
  args: {
    serviceKey: v.string(),
    decisionId: v.string(),
    applicationId: v.optional(v.string()),
    interviewId: v.optional(v.string()),
    candidateId: v.string(),
    authId: v.string(),
    candidateName: v.string(),
    candidateEmail: v.string(),
    companyId: v.string(),
    companyName: v.string(),
    roleTitle: v.string(),
    matchScore: v.number(),
    threshold: v.number(),
    interviewScore: v.optional(v.number()),
    interviewStatus: v.optional(v.string()),
    linkedinStatus: v.optional(v.string()),
    githubStatus: v.optional(v.string()),
    portfolioStatus: v.optional(v.string()),
    decision: v.string(),
    nextRound: v.optional(v.string()),
    nextRoundAt: v.optional(v.string()),
    nextRoundAtIst: v.optional(v.string()),
    reason: v.string(),
    matchedRule: v.string(),
    rulesVersion: v.string(),
    decidedByAgent: v.string(),
    decidedAt: v.string(),
    decidedAtMs: v.number(),
    decidedAtIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    const existing = await ctx.db
      .query('aiDecisions')
      .withIndex('by_decisionId', (q) => q.eq('decisionId', doc.decisionId))
      .first();
    if (existing) {
      // Append-only log: do not overwrite an existing row
      return existing._id;
    }
    return await ctx.db.insert('aiDecisions', doc);
  },
});

export const insertClientNotification = mutation({
  args: {
    serviceKey: v.string(),
    notificationId: v.string(),
    companyId: v.string(),
    companyName: v.string(),
    authId: v.string(),
    candidateName: v.string(),
    roleTitle: v.string(),
    decision: v.string(),
    nextRound: v.optional(v.string()),
    nextRoundAtIst: v.optional(v.string()),
    reason: v.string(),
    read: v.boolean(),
    createdAt: v.string(),
    createdAtMs: v.number(),
    createdAtIst: v.string(),
  },
  handler: async (ctx, args) => {
    assertServiceKey(args.serviceKey);
    const { serviceKey: _sk, ...doc } = args;
    const existing = await ctx.db
      .query('clientNotifications')
      .withIndex('by_notificationId', (q) => q.eq('notificationId', doc.notificationId))
      .first();
    if (existing) return existing._id;
    return await ctx.db.insert('clientNotifications', doc);
  },
});

export const markClientNotificationsRead = mutation({
  args: {
    serviceKey: v.string(),
    companyId: v.string(),
  },
  handler: async (ctx, { serviceKey, companyId }) => {
    assertServiceKey(serviceKey);
    const rows = await ctx.db
      .query('clientNotifications')
      .withIndex('by_companyId', (q) => q.eq('companyId', companyId))
      .collect();
    for (const row of rows) {
      if (!row.read) {
        await ctx.db.patch(row._id, { read: true });
      }
    }
    return true;
  },
});

// User/Client scoped query: ALWAYS filters strictly on signed-in authId inside Convex
export const getUserMyData = query({
  args: {
    authId: v.string(),
  },
  handler: async (ctx, { authId }) => {
    if (!authId || !authId.trim()) {
      throw new Error('Unauthorized: missing authId.');
    }
    const [applications, matches, interviews, verification, aiDecisions] = await Promise.all([
      ctx.db.query('applications').withIndex('by_authId', (q) => q.eq('authId', authId)).collect(),
      ctx.db.query('matchResults').withIndex('by_authId', (q) => q.eq('authId', authId)).collect(),
      ctx.db.query('interviews').withIndex('by_authId', (q) => q.eq('authId', authId)).collect(),
      ctx.db.query('verificationReports').withIndex('by_authId', (q) => q.eq('authId', authId)).collect(),
      ctx.db.query('aiDecisions').withIndex('by_authId', (q) => q.eq('authId', authId)).collect(),
    ]);
    return { applications, matches, interviews, verification, aiDecisions };
  },
});

async function assertAdminOrServiceKey(
  ctx: { db: { query: (table: 'profiles') => { withIndex: (idx: 'by_authId', fn: (q: { eq: (f: 'authId', v: string) => unknown }) => unknown) => { first: () => Promise<{ role: string } | null> } } } },
  serviceKey?: string,
  callerAuthId?: string
) {
  const expected = process.env.SERVICE_KEY || process.env.CONVEX_SERVICE_KEY;
  if (serviceKey && expected && serviceKey === expected) {
    return;
  }
  if (callerAuthId) {
    const profile = await ctx.db
      .query('profiles')
      .withIndex('by_authId', (q) => q.eq('authId', callerAuthId))
      .first();
    if (profile && profile.role === 'admin') {
      return;
    }
  }
  throw new Error('Forbidden: Admin role or valid SERVICE_KEY required.');
}

export const adminGetTableCounts = query({
  args: {
    serviceKey: v.optional(v.string()),
    callerAuthId: v.optional(v.string()),
  },
  handler: async (ctx, { serviceKey, callerAuthId }) => {
    await assertAdminOrServiceKey(
      ctx as unknown as Parameters<typeof assertAdminOrServiceKey>[0],
      serviceKey,
      callerAuthId
    );
    const counts: Record<string, number> = {};
    for (const table of ALL_TABLE_NAMES) {
      const rows = await ctx.db.query(table as TableName).collect();
      counts[table] = rows.length;
    }
    return counts;
  },
});

export const adminGetTableRows = query({
  args: {
    serviceKey: v.optional(v.string()),
    callerAuthId: v.optional(v.string()),
    table: v.string(),
  },
  handler: async (ctx, { serviceKey, callerAuthId, table }) => {
    await assertAdminOrServiceKey(
      ctx as unknown as Parameters<typeof assertAdminOrServiceKey>[0],
      serviceKey,
      callerAuthId
    );
    if (!ALLOWED_TABLE_SET.has(table)) {
      throw new Error(`Unsupported table: ${table}`);
    }
    const rows = await ctx.db.query(table as TableName).collect();
    if (table === 'candidates' || table === 'interviews') {
      return rows.map((row) => {
        const copy = { ...(row as Record<string, unknown>) };
        delete copy.resumeJson;
        delete copy.profileJson;
        delete copy.questionsJson;
        delete copy.transcriptJson;
        delete copy.checklistJson;
        return copy;
      });
    }
    return rows;
  },
});

export const getServerStoreSnapshot = query({
  args: {
    serviceKey: v.string(),
  },
  handler: async (ctx, { serviceKey }) => {
    assertServiceKey(serviceKey);
    const [
      profiles,
      candidates,
      applications,
      matchResults,
      interviews,
      verificationReports,
      aiDecisions,
      clientNotifications,
      activityLog,
      authEvents,
      jobs,
      mail,
      drive,
      docs,
      githubCache,
      linkedinProfiles,
    ] = await Promise.all([
      ctx.db.query('profiles').collect(),
      ctx.db.query('candidates').collect(),
      ctx.db.query('applications').collect(),
      ctx.db.query('matchResults').collect(),
      ctx.db.query('interviews').collect(),
      ctx.db.query('verificationReports').collect(),
      ctx.db.query('aiDecisions').collect(),
      ctx.db.query('clientNotifications').collect(),
      ctx.db.query('activityLog').collect(),
      ctx.db.query('authEvents').collect(),
      ctx.db.query('jobs').collect(),
      ctx.db.query('mail').collect(),
      ctx.db.query('drive').collect(),
      ctx.db.query('docs').collect(),
      ctx.db.query('githubCache').collect(),
      ctx.db.query('linkedinProfiles').collect(),
    ]);
    return {
      profiles,
      candidates,
      applications,
      matchResults,
      interviews,
      verificationReports,
      aiDecisions,
      clientNotifications,
      activityLog,
      authEvents,
      jobs,
      mail,
      drive,
      docs,
      githubCache,
      linkedinProfiles,
    };
  },
});
