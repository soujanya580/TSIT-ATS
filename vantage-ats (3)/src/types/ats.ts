export type UserRole = 'user' | 'client' | 'admin';

export type TsitPractice =
  | 'Technology Services'
  | 'GCC and Offshore Delivery'
  | 'Workforce Solutions';

export type WorkMode = 'Onsite' | 'Hybrid' | 'Remote';
export type EmploymentCategory = 'Full-time' | 'Contract' | 'Trainee' | 'Hybrid' | 'Remote';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  companyName?: string;
  companyId?: string;
  approved: boolean;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  decisionReason?: string;
  decidedBy?: string;
  decidedAt?: string;
  createdAt: string;
  lastLoginAt?: string;
  lastLogoutAt?: string;
  loginCount?: number;
}

export interface ExperienceItem {
  title: string;
  company: string;
  startDate: string | null;
  endDate: string | null;
  duration: string | null;
  description: string | null;
}

export interface EducationItem {
  degree: string;
  institution: string;
  year: string | null;
  details: string | null;
}

export interface ProjectItem {
  name: string;
  description: string | null;
  technologies: string[];
  url: string | null;
}

export interface ParsedResume {
  name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  currentTitle: string | null;
  summary: string | null;
  yearsOfExperience: number | null;
  links: {
    github: string | null;
    linkedin: string | null;
    portfolio: string | null;
    other: string[];
  };
  skills: string[];
  keywords?: string[];
  experience: ExperienceItem[];
  education: EducationItem[];
  projects: ProjectItem[];
  certifications: string[];
  rawText: string;
  sourceFileName: string;
  sourceMimeType?: string;
  storedFileId?: string;
  candidateId?: string;
  parsedAt: string;
  usedOcr: boolean;
}

export interface GitHubUserProfile {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
  bio: string | null;
  followers: number;
  following: number;
  public_repos: number;
  location: string | null;
  blog: string | null;
  company: string | null;
}

export interface GitHubRepoDetail {
  id: number;
  name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  fork: boolean;
  updated_at: string;
  topics: string[];
  languagesMap: Record<string, number>;
  readmeSnippet: string | null;
  dependencyPackages?: string[];
  notebookImports?: string[];
  inspectedFiles?: string[];
}

