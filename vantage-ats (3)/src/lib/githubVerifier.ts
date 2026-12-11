import {
  ContributionDay,
  GitHubEvidenceStatus,
  GitHubRepoDetail,
  GitHubSkillCategory,
  GitHubSkillCheck,
  GitHubUserProfile,
  GitHubVerificationResult,
  ParsedResume,
} from '../types/ats';
import { safeParseJsonResponse } from './utils';

const ONE_HOUR_MS = 60 * 60 * 1000;
const PRIVATE_REPO_NOTE = 'Private repositories are not visible.';

export function extractGitHubUsername(githubUrl: string | null): string | null {
  if (!githubUrl) return null;
  const cleaned = githubUrl.trim();
  const match = cleaned.match(
    /(?:https?:\/\/)?(?:www\.)?github\.com\/([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?)/i
  );
  if (!match) return null;
  const candidate = match[1];
  if (
    ['orgs', 'topics', 'explore', 'marketplace', 'features', 'pricing', 'login', 'join'].includes(
      candidate.toLowerCase()
    )
  ) {
    return null;
  }
  return candidate;
}

function decodeBase64Utf8(base64: string): string {
  try {
    const clean = base64.replace(/\s/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

export function classifyResumeSkill(skill: string): GitHubSkillCategory {
  const s = skill.toLowerCase().trim();

  // 1. Soft skills — NEVER checked against GitHub
  const softPatterns = [
    'communication',
    'verbal',
    'written',
    'teamwork',
    'collaboration',
    'problem-solving',
    'problem solving',
    'time management',
    'leadership',
    'adaptability',
    'interpersonal',
    'critical thinking',
    'presentation',
    'public speaking',
    'mentoring',
    'agile methodology',
    'stakeholder',
    'conflict resolution',
    'empathy',
    'decision making',
  ];
  if (softPatterns.some((p) => s.includes(p))) {
    return 'soft';
  }

  // 2. Coding platforms — verify only if profile link exists in resume
  const platformPatterns = [
    'leetcode',
    'hackerrank',
    'codechef',
    'codeforces',
    'geeksforgeeks',
    'interviewbit',
    'kaggle',
  ];
  if (platformPatterns.some((p) => s.includes(p))) {
    return 'coding_platform';
  }

  // 3. Desktop / GUI Tools — not verifiable from GitHub source repos
  const toolPatterns = [
    'excel',
    'microsoft excel',
    'power bi',
    'powerbi',
    'google colab',
    'colab',
    'android studio',
    'tableau',
    'jira',
    'confluence',
    'figma',
    'postman',
    'google sheets',
    'ms office',
    'microsoft office',
    'word',
    'powerpoint',
    'canva',
    'notion',
    'trello',
    'slack',
    'vs code',
    'vscode',
  ];
  if (toolPatterns.some((p) => s === p || s.includes(p))) {
    return 'tool';
  }

  return 'technical';
}

const SKILL_SYNONYMS: Array<{ match: (s: string) => boolean; terms: string[] }> = [
  {
    match: (s) => s === 'python' || s.includes('python'),
    terms: ['python', 'jupyter notebook', '.py', '.ipynb', 'pip', 'pytest'],
  },
  {
    match: (s) => s.includes('scikit') || s.includes('sklearn'),
    terms: ['scikit-learn', 'sklearn', 'scikit learn', 'randomforest', 'train_test_split'],
  },
  {
    match: (s) => s === 'nlp' || s.includes('natural language processing'),
    terms: ['nlp', 'natural language processing', 'nltk', 'spacy', 'transformers', 'huggingface', 'bert', 'tfidf'],
  },
  {
    match: (s) => s.includes('llm') || s.includes('large language model'),
    terms: ['llm', 'llms', 'large language model', 'langchain', 'llamaindex', 'openai', 'gemini', 'ollama', 'rag', 'transformers'],
  },
  {
    match: (s) => s.includes('generative ai') || s.includes('genai'),
    terms: ['generative ai', 'genai', 'llm', 'openai', 'gemini', 'langchain', 'diffusion', 'rag'],
  },
  {
    match: (s) => s.includes('computer vision'),
    terms: ['computer vision', 'opencv', 'cv2', 'yolo', 'ultralytics', 'image classification', 'object detection', 'torchvision', 'mediapipe'],
  },
  {
    match: (s) => s.includes('deep learning'),
    terms: ['deep learning', 'pytorch', 'torch', 'tensorflow', 'keras', 'neural network', 'cnn', 'lstm', 'transformers'],
  },
  {
    match: (s) => s.includes('machine learning'),
    terms: ['machine learning', 'scikit-learn', 'sklearn', 'xgboost', 'lightgbm', 'catboost', 'pytorch', 'tensorflow', 'keras', 'jupyter notebook'],
  },
  {
    match: (s) =>
      s.includes('data science') ||
      s.includes('data analysis') ||
      s.includes('data preprocessing') ||
      s.includes('feature engineering') ||
      s.includes('model evaluation') ||
      s.includes('statistical analysis'),
    terms: ['data science', 'jupyter notebook', 'pandas', 'numpy', 'scipy', 'matplotlib', 'seaborn', 'scikit-learn', 'sklearn', 'eda'],
  },
  {
    match: (s) => s === 'pandas' || s.includes('pandas'),
    terms: ['pandas', 'dataframe', 'read_csv'],
  },
  {
    match: (s) => s === 'numpy' || s.includes('numpy'),
    terms: ['numpy', 'ndarray'],
  },
  {
    match: (s) => s.includes('streamlit'),
    terms: ['streamlit'],
  },
  {
    match: (s) => s === 'sql' || s.includes('postgresql') || s.includes('postgres') || s.includes('mysql') || s.includes('sqlite'),
    terms: ['sql', 'postgresql', 'postgres', 'mysql', 'sqlite', 'psycopg2', 'sqlalchemy', 'prisma', 'drizzle', 'plpgsql'],
  },
  {
    match: (s) => s === 'js' || s.includes('javascript'),
    terms: ['javascript', 'js', 'es6', 'node'],
  },
  {
    match: (s) => s === 'ts' || s.includes('typescript'),
    terms: ['typescript', 'ts', 'tsx'],
  },
  {
    match: (s) => s.includes('react'),
    terms: ['react', 'reactjs', 'react-dom', 'next', 'tsx', 'jsx'],
  },
  {
    match: (s) => s.includes('next.js') || s === 'nextjs',
    terms: ['next', 'nextjs', 'next.js'],
  },
  {
    match: (s) => s.includes('node'),
    terms: ['node', 'nodejs', 'express', 'fastify', 'nestjs'],
  },
  {
    match: (s) => s.includes('tailwind'),
    terms: ['tailwind', 'tailwindcss', '@tailwindcss'],
  },
  {
    match: (s) => s.includes('docker'),
    terms: ['docker', 'dockerfile', 'docker-compose'],
  },
  {
    match: (s) => s.includes('kubernetes') || s === 'k8s',
    terms: ['kubernetes', 'k8s', 'helm', 'kubectl'],
  },
  {
    match: (s) => s === 'c++' || s === 'cpp',
    terms: ['c++', 'cpp'],
  },
  {
    match: (s) => s === 'c#' || s === 'csharp',
    terms: ['c#', 'csharp', 'dotnet', '.net'],
  },
  {
    match: (s) => s.includes('pytorch') || s === 'torch',
    terms: ['pytorch', 'torch', 'torchvision'],
  },
  {
    match: (s) => s.includes('tensorflow'),
    terms: ['tensorflow', 'keras'],
  },
  {
    match: (s) => s.includes('playwright'),
    terms: ['playwright', '@playwright/test'],
  },
  {
    match: (s) => s.includes('selenium'),
    terms: ['selenium', 'webdriver'],
  },
  {
    match: (s) => s.includes('rest api'),
    terms: ['rest', 'fastapi', 'express', 'flask', 'django', 'axios', 'fetch', 'openapi', 'swagger'],
  },
  {
    match: (s) => s === 'git',
    terms: ['git', 'github', '.github'],
  },
  {
    match: (s) => s.includes('ci/cd') || s.includes('github actions'),
    terms: ['ci/cd', 'github actions', 'workflows', 'jenkins', 'gitlab-ci'],
  },
];

function expandTechnicalSynonyms(skill: string): string[] {
  const clean = skill.toLowerCase().replace(/\([^)]*\)/g, '').trim();
  const rawLower = skill.toLowerCase().trim();
  const out = new Set<string>([rawLower, clean]);
  for (const rule of SKILL_SYNONYMS) {
    if (rule.match(rawLower) || rule.match(clean)) {
      for (const t of rule.terms) out.add(t);
    }
  }
  return Array.from(out).filter(Boolean);
}

function findCodingPlatformLink(skill: string, resume: ParsedResume): string | null {
  const lowerSkill = skill.toLowerCase();
  const urls = [
    resume.links.github,
    resume.links.linkedin,
    resume.links.portfolio,
    ...(resume.links.other || []),
  ].filter((u): u is string => Boolean(u));

  const domainHint = lowerSkill.includes('leetcode')
    ? 'leetcode.com'
    : lowerSkill.includes('hackerrank')
    ? 'hackerrank.com'
    : lowerSkill.includes('codechef')
    ? 'codechef.com'
    : lowerSkill.includes('codeforces')
    ? 'codeforces.com'
    : lowerSkill.includes('kaggle')
    ? 'kaggle.com'
    : lowerSkill.includes('geeksforgeeks')
    ? 'geeksforgeeks.org'
    : '';

  if (!domainHint) return null;
  const hit = urls.find((u) => u.toLowerCase().includes(domainHint));
  if (hit) return hit;

  const rawMatch = resume.rawText.match(
    new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?${domainHint.replace('.', '\\.')}\\/[^\\s<>()]+`, 'i')
  );
  return rawMatch?.[0] || null;
}

function parsePackagesFromRequirements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean)
    .map((line) => line.split(/[=<>!~;[\s]/)[0].toLowerCase().trim())
    .filter(Boolean);
}

function parsePackagesFromPackageJson(text: string): string[] {
  try {
    const parsed = JSON.parse(text) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    return Array.from(
      new Set([
        ...Object.keys(parsed.dependencies || {}),
        ...Object.keys(parsed.devDependencies || {}),
        ...Object.keys(parsed.peerDependencies || {}),
      ])
    ).map((k) => k.toLowerCase());
  } catch {
    return [];
  }
}

function parsePackagesFromPyproject(text: string): string[] {
  const pkgs = new Set<string>();
  const matches = text.match(/["']([a-zA-Z0-9_.-]+)(?:\[[^\]]+\])?(?:[<>=!~].*?)?["']/g) ?? [];
  for (const m of matches) {
    const name = m.replace(/["']/g, '').split(/[<>=!~[\s]/)[0].toLowerCase().trim();
    if (name && name.length >= 2 && name.length <= 48) {
      pkgs.add(name);
    }
  }
  return Array.from(pkgs);
}

function parseImportsFromNotebook(text: string): string[] {
  const imports = new Set<string>();
  try {
    const nb = JSON.parse(text) as {
      cells?: Array<{ cell_type?: string; source?: string[] | string }>;
    };
    const codeLines: string[] = [];
    for (const cell of nb.cells || []) {
      if (cell.cell_type !== 'code') continue;
      const src = Array.isArray(cell.source) ? cell.source.join('') : cell.source || '';
      codeLines.push(src);
    }
    const joined = codeLines.join('\n');
    const importRegex = /^(?:from\s+([a-zA-Z0-9_]+)|import\s+([a-zA-Z0-9_,\s]+))/gm;
    let m: RegExpExecArray | null;
    while ((m = importRegex.exec(joined)) !== null) {
      if (m[1]) imports.add(m[1].toLowerCase());
      if (m[2]) {
        for (const part of m[2].split(',')) {
          const pkg = part.trim().split(/\s+/)[0]?.split('.')[0]?.toLowerCase();
          if (pkg) imports.add(pkg);
        }
      }
    }
  } catch {
    // Fallback regex over raw text
    const rawHits = text.match(/\b(pandas|numpy|sklearn|torch|tensorflow|keras|cv2|streamlit|nltk|spacy|transformers|xgboost|seaborn|matplotlib|scipy)\b/gi) ?? [];
    for (const h of rawHits) imports.add(h.toLowerCase());
  }
  return Array.from(imports);
}

async function fetchRepoFileText(
  username: string,
  repoName: string,
  filePath: string
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/contents/${encodeURIComponent(filePath)}`
    );
    if (!res.ok) return null;
    const parsed = await safeParseJsonResponse<{ content?: string; encoding?: string }>(res);
    if (!parsed.ok || !parsed.data.content) return null;
    return decodeBase64Utf8(parsed.data.content);
  } catch {
    return null;
  }
}

interface CachedGitHubPayload {
  cachedAt: number;
  data: GitHubVerificationResult;
}

export function compareSkillsAndProjects(
  resume: ParsedResume,
  repos: GitHubRepoDetail[],
  aggregatedLanguages: Record<string, number>
): Pick<
  GitHubVerificationResult,
  | 'evidenceStatus'
  | 'coveragePercent'
  | 'technicalSkillCount'
  | 'verifiedTechnicalCount'
  | 'skillChecks'
  | 'skillMatches'
  | 'skillMismatches'
  | 'projectMatches'
  | 'projectMismatches'
  | 'aggregatedLanguages'
> {
  // Rule: A repo labeled "Jupyter Notebook" counts as "Python" and "Data Science" evidence.
  const enrichedLanguages = { ...aggregatedLanguages };
  const jupyterBytes = Object.entries(enrichedLanguages).find(
    ([lang]) => lang.toLowerCase() === 'jupyter notebook'
  )?.[1];
  if (jupyterBytes && jupyterBytes > 0) {
    if (!Object.keys(enrichedLanguages).some((k) => k.toLowerCase() === 'python')) {
      enrichedLanguages['Python (via Jupyter Notebook)'] = jupyterBytes;
    }
    if (!Object.keys(enrichedLanguages).some((k) => k.toLowerCase() === 'data science')) {
      enrichedLanguages['Data Science (via Jupyter Notebook)'] = jupyterBytes;
    }
  }

  const repoLanguagesLower = new Set(Object.keys(enrichedLanguages).map((l) => l.toLowerCase()));
  if (repoLanguagesLower.has('jupyter notebook')) {
    repoLanguagesLower.add('python');
    repoLanguagesLower.add('data science');
  }

  const skillChecks: GitHubSkillCheck[] = [];
  const skillMatches: string[] = [];
  const skillMismatches: string[] = [];

  for (const rawSkill of resume.skills) {
    const skill = rawSkill.trim();
    if (!skill) continue;

    const category = classifyResumeSkill(skill);

    if (category === 'soft') {
      skillChecks.push({
        skill,
        category,
        verified: false,
        excludedFromCoverage: true,
        statusLabel: 'Not applicable to GitHub',
        matchedSources: [],
      });
      continue;
    }

    if (category === 'tool') {
      skillChecks.push({
        skill,
        category,
        verified: false,
        excludedFromCoverage: true,
        statusLabel: 'Not verifiable from GitHub',
        matchedSources: [],
      });
      continue;
    }

    if (category === 'coding_platform') {
      const profileUrl = findCodingPlatformLink(skill, resume);
      skillChecks.push({
        skill,
        category,
        verified: Boolean(profileUrl),
        excludedFromCoverage: true,
        statusLabel: profileUrl ? `Profile linked (${profileUrl})` : 'No profile link provided',
        matchedSources: profileUrl ? [profileUrl] : [],
      });
      continue;
    }

    // Technical skill: check languages, topics, dependency files, notebook imports, and READMEs
    const terms = expandTechnicalSynonyms(skill);
    const matchedSources = new Set<string>();

    for (const lang of repoLanguagesLower) {
      if (terms.some((t) => lang === t || lang.includes(t))) {
        matchedSources.add(`Language: ${lang}`);
      }
    }

    for (const repo of repos) {
      const repoLangs = Object.keys(repo.languagesMap || {}).map((l) => l.toLowerCase());
      if (repo.language) repoLangs.push(repo.language.toLowerCase());
      if (repoLangs.includes('jupyter notebook')) {
        repoLangs.push('python', 'data science');
      }

      const topicsLower = (repo.topics || []).map((t) => t.toLowerCase());
      const depsLower = (repo.dependencyPackages || []).map((d) => d.toLowerCase());
      const nbLower = (repo.notebookImports || []).map((n) => n.toLowerCase());
      const metaAndReadme = `${repo.name} ${repo.description ?? ''} ${repo.readmeSnippet ?? ''}`.toLowerCase();

      const hitLanguage = repoLangs.some((l) => terms.some((t) => l === t || l.includes(t)));
      const hitTopic = topicsLower.some((tp) => terms.some((t) => tp.includes(t) || t.includes(tp)));
      const hitDep = depsLower.some((dp) => terms.some((t) => dp.includes(t) || t === dp));
      const hitNb = nbLower.some((nb) => terms.some((t) => nb === t || nb.includes(t) || t.includes(nb)));
      const hitReadmeOrTitle = terms.some((t) => t.length >= 2 && metaAndReadme.includes(t));

      if (hitLanguage || hitTopic || hitDep || hitNb || hitReadmeOrTitle) {
        const evidenceTags: string[] = [];
        if (hitLanguage) evidenceTags.push('language');
        if (hitTopic) evidenceTags.push('topics');
        if (hitDep) evidenceTags.push('dependencies');
        if (hitNb) evidenceTags.push('notebook');
        if (hitReadmeOrTitle) evidenceTags.push('README/repo');
        matchedSources.add(`${repo.name}${repo.fork ? ' (fork)' : ''} [${evidenceTags.join(', ')}]`);
      }
    }

    const matchedArr = Array.from(matchedSources).slice(0, 4);
    const isVerified = matchedArr.length > 0;

    if (isVerified) {
      skillMatches.push(skill);
    } else {
      skillMismatches.push(skill);
    }

    skillChecks.push({
      skill,
      category: 'technical',
      verified: isVerified,
      excludedFromCoverage: false,
      statusLabel: isVerified ? 'Verified in public repos' : 'No public evidence',
      matchedSources: matchedArr,
    });
  }

  const technicalChecks = skillChecks.filter((c) => c.category === 'technical');
  const technicalSkillCount = technicalChecks.length;
  const verifiedTechnicalCount = technicalChecks.filter((c) => c.verified).length;
  const coveragePercent =
    technicalSkillCount > 0 ? Math.round((verifiedTechnicalCount / technicalSkillCount) * 100) : 0;

  let evidenceStatus: GitHubEvidenceStatus;
  if (coveragePercent >= 50 || verifiedTechnicalCount >= 4) {
    evidenceStatus = 'Strong evidence';
  } else if (verifiedTechnicalCount > 0 || repos.length > 0) {
    evidenceStatus = 'Some evidence';
  } else {
    evidenceStatus = 'No public evidence';
  }

  // Project matching across name, description, README, topics, and URL
  const projectMatches: Array<{ projectName: string; matchedRepo: string; isFork: boolean }> = [];
  const projectMismatches: string[] = [];

  for (const proj of resume.projects) {
    const projWords = proj.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    const techWords = (proj.technologies || []).map((t) => t.toLowerCase()).filter((w) => w.length >= 3);

    const foundRepo = repos.find((r) => {
      const repoName = r.name.toLowerCase();
      const readme = (r.readmeSnippet ?? '').toLowerCase();
      const desc = (r.description ?? '').toLowerCase();
      const topics = (r.topics || []).join(' ').toLowerCase();
      if (proj.url && proj.url.toLowerCase().includes(repoName)) return true;
      const corpus = `${repoName} ${desc} ${topics} ${readme}`;
      const nameHits = projWords.filter((word) => corpus.includes(word)).length;
      if (projWords.length === 1 && nameHits >= 1) return true;
      if (nameHits >= Math.min(2, projWords.length)) return true;
      if (nameHits >= 1 && techWords.some((tw) => corpus.includes(tw))) return true;
      return false;
    });

    if (foundRepo) {
      projectMatches.push({
        projectName: proj.name,
        matchedRepo: foundRepo.name,
        isFork: foundRepo.fork,
      });
    } else {
      projectMismatches.push(proj.name);
    }
  }

  return {
    evidenceStatus,
    coveragePercent,
    technicalSkillCount,
    verifiedTechnicalCount,
    skillChecks,
    skillMatches,
    skillMismatches,
    projectMatches,
    projectMismatches,
    aggregatedLanguages: enrichedLanguages,
  };
}

export async function verifyGitHubFromResume(
  resume: ParsedResume,
  bypassCache = false
): Promise<GitHubVerificationResult> {
  const username = extractGitHubUsername(resume.links.github);
  if (!username) {
    return {
      status: 'no_link',
      username: null,
      profileUrl: null,
      user: null,
      repos: [],
      aggregatedLanguages: {},
      contributions: [],
      totalContributions: 0,
      heatmapUnavailable: true,
      evidenceStatus: 'No public evidence',
      coveragePercent: 0,
      technicalSkillCount: 0,
      verifiedTechnicalCount: 0,
      skillChecks: [],
      skillMatches: [],
      skillMismatches: [],
      projectMatches: [],
      projectMismatches: [],
      privateRepoNote: PRIVATE_REPO_NOTE,
      errorMessage: 'No GitHub link found in the resume',
      fetchedAt: null,
    };
  }

  const cacheKey = `vantage_gh_cache_v2_${username.toLowerCase()}`;
  if (!bypassCache) {
    try {
      const rawCache = localStorage.getItem(cacheKey);
      if (rawCache) {
        const parsed = JSON.parse(rawCache) as CachedGitHubPayload;
        if (Date.now() - parsed.cachedAt < ONE_HOUR_MS && parsed.data.status === 'verified') {
          const recomputed = compareSkillsAndProjects(
            resume,
            parsed.data.repos,
            parsed.data.aggregatedLanguages
          );
          return {
            ...parsed.data,
            ...recomputed,
            privateRepoNote: PRIVATE_REPO_NOTE,
          };
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  const profileUrl = `https://github.com/${username}`;

  try {
    const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}`);
    if (userRes.status === 404) {
      return {
        status: 'not_found',
        username,
        profileUrl,
        user: null,
        repos: [],
        aggregatedLanguages: {},
        contributions: [],
        totalContributions: 0,
        heatmapUnavailable: true,
        evidenceStatus: 'No public evidence',
        coveragePercent: 0,
        technicalSkillCount: 0,
        verifiedTechnicalCount: 0,
        skillChecks: [],
        skillMatches: [],
        skillMismatches: [],
        projectMatches: [],
        projectMismatches: [],
        privateRepoNote: PRIVATE_REPO_NOTE,
        errorMessage: `GitHub user not found: ${username}`,
        fetchedAt: null,
      };
    }

    if (userRes.status === 403 || userRes.status === 429) {
      return {
        status: 'rate_limited',
        username,
        profileUrl,
        user: null,
        repos: [],
        aggregatedLanguages: {},
        contributions: [],
        totalContributions: 0,
        heatmapUnavailable: true,
        evidenceStatus: 'No public evidence',
        coveragePercent: 0,
        technicalSkillCount: 0,
        verifiedTechnicalCount: 0,
        skillChecks: [],
        skillMatches: [],
        skillMismatches: [],
        projectMatches: [],
        projectMismatches: [],
        privateRepoNote: PRIVATE_REPO_NOTE,
        errorMessage: 'GitHub rate limit reached, try again later',
        fetchedAt: null,
      };
    }

    if (!userRes.ok) {
      throw new Error(`GitHub returned status ${userRes.status}`);
    }

    const parsedUser = await safeParseJsonResponse<GitHubUserProfile>(userRes);
    if (!parsedUser.ok) {
      throw new Error(parsedUser.error || 'GitHub returned an invalid profile response.');
    }
    const user = parsedUser.data;

    // Paginate ALL public repos (per_page=100, page=1,2... until empty; includes forks)
    const rawRepos: GitHubRepoDetail[] = [];
    for (let page = 1; page <= 5; page++) {
      const reposRes = await fetch(
        `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated&page=${page}`
      );
      if (reposRes.status === 403 || reposRes.status === 429) {
        if (rawRepos.length === 0) {
          return {
            status: 'rate_limited',
            username,
            profileUrl,
            user,
            repos: [],
            aggregatedLanguages: {},
            contributions: [],
            totalContributions: 0,
            heatmapUnavailable: true,
            evidenceStatus: 'No public evidence',
            coveragePercent: 0,
            technicalSkillCount: 0,
            verifiedTechnicalCount: 0,
            skillChecks: [],
            skillMatches: [],
            skillMismatches: [],
            projectMatches: [],
            projectMismatches: [],
            privateRepoNote: PRIVATE_REPO_NOTE,
            errorMessage: 'GitHub rate limit reached, try again later',
            fetchedAt: null,
          };
        }
        break;
      }
      if (!reposRes.ok) break;
      const parsedPage = await safeParseJsonResponse<GitHubRepoDetail[]>(reposRes);
      const pageItems = parsedPage.ok ? parsedPage.data : [];
      if (!Array.isArray(pageItems) || pageItems.length === 0) break;
      rawRepos.push(...pageItems);
      if (pageItems.length < 100) break;
    }

    // Prioritize non-fork repos first, then include top forks so forked contributions are also inspected cleanly
    const ownRepos = rawRepos.filter((r) => !r.fork);
    const forkedRepos = rawRepos.filter((r) => r.fork);
    const detailTargets = [...ownRepos.slice(0, 8), ...forkedRepos.slice(0, 4)];

    const detailedMap = new Map<
      number,
      {
        languagesMap: Record<string, number>;
        readmeSnippet: string | null;
        dependencyPackages: string[];
        notebookImports: string[];
        inspectedFiles: string[];
      }
    >();

    await Promise.all(
      detailTargets.map(async (repo) => {
        let languagesMap: Record<string, number> = {};
        let readmeSnippet: string | null = null;
        const dependencyPackages = new Set<string>();
        const notebookImports = new Set<string>();
        const inspectedFiles: string[] = [];

        try {
          const langRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/languages`
          );
          if (langRes.ok) {
            const parsedLang = await safeParseJsonResponse<Record<string, number>>(langRes);
            if (parsedLang.ok) languagesMap = parsedLang.data;
          }
        } catch {
          // Ignore individual repo language error
        }

        try {
          const readmeRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/readme`
          );
          if (readmeRes.ok) {
            const parsedReadme = await safeParseJsonResponse<{ content?: string }>(readmeRes);
            if (parsedReadme.ok && parsedReadme.data.content) {
              const decoded = decodeBase64Utf8(parsedReadme.data.content);
              readmeSnippet = decoded.slice(0, 2000);
            }
          }
        } catch {
          // Repo may have no README
        }

        // Inspect root contents for requirements.txt, package.json, pyproject.toml, and .ipynb notebooks
        try {
          const contentsRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/contents`
          );
          if (contentsRes.ok) {
            const parsedEntries = await safeParseJsonResponse<Array<{ name: string; path: string; type: string }>>(
              contentsRes
            );
            const entries = parsedEntries.ok ? parsedEntries.data : null;
            if (Array.isArray(entries)) {
              const names = new Set(entries.map((e) => e.name.toLowerCase()));

              const depPromises: Promise<void>[] = [];

              if (names.has('requirements.txt')) {
                depPromises.push(
                  fetchRepoFileText(username, repo.name, 'requirements.txt').then((txt) => {
                    if (txt) {
                      inspectedFiles.push('requirements.txt');
                      parsePackagesFromRequirements(txt).forEach((p) => dependencyPackages.add(p));
                    }
                  })
                );
              }
              if (names.has('package.json')) {
                depPromises.push(
                  fetchRepoFileText(username, repo.name, 'package.json').then((txt) => {
                    if (txt) {
                      inspectedFiles.push('package.json');
                      parsePackagesFromPackageJson(txt).forEach((p) => dependencyPackages.add(p));
                    }
                  })
                );
              }
              if (names.has('pyproject.toml')) {
                depPromises.push(
                  fetchRepoFileText(username, repo.name, 'pyproject.toml').then((txt) => {
                    if (txt) {
                      inspectedFiles.push('pyproject.toml');
                      parsePackagesFromPyproject(txt).forEach((p) => dependencyPackages.add(p));
                    }
                  })
                );
              }

              const notebooks = entries.filter((e) => e.name.toLowerCase().endsWith('.ipynb')).slice(0, 2);
              for (const nb of notebooks) {
                depPromises.push(
                  fetchRepoFileText(username, repo.name, nb.path).then((txt) => {
                    if (txt) {
                      inspectedFiles.push(nb.name);
                      parseImportsFromNotebook(txt).forEach((imp) => notebookImports.add(imp));
                    }
                  })
                );
              }

              await Promise.all(depPromises);
            }
          }
        } catch {
          // Skip contents inspection if unavailable
        }

        detailedMap.set(repo.id, {
          languagesMap,
          readmeSnippet,
          dependencyPackages: Array.from(dependencyPackages),
          notebookImports: Array.from(notebookImports),
          inspectedFiles,
        });
      })
    );

    const aggregatedLanguages: Record<string, number> = {};
    const repos: GitHubRepoDetail[] = rawRepos.map((repo) => {
      const detail = detailedMap.get(repo.id);
      const languagesMap = detail?.languagesMap ?? (repo.language ? { [repo.language]: 1 } : {});
      for (const [lang, bytes] of Object.entries(languagesMap)) {
        aggregatedLanguages[lang] = (aggregatedLanguages[lang] ?? 0) + bytes;
      }
      return {
        ...repo,
        topics: Array.isArray(repo.topics) ? repo.topics : [],
        languagesMap,
        readmeSnippet: detail?.readmeSnippet ?? null,
        dependencyPackages: detail?.dependencyPackages ?? [],
        notebookImports: detail?.notebookImports ?? [],
        inspectedFiles: detail?.inspectedFiles ?? [],
      };
    });

    // Contribution heatmap from public jogruber API
    let contributions: ContributionDay[] = [];
    let totalContributions = 0;
    let heatmapUnavailable = false;
    try {
      const contribRes = await fetch(
        `https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(username)}?y=last`
      );
      if (!contribRes.ok) {
        heatmapUnavailable = true;
      } else {
        const parsedContrib = await safeParseJsonResponse<{
          total?: Record<string, number>;
          contributions?: ContributionDay[];
        }>(contribRes);
        const contribJson = parsedContrib.ok ? parsedContrib.data : null;
        if (contribJson && Array.isArray(contribJson.contributions) && contribJson.contributions.length > 0) {
          contributions = contribJson.contributions;
          const totalObj = contribJson.total ?? {};
          totalContributions =
            typeof totalObj.lastYear === 'number'
              ? totalObj.lastYear
              : contributions.reduce((acc, d) => acc + (d.count || 0), 0);
        } else {
          heatmapUnavailable = true;
        }
      }
    } catch {
      heatmapUnavailable = true;
    }

    const comparison = compareSkillsAndProjects(resume, repos, aggregatedLanguages);
    const result: GitHubVerificationResult = {
      status: 'verified',
      username,
      profileUrl,
      user,
      repos,
      contributions,
      totalContributions,
      heatmapUnavailable,
      ...comparison,
      privateRepoNote: PRIVATE_REPO_NOTE,
      errorMessage: null,
      fetchedAt: new Date().toISOString(),
    };

    try {
      localStorage.setItem(cacheKey, JSON.stringify({ cachedAt: Date.now(), data: result }));
    } catch {
      // Ignore storage quota issues
    }

    return result;
  } catch (err) {
    return {
      status: 'error',
      username,
      profileUrl,
      user: null,
      repos: [],
      aggregatedLanguages: {},
      contributions: [],
      totalContributions: 0,
      heatmapUnavailable: true,
      evidenceStatus: 'No public evidence',
      coveragePercent: 0,
      technicalSkillCount: 0,
      verifiedTechnicalCount: 0,
      skillChecks: [],
      skillMatches: [],
      skillMismatches: [],
      projectMatches: [],
      projectMismatches: [],
      privateRepoNote: PRIVATE_REPO_NOTE,
      errorMessage: err instanceof Error ? err.message : 'Unable to fetch GitHub profile.',
      fetchedAt: null,
    };
  }
}
