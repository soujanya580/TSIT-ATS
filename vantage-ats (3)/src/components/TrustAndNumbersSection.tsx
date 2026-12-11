import { useEffect, useState } from 'react';
import { useQuery } from 'convex/react';
import { FileCheck2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { formatCircleStat } from '../../shared/decisionRules';
import { convexRefs, useHasConvexProvider } from '../lib/convexClient';
import { fetchPublicStatsApi } from '../lib/storage';
import { PublicStatsData } from '../types/ats';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function ConvexPublicStatsBridge({
  onStats,
}: {
  onStats: (stats: PublicStatsData | null) => void;
}) {
  const live = useQuery(convexRefs.publicStats, {});

  useEffect(() => {
    if (live) {
      onStats({
        companies: live.companies,
        approvedClients: live.approvedClients,
        resumesUploaded: live.resumesUploaded,
        registeredCandidates: live.registeredCandidates,
      });
    }
  }, [live, onStats]);

  return null;
}

const TRUST_ITEMS = [
  {
    title: 'Verified profiles',
    description: 'GitHub and LinkedIn details are checked against your resume.',
    icon: ShieldCheck,
  },
  {
    title: 'Private by design',
    description: 'You see only your own data. Nothing is shared without your consent.',
    icon: Lock,
  },
  {
    title: 'Transparent AI',
    description: 'Every score, decision and interview result comes with a reason.',
    icon: FileCheck2,
  },
  {
    title: 'Secure sign-in',
    description: 'Login is compulsory, and access depends on your role.',
    icon: KeyRound,
  },
] as const;

export function TrustAndNumbersSection() {
  const hasConvexProvider = useHasConvexProvider();
  const [liveConvexStats, setLiveConvexStats] = useState<PublicStatsData | null>(null);
  const [apiState, setApiState] = useState<{ connected: boolean; stats: PublicStatsData | null }>({
    connected: false,
    stats: null,
  });

  useEffect(() => {
    let cancelled = false;

    const load = () => {
      fetchPublicStatsApi().then((res) => {
        if (!cancelled) {
          setApiState(res);
        }
      });
    };

    load();
    const timer = window.setInterval(load, REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const stats: PublicStatsData | null = liveConvexStats ?? apiState.stats;

  const numberCards = [
    {
      label: 'Companies hiring on the platform',
      value: stats ? formatCircleStat(stats.companies) : '-',
    },
    {
      label: 'Clients and partners',
      value: stats ? formatCircleStat(stats.approvedClients) : '-',
    },
    {
      label: 'Resumes uploaded',
      value: stats ? formatCircleStat(stats.resumesUploaded) : '-',
    },
    {
      label: 'Candidates registered',
      value: stats ? formatCircleStat(stats.registeredCandidates) : '-',
    },
  ];

  return (
    <section
      aria-label="Platform numbers and trust"
      className="w-full max-w-md mt-3 pt-3 border-t border-[#222d40]/60 space-y-3"
    >
      {hasConvexProvider && <ConvexPublicStatsBridge onStats={setLiveConvexStats} />}

      {/* A) By the numbers — compact static circles */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-tight text-white">By the numbers</h2>
          <span className="text-[10px] text-[#94a3b8]">Live platform counts</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {numberCards.map((item) => (
            <div key={item.label} className="flex flex-col items-center text-center gap-1.5">
              <div className="w-12 h-12 rounded-full border border-[#14b8a6]/40 bg-[#111824] flex items-center justify-center shrink-0">
                <span className="font-mono tabular-nums text-sm font-bold text-white">
                  {item.value}
                </span>
              </div>
              <p className="text-[10px] font-medium text-[#94a3b8] leading-tight max-w-[96px]">
                {item.label}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* B) Why you can trust ATS — compact static grid */}
      <div className="space-y-2 pt-2 border-t border-[#222d40]/50">
        <h2 className="text-xs font-semibold tracking-tight text-white">Why you can trust ATS</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {TRUST_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-2 rounded-xl bg-[#111824]/75 border border-[#222d40]/70 p-2"
              >
                <div className="w-7 h-7 rounded-full border border-[#14b8a6]/40 bg-[#0b0f17] flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-3.5 h-3.5 text-[#14b8a6]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[11px] font-semibold text-white leading-tight">{item.title}</h3>
                  <p className="text-[10px] text-[#94a3b8] leading-snug mt-0.5">{item.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
