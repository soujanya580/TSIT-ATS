import { ALL_OPEN_ROLES, HIRING_COMPANIES } from '../data/companies';
import {
  CompanyInfo,
  CompanyMatchResult,
  JobDescription,
  ParsedResume,
  SkillGapLearningItem,
  SkillGapLearningPath,
} from '../types/ats';
import { safeParseJsonResponse } from './utils';

function normalizeSkill(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9+#.]/g, '').trim();
}

export function skillsMatch(candidateSkill: string, requiredSkill: string): boolean {
  const c = normalizeSkill(candidateSkill);
  const r = normalizeSkill(requiredSkill);
  if (!c || !r) return false;
  if (c === r) return true;
  if (c.includes(r) || r.includes(c)) return true;
  const aliases: Record<string, string[]> = {
    js: ['javascript'],
    javascript: ['js', 'ecmascript'],
    ts: ['typescript'],
    typescript: ['ts'],
    nodejs: ['node', 'expressjs'],
    node: ['nodejs'],
    react: ['reactjs', 'react.js'],
    nextjs: ['next.js', 'next'],
    postgres: ['postgresql', 'sql'],
    postgresql: ['postgres', 'sql'],
    tailwind: ['tailwindcss'],
    tailwindcss: ['tailwind'],
    k8s: ['kubernetes'],
    kubernetes: ['k8s'],
    scikitlearn: ['sklearn'],
    sklearn: ['scikitlearn'],
    nlp: ['naturallanguageprocessing'],
    naturallanguageprocessing: ['nlp'],
    llm: ['largelanguagemodels', 'largelanguagemodel', 'genai', 'generativeai'],
    largelanguagemodels: ['llm', 'llms', 'generativeai'],
    llms: ['llm', 'largelanguagemodels', 'generativeai'],
    generativeai: ['genai', 'llm', 'llms'],
    computervision: ['opencv', 'yolo'],
    restapis: ['rest', 'restapi', 'api'],
    apitesting: ['postman', 'rest', 'restapi'],
  };
  return (aliases[r] ?? []).includes(c) || (aliases[c] ?? []).includes(r);
}

export function scoreSingleRole(
  resume: ParsedResume,
  company: CompanyInfo,
  jd: JobDescription
): CompanyMatchResult {
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  const matchedPreferredSkills: string[] = [];

  const candidateTerms = Array.from(
    new Set([...(resume.skills || []), ...(resume.keywords || [])])
  );
  const rawLower = resume.rawText.toLowerCase();

  for (const reqSkill of jd.requiredSkills) {
    const found =
      candidateTerms.some((cs) => skillsMatch(cs, reqSkill)) ||
      rawLower.includes(reqSkill.toLowerCase());
    if (found) matchedSkills.push(reqSkill);
    else missingSkills.push(reqSkill);
  }

  for (const prefSkill of jd.preferredSkills) {
    const found =
      candidateTerms.some((cs) => skillsMatch(cs, prefSkill)) ||
      rawLower.includes(prefSkill.toLowerCase());
    if (found) matchedPreferredSkills.push(prefSkill);
  }

  const reqRatio =
    jd.requiredSkills.length > 0 ? matchedSkills.length / jd.requiredSkills.length : 0;
  const prefRatio =
    jd.preferredSkills.length > 0 ? matchedPreferredSkills.length / jd.preferredSkills.length : 0;
  const skillOverlapScore = Math.min(100, Math.round((reqRatio * 0.85 + prefRatio * 0.15) * 100));

  const candidateYears = resume.yearsOfExperience ?? 0;
  let yearsScore = 0;
  if (jd.minYears === 0 || candidateYears >= jd.minYears) {
    yearsScore = 100;
  } else if (candidateYears > 0) {
    yearsScore = Math.round((candidateYears / jd.minYears) * 100);
  } else if (resume.experience.length > 0) {
    yearsScore = 55;
  } else {
    yearsScore = 35;
  }

  const titleCorpus = `${resume.currentTitle ?? ''} ${resume.experience
    .map((e) => e.title)
    .join(' ')} ${resume.summary ?? ''}`.toLowerCase();
  const jdWords = jd.title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !['and', 'the', 'for'].includes(w));
  const titleHits = jdWords.filter((w) => titleCorpus.includes(w)).length;
  const titleScore =
    jdWords.length > 0 ? Math.min(100, Math.round((titleHits / jdWords.length) * 100)) : 50;

  const score = Math.round(skillOverlapScore * 0.65 + yearsScore * 0.2 + titleScore * 0.15);
  const threshold = jd.minMatchScore ?? company.minMatchScore;

  return {
    company,
    bestJd: { ...jd, companyId: company.id },
    score,
    matched: score >= threshold,
    skillOverlapScore,
    yearsScore,
    titleScore,
    matchedSkills,
    missingSkills,
    matchedPreferredSkills,
  };
}

