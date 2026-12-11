import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  profiles: defineTable({
    authId: v.string(),
    role: v.union(v.literal('user'), v.literal('client'), v.literal('admin')),
    name: v.string(),
    email: v.string(),
    companyId: v.optional(v.string()),
    companyName: v.optional(v.string()),
    approvalStatus: v.string(), // 'pending' | 'approved' | 'rejected'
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
  })
    .index('by_authId', ['authId'])
    .index('by_email', ['email'])
    .index('by_role', ['role'])
    .index('by_companyId', ['companyId']),

  authEvents: defineTable({
    eventId: v.string(),
    authId: v.string(),
    role: v.string(),
    name: v.optional(v.string()),
    email: v.string(),
    companyId: v.optional(v.string()),
    companyName: v.optional(v.string()),
    event: v.string(), // 'register' | 'login' | 'logout' | 'login_failed' | 'client_approved' | 'client_rejected'
    eventType: v.string(),
    at: v.string(),
    atMs: v.number(),
    atIst: v.string(),
    ip: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    sessionId: v.optional(v.string()),
    sessionDurationMs: v.optional(v.number()),
    details: v.optional(v.string()),
  })
    .index('by_authId', ['authId'])
    .index('by_event', ['event'])
    .index('by_atMs', ['atMs'])
    .index('by_sessionId', ['sessionId']),

  applications: defineTable({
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
  })
    .index('by_authId', ['authId'])
    .index('by_userAuthId', ['userAuthId'])
    .index('by_applicationId', ['applicationId'])
    .index('by_companyId', ['companyId'])
    .index('by_status', ['status']),

  matchResults: defineTable({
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
    .index('by_authId', ['authId'])
    .index('by_userAuthId', ['userAuthId'])
    .index('by_candidateId', ['candidateId'])
    .index('by_companyId', ['companyId'])
    .index('by_score', ['score']),

  interviews: defineTable({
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
    status: v.string(), // 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Cancelled'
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
  })
    .index('by_interviewId', ['interviewId'])
    .index('by_authId', ['authId'])
    .index('by_userAuthId', ['userAuthId'])
    .index('by_companyId', ['companyId'])
    .index('by_status', ['status']),

  verificationReports: defineTable({
    reportId: v.string(),
    candidateId: v.string(),
    authId: v.string(),
    candidateName: v.string(),
    source: v.string(), // 'github' | 'linkedin' | 'portfolio'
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
    .index('by_authId', ['authId'])
    .index('by_candidateId', ['candidateId'])
    .index('by_source', ['source'])
    .index('by_status', ['status']),

  activityLog: defineTable({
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
  })
    .index('by_actorAuthId', ['actorAuthId'])
    .index('by_authId', ['authId'])
    .index('by_action', ['action'])
    .index('by_atMs', ['atMs']),

  companies: defineTable({
    companyId: v.string(),
    name: v.string(),
    domain: v.string(),
    industry: v.string(),
    location: v.string(),
    openRoles: v.number(),
    minMatchScore: v.number(),
  }).index('by_companyId', ['companyId']),

  jobs: defineTable({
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
    .index('by_jdId', ['jdId'])
    .index('by_companyId', ['companyId']),

  candidates: defineTable({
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
  })
    .index('by_authId', ['authId'])
    .index('by_candidateId', ['candidateId']),

  mail: defineTable({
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
    .index('by_authId', ['authId'])
    .index('by_mailId', ['mailId']),

  drive: defineTable({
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
    .index('by_authId', ['authId'])
    .index('by_driveId', ['driveId']),

  docs: defineTable({
    docId: v.string(),
    authId: v.string(),
    title: v.string(),
    imported: v.boolean(),
    updatedAt: v.string(),
    updatedAtMs: v.number(),
    updatedAtIst: v.string(),
  })
    .index('by_authId', ['authId'])
    .index('by_docId', ['docId']),

  githubCache: defineTable({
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
  }).index('by_authId', ['authId']),

  linkedinProfiles: defineTable({
    authId: v.string(),
    profileUrl: v.string(),
    handle: v.optional(v.string()),
    status: v.string(),
    nameSlugMatch: v.boolean(),
    pdfUploaded: v.optional(v.boolean()),
    verifiedAt: v.string(),
    verifiedAtMs: v.number(),
    verifiedAtIst: v.string(),
  }).index('by_authId', ['authId']),

  aiDecisions: defineTable({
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
    decision: v.string(), // 'Shortlisted' | 'Next round' | 'Rejected'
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
  })
    .index('by_decisionId', ['decisionId'])
    .index('by_authId', ['authId'])
    .index('by_companyId', ['companyId'])
    .index('by_decision', ['decision'])
    .index('by_decidedAtMs', ['decidedAtMs']),

  clientNotifications: defineTable({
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
  })
    .index('by_notificationId', ['notificationId'])
    .index('by_companyId', ['companyId'])
    .index('by_createdAtMs', ['createdAtMs']),
});
