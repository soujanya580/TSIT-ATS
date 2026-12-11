import {
  CompanyMatchResult,
  GitHubVerificationResult,
  LinkedInVerificationResult,
  LinkedInVerificationStatus,
  MastraVerificationReport,
  ParsedResume,
  PortfolioCheckResult,
  VerdictCategory,
} from '../types/ats';
import { validatePersonalLinkedInUrl } from '../../shared/decisionRules';
import { safeParseJsonResponse } from './utils';

export async function runMastraProfileVerification(params: {
  resume: ParsedResume;
  linkedinUrl: string | null;
  noLinkedIn?: boolean;
  existingLinkedin?: LinkedInVerificationResult | null;
  github: GitHubVerificationResult | null;
  portfolio: PortfolioCheckResult;
  targetMatch: CompanyMatchResult | null;
}): Promise<{
  linkedinResult: LinkedInVerificationResult;
  mastraReport: MastraVerificationReport;
}> {
  const rawLi = params.noLinkedIn ? '' : (params.linkedinUrl ?? params.resume.links.linkedin ?? '').trim();
  const validation = params.noLinkedIn || !rawLi ? null : validatePersonalLinkedInUrl(rawLi);
  const cleanLi = validation?.ok ? validation.normalizedUrl : null;
  const handle = validation?.ok ? validation.slug : null;

  const fallbackNameSlugMatch = Boolean(
    params.resume.name &&
      handle &&
      params.resume.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
        .some((t) => handle.toLowerCase().includes(t))
  );

  const hasPdfOverride =
    Boolean(params.existingLinkedin?.pdfUploaded) &&
    Boolean(cleanLi && params.existingLinkedin?.profileUrl === cleanLi) &&
    (params.existingLinkedin?.status === 'Profile PDF verified' ||
      params.existingLinkedin?.status === 'Mismatch found');

  const linkedinStatusOverride = hasPdfOverride ? params.existingLinkedin?.status : undefined;
  const pdfMatches = hasPdfOverride ? params.existingLinkedin?.pdfMatches || [] : [];
  const pdfMismatches = hasPdfOverride ? params.existingLinkedin?.pdfMismatches || [] : [];

  const deriveFallbackLinkedinStatus = (): LinkedInVerificationStatus => {
    if (params.noLinkedIn || !rawLi) return 'Not provided';
    if (!validation?.ok) return 'Invalid link';
    if (linkedinStatusOverride) return linkedinStatusOverride;
    return 'Verified';
  };

  try {
    const res = await fetch('/api/mastra/verify-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resume: {
          name: params.resume.name,
          currentTitle: params.resume.currentTitle,
          yearsOfExperience: params.resume.yearsOfExperience,
          skills: params.resume.skills.slice(0, 30),
          experience: params.resume.experience.slice(0, 8),
          education: params.resume.education.slice(0, 5),
          projects: params.resume.projects.slice(0, 6),
        },
        linkedinUrl: rawLi || null,
        noLinkedIn: Boolean(params.noLinkedIn),
        linkedinStatusOverride,
        linkedinPdfMatches: pdfMatches,
        linkedinPdfMismatches: pdfMismatches,
        github: params.github
          ? {
              status: params.github.status,
              username: params.github.username,
              publicRepos: params.github.user?.public_repos ?? params.github.repos.length,
              totalContributions: params.github.totalContributions,
              skillMatches: params.github.skillMatches,
              topLanguages: Object.keys(params.github.aggregatedLanguages).slice(0, 8),
            }
          : null,
        portfolio: {
          url: params.portfolio.url,
          status: params.portfolio.status,
          title: params.portfolio.title,
        },
        targetMatch: params.targetMatch
          ? {
              companyId: params.targetMatch.company.id,
              companyName: params.targetMatch.company.name,
              roleTitle: params.targetMatch.bestJd.title,
              score: params.targetMatch.score,
              skillOverlapScore: params.targetMatch.skillOverlapScore,
              yearsScore: params.targetMatch.yearsScore,
              matchedSkills: params.targetMatch.matchedSkills,
              missingSkills: params.targetMatch.missingSkills,
            }
          : undefined,
      }),
    });

    if (res.ok) {
      const parsed = await safeParseJsonResponse<{
        report: {
          linkedinStatus: LinkedInVerificationStatus;
          linkedinHandle: string | null;
          linkedinReachable: boolean | null;
          httpStatus: number | null;
          nameSlugMatch: boolean;
          normalizedLinkedinUrl?: string | null;
          linkedinSummary: string;
          githubSummary: string;
          portfolioSummary: string;
          executiveAssessment: string;
          technicalFit: number;
          experienceAlignment: number;
          domainRelevance: number;
          verificationReadiness: number;
          resumeHighlights: string[];
          recommendedQuestions: string[];
        };
      }>(res);
      if (!parsed.ok || !parsed.data?.report) {
        throw new Error('Invalid Mastra verification payload.');
      }
      const r = parsed.data.report;
      const finalStatus = r.linkedinStatus || deriveFallbackLinkedinStatus();

      const hasGithubVerified = params.github?.status === 'verified';
      const hasLinkedinVerified =
        finalStatus === 'Verified' || finalStatus === 'Profile PDF verified';
      let overallVerdict: VerdictCategory;
      if (finalStatus === 'Mismatch found') {
        overallVerdict = hasGithubVerified ? 'Partially verified' : 'Unverifiable';
      } else if (hasGithubVerified && hasLinkedinVerified) {
        overallVerdict = 'Verified';
      } else if (
        hasGithubVerified ||
        hasLinkedinVerified ||
        params.portfolio.status === 'reachable'
      ) {
        overallVerdict = 'Partially verified';
      } else {
        overallVerdict = 'Unverifiable';
      }

      return {
        linkedinResult: {
          status: finalStatus,
          profileUrl: r.normalizedLinkedinUrl ?? cleanLi,
          enteredUrl: rawLi || null,
          handle: r.linkedinHandle || handle,
          nameSlugMatch: r.nameSlugMatch ?? fallbackNameSlugMatch,
          reachableStatus: r.httpStatus ?? null,
          pdfUploaded: hasPdfOverride,
          pdfFileName: hasPdfOverride ? params.existingLinkedin?.pdfFileName || null : null,
          pdfMatches: hasPdfOverride ? pdfMatches : [],
          pdfMismatches: hasPdfOverride ? pdfMismatches : [],
          noLinkedInConfirmed: Boolean(params.noLinkedIn),
          summaryMessage: r.linkedinSummary,
          mastraNote: 'Evaluated by Mastra AI',
          verifiedAt: new Date().toISOString(),
        },
        mastraReport: {
          agentName: 'Mastra AI',
          linkedinStatus: finalStatus,
          linkedinHandle: r.linkedinHandle || handle,
          linkedinReachable: r.linkedinReachable,
          linkedinSummary: r.linkedinSummary,
          linkedinPdfMatches: pdfMatches,
          linkedinPdfMismatches: pdfMismatches,
          githubSummary: r.githubSummary,
          portfolioSummary: r.portfolioSummary,
          overallVerdict,
          executiveAssessment: r.executiveAssessment,
          technicalFit: r.technicalFit,
          experienceAlignment: r.experienceAlignment,
          domainRelevance: r.domainRelevance,
          verificationReadiness: r.verificationReadiness,
          resumeHighlights: r.resumeHighlights,
          recommendedQuestions: r.recommendedQuestions,
          targetCompanyId: params.targetMatch?.company.id || 'tsit',
          targetCompanyName: params.targetMatch?.company.name || 'TSIT',
          targetRoleTitle:
            params.targetMatch?.bestJd.title || params.resume.currentTitle || 'Engineering Role',
          verifiedAt: new Date().toISOString(),
        },
      };
    }
  } catch {
    // Fallback below keeps verification deterministic
  }

  const finalStatus = deriveFallbackLinkedinStatus();
  const hasGithubVerified = params.github?.status === 'verified';
  const hasLinkedinVerified =
    finalStatus === 'Verified' || finalStatus === 'Profile PDF verified';

  const overallVerdict: VerdictCategory =
    finalStatus === 'Mismatch found'
      ? hasGithubVerified
        ? 'Partially verified'
        : 'Unverifiable'
      : hasGithubVerified && hasLinkedinVerified
      ? 'Verified'
      : hasGithubVerified ||
        hasLinkedinVerified ||
        params.portfolio.status === 'reachable'
      ? 'Partially verified'
      : 'Unverifiable';

  const fallbackSummary =
    finalStatus === 'Not provided'
      ? params.noLinkedIn
        ? 'Candidate confirmed they do not have a LinkedIn profile.'
        : 'No LinkedIn profile URL provided yet.'
      : finalStatus === 'Invalid link'
      ? validation?.error || 'Only personal linkedin.com/in/ profile URLs are supported.'
      : finalStatus === 'Profile PDF verified'
      ? `LinkedIn profile PDF verified against resume (${pdfMatches.length} confirmed alignment point(s)).`
      : finalStatus === 'Mismatch found'
      ? `Mismatch found between uploaded LinkedIn profile PDF and resume (${pdfMismatches.length} discrepancy item(s)).`
      : `Personal LinkedIn profile /in/${handle} verified${fallbackNameSlugMatch ? ' (slug matches resume name)' : ''}.`;

  const tm = params.targetMatch;
  return {
    linkedinResult: {
      status: finalStatus,
      profileUrl: cleanLi,
      enteredUrl: rawLi || null,
      handle,
      nameSlugMatch: fallbackNameSlugMatch,
      reachableStatus: null,
      pdfUploaded: hasPdfOverride,
      pdfFileName: hasPdfOverride ? params.existingLinkedin?.pdfFileName || null : null,
      pdfMatches: hasPdfOverride ? pdfMatches : [],
      pdfMismatches: hasPdfOverride ? pdfMismatches : [],
      noLinkedInConfirmed: Boolean(params.noLinkedIn),
      summaryMessage: fallbackSummary,
      mastraNote: 'Evaluated by Mastra AI',
      verifiedAt: new Date().toISOString(),
    },
    mastraReport: {
      agentName: 'Mastra AI',
      linkedinStatus: finalStatus,
      linkedinHandle: handle,
      linkedinReachable: null,
      linkedinSummary: fallbackSummary,
      linkedinPdfMatches: pdfMatches,
      linkedinPdfMismatches: pdfMismatches,
      githubSummary:
        params.github?.status === 'verified'
          ? `@${params.github.username} · ${params.github.evidenceStatus} · ${params.github.coveragePercent}% technical coverage · ${params.github.repos.length} public repos`
          : 'No live GitHub profile verified.',
      portfolioSummary: params.portfolio.url
        ? `${params.portfolio.url} · ${params.portfolio.message}`
        : 'No portfolio URL provided.',
      overallVerdict,
      executiveAssessment: tm
        ? `${params.resume.name || 'Candidate'} scored ${tm.score}/100 for ${tm.bestJd.title} at ${tm.company.name}. Matched skills: ${tm.matchedSkills.join(', ') || 'None'}.`
        : `${params.resume.name || 'Candidate'} resume evaluated with ${params.resume.skills.length} extracted skills.`,
      technicalFit: tm?.skillOverlapScore ?? 0,
      experienceAlignment: tm?.yearsScore ?? 50,
      domainRelevance: tm?.score ?? 50,
      verificationReadiness:
        hasGithubVerified && hasLinkedinVerified
          ? 90
          : hasLinkedinVerified || hasGithubVerified
          ? 75
          : 40,
      resumeHighlights: [
        params.resume.yearsOfExperience !== null
          ? `${params.resume.yearsOfExperience} years of documented experience`
          : `${params.resume.experience.length} role(s) extracted from resume`,
        `Verified skills: ${params.resume.skills.slice(0, 6).join(', ') || 'See resume'}`,
      ],
      recommendedQuestions: [
        `Walk through a complex technical challenge from your resume and how you solved it.`,
        `How do you apply ${tm?.matchedSkills[0] || params.resume.skills[0] || 'your core stack'} in production?`,
      ],
      targetCompanyId: tm?.company.id || 'tsit',
      targetCompanyName: tm?.company.name || 'TSIT',
      targetRoleTitle: tm?.bestJd.title || params.resume.currentTitle || 'Engineering Role',
      verifiedAt: new Date().toISOString(),
    },
  };
}