export function computeLocalCompanyMatches(
  resume: ParsedResume,
  companiesList: CompanyInfo[] = HIRING_COMPANIES
): CompanyMatchResult[] {
  const dynamicOpenRoles = companiesList.flatMap((company) =>
    company.jds.map((jd) => ({ company, jd }))
  );
  const rolesSource = dynamicOpenRoles.length > 0 ? dynamicOpenRoles : ALL_OPEN_ROLES;
  const results: CompanyMatchResult[] = rolesSource.map(({ company, jd }) =>
    scoreSingleRole(resume, company, jd)
  );
  results.sort(
    (a, b) =>
      b.score - a.score ||
      a.company.name.localeCompare(b.company.name) ||
      a.bestJd.title.localeCompare(b.bestJd.title)
  );
  return results;
}

export function generateSkillGapLearningPath(
  missingSkills: string[],
  matchedCount = 0,
  totalRequiredCount = 6
): SkillGapLearningPath {
  const catalog: Record<string, { hours: number; steps: [string, string, string] }> = {
    typescript: {
      hours: 6,
      steps: [
        'Learn generics, discriminated unions, and strict interface typing.',
        'Convert an existing React component or Node route handler to strict TypeScript.',
        'Add typed API request/response contracts with zero any usage.',
      ],
    },
    react: {
      hours: 8,
      steps: [
        'Practice hooks lifecycle, memoization, and accessible form state management.',
        'Build a filterable data table view consuming real REST endpoints.',
        'Profile and eliminate unnecessary re-renders in React DevTools.',
      ],
    },
    nextjs: {
      hours: 7,
      steps: [
        'Understand App Router server vs. client boundaries and route handlers.',
        'Implement protected server-side routes and dynamic metadata pages.',
        'Deploy and audit Core Web Vitals with optimized bundle splits.',
      ],
    },
    postgresql: {
      hours: 6,
      steps: [
        'Design normalized tables with foreign keys, composite indexes, and constraints.',
        'Practice EXPLAIN ANALYZE to optimize multi-table JOIN queries.',
        'Implement transactional writes and automated schema migrations.',
      ],
    },
    kubernetes: {
      hours: 10,
      steps: [
        'Master Pods, Deployments, Services, Ingress, and ConfigMaps locally via kind.',
        'Configure liveness/readiness probes and horizontal pod autoscaling.',
        'Package an app with a reusable Helm chart and rolling deployment check.',
      ],
    },
    terraform: {
      hours: 7,
      steps: [
        'Write reusable VPC, compute, and IAM Terraform modules with remote state.',
        'Validate plans cleanly inside a CI check before apply.',
        'Add variable validation and tagging policies for cloud cost governance.',
      ],
    },
    docker: {
      hours: 5,
      steps: [
        'Write multi-stage Dockerfiles minimizing runtime image size and privileges.',
        'Orchestrate app + database services cleanly with Docker Compose.',
        'Scan container images for CVEs before pushing to a registry.',
      ],
    },
    aws: {
      hours: 9,
      steps: [
        'Review least-privilege IAM roles, VPC subnets, S3 policies, and CloudWatch logs.',
        'Deploy a containerized API behind an Application Load Balancer.',
        'Set up automated billing alarms and secret rotation.',
      ],
    },
    salesforce: {
      hours: 10,
      steps: [
        'Complete Apex triggers, governor-limit safe bulkification, and SOQL basics.',
        'Build an interactive Lightning Web Component calling an Apex controller.',
        'Practice deploying changes cleanly via Salesforce DX CLI.',
      ],
    },
    apex: {
      hours: 8,
      steps: [
        'Study bulkified Apex trigger frameworks and async Queueable jobs.',
        'Write unit test classes covering positive, negative, and bulk scenarios.',
        'Optimize SOQL queries to avoid nested loops and limit exceptions.',
      ],
    },
    playwright: {
      hours: 5,
      steps: [
        'Write resilient role-based locators and end-to-end user flow specs.',
        'Mock or intercept network failure cases cleanly during CI test runs.',
        'Inspect trace viewer artifacts to eliminate flaky timing assertions.',
      ],
    },
    java: {
      hours: 8,
      steps: [
        'Strengthen collections, streams, exception handling, and concurrency fundamentals.',
        'Build a REST service with Spring Boot validation and DTO mapping.',
        'Write JUnit 5 tests covering service logic and edge cases.',
      ],
    },
    springboot: {
      hours: 8,
      steps: [
        'Build layered Controller-Service-Repository REST endpoints with Spring Data JPA.',
        'Configure structured error responses, Actuator health checks, and pagination.',
        'Secure endpoints with stateless token filters and integration tests.',
      ],
    },
    llms: {
      hours: 7,
      steps: [
        'Practice strict JSON schema structured outputs and deterministic fallbacks.',
        'Build a grounded retrieval-augmented QA flow with source citations.',
        'Create a 20-case evaluation suite measuring accuracy and latency.',
      ],
    },
    rag: {
      hours: 7,
      steps: [
        'Implement chunking, embedding generation, and hybrid keyword + vector search.',
        'Enforce citation verification so every claim maps back to retrieved context.',
        'Benchmark precision/recall across realistic user queries.',
      ],
    },
    pytorch: {
      hours: 9,
      steps: [
        'Implement custom Dataset, DataLoader, and modular nn.Module training loops.',
        'Track validation loss curves, mixed precision, and checkpointing.',
        'Export an evaluation inference script cleanly for API serving.',
      ],
    },
  };

  const items: SkillGapLearningItem[] = missingSkills.map((skill) => {
    const key = normalizeSkill(skill);
    const matched = catalog[key];
    if (matched) {
      return {
        skill,
        hours: matched.hours,
        steps: matched.steps,
      };
    }
    return {
      skill,
      hours: 6,
      steps: [
        `Review core ${skill} fundamentals, architecture patterns, and official documentation.`,
        `Build a focused hands-on mini-project applying ${skill} end-to-end with tests.`,
        `Document your ${skill} implementation clearly in a public GitHub repo and resume.`,
      ],
    };
  });

  const totalHours = items.reduce((acc, item) => acc + item.hours, 0);
  const safeTotal = Math.max(totalRequiredCount, matchedCount + missingSkills.length, 1);
  const readinessPercent = Math.min(100, Math.round((matchedCount / safeTotal) * 100));

  return {
    items,
    totalHours,
    readinessPercent,
  };
}