export interface ContributionDay {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export type GitHubSkillCategory = 'technical' | 'soft' | 'tool' | 'coding_platform';

export type GitHubEvidenceStatus = 'Strong evidence' | 'Some evidence' | 'No public evidence';

export interface GitHubSkillCheck {
  skill: string;
  category: GitHubSkillCategory;
  verified: boolean;
  excludedFromCoverage: boolean;
  statusLabel: string;
  matchedSources: string[];
}

export interface GitHubVerificationResult {
  status: 'verified' | 'not_found' | 'rate_limited' | 'no_link' | 'error';
  username: string | null;
  profileUrl: string | null;
  user: GitHubUserProfile | null;
  repos: GitHubRepoDetail[];
  aggregatedLanguages: Record<string, number>;
  contributions: ContributionDay[];
  totalContributions: number;
  heatmapUnavailable: boolean;
  evidenceStatus: GitHubEvidenceStatus;
  coveragePercent: number;
  technicalSkillCount: number;
  verifiedTechnicalCount: number;
  skillChecks: GitHubSkillCheck[];
  skillMatches: string[];
  skillMismatches: string[];
  projectMatches: Array<{ projectName: string; matchedRepo: string; isFork: boolean }>;
  projectMismatches: string[];
  privateRepoNote: string;
  errorMessage: string | null;
  fetchedAt: string | null;
}

export interface PortfolioCheckResult {
  url: string | null;
  status: 'reachable' | 'cors_blocked' | 'timeout' | 'error' | 'no_link';
  statusCode?: number;
  title?: string;
  message: string;
}

export type LinkedInVerificationStatus =
  | 'Verified'
  | 'Profile PDF verified'
  | 'Mismatch found'
  | 'Invalid link'
  | 'Not provided';

export interface LinkedInVerificationResult {
  status: LinkedInVerificationStatus;
  profileUrl: string | null;
  enteredUrl?: string | null;
  handle: string | null;
  nameSlugMatch: boolean;
  reachableStatus: number | null;
  pdfUploaded?: boolean;
  pdfFileName?: string | null;
  pdfMatches?: string[];
  pdfMismatches?: string[];
  noLinkedInConfirmed?: boolean;
  summaryMessage: string;
  mastraNote?: string;
  verifiedAt?: string;
}

export type VerdictCategory = 'Verified' | 'Partially verified' | 'Unverifiable';

export interface VerificationVerdict {
  verdict: VerdictCategory;
  reasons: {
    resume: string;
    github: string;
    linkedin: string;
    portfolio: string;
  };
}

export interface MastraVerificationReport {
  agentName: 'Mastra AI';
  linkedinStatus: LinkedInVerificationStatus;
  linkedinHandle: string | null;
  linkedinReachable: boolean | null;
  linkedinSummary: string;
  linkedinPdfMatches?: string[];
  linkedinPdfMismatches?: string[];
  githubSummary: string;
  portfolioSummary: string;
  overallVerdict: VerdictCategory;
  executiveAssessment: string;
  technicalFit: number;
  experienceAlignment: number;
  domainRelevance: number;
  verificationReadiness: number;
  resumeHighlights: string[];
  recommendedQuestions: string[];
  targetCompanyId: string;
  targetCompanyName: string;
  targetRoleTitle: string;
  verifiedAt: string;
}

export interface JobDescription {
  id: string;
  companyId?: string;
  title: string;
  department: string;
  practice?: TsitPractice;
  location: string;
  workMode?: WorkMode;
  employmentType: EmploymentCategory;
  experienceRange: string;
  minYears: number;
  requiredSkills: string[];
  preferredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  minMatchScore: number;
  summary: string;
  isCustom?: boolean;
}

export interface CompanyInfo {
  id: string;
  name: string;
  domain: string;
  iconSlug: string;
  brandColor: string;
  logoAssetUrl?: string;
  industry: string;
  location: string;
  openRoles: number;
  about: string;
  minMatchScore: number;
  jds: JobDescription[];
}

export interface CompanyMatchResult {
  company: CompanyInfo;
  bestJd: JobDescription;
  score: number;
  matched: boolean;
  skillOverlapScore: number;
  yearsScore: number;
  titleScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  matchedPreferredSkills: string[];
  aiReason?: string;
}

export interface SkillGapLearningItem {
  skill: string;
  hours: number;
  steps: [string, string, string];
}

export interface SkillGapLearningPath {
  items: SkillGapLearningItem[];
  totalHours: number;
  readinessPercent: number;
}

export interface AiDecisionRow {
  id: string;
  decisionId: string;
  applicationId?: string;
  interviewId?: string;
  candidateId: string;
  authId: string;
  candidateName: string;
  candidateEmail: string;
  companyId: string;
  companyName: string;
  roleTitle: string;
  matchScore: number;
  threshold: number;
  interviewScore?: number;
  interviewStatus?: string;
  linkedinStatus?: string;
  githubStatus?: string;
  portfolioStatus?: string;
  decision: 'Shortlisted' | 'Next round' | 'Rejected';
  nextRound?: string;
  nextRoundAt?: string;
  nextRoundAtIst?: string;
  reason: string;
  matchedRule: string;
  rulesVersion: string;
  decidedAt: string;
  decidedAtMs: number;
  decidedAtIst: string;
  decidedByAgent: 'Mastra AI';
}

export interface ClientNotificationRow {
  id: string;
  notificationId: string;
  companyId: string;
  companyName: string;
  authId: string;
  candidateName: string;
  roleTitle: string;
  decision: 'Shortlisted' | 'Next round' | 'Rejected';
  nextRound?: string;
  nextRoundAtIst?: string;
  reason: string;
  read: boolean;
  createdAt: string;
  createdAtMs: number;
  createdAtIst: string;
}

export interface PublicStatsData {
  companies: number;
  approvedClients: number;
  resumesUploaded: number;
  registeredCandidates: number;
  fetchedAt?: string;
}

export interface ApplicationRecord {
  id: string;
  userId: string;
  candidateName: string;
  candidateEmail: string;
  companyId: string;
  companyName: string;
  jdId?: string;
  roleTitle: string;
  matchScore: number;
  requiredThreshold?: number;
  verdict: VerdictCategory;
  status:
    | 'Applied'
    | 'Screened'
    | 'Matched'
    | 'Interview scheduled'
    | 'Interview completed'
    | 'Shortlisted'
    | 'Next round'
    | 'Rejected'
    | 'Result';
  interviewId?: string;
  interviewScore?: number;
  interviewRecommendation?: string;
  aiDecisionId?: string;
  aiDecision?: 'Shortlisted' | 'Next round' | 'Rejected';
  aiDecisionReason?: string;
  nextRound?: string;
  nextRoundAt?: string;
  nextRoundAtIst?: string;
  aiDecisionRecord?: AiDecisionRow | null;
  appliedAt: string;
  skills: string[];
  reason?: string;
}

export type InterviewMode = 'Technical' | 'HR' | 'Mixed';
export type InterviewStatus = 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Cancelled';

export interface InterviewQuestionItem {
  id: string;
  category: string;
  question: string;
  focusArea: string;
  difficulty?: string;
}

export interface InterviewTranscriptEntry {
  id: string;
  speaker: 'AI Interviewer' | 'Candidate';
  text: string;
  timestamp: string;
  via?: 'voice' | 'text';
  questionIndex?: number;
}

export interface PerQuestionFeedback {
  question: string;
  candidateAnswer: string;
  feedback: string;
  idealAnswerHint: string;
  score: number;
}

export interface InterviewEvaluationReport {
  overallScore: number;
  technicalKnowledge: number;
  communication: number;
  problemSolving: number;
  roleFit: number;
  recommendation: 'Strong' | 'Good' | 'Needs improvement';
  strengths: string[];
  areasToImprove: string[];
  perQuestionFeedback: PerQuestionFeedback[];
  timeTakenSeconds: number;
  questionsAnswered: number;
  evaluatedAt: string;
}

export interface InterviewRecord {
  id: string;
  applicationId?: string;
  userId: string;
  companyId: string;
  companyName: string;
  roleTitle: string;
  requiredSkills: string[];
  jdSummary: string;
  scheduledDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  timeZone: string;
  scheduledFor: string; // ISO start timestamp
  durationMinutes: number;
  mode: InterviewMode;
  interviewerName: string;
  status: InterviewStatus;
  startedAt?: string;
  endedAt?: string;
  checklist: {
    camera: boolean;
    microphone: boolean;
    quietPlace: boolean;
    resumeReady: boolean;
  };
  questions: InterviewQuestionItem[];
  transcript: InterviewTranscriptEntry[];
  report: InterviewEvaluationReport | null;
  recordingConsent: boolean;
  createdAt: string;
}

export interface UserInboxEmail {
  id: string;
  userId: string;
  tab: 'Primary' | 'Updates';
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  body: string;
  time: string;
  hasAttachment: boolean;
  attachment?: {
    fileName: string;
    fileType: 'pdf' | 'docx';
    sizeLabel: string;
  };
  imported: boolean;
}

export interface UserDriveItem {
  id: string;
  userId: string;
  folder: 'Resumes' | 'Job Search 2026' | 'Certificates';
  name: string;
  fileType: 'pdf' | 'docx';
  sizeLabel: string;
  modifiedAt: string;
  owner: 'me';
  importable: boolean;
  imported: boolean;
}

export interface UserGoogleDoc {
  id: string;
  userId: string;
  title: string;
  updatedAt: string;
  owner: 'me';
  content: string;
  importable: boolean;
  imported: boolean;
}

export interface CandidateProfileRecord {
  id: string;
  userId: string;
  resume: ParsedResume;
  github: GitHubVerificationResult | null;
  linkedin: LinkedInVerificationResult;
  portfolio: PortfolioCheckResult;
  verdict: VerificationVerdict;
  mastraReport: MastraVerificationReport | null;
  matches: CompanyMatchResult[];
  aiOverallSummary: string;
  updatedAt: string;
}

export interface AuthEventRow {
  id: string;
  authId: string;
  role: UserRole;
  name?: string;
  email: string;
  companyId?: string;
  companyName?: string;
  event:
    | 'register'
    | 'login'
    | 'login_failed'
    | 'logout'
    | 'client_approved'
    | 'client_rejected'
    | 'access_denied';
  eventType:
    | 'register'
    | 'login'
    | 'login_failed'
    | 'logout'
    | 'client_approved'
    | 'client_rejected'
    | 'access_denied';
  at: string;
  atMs: number;
  atIst: string;
  ip?: string;
  userAgent?: string;
  sessionId?: string;
  sessionDurationMs?: number;
  details?: string;
  createdAt: string;
  createdAtIst: string;
}

export interface MatchResultRow {
  id: string;
  matchId?: string;
  candidateId: string;
  userAuthId: string;
  authId: string;
  candidateName: string;
  candidateEmail: string;
  companyId: string;
  companyName: string;
  jobId: string;
  jdId: string;
  roleTitle: string;
  score: number;
  threshold: number;
  minMatchScore: number;
  matched: boolean;
  matchedSkills: string[];
  missingSkills: string[];
  reason?: string;
  aiSummary?: string;
  evaluatedAt: string;
  evaluatedAtMs: number;
  evaluatedAtIst: string;
  createdAt: string;
  createdAtIst: string;
}

export interface VerificationReportRow {
  id: string;
  reportId?: string;
  candidateId: string;
  authId: string;
  candidateName: string;
  source: 'github' | 'linkedin' | 'portfolio';
  url?: string;
  status: string;
  evidence: string;
  reason: string;
  coveragePercent?: number;
  checkedAt: string;
  checkedAtMs: number;
  checkedAtIst: string;
}

export interface ActivityLogRow {
  id: string;
  logId?: string;
  actorAuthId: string;
  authId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId?: string;
  companyName?: string;
  details: string;
  summary: string;
  at: string;
  atMs: number;
  atIst: string;
  createdAt: string;
  createdAtIst: string;
}

export type AdminTableName =
  | 'profiles'
  | 'authEvents'
  | 'applications'
  | 'matchResults'
  | 'interviews'
  | 'verificationReports'
  | 'aiDecisions'
  | 'clientNotifications'
  | 'activityLog'
  | 'companies'
  | 'jobs'
  | 'candidates'
  | 'mail'
  | 'drive'
  | 'docs'
  | 'githubCache'
  | 'linkedinProfiles';

export interface ClientMatchedCandidateRow {
  id: string;
  userId: string;
  candidateName: string;
  candidateEmail: string;
  companyId: string;
  companyName: string;
  roleTitle: string;
  matchScore: number;
  requiredThreshold: number;
  matched: boolean;
  verdict: VerdictCategory;
  status: string;
  interviewScore?: number;
  interviewRecommendation?: string;
  interviewStatus?: string;
  aiDecision?: 'Shortlisted' | 'Next round' | 'Rejected' | null;
  aiDecisionReason?: string;
  nextRound?: string;
  nextRoundAtIst?: string;
  decidedAtIst?: string;
  linkedinStatus?: string;
  githubStatus?: string;
  reason?: string;
  skills: string[];
  appliedAt?: string;
  source: 'applied' | 'matched';
}
