export const RULES_VERSION = '2026.12.v1';

export const NEXT_ROUND_SEQUENCE = [
  'HR round',
  'Technical round 2',
  'Manager round',
  'Offer discussion',
] as const;

export type NextRoundLabel = (typeof NEXT_ROUND_SEQUENCE)[number];
export type AiDecisionOutcome = 'Shortlisted' | 'Next round' | 'Rejected';

export const DECISION_THRESHOLDS = {
  minInterviewShortlist: 75,
  minInterviewNextRound: 50,
  adminSessionTtlMs: 8 * 60 * 60 * 1000,
  loginLockoutMaxAttempts: 5,
  loginLockoutWindowMs: 15 * 60 * 1000,
} as const;

export interface DecisionRuleInput {
  matchScore: number;
  threshold: number;
  interviewScore: number | null | undefined;
  interviewStatus: 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Cancelled';
  linkedinStatus?: string | null;
  githubStatus?: string | null;
  portfolioStatus?: string | null;
  hasContradiction?: boolean;
  previousNextRoundCount?: number;
}

export interface DecisionRuleEvaluation {
  decision: AiDecisionOutcome;
  nextRound?: NextRoundLabel;
  matchedRule: string;
  verificationHealthy: boolean;
  verificationIncomplete: boolean;
  seriousVerificationIssue: boolean;
}

const INCOMPLETE_VERIFICATION_STATUSES = new Set([
  'Partially verified',
  'Link found not checked',
  'Unverifiable',
  'Needs review',
  'Not provided',
  'Invalid link',
]);

export function evaluateDecisionRule(input: DecisionRuleInput): DecisionRuleEvaluation {
  const interviewScore = typeof input.interviewScore === 'number' ? input.interviewScore : 0;
  const liStatus = (input.linkedinStatus || 'Not provided').trim();
  const ghStatus = (input.githubStatus || '').trim();
  const pfStatus = (input.portfolioStatus || '').trim();

  const seriousVerificationIssue =
    Boolean(input.hasContradiction) ||
    liStatus === 'Mismatch found' ||
    ghStatus === 'Mismatch found';

  const liVerified = liStatus === 'Verified' || liStatus === 'Profile PDF verified';
  const ghVerified = ghStatus === 'Verified' || ghStatus === 'Profile PDF verified';
  const ghPendingOrFailed = ghStatus ? INCOMPLETE_VERIFICATION_STATUSES.has(ghStatus) : false;
  const pfPendingOrFailed =
    pfStatus && pfStatus !== 'Not provided' ? INCOMPLETE_VERIFICATION_STATUSES.has(pfStatus) : false;

  const verificationIncomplete =
    !liVerified ||
    INCOMPLETE_VERIFICATION_STATUSES.has(liStatus) ||
    ghPendingOrFailed ||
    pfPendingOrFailed ||
    (!ghVerified && ghStatus.length > 0);

  const verificationHealthy = !seriousVerificationIssue && liVerified && !verificationIncomplete;

  // Rule 1: Missed interview -> Rejected
  if (input.interviewStatus === 'Missed') {
    return {
      decision: 'Rejected',
      matchedRule: 'Missed scheduled interview without completion',
      verificationHealthy,
      verificationIncomplete,
      seriousVerificationIssue,
    };
  }

  // Rule 2: Serious verification mismatch or contradiction -> Rejected
  if (seriousVerificationIssue) {
    return {
      decision: 'Rejected',
      matchedRule: 'Serious verification mismatch or contradiction detected',
      verificationHealthy,
      verificationIncomplete,
      seriousVerificationIssue,
    };
  }

  // Rule 3: Match score below company threshold -> Rejected
  if (input.matchScore < input.threshold) {
    return {
      decision: 'Rejected',
      matchedRule: `Match score (${input.matchScore}%) is below company threshold (${input.threshold}%)`,
      verificationHealthy,
      verificationIncomplete,
      seriousVerificationIssue,
    };
  }

  // Rule 4: Interview score under 50 -> Rejected
  if (interviewScore < DECISION_THRESHOLDS.minInterviewNextRound) {
    return {
      decision: 'Rejected',
      matchedRule: `Interview score (${interviewScore}%) is below minimum 50% requirement`,
      verificationHealthy,
      verificationIncomplete,
      seriousVerificationIssue,
    };
  }

  const nextRoundIdx = Math.min(
    Math.max(0, input.previousNextRoundCount ?? 0),
    NEXT_ROUND_SEQUENCE.length - 1,
  );
  const nextRound = NEXT_ROUND_SEQUENCE[nextRoundIdx];

  // Rule 5: Score >= 75 AND match >= threshold AND clean verification -> Shortlisted
  if (
    interviewScore >= DECISION_THRESHOLDS.minInterviewShortlist &&
    input.matchScore >= input.threshold &&
    verificationHealthy
  ) {
    return {
      decision: 'Shortlisted',
      matchedRule: `Interview score >= ${DECISION_THRESHOLDS.minInterviewShortlist}%, match >= ${input.threshold}%, and profile verification passed`,
      verificationHealthy,
      verificationIncomplete,
      seriousVerificationIssue,
    };
  }

  // Rule 6: Score 50-74 OR incomplete verification -> Next round
  return {
    decision: 'Next round',
    nextRound,
    matchedRule: verificationIncomplete
      ? `Interview passed (${interviewScore}%) with pending profile verification — routed to ${nextRound}`
      : `Interview score (${interviewScore}%) in 50–74 band — routed to ${nextRound}`,
    verificationHealthy,
    verificationIncomplete,
    seriousVerificationIssue,
  };
}