export async function triggerInngestResumeIngested(
  resume: ParsedResume,
  matches: CompanyMatchResult[]
): Promise<{ aiOverallSummary: string; reasons: Record<string, string>; stepsCompleted: string[] }> {
  const fallbackSummary =
    resume.summary ||
    `${resume.name || 'Candidate'} brings ${
      resume.yearsOfExperience !== null
        ? `${resume.yearsOfExperience} years of experience`
        : `${resume.experience.length} role(s)`
    } across ${resume.skills.slice(0, 8).join(', ') || 'extracted competencies'}.`;

  try {
    const res = await fetch('/api/inngest/events', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'ats/resume.ingested',
        data: {
          candidateId: resume.candidateId,
          storedFileId: resume.storedFileId,
          summarySeed: resume.summary,
          skills: resume.skills,
          candidateSummary: {
            name: resume.name,
            currentTitle: resume.currentTitle,
            yearsOfExperience: resume.yearsOfExperience,
            skills: resume.skills.slice(0, 30),
            experienceTitles: resume.experience.map((e) => `${e.title} at ${e.company}`).slice(0, 8),
            projects: resume.projects.map((p) => p.name).slice(0, 8),
          },
          matches: matches.slice(0, 15).map((m) => ({
            companyId: m.company.id,
            companyName: m.company.name,
            roleId: m.bestJd.id,
            roleTitle: m.bestJd.title,
            score: m.score,
            matchedSkills: m.matchedSkills,
            missingSkills: m.missingSkills,
            minYears: m.bestJd.minYears,
          })),
        },
      }),
    });

    if (res.ok) {
      const parsed = await safeParseJsonResponse<{
        aiOverallSummary?: string;
        reasons?: Record<string, string>;
        stepsCompleted?: string[];
      }>(res);
      if (parsed.ok) {
        return {
          aiOverallSummary: parsed.data.aiOverallSummary || fallbackSummary,
          reasons: parsed.data.reasons ?? {},
          stepsCompleted: parsed.data.stepsCompleted ?? [],
        };
      }
    }
  } catch {
    // Graceful fallback
  }

  const localReasons: Record<string, string> = {};
  for (const m of matches) {
    const key = `${m.company.id}::${m.bestJd.id}`;
    localReasons[key] = `${m.company.name} ${m.bestJd.title}: ${
      m.matchedSkills.length > 0
        ? `Matches ${m.matchedSkills.slice(0, 4).join(', ')}`
        : 'Partial transferable foundation'
    }${
      m.missingSkills.length > 0
        ? `; bridge ${m.missingSkills.slice(0, 3).join(', ')} to reach ${m.bestJd.minMatchScore}%.`
        : ' — meets all core skill requirements.'
    }`;
  }

  return {
    aiOverallSummary: fallbackSummary,
    reasons: localReasons,
    stepsCompleted: ['local:fallback'],
  };
}

export { HIRING_COMPANIES };
