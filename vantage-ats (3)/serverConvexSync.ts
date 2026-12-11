import { ConvexHttpClient } from 'convex/browser';

export function formatIstDateTime(isoOrDate?: string | number | Date | null): string {
  if (isoOrDate === null || isoOrDate === undefined || isoOrDate === '') return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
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
    const rawHour = map.hour === '0' || map.hour === '00' ? '12' : (map.hour || '12').padStart(2, '0');
    const minute = (map.minute || '00').padStart(2, '0');
    const dayPeriod = (map.dayPeriod || '').toUpperCase();
    const weekday = map.weekday ? `${map.weekday}, ` : '';
    return `${weekday}${map.day} ${map.month} ${map.year}, ${rawHour}:${minute} ${dayPeriod}`.trim();
  } catch {
    return d.toISOString();
  }
}

export function toTimestampBundle(input?: string | number | Date | null): {
  iso: string;
  ms: number;
  ist: string;
} {
  const d =
    input instanceof Date
      ? input
      : input !== null && input !== undefined && input !== ''
      ? new Date(input)
      : new Date();
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const ms = safeDate.getTime();
  const iso = safeDate.toISOString();
  return {
    iso,
    ms,
    ist: formatIstDateTime(ms),
  };
}

export function maskSensitiveValue(key: string, value: unknown): unknown {
  if (/(password|token|secret|hash|salt|servicekey)/i.test(key)) {
    return '••••••••';
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      item && typeof item === 'object' ? maskSensitiveRecord(item as Record<string, unknown>) : item
    );
  }
  if (value && typeof value === 'object') {
    return maskSensitiveRecord(value as Record<string, unknown>);
  }
  return value;
}

export function maskSensitiveRecord<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = maskSensitiveValue(k, v);
  }
  return out as T;
}

function isValidHttpDeploymentUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getConfiguredConvexUrls(): {
  viteUrl: string;
  serverUrl: string;
  effectiveUrl: string;
  serviceKey: string;
} {
  const viteUrl = (process.env.VITE_CONVEX_URL || '').trim();
  const serverUrl = (process.env.CONVEX_URL || '').trim();
  const effectiveUrl = isValidHttpDeploymentUrl(serverUrl)
    ? serverUrl
    : isValidHttpDeploymentUrl(viteUrl)
    ? viteUrl
    : '';
  const serviceKey = (process.env.SERVICE_KEY || process.env.CONVEX_SERVICE_KEY || '').trim();
  return {
    viteUrl,
    serverUrl,
    effectiveUrl,
    serviceKey,
  };
}

let cachedClient: ConvexHttpClient | null = null;
let cachedClientUrl = '';

function getConvexHttpClient(): ConvexHttpClient | null {
  const { serverUrl, viteUrl } = getConfiguredConvexUrls();
  // Prefer server-only CONVEX_URL for server-side ConvexHttpClient writes
  const targetUrl = isValidHttpDeploymentUrl(serverUrl)
    ? serverUrl
    : isValidHttpDeploymentUrl(viteUrl)
    ? viteUrl
    : '';
  if (!targetUrl) {
    return null;
  }
  try {
    if (!cachedClient || cachedClientUrl !== targetUrl) {
      cachedClient = new ConvexHttpClient(targetUrl);
      cachedClientUrl = targetUrl;
    }
    return cachedClient;
  } catch {
    cachedClient = null;
    cachedClientUrl = '';
    return null;
  }
}