/**
 * Formats aggregate counts cleanly for Trust & Numbers circles:
 * - null / undefined -> "-"
 * - < 10 -> exact number, no "+"
 * - >= 10 -> rounds down to 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000... and adds "+"
 */
export function formatCircleStat(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '-';
  }
  const n = Math.max(0, Math.floor(value));
  if (n < 10) {
    return String(n);
  }
  const steps = [
    10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000,
    1000000,
  ];
  let chosen = 10;
  for (const step of steps) {
    if (n >= step) {
      chosen = step;
    } else {
      break;
    }
  }
  return `${chosen}+`;
}

export interface LinkedInUrlValidation {
  ok: boolean;
  normalizedUrl: string | null;
  slug: string | null;
  error?: string;
}

const DISALLOWED_LINKEDIN_PREFIXES = [
  'company',
  'posts',
  'feed',
  'search',
  'school',
  'jobs',
  'pub',
  'pulse',
  'groups',
  'events',
  'learning',
  'showcase',
  'sales',
  'talent',
  'mynetwork',
  'messaging',
  'notifications',
];

/**
 * Accepts ONLY personal LinkedIn profile URLs: https://www.linkedin.com/in/{slug}
 * Rejects company, posts, feed, search, school, jobs, pub, or non-LinkedIn links.
 */
export function validatePersonalLinkedInUrl(rawInput: string | null | undefined): LinkedInUrlValidation {
  const raw = (rawInput || '').trim();
  if (!raw) {
    return {
      ok: false,
      normalizedUrl: null,
      slug: null,
      error: 'Enter your personal LinkedIn profile URL or select "I don\'t have LinkedIn".',
    };
  }

  let withProtocol = raw;
  if (!/^https?:\/\//i.test(withProtocol)) {
    withProtocol = `https://${withProtocol}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return {
      ok: false,
      normalizedUrl: null,
      slug: null,
      error: 'Invalid link. Paste your public profile link, for example https://www.linkedin.com/in/your-name',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (hostname !== 'linkedin.com' && !hostname.endsWith('.linkedin.com')) {
    return {
      ok: false,
      normalizedUrl: null,
      slug: null,
      error: 'Only linkedin.com personal profile links are accepted (for example https://www.linkedin.com/in/your-name).',
    };
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return {
      ok: false,
      normalizedUrl: null,
      slug: null,
      error: 'Link must point to your personal /in/ profile, for example https://www.linkedin.com/in/your-name',
    };
  }

  const first = segments[0].toLowerCase();
  if (DISALLOWED_LINKEDIN_PREFIXES.includes(first) || first !== 'in') {
    return {
      ok: false,
      normalizedUrl: null,
      slug: null,
      error: `Only personal LinkedIn /in/ profile links are allowed (not /${first}/ pages).`,
    };
  }

  const slug = segments[1] ? decodeURIComponent(segments[1]).trim() : '';
  if (!slug || slug.length < 2 || !/^[a-zA-Z0-9._-]+$/.test(slug)) {
    return {
      ok: false,
      normalizedUrl: null,
      slug: null,
      error: 'LinkedIn /in/ profile slug is missing or invalid.',
    };
  }

  return {
    ok: true,
    normalizedUrl: `https://www.linkedin.com/in/${slug}`,
    slug,
  };
}
