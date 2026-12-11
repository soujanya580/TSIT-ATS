import { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Download,
  Eye,
  Filter,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  ALL_DEPARTMENTS,
  ALL_LOCATIONS,
  ALL_WORK_MODES,
  HIRING_COMPANIES,
} from '../data/companies';
import { downloadJdPdf } from '../lib/pdfExport';
import {
  CompanyInfo,
  CompanyMatchResult,
  JobDescription,
  ParsedResume,
  WorkMode,
} from '../types/ats';
import { CompanyLogo } from './CompanyLogo';
import { JdPreviewDrawer } from './JdPreviewDrawer';

interface MyMatchesPageProps {
  resume: ParsedResume | null;
  matches: CompanyMatchResult[];
  aiOverallSummary: string | null;
  loadingAiReasons: boolean;
  appliedKeys: Set<string>;
  onApply: (company: CompanyInfo, jd: JobDescription, matchScore: number) => void;
  onTriggerUploadResume: () => void;
  onNotifyToast?: (msg: string) => void;
}

type SortKey = 'score_desc' | 'company_asc' | 'role_asc';

export function MyMatchesPage({
  resume,
  matches,
  aiOverallSummary,
  loadingAiReasons,
  appliedKeys,
  onApply,
  onTriggerUploadResume,
  onNotifyToast,
}: MyMatchesPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [locationFilter, setLocationFilter] = useState('All');
  const [workModeFilter, setWorkModeFilter] = useState<'All' | WorkMode>('All');
  const [minScore, setMinScore] = useState(0);
  const [matchedOnly, setMatchedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('score_desc');
  const [drawerTarget, setDrawerTarget] = useState<{
    company: CompanyInfo;
    jd: JobDescription;
    match: CompanyMatchResult;
  } | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const resumeKeywordSet = useMemo(
    () =>
      new Set([...(resume?.skills || []), ...(resume?.keywords || [])].map((s) => s.toLowerCase())),
    [resume?.keywords, resume?.skills]
  );

  // Best-fit companies: top 3 unique companies ranked by highest-scoring role
  const bestFitCompanies = useMemo(() => {
    const byCompany = new Map<string, CompanyMatchResult>();
    for (const m of matches) {
      const prev = byCompany.get(m.company.id);
      if (!prev || m.score > prev.score) {
        byCompany.set(m.company.id, m);
      }
    }
    return Array.from(byCompany.values())
      .sort((a, b) => b.score - a.score || a.company.name.localeCompare(b.company.name))
      .slice(0, 3);
  }, [matches]);

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = matches.filter((m) => {
      if (companyFilter !== 'All' && m.company.id !== companyFilter) return false;
      if (departmentFilter !== 'All' && m.bestJd.department !== departmentFilter) return false;
      if (locationFilter !== 'All' && m.bestJd.location !== locationFilter) return false;
      if (workModeFilter !== 'All' && (m.bestJd.workMode || 'Hybrid') !== workModeFilter) return false;
      if (m.score < minScore) return false;
      if (matchedOnly && !m.matched) return false;
      if (q) {
        const hit =
          m.company.name.toLowerCase().includes(q) ||
          m.bestJd.title.toLowerCase().includes(q) ||
          m.bestJd.department.toLowerCase().includes(q) ||
          m.matchedSkills.some((s) => s.toLowerCase().includes(q)) ||
          m.missingSkills.some((s) => s.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'company_asc') {
        return a.company.name.localeCompare(b.company.name) || b.score - a.score;
      }
      if (sortBy === 'role_asc') {
        return a.bestJd.title.localeCompare(b.bestJd.title) || b.score - a.score;
      }
      return (
        b.score - a.score ||
        a.company.name.localeCompare(b.company.name) ||
        a.bestJd.title.localeCompare(b.bestJd.title)
      );
    });
    return list;
  }, [
    companyFilter,
    departmentFilter,
    locationFilter,
    matchedOnly,
    matches,
    minScore,
    searchQuery,
    sortBy,
    workModeFilter,
  ]);

  const handleDownloadPdf = (company: CompanyInfo, jd: JobDescription) => {
    const key = `${company.id}::${jd.id}`;
    setDownloadingKey(key);
    try {
      downloadJdPdf(company, jd);
      onNotifyToast?.(`Downloaded JD PDF for ${company.name} — ${jd.title}.`);
    } finally {
      window.setTimeout(() => setDownloadingKey(null), 350);
    }
  };

  if (!resume) {
    return (
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-8 sm:p-10 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-[#182132] border border-[#222d40] flex items-center justify-center mx-auto text-[#14b8a6]">
          <Sparkles className="w-6 h-6" />
        </div>
        <div className="max-w-lg mx-auto space-y-2">
          <h1 className="text-xl font-bold text-white">My matches across 10 hiring companies</h1>
          <p className="text-xs sm:text-sm text-[#94a3b8] leading-relaxed">
            Upload your real resume to score your fit across all 31 open roles at TSIT Digital, Ofofo, Zoho, Infosys, Capgemini, Flipkart, Wipro, Bosch, Cognizant, and Clayworks — including skill-gap learning paths.
          </p>
        </div>
        <button
          type="button"
          onClick={onTriggerUploadResume}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] inline-flex items-center gap-2 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          Upload resume
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="bg-[#111824]/95 border border-[#222d40] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-white">
              My matches ({matches.length} roles across 10 companies)
            </h1>
            <p className="text-xs text-[#94a3b8] mt-0.5">
              Scored strictly against your real parsed resume skills, years of experience, and role alignment. Click any row to inspect the full JD and suggested learning path.
            </p>
          </div>
          {loadingAiReasons && (
            <span className="text-xs text-[#14b8a6] flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Enriching AI reasons...
            </span>
          )}
        </div>

        {aiOverallSummary && (
          <p className="text-xs text-slate-200 bg-[#0b0f17]/75 border border-[#222d40] rounded-xl p-3.5 leading-relaxed">
            <strong className="text-[#14b8a6]">Overall AI Summary:</strong> {aiOverallSummary}
          </p>
        )}
      </section>

      {/* Best Fit Companies (Top 3) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">Best fit companies</h2>
          <span className="text-xs text-[#94a3b8]">Top 3 employers by highest role match</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {bestFitCompanies.map((item, idx) => (
            <div
              key={item.company.id}
              className="bg-[#111824] border border-[#222d40] hover:border-[#14b8a6]/60 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CompanyLogo company={item.company} size="md" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#14b8a6]">
                        #{idx + 1} Best Fit
                      </div>
                      <h3 className="text-sm font-bold text-white truncate">{item.company.name}</h3>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-lg font-mono font-bold tabular-nums ${
                        item.matched ? 'text-emerald-300' : 'text-[#14b8a6]'
                      }`}
                    >
                      {item.score}%
                    </div>
                    <div className="text-[11px] text-[#94a3b8] tabular-nums">
                      Min {item.bestJd.minMatchScore}%
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-white">{item.bestJd.title}</div>
                  <div className="text-[11px] text-[#94a3b8] mt-0.5">
                    {item.bestJd.department} · {item.bestJd.location} · {item.bestJd.workMode || 'Hybrid'}
                  </div>
                </div>

                <div className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                  {item.aiReason ||
                    `${item.matchedSkills.length}/${item.bestJd.requiredSkills.length} required skills matched.`}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  setDrawerTarget({ company: item.company, jd: item.bestJd, match: item })
                }
                className="w-full py-2 px-3 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#14b8a6]" />
                Preview JD &amp; Learning Path
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Filters & Full 31-Role Table */}
      <section className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Filter className="w-4 h-4 text-[#14b8a6]" />
            All Open Role Matches ({filteredMatches.length} of {matches.length})
          </div>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCompanyFilter('All');
              setDepartmentFilter('All');
              setLocationFilter('All');
              setWorkModeFilter('All');
              setMinScore(0);
              setMatchedOnly(false);
              setSortBy('score_desc');
            }}
            className="text-xs text-[#14b8a6] hover:underline cursor-pointer"
          >
            Reset filters
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search role, company, or skill..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0b0f17] border border-[#222d40] text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
            />
          </div>

          <select
            aria-label="Filter by company"
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
          >
            <option value="All">All companies (10)</option>
            {HIRING_COMPANIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.jds.length} roles)
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
          >
            <option value="All">All departments</option>
            {ALL_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort matches"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
          >
            <option value="score_desc">Sort: Score high-low</option>
            <option value="company_asc">Sort: Company (A-Z)</option>
            <option value="role_asc">Sort: Role (A-Z)</option>
          </select>

          <select
            aria-label="Filter by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
          >
            <option value="All">All locations</option>
            {ALL_LOCATIONS.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by work mode"
            value={workModeFilter}
            onChange={(e) => setWorkModeFilter(e.target.value as 'All' | WorkMode)}
            className="rounded-lg bg-[#0b0f17] border border-[#222d40] px-3 py-2 text-white"
          >
            <option value="All">All work modes</option>
            {ALL_WORK_MODES.map((wm) => (
              <option key={wm} value={wm}>
                {wm}
              </option>
            ))}
          </select>

          <div className="bg-[#0b0f17] border border-[#222d40] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-[#94a3b8] whitespace-nowrap">Min score:</span>
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="flex-1 accent-[#14b8a6]"
            />
            <span className="font-mono tabular-nums text-white font-semibold w-8 text-right">
              {minScore}%
            </span>
          </div>

          <label className="bg-[#0b0f17] border border-[#222d40] rounded-lg px-3 py-2 flex items-center gap-2 text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={matchedOnly}
              onChange={(e) => setMatchedOnly(e.target.checked)}
              className="rounded border-[#222d40] bg-[#182132] text-[#14b8a6]"
            />
            <span>Matched only (meets threshold)</span>
          </label>
        </div>

        {filteredMatches.length === 0 ? (
          <div className="border border-dashed border-[#222d40] rounded-xl p-8 text-center text-xs text-[#94a3b8]">
            No roles match your active filter criteria. Reset filters to view all {matches.length} roles.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#222d40] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                <tr>
                  <th className="py-3 px-4 font-medium">Company &amp; Role</th>
                  <th className="py-3 px-4 font-medium">Department &amp; Location</th>
                  <th className="py-3 px-4 font-medium">Score / Threshold</th>
                  <th className="py-3 px-4 font-medium">Matched &amp; Missing Skills</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d40]/60">
                {filteredMatches.map((m) => {
                  const key = `${m.company.id}::${m.bestJd.id}`;
                  const threshold = m.bestJd.minMatchScore ?? m.company.minMatchScore;
                  const alreadyApplied = appliedKeys.has(key);
                  const isPdfLoading = downloadingKey === key;

                  return (
                    <tr
                      key={key}
                      onClick={() =>
                        setDrawerTarget({ company: m.company, jd: m.bestJd, match: m })
                      }
                      className="hover:bg-[#182132]/50 align-top cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <CompanyLogo company={m.company} size="sm" />
                          <div>
                            <div className="text-[11px] font-semibold text-[#14b8a6]">
                              {m.company.name}
                            </div>
                            <div className="font-semibold text-white">{m.bestJd.title}</div>
                            <div className="text-[11px] text-[#94a3b8]">
                              {m.bestJd.experienceRange} · {m.bestJd.employmentType}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{m.bestJd.department}</div>
                        <div className="text-[11px] text-[#94a3b8] mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#14b8a6]" />
                          {m.bestJd.location} · {m.bestJd.workMode || 'Hybrid'}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-bold text-[#14b8a6]">
                          {m.score}%
                        </div>
                        <div className="text-[11px] text-[#94a3b8] tabular-nums">
                          Min: {threshold}%
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            m.matched ? 'text-emerald-300' : 'text-amber-300'
                          }`}
                        >
                          {m.matched ? 'Matched' : 'Skill gap'}
                        </div>
                      </td>

                      <td className="py-3 px-4 space-y-1.5 min-w-[200px]">
                        <div className="flex flex-wrap gap-1">
                          {m.matchedSkills.length > 0 ? (
                            m.matchedSkills.map((sk) => {
                              const exactHit = resumeKeywordSet.has(sk.toLowerCase());
                              return (
                                <span
                                  key={sk}
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                                    exactHit
                                      ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                                      : 'bg-emerald-500/10 text-emerald-300'
                                  }`}
                                >
                                  {sk}
                                </span>
                              );
                            })
                          ) : (
                            <span className="text-[#94a3b8]">No matched skills</span>
                          )}
                        </div>
                        {m.missingSkills.length > 0 && (
                          <div className="text-[11px] text-[#94a3b8]">
                            Missing: {m.missingSkills.join(', ')}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-300 max-w-xs leading-relaxed">
                        {m.aiReason ||
                          `${m.matchedSkills.length}/${m.bestJd.requiredSkills.length} required skills matched; ${m.yearsScore}% experience fit.`}
                      </td>

                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setDrawerTarget({ company: m.company, jd: m.bestJd, match: m })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#14b8a6]" />
                            JD
                          </button>

                          <button
                            type="button"
                            disabled={isPdfLoading}
                            onClick={() => handleDownloadPdf(m.company, m.bestJd)}
                            className="p-1.5 rounded-lg bg-[#0b0f17] hover:bg-[#182132] border border-[#222d40] text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                            title="Download JD PDF"
                            aria-label={`Download ${m.company.name} ${m.bestJd.title} JD PDF`}
                          >
                            {isPdfLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14b8a6]" />
                            ) : (
                              <Download className="w-3.5 h-3.5 text-[#14b8a6]" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={alreadyApplied}
                            onClick={() => onApply(m.company, m.bestJd, m.score)}
                            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {alreadyApplied ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Applied
                              </>
                            ) : (
                              <>
                                <Briefcase className="w-3.5 h-3.5" />
                                Apply
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {drawerTarget && (
        <JdPreviewDrawer
          company={drawerTarget.company}
          jd={drawerTarget.jd}
          resume={resume}
          match={drawerTarget.match}
          alreadyApplied={appliedKeys.has(`${drawerTarget.company.id}::${drawerTarget.jd.id}`)}
          onClose={() => setDrawerTarget(null)}
          onApply={onApply}
          onTriggerUploadResume={onTriggerUploadResume}
          onNotifyToast={onNotifyToast}
        />
      )}
    </div>
  );
}
