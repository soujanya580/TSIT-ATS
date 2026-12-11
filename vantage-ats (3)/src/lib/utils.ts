import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts[0] && parts.length === 1) return parts[0][0].toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function splitNameParts(name: string): { firstName: string; lastName: string } {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9\s_-]/g, '');
  const parts = cleaned.split(/\s+/).filter(Boolean);
  const firstName = parts[0] || 'User';
  const lastName = parts.length > 1 ? parts[parts.length - 1] : 'Profile';
  return { firstName, lastName };
}

export async function safeParseJsonResponse<T = unknown>(
  res: Response
): Promise<{ ok: true; data: T } | { ok: false; error: string; isHtml: boolean }> {
  let raw = '';
  try {
    raw = await res.text();
  } catch {
    return {
      ok: false,
      error: `Unable to read server response (HTTP ${res.status}).`,
      isHtml: false,
    };
  }

  const trimmed = raw.trim();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    /^<!doctype\b/i.test(trimmed) ||
    /^<html\b/i.test(trimmed) ||
    trimmed.startsWith('<');

  if (!trimmed) {
    return {
      ok: false,
      error: `Empty response from server (HTTP ${res.status}).`,
      isHtml: false,
    };
  }

  if (looksLikeHtml) {
    return {
      ok: false,
      error: `Server returned an HTML page instead of JSON (HTTP ${res.status}). Please retry in a moment.`,
      isHtml: true,
    };
  }

  try {
    const data = JSON.parse(trimmed) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: `Server returned an invalid JSON response (HTTP ${res.status}).`,
      isHtml: false,
    };
  }
}

export async function safeReadJsonOrThrow<T = unknown>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const parsed = await safeParseJsonResponse<T & { error?: string }>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || fallbackError);
  }
  if (!res.ok) {
    throw new Error(parsed.data?.error || fallbackError);
  }
  return parsed.data;
}
