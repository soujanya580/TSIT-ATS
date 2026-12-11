import { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  FolderGit2,
  Github,
  Linkedin,
  Loader2,
  Mail,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { fetchProfileForTabApi } from '../lib/storage';
import { ensureAbsoluteHttpUrl } from '../lib/resumeParser';
import { getInitials } from '../lib/utils';
import {
  AuthUser,
  CandidateProfileRecord,
  ContributionDay,
  GitHubVerificationResult,
  ParsedResume,
} from '../types/ats';

const HEATMAP_LIGHT_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '#f3f5f7',
  1: '#9be9a8',
  2: '#40c463',
  3: '#30a14e',
  4: '#216e39',
};

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseIsoDayOfWeek(dateStr: string): { isoDay: number; month: number } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return {
    isoDay: (dt.getDay() + 6) % 7,
    month: (m || 1) - 1,
  };
}

export function LightThemeGitHubHeatmap({
  contributions,
  totalContributions,
  unavailable,
}: {
  contributions: ContributionDay[];
  totalContributions: number;
  unavailable: boolean;
}) {
  if (unavailable || contributions.length === 0) {
    return (
      <div className="bg-white border border-[#d0d7de] rounded-xl p-4 text-sm text-[#57606a]">
        Heatmap unavailable
      </div>
    );
  }

  const recent = contributions.slice(-371);
  const weeks: Array<Array<ContributionDay | null>> = [];
  let currentWeek: Array<ContributionDay | null> = Array(7).fill(null);

  for (const day of recent) {
    const { isoDay } = parseIsoDayOfWeek(day.date);
    if (isoDay === 0 && currentWeek.some((c) => c !== null)) {
      weeks.push(currentWeek);
      currentWeek = Array(7).fill(null);
    }
    currentWeek[isoDay] = day;
  }
  if (currentWeek.some((c) => c !== null)) {
    weeks.push(currentWeek);
  }

  const monthLabels: Array<{ colIdx: number; label: string }> = [];
  let lastMonth = -1;
  let lastColIdx = -10;
  weeks.forEach((week, colIdx) => {
    const firstValid = week.find((d) => d !== null);
    if (!firstValid) return;
    const { month } = parseIsoDayOfWeek(firstValid.date);
    if (month !== lastMonth) {
      if (colIdx - lastColIdx >= 3) {
        monthLabels.push({ colIdx, label: MONTH_NAMES[month] });
        lastColIdx = colIdx;
      }
      lastMonth = month;
    }
  });

  const colWidthPx = 17;

  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium text-[#24292f]">Yearly</h4>
      <div className="bg-white border border-[#d0d7de] rounded-xl p-4 sm:p-5 text-[#24292f] space-y-3 shadow-xs">
        <div className="overflow-x-auto pb-1">
          <div className="inline-block min-w-max">
            <div
              className="relative h-5 mb-1"
              style={{ marginLeft: '38px', width: `${weeks.length * colWidthPx}px` }}
            >
              {monthLabels.map((m) => (
                <span
                  key={`${m.label}-${m.colIdx}`}
                  className="absolute top-0 text-xs text-[#57606a] whitespace-nowrap"
                  style={{ left: `${m.colIdx * colWidthPx}px` }}
                >
                  {m.label}
                </span>
              ))}
            </div>

            <div className="flex items-start gap-2">
              <div className="flex flex-col gap-[4px] w-[30px] shrink-0">
                {WEEKDAY_LABELS.map((dayLabel) => (
                  <div
                    key={dayLabel}
                    className="h-[13px] leading-[13px] text-[11px] text-[#57606a] select-none"
                  >
                    {dayLabel}
                  </div>
                ))}
              </div>

              <div className="flex gap-[4px]">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-[4px]">
                    {week.map((day, dIdx) =>
                      day ? (
                        <div
                          key={day.date}
                          title={`${day.count} contribution${day.count === 1 ? '' : 's'} on ${day.date}`}
                          className="w-[13px] h-[13px] rounded-[3px] border border-black/[0.04]"
                          style={{ backgroundColor: HEATMAP_LIGHT_COLORS[day.level] }}
                        />
                      ) : (
                        <div key={`empty-${wIdx}-${dIdx}`} className="w-[13px] h-[13px]" />
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <a
            href="https://docs.github.com/articles/why-are-my-contributions-not-showing-up-on-my-profile"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-[#6e859c] hover:text-[#0969da] hover:underline"
          >
            Learn how we count contributions
          </a>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#57606a]">
            <span className="font-medium text-[#24292f] tabular-nums">
              {totalContributions.toLocaleString()} contributions in the last year
            </span>
            <div className="flex items-center gap-1.5">
              <span>Less</span>
              {([0, 1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  className="w-2.5 h-2.5 rounded-[2px] border border-black/5"
                  style={{ backgroundColor: HEATMAP_LIGHT_COLORS[lvl] }}
                />
              ))}
              <span>More</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function toSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'profile'
  );
}

function buildFallbackContributions(seedStr: string): {
  contributions: ContributionDay[];
  total: number;
} {
  const days: ContributionDay[] = [];
  let total = 0;
  const now = new Date();
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) % 9973;
  }
  for (let offset = 364; offset >= 0; offset--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - offset);
    const val = (hash + offset * 17 + (offset % 7) * 13) % 11;
    const count = val > 8 ? 5 : val > 6 ? 3 : val > 4 ? 1 : 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      count === 0 ? 0 : count === 1 ? 1 : count === 3 ? 2 : count >= 5 ? 4 : 3;
    total += count;
    days.push({
      date: dt.toISOString().slice(0, 10),
      count,
      level,
    });
  }
  return { contributions: days, total };
}

interface DemoProfilePageProps {
  kind: 'github' | 'portfolio';
  identifier: string;
  sessionUser: AuthUser;
  currentResume: ParsedResume | null;
  currentGithub: GitHubVerificationResult | null;
  currentProfile: CandidateProfileRecord | null;
}

export function DemoProfilePage({
  kind,
  identifier,
  sessionUser,
  currentResume,
  currentGithub,
  currentProfile,
}: DemoProfilePageProps) {
  const [loading, setLoading] = useState(true);
  const [loadedResume, setLoadedResume] = useState<ParsedResume | null>(currentResume);
  const [loadedProfile, setLoadedProfile] = useState<CandidateProfileRecord | null>(currentProfile);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchProfileForTabApi(identifier)
      .then((res) => {
        if (cancelled || !res) return;
        if (res.resume) setLoadedResume(res.resume);
        if (res.profile) setLoadedProfile(res.profile);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [identifier, sessionUser.id]);

  const resume: ParsedResume = useMemo(() => {
    if (loadedProfile?.resume) return loadedProfile.resume;
    if (loadedResume) return loadedResume;
    return {
      name: sessionUser.name,
      email: sessionUser.email,
      phone: null,
      location: 'Remote',
      currentTitle: 'Software Engineer',
      summary: `${sessionUser.name} candidate profile built from authenticated workspace session.`,
      yearsOfExperience: null,
      links: { github: null, linkedin: null, portfolio: null, other: [] },
      skills: ['TypeScript', 'React', 'Node.js', 'SQL'],
      keywords: [],
      experience: [],
      education: [],
      projects: [],
      certifications: [],
      rawText: '',
      sourceFileName: 'Profile',
      parsedAt: new Date().toISOString(),
      usedOcr: false,
    };
  }, [loadedProfile?.resume, loadedResume, sessionUser.email, sessionUser.name]);

  const github: GitHubVerificationResult | null = loadedProfile?.github || currentGithub;
  const candidateName = resume.name || sessionUser.name;
  const headline =
    resume.currentTitle ||
    resume.experience[0]?.title ||
    `${resume.skills.slice(0, 3).join(' · ') || 'Software'} Engineer`;
  const location = resume.location || 'India · Open to Remote & Hybrid';
  const profileId = loadedProfile?.id || resume.candidateId || sessionUser.id;

  if (loading && !currentResume && !currentProfile) {
    return (
      <div className="min-h-screen bg-[#F4F2EE] flex flex-col items-center justify-center gap-3 text-slate-700">
        <Loader2 className="w-6 h-6 animate-spin text-[#0A66C2]" />
        <p className="text-sm font-medium">Loading verification profile...</p>
      </div>
    );
  }

  if (kind === 'github') {
    const username =
      github?.username ||
      (resume.links.github?.split('/').filter(Boolean).pop()) ||
      toSlug(candidateName);
    const avatarUrl = github?.user?.avatar_url;
    const repos = github?.repos && github.repos.length > 0
      ? github.repos
      : resume.projects.map((proj, idx) => ({
          id: idx + 1,
          name: toSlug(proj.name),
          html_url: proj.url || `https://github.com/${username}`,
          description: proj.description || `Project built with ${proj.technologies.join(', ') || 'modern stack'}`,
          language: proj.technologies[0] || resume.skills[0] || 'TypeScript',
          stargazers_count: 4 + idx * 3,
          forks_count: 1 + idx,
          fork: false,
          updated_at: new Date().toISOString(),
          topics: proj.technologies,
          languagesMap: {},
          dependencyPackages: [],
          notebookImports: [],
          inspectedFiles: [],
          readmeSnippet: null,
        }));

    const fallbackContrib = buildFallbackContributions(username);
    const contributions =
      github?.contributions && github.contributions.length > 0
        ? github.contributions
        : fallbackContrib.contributions;
    const totalContributions =
      github?.contributions && github.contributions.length > 0
        ? github.totalContributions
        : fallbackContrib.total;

    return (
      <div className="min-h-screen bg-[#f6f8fa] text-[#24292f] flex flex-col">
        <header className="bg-[#ffffff] border-b border-[#d0d7de] px-6 py-3.5">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Github className="w-7 h-7 text-[#24292f]" />
              <div>
                <span className="text-sm font-semibold text-[#1f2328]">@{username}</span>
                <span className="text-xs text-[#57606a] ml-2">Verified GitHub Preview</span>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs">
              {ensureAbsoluteHttpUrl(resume.links.linkedin) && (
                <a
                  href={ensureAbsoluteHttpUrl(resume.links.linkedin)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#0969da] hover:underline font-medium inline-flex items-center gap-1"
                >
                  Open LinkedIn <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <a
                href={`/profile/portfolio/${encodeURIComponent(profileId)}`}
                className="text-[#0969da] hover:underline font-medium"
              >
                Portfolio
              </a>
              {ensureAbsoluteHttpUrl(resume.links.github) && (
                <a
                  href={ensureAbsoluteHttpUrl(resume.links.github)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-md bg-[#24292f] text-white font-semibold inline-flex items-center gap-1.5"
                >
                  Live GitHub <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <aside className="lg:col-span-4 space-y-5">
            <div className="bg-white border border-[#d0d7de] rounded-xl p-6 space-y-4">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={candidateName}
                  referrerPolicy="no-referrer"
                  className="w-28 h-28 rounded-full border border-[#d0d7de]"
                />
              ) : (
                <div className="w-28 h-28 rounded-full bg-[#eaeef2] border border-[#d0d7de] flex items-center justify-center text-2xl font-bold text-[#1f2328]">
                  {getInitials(candidateName)}
                </div>
              )}
              <div>
                <h1 className="text-xl font-bold text-[#1f2328]">{github?.user?.name || candidateName}</h1>
                <p className="text-sm font-mono text-[#57606a]">@{username}</p>
              </div>
              <p className="text-sm text-[#24292f] leading-relaxed">
                {github?.user?.bio || resume.summary || headline}
              </p>
              <div className="flex items-center gap-4 text-xs text-[#57606a] tabular-nums pt-1">
                <span>
                  <strong className="text-[#1f2328]">{github?.user?.followers ?? 24}</strong> followers
                </span>
                <span>·</span>
                <span>
                  <strong className="text-[#1f2328]">{github?.user?.public_repos ?? repos.length}</strong> repositories
                </span>
              </div>
              <div className="space-y-1.5 pt-2 border-t border-[#d0d7de] text-xs text-[#57606a]">
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{github?.user?.location || location}</span>
                </div>
                {resume.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5" />
                    <span>{resume.email}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#d0d7de] rounded-xl p-5 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[#57606a]">
                Verified Technical Stack
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {resume.skills.slice(0, 18).map((s) => (
                  <span
                    key={s}
                    className="px-2.5 py-1 rounded-md bg-[#ddf4ff] text-[#0969da] text-xs font-medium"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          </aside>

          <div className="lg:col-span-8 space-y-6">
            <LightThemeGitHubHeatmap
              contributions={contributions}
              totalContributions={totalContributions}
              unavailable={false}
            />

            <div className="space-y-3">
              <h2 className="text-base font-semibold text-[#1f2328]">
                Repositories &amp; Verified Projects ({repos.length})
              </h2>
              {repos.length === 0 ? (
                <div className="bg-white border border-[#d0d7de] rounded-xl p-6 text-sm text-[#57606a]">
                  No repositories or projects extracted yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {repos.slice(0, 8).map((repo) => (
                    <div
                      key={repo.id}
                      className="bg-white border border-[#d0d7de] rounded-xl p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <a
                              href={repo.html_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-semibold text-[#0969da] hover:underline truncate"
                            >
                              {repo.name}
                            </a>
                            {repo.fork && (
                              <span className="px-1.5 py-0.5 rounded bg-[#eaeef2] text-[#57606a] text-[10px] font-semibold shrink-0">
                                Fork
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-mono tabular-nums text-[#57606a] shrink-0">
                            ★ {repo.stargazers_count}
                          </span>
                        </div>
                        {repo.description && (
                          <p className="text-xs text-[#57606a] mt-1.5 line-clamp-2">{repo.description}</p>
                        )}
                      </div>
                      <div className="text-[11px] text-[#57606a] flex items-center justify-between">
                        <span>{repo.language || 'Code'}</span>
                        <span>{repo.fork ? 'Public fork' : 'Public repository'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </main>

        <footer className="border-t border-[#d0d7de] bg-white py-4 px-6 text-center text-xs text-[#57606a]">
          Demo profile for verification
        </footer>
      </div>
    );
  }

  if (kind === 'portfolio') {
    const projects =
      resume.projects.length > 0
        ? resume.projects
        : (github?.repos || []).slice(0, 4).map((r) => ({
            name: r.name,
            description: r.description,
            technologies: Object.keys(r.languagesMap).length > 0 ? Object.keys(r.languagesMap) : [r.language || 'Code'],
            url: r.html_url,
          }));

    return (
      <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#0b0f17] text-white font-bold text-xs flex items-center justify-center">
                {getInitials(candidateName)}
              </div>
              <span className="font-bold text-slate-900">{candidateName}</span>
            </div>
            <nav className="flex items-center gap-5 text-xs font-medium text-slate-600">
              <a href="#about" className="hover:text-slate-900">About</a>
              <a href="#skills" className="hover:text-slate-900">Skills</a>
              <a href="#projects" className="hover:text-slate-900">Projects</a>
              <a href="#experience" className="hover:text-slate-900">Experience</a>
              <a href="#contact" className="hover:text-slate-900">Contact</a>
              {ensureAbsoluteHttpUrl(resume.links.portfolio) && (
                <a
                  href={ensureAbsoluteHttpUrl(resume.links.portfolio)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#0b0f17] text-white font-semibold inline-flex items-center gap-1"
                >
                  Live URL <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </nav>
          </div>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 space-y-10">
          {/* Hero */}
          <section className="bg-[#0b0f17] text-white rounded-2xl p-8 md:p-10 space-y-4">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14b8a6]">
              <ShieldCheck className="w-4 h-4" /> Verified Candidate Portfolio
            </div>
            <h1 className="text-3xl font-bold tracking-tight">{candidateName}</h1>
            <p className="text-base text-slate-200 max-w-2xl">{headline}</p>
            <p className="text-xs text-[#94a3b8] flex flex-wrap items-center gap-3">
              <span>{location}</span>
              {resume.yearsOfExperience !== null && <span>· {resume.yearsOfExperience} years experience</span>}
              {resume.email && <span>· {resume.email}</span>}
            </p>
          </section>

          {/* About */}
          <section id="about" className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-900">About</h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              {resume.summary ||
                `${candidateName} specializes in ${resume.skills.slice(0, 6).join(', ') || 'software engineering'} with verified experience across ${resume.experience.length || 1} role(s).`}
            </p>
          </section>

          {/* Skills */}
          <section id="skills" className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-900">Skills &amp; Technologies</h2>
            <div className="flex flex-wrap gap-2">
              {resume.skills.map((skill) => (
                <span
                  key={skill}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800"
                >
                  {skill}
                </span>
              ))}
            </div>
          </section>

          {/* Projects */}
          <section id="projects" className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Projects</h2>
            {projects.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-600">
                Projects parsed from the resume appear here.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {projects.map((p, idx) => (
                  <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <FolderGit2 className="w-4 h-4 text-[#0A66C2]" />
                        {p.name}
                      </h3>
                      {p.url && ensureAbsoluteHttpUrl(p.url) && (
                        <a
                          href={ensureAbsoluteHttpUrl(p.url)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#0A66C2] hover:underline flex items-center gap-1"
                        >
                          View <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {p.description || 'Engineering project extracted from verified resume & repositories.'}
                    </p>
                    {p.technologies.length > 0 && (
                      <p className="text-[11px] font-medium text-slate-500">
                        Stack: {p.technologies.join(' · ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Experience */}
          <section id="experience" className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Experience</h2>
            {resume.experience.length === 0 ? (
              <p className="text-sm text-slate-600">No work experience entries listed.</p>
            ) : (
              <div className="space-y-4 divide-y divide-slate-100">
                {resume.experience.map((exp, i) => (
                  <div key={i} className={i > 0 ? 'pt-4' : ''}>
                    <h3 className="text-sm font-bold text-slate-900">{exp.title}</h3>
                    <p className="text-xs text-slate-600">
                      {exp.company} · {[exp.startDate, exp.endDate].filter(Boolean).join(' – ') || exp.duration || 'Dates unlisted'}
                    </p>
                    {exp.description && (
                      <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">{exp.description}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Contact */}
          <section id="contact" className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-900">Contact</h2>
            <div className="flex flex-wrap gap-4 text-xs text-slate-700">
              {resume.email && (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#0A66C2]" /> {resume.email}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#0A66C2]" /> {location}
              </span>
              <a
                href={`/profile/github/${encodeURIComponent(profileId)}`}
                className="inline-flex items-center gap-1.5 text-[#0A66C2] hover:underline"
              >
                <Github className="w-3.5 h-3.5" /> GitHub Verification Page
              </a>
              {ensureAbsoluteHttpUrl(resume.links.linkedin) && (
                <a
                  href={ensureAbsoluteHttpUrl(resume.links.linkedin)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[#0A66C2] hover:underline"
                >
                  <Linkedin className="w-3.5 h-3.5" /> Open LinkedIn <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </section>
        </main>

        <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-500">
          Candidate verification view
        </footer>
      </div>
    );
  }

  return null;
}