export async function getConvexHealthStatus(): Promise<{
  connected: boolean;
  hasViteUrl: boolean;
  hasServerUrl: boolean;
  hasServiceKey: boolean;
  reason?: string;
}> {
  const { viteUrl, serverUrl, effectiveUrl, serviceKey } = getConfiguredConvexUrls();
  const hasValidVite = isValidHttpDeploymentUrl(viteUrl);
  const hasValidServer = isValidHttpDeploymentUrl(serverUrl || viteUrl);
  const hasServiceKey = serviceKey.length > 0;

  if (!viteUrl) {
    return {
      connected: false,
      hasViteUrl: false,
      hasServerUrl: hasValidServer,
      hasServiceKey,
      reason: 'VITE_CONVEX_URL is not configured.',
    };
  }

  if (!hasValidVite) {
    return {
      connected: false,
      hasViteUrl: false,
      hasServerUrl: hasValidServer,
      hasServiceKey,
      reason: `Invalid VITE_CONVEX_URL "${viteUrl}". Must start with "https://" or "http://".`,
    };
  }

  if (!serverUrl || !isValidHttpDeploymentUrl(serverUrl)) {
    return {
      connected: false,
      hasViteUrl: true,
      hasServerUrl: false,
      hasServiceKey,
      reason: serverUrl
        ? `Invalid CONVEX_URL "${serverUrl}". Must start with "https://" or "http://".`
        : 'Server CONVEX_URL is not configured.',
    };
  }

  if (!hasServiceKey) {
    return {
      connected: false,
      hasViteUrl: true,
      hasServerUrl: true,
      hasServiceKey: false,
      reason: 'SERVICE_KEY is not configured.',
    };
  }

  const client = getConvexHttpClient();
  if (!client || !effectiveUrl) {
    return {
      connected: false,
      hasViteUrl: hasValidVite,
      hasServerUrl: hasValidServer,
      hasServiceKey,
      reason: 'Convex client unavailable.',
    };
  }

  try {
    await (client as unknown as { query: (name: string, args: Record<string, unknown>) => Promise<unknown> }).query(
      'ats:ping',
      {}
    );
    await (client as unknown as { query: (name: string, args: Record<string, unknown>) => Promise<unknown> }).query(
      'ats:adminGetTableCounts',
      { serviceKey }
    );
    return {
      connected: true,
      hasViteUrl: true,
      hasServerUrl: true,
      hasServiceKey: true,
    };
  } catch (err) {
    return {
      connected: false,
      hasViteUrl: hasValidVite,
      hasServerUrl: hasValidServer,
      hasServiceKey,
      reason: err instanceof Error ? err.message : 'Convex deployment is unreachable.',
    };
  }
}

export async function syncMutationToConvex(
  functionName: string,
  args: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const client = getConvexHttpClient();
    if (!client) {
      return { ok: false, error: 'Convex client not configured.' };
    }
    const { serviceKey } = getConfiguredConvexUrls();
    if (!serviceKey) {
      return { ok: false, error: 'SERVICE_KEY not configured.' };
    }

    const payload = { ...args, serviceKey };
    let lastError = 'Convex mutation failed.';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await (
          client as unknown as { mutation: (name: string, args: Record<string, unknown>) => Promise<unknown> }
        ).mutation(functionName, payload);
        return { ok: true };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        }
      }
    }
    return { ok: false, error: lastError };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function queryFromConvex<T = unknown>(
  functionName: string,
  args: Record<string, unknown>
): Promise<T | null> {
  try {
    const client = getConvexHttpClient();
    if (!client) return null;
    const { serviceKey } = getConfiguredConvexUrls();
    return (await (
      client as unknown as { query: (name: string, args: Record<string, unknown>) => Promise<unknown> }
    ).query(functionName, { ...args, serviceKey })) as T;
  } catch {
    return null;
  }
}

export async function mutationFromConvex<T = unknown>(
  functionName: string,
  args: Record<string, unknown>
): Promise<{ ok: boolean; data?: T; error?: string }> {
  try {
    const client = getConvexHttpClient();
    if (!client) {
      return { ok: false, error: 'Convex client not configured.' };
    }
    const { serviceKey } = getConfiguredConvexUrls();
    if (!serviceKey) {
      return { ok: false, error: 'SERVICE_KEY not configured.' };
    }
    const data = (await (
      client as unknown as { mutation: (name: string, args: Record<string, unknown>) => Promise<unknown> }
    ).mutation(functionName, { ...args, serviceKey })) as T;
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
