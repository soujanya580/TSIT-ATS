import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { safeParseJsonResponse } from './utils';

export interface ConvexConnectionState {
  checked: boolean;
  connected: boolean;
  reason?: string;
}

const ConvexAvailabilityContext = createContext<boolean>(false);

export function useHasConvexProvider(): boolean {
  return useContext(ConvexAvailabilityContext);
}

export const convexRefs = {
  publicStats: makeFunctionReference<
    'query',
    Record<string, never>,
    {
      companies: number;
      approvedClients: number;
      resumesUploaded: number;
      registeredCandidates: number;
    }
  >('ats:publicStats'),
  adminExists: makeFunctionReference<'query', Record<string, never>, boolean>('ats:adminExists'),
  adminGetTableCounts: makeFunctionReference<
    'query',
    { serviceKey?: string; callerAuthId?: string },
    Record<string, number>
  >('ats:adminGetTableCounts'),
  adminGetTableRows: makeFunctionReference<
    'query',
    { serviceKey?: string; callerAuthId?: string; table: string },
    Array<Record<string, unknown>>
  >('ats:adminGetTableRows'),
  getUserMyData: makeFunctionReference<
    'query',
    { authId: string },
    {
      applications: Array<Record<string, unknown>>;
      matches: Array<Record<string, unknown>>;
      interviews: Array<Record<string, unknown>>;
      verification: Array<Record<string, unknown>>;
      aiDecisions?: Array<Record<string, unknown>>;
    }
  >('ats:getUserMyData'),
};

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatIstDisplay(rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined || rawValue === '') return '—';
  const d =
    typeof rawValue === 'number'
      ? new Date(rawValue)
      : rawValue instanceof Date
      ? rawValue
      : new Date(String(rawValue));
  if (Number.isNaN(d.getTime())) return String(rawValue);
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const rawHour =
      map.hour === '0' || map.hour === '00' ? '12' : (map.hour || '12').padStart(2, '0');
    const minute = (map.minute || '00').padStart(2, '0');
    const dayPeriod = (map.dayPeriod || '').toUpperCase();
    const weekday = map.weekday ? `${map.weekday}, ` : '';
    return `${weekday}${map.day} ${map.month} ${map.year}, ${rawHour}:${minute} ${dayPeriod}`.trim();
  } catch {
    return String(rawValue);
  }
}

export function ConvexClientWrapper({ children }: { children: ReactNode }) {
  const clientUrl = (import.meta.env.VITE_CONVEX_URL || '').trim();
  const client = useMemo(() => {
    if (!isValidHttpUrl(clientUrl)) return null;
    try {
      return new ConvexReactClient(clientUrl);
    } catch {
      return null;
    }
  }, [clientUrl]);

  if (!client) {
    return createElement(
      ConvexAvailabilityContext.Provider,
      { value: false },
      children
    );
  }

  return createElement(
    ConvexAvailabilityContext.Provider,
    { value: true },
    createElement(ConvexProvider, { client, children })
  );
}

export async function checkConvexConnection(): Promise<ConvexConnectionState> {
  const clientUrl = (import.meta.env.VITE_CONVEX_URL || '').trim();
  if (!clientUrl) {
    return {
      checked: true,
      connected: false,
      reason: 'VITE_CONVEX_URL is not configured.',
    };
  }
  if (!isValidHttpUrl(clientUrl)) {
    return {
      checked: true,
      connected: false,
      reason: `Invalid VITE_CONVEX_URL "${clientUrl}". Must start with https:// or http://.`,
    };
  }

  try {
    const res = await fetch('/api/convex/health', { credentials: 'include' });
    if (!res.ok) {
      return {
        checked: true,
        connected: false,
        reason: 'Convex health endpoint failed.',
      };
    }
    const parsed = await safeParseJsonResponse<{ connected?: boolean; reason?: string }>(res);
    if (!parsed.ok) {
      return {
        checked: true,
        connected: false,
        reason: parsed.error,
      };
    }
    return {
      checked: true,
      connected: Boolean(parsed.data.connected),
      reason: parsed.data.reason,
    };
  } catch {
    return {
      checked: true,
      connected: false,
      reason: 'Convex server is unreachable.',
    };
  }
}

export function useConvexConnectionStatus(): ConvexConnectionState {
  const [state, setState] = useState<ConvexConnectionState>(() => {
    const clientUrl = (import.meta.env.VITE_CONVEX_URL || '').trim();
    if (!clientUrl) {
      return { checked: true, connected: false, reason: 'VITE_CONVEX_URL is missing.' };
    }
    if (!isValidHttpUrl(clientUrl)) {
      return {
        checked: true,
        connected: false,
        reason: `Invalid VITE_CONVEX_URL "${clientUrl}".`,
      };
    }
    return { checked: false, connected: false };
  });

  useEffect(() => {
    let cancelled = false;
    checkConvexConnection().then((next) => {
      if (!cancelled) setState(next);
    });
    const timer = window.setInterval(() => {
      checkConvexConnection().then((next) => {
        if (!cancelled) setState(next);
      });
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return state;
}
