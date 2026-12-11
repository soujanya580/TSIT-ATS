import {
  GitHubVerificationResult,
  LinkedInVerificationResult,
  ParsedResume,
  PortfolioCheckResult,
  VerdictCategory,
  VerificationVerdict,
} from '../types/ats';
import { validatePersonalLinkedInUrl } from '../../shared/decisionRules';

export async function checkPortfolioReachability(portfolioUrl: string | null): Promise<PortfolioCheckResult> {
  if (!portfolioUrl) {
    return {
      url: null,
      status: 'no_link',
      message: 'No portfolio URL found in the resume.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(portfolioUrl, {
      method: 'GET',
      mode: 'cors',
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!response.ok) {
      return {
        url: portfolioUrl,
        status: 'error',
        statusCode: response.status,
        message: `Returned HTTP ${response.status}. Open the link directly to inspect.`,
      };
    }

    const html = await response.text();
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    return {
      url: portfolioUrl,
      status: 'reachable',
      statusCode: response.status,
      title: titleMatch?.[1]?.trim(),
      message: 'Live portfolio responded cleanly from the browser.',
    };
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        url: portfolioUrl,
        status: 'timeout',
        message: 'Portfolio link recorded — site did not respond within 8 seconds.',
      };
    }
    return {
      url: portfolioUrl,
      status: 'cors_blocked',
      message: 'Portfolio link recorded — Mastra AI checks reachability & open live.',
    };
  }
}

export function evaluateLinkedInUrlLocally(
  resume: ParsedResume,
  overrideUrl?: string | null,
  options?: { noLinkedIn?: boolean }
): LinkedInVerificationResult {
  if (options?.noLinkedIn) {
    return {
      status: 'Not provided',
      profileUrl: null,
      enteredUrl: null,
      handle: null,
      nameSlugMatch: false,
      reachableStatus: null,
      noLinkedInConfirmed: true,
      summaryMessage: 'Candidate confirmed they do not have a LinkedIn profile.',
    };
  }

  const raw = (overrideUrl ?? resume.links.linkedin ?? '').trim();
  if (!raw) {
    return {
      status: 'Not provided',
      profileUrl: null,
      enteredUrl: null,
      handle: null,
      nameSlugMatch: false,
      reachableStatus: null,
      summaryMessage:
        'Paste your public profile link (e.g. https://www.linkedin.com/in/your-name) or select "I don\'t have LinkedIn".',
    };
  }

  const validation = validatePersonalLinkedInUrl(raw);
  if (!validation.ok || !validation.normalizedUrl) {
    return {
      status: 'Invalid link',
      profileUrl: null,
      enteredUrl: raw,
      handle: null,
      nameSlugMatch: false,
      reachableStatus: null,
      summaryMessage:
        validation.error ||
        'Only personal linkedin.com/in/ profile URLs are supported (company, post, or search URLs are rejected).',
    };
  }

  const handle = validation.slug;
  const nameTokens = (resume.name || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  const nameSlugMatch = Boolean(handle && nameTokens.some((t) => handle.toLowerCase().includes(t)));

  return {
    status: 'Verified',
    profileUrl: validation.normalizedUrl,
    enteredUrl: raw,
    handle,
    nameSlugMatch,
    reachableStatus: null,
    summaryMessage:
      'Personal LinkedIn /in/ profile link verified. Optional: upload your LinkedIn profile PDF (LinkedIn -> More -> Save to PDF) to also compare work history and skills against your resume.',
  };
}

export function computeOverallVerdict(
  resume: ParsedResume | null,
  github: GitHubVerificationResult | null,
  linkedin: LinkedInVerificationResult,
  portfolio: PortfolioCheckResult
): VerificationVerdict {
  if (!resume) {
    return {
      verdict: 'Unverifiable',
      reasons: {
        resume: 'No resume uploaded yet.',
        github: 'Waiting for resume upload.',
        linkedin: 'Waiting for resume upload.',
        portfolio: 'Waiting for resume upload.',
      },
    };
  }

  const resumeReason = `Parsed ${resume.skills.length} skill(s), ${resume.experience.length} role(s), and ${resume.education.length} education entry(ies) from ${resume.sourceFileName}.`;

  let githubReason = 'No GitHub link found in the resume.';
  if (github) {
    if (github.status === 'verified') {
      githubReason = `${github.evidenceStatus}: @${github.username} (${github.repos.length} public repos, ${github.verifiedTechnicalCount}/${github.technicalSkillCount} technical skills · ${github.coveragePercent}% coverage). Private repositories are not visible.`;
    } else if (github.status === 'not_found') {
      githubReason = `GitHub user not found: ${github.username}.`;
    } else if (github.status === 'rate_limited') {
      githubReason = 'GitHub rate limit reached; live verification deferred.';
    } else if (github.errorMessage) {
      githubReason = github.errorMessage;
    }
  }

  const linkedinReason = linkedin.summaryMessage;

  const portfolioReason = portfolio.url
    ? `${portfolio.url} — ${portfolio.message}`
    : 'No portfolio link found in the resume.';

  const hasGithubVerified = github?.status === 'verified';
  const hasLinkedinVerified =
    linkedin.status === 'Verified' || linkedin.status === 'Profile PDF verified';
  const hasLinkedinMismatch = linkedin.status === 'Mismatch found';

  let verdict: VerdictCategory;

  if (hasLinkedinMismatch) {
    verdict = hasGithubVerified ? 'Partially verified' : 'Unverifiable';
  } else if (hasGithubVerified && hasLinkedinVerified) {
    verdict = 'Verified';
  } else if (
    hasGithubVerified ||
    hasLinkedinVerified ||
    portfolio.status === 'reachable'
  ) {
    verdict = 'Partially verified';
  } else {
    verdict = 'Unverifiable';
  }

  return {
    verdict,
    reasons: {
      resume: resumeReason,
      github: githubReason,
      linkedin: linkedinReason,
      portfolio: portfolioReason,
    },
  };
}
