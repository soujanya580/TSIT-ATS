import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import { ParsedResume } from '../types/ats';
import { validatePersonalLinkedInUrl } from '../../shared/decisionRules';
import { safeReadJsonOrThrow } from './utils';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  return arrayBufferToBase64(buffer);
}

export function ensureAbsoluteHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw
    .trim()
    .replace(/^<+|>+$/g, '')
    .replace(/[.,;!?)\]]+$/, '')
    .trim();
  if (!cleaned) return null;
  if (/^mailto:/i.test(cleaned) || /^tel:/i.test(cleaned)) return null;
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned.replace(/^\/+/, '')}`;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeLinkedInUrl(raw: string | null | undefined): string | null {
  const abs = ensureAbsoluteHttpUrl(raw);
  if (!abs) return null;
  const validation = validatePersonalLinkedInUrl(abs);
  return validation.ok ? validation.normalizedUrl : null;
}

export function normalizeGitHubUrl(raw: string | null | undefined): string | null {
  const abs = ensureAbsoluteHttpUrl(raw);
  if (!abs) return null;
  const match = abs.match(/github\.com\/([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?)/i);
  if (!match) return null;
  const handle = match[1];
  if (['orgs', 'topics', 'explore', 'marketplace', 'features', 'pricing', 'login', 'join'].includes(handle.toLowerCase())) {
    return null;
  }
  return `https://github.com/${handle}`;
}

export function extractUrlsFromText(text: string): {
  github: string | null;
  linkedin: string | null;
  portfolio: string | null;
  allUrls: string[];
} {
  // Prioritize embedded PDF link annotations first (these are exact clickable hrefs from the resume!)
  const embeddedMatches: string[] = [];
  const embeddedRegex = /\[Embedded Links:\s*([^\]]+)\]/gi;
  let embExec: RegExpExecArray | null;
  while ((embExec = embeddedRegex.exec(text)) !== null) {
    const parts = embExec[1].split(',').map((s) => s.trim()).filter(Boolean);
    embeddedMatches.push(...parts);
  }

  // Collapse line breaks right after hyphens inside URLs so PDF soft-wraps stay intact
  const repairedText = text.replace(/((?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/)[^\s]*-)\s*\n\s*([a-zA-Z0-9_-]+)/gi, '$1$2');

  const urlRegex =
    /(?:https?:\/\/|www\.)[^\s<>()[\]"']+|(?:[a-z]{2}\.)?(?:github\.com|linkedin\.com)\/[^\s<>()[\]"']+/gi;
  const bodyMatches = repairedText.match(urlRegex) ?? [];

  const allCandidates = [...embeddedMatches, ...bodyMatches];
  const normalized = Array.from(
    new Set(
      allCandidates
        .map((u) => ensureAbsoluteHttpUrl(u))
        .filter((u): u is string => Boolean(u))
    )
  );

  let github: string | null = null;
  let linkedin: string | null = null;
  let portfolio: string | null = null;

  const nonPortfolioHostPattern =
    /(?:github\.com|linkedin\.com|gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|icloud\.com|proton\.me|w3\.org|schemas\.|purl\.org|ns\.adobe\.com|creativecommons\.org|example\.com|example\.org|localhost|127\.0\.0\.1)/i;

  for (const url of normalized) {
    const lower = url.toLowerCase();
    if (!github && lower.includes('github.com/')) {
      github = normalizeGitHubUrl(url);
    } else if (!linkedin && lower.includes('linkedin.com/')) {
      linkedin = normalizeLinkedInUrl(url);
    } else if (!portfolio && !nonPortfolioHostPattern.test(lower)) {
      portfolio = url;
    }
  }

  return { github, linkedin, portfolio, allUrls: normalized };
}

export async function extractRawTextFromFile(file: File): Promise<{ text: string; usedOcr: boolean }> {
  const name = file.name.toLowerCase();

  if (name.endsWith('.txt') || name.endsWith('.md') || file.type === 'text/plain') {
    const text = await file.text();
    return { text, usedOcr: false };
  }

  if (name.endsWith('.docx')) {
    const buffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    return { text: result.value ?? '', usedOcr: false };
  }

  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
    const pdf = await loadingTask.promise;

    const pagesText: string[] = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const strings = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .filter(Boolean);

      // Extract exact clickable URI annotations from PDF
      let annotationUrls: string[] = [];
      try {
        const annotations = await page.getAnnotations();
        annotationUrls = annotations
          .map((a) => (typeof a.url === 'string' ? a.url : ''))
          .filter(Boolean);
      } catch {
        // Ignore annotation errors
      }

      const pageLine = strings.join(' ');
      const extraLinks = annotationUrls.length > 0 ? `\n[Embedded Links: ${annotationUrls.join(', ')}]` : '';
      pagesText.push(`${pageLine}${extraLinks}`);
    }

    const combined = pagesText.join('\n\n').trim();
    const meaningfulChars = combined.replace(/\[Embedded Links:[^\]]*\]/g, '').replace(/\s+/g, '').length;

    if (meaningfulChars < 80) {
      const base64Data = arrayBufferToBase64(buffer);
      const res = await fetch('/api/gemini/transcribe-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Data, mimeType: 'application/pdf' }),
      });
      const data = await safeReadJsonOrThrow<{ text?: string }>(
        res,
        'Scanned PDF transcription failed.'
      );
      return { text: (data.text ?? '').trim(), usedOcr: true };
    }

    return { text: combined, usedOcr: false };
  }

  throw new Error('Unsupported file format. Please upload a PDF, DOCX, or TXT file.');
}

export async function parseDocumentWithGemini(
  text: string,
  fileName: string,
  usedOcr: boolean,
  sourceType: 'resume' | 'linkedin' = 'resume'
): Promise<ParsedResume> {
  if (!text || text.trim().length < 15) {
    throw new Error('No readable text could be extracted from this file.');
  }

  const res = await fetch('/api/gemini/parse-resume', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, sourceType }),
  });

  const data = await safeReadJsonOrThrow<{ parsed: Partial<ParsedResume> }>(
    res,
    'Gemini failed to parse the document.'
  );
  const p = data.parsed ?? {};
  const regexLinks = extractUrlsFromText(text);

  // Prefer deterministic regex/annotation URLs first so AI never alters or drops characters
  const normalizedGithub = normalizeGitHubUrl(regexLinks.github || p.links?.github);
  const normalizedLinkedin = normalizeLinkedInUrl(regexLinks.linkedin || p.links?.linkedin);
  const normalizedPortfolio = ensureAbsoluteHttpUrl(regexLinks.portfolio || p.links?.portfolio);

  const otherSet = new Set<string>(
    [
      ...(Array.isArray(p.links?.other) ? p.links.other : []),
      ...regexLinks.allUrls,
    ]
      .map((u) => ensureAbsoluteHttpUrl(u))
      .filter((u): u is string => Boolean(u))
      .filter((u) => u !== normalizedGithub && u !== normalizedLinkedin && u !== normalizedPortfolio)
  );

  const skills = Array.isArray(p.skills) ? p.skills.filter(Boolean) : [];
  const extractedKeywords = Array.isArray((p as { keywords?: string[] }).keywords)
    ? (p as { keywords?: string[] }).keywords!.filter(Boolean)
    : [];
  const combinedKeywords = Array.from(
    new Set([
      ...extractedKeywords,
      ...skills,
      ...(Array.isArray(p.projects) ? p.projects.flatMap((pr) => pr.technologies || []) : []),
    ])
  ).slice(0, 40);

  return {
    name: p.name ?? null,
    email: p.email ?? null,
    phone: p.phone ?? null,
    location: p.location ?? null,
    currentTitle: p.currentTitle ?? null,
    summary: p.summary ?? null,
    yearsOfExperience: typeof p.yearsOfExperience === 'number' ? p.yearsOfExperience : null,
    links: {
      github: normalizedGithub,
      linkedin: normalizedLinkedin,
      portfolio: normalizedPortfolio,
      other: Array.from(otherSet),
    },
    skills,
    keywords: combinedKeywords,
    experience: Array.isArray(p.experience) ? p.experience : [],
    education: Array.isArray(p.education) ? p.education : [],
    projects: Array.isArray(p.projects) ? p.projects : [],
    certifications: Array.isArray(p.certifications) ? p.certifications.filter(Boolean) : [],
    rawText: text,
    sourceFileName: fileName,
    parsedAt: new Date().toISOString(),
    usedOcr,
  };
}

export async function parseResumeFile(
  file: File,
  sourceType: 'resume' | 'linkedin' = 'resume'
): Promise<ParsedResume> {
  const { text, usedOcr } = await extractRawTextFromFile(file);
  const parsed = await parseDocumentWithGemini(text, file.name, usedOcr, sourceType);
  return {
    ...parsed,
    sourceMimeType: file.type || undefined,
  };
}

export async function reparseProjectsFromResumeText(resume: ParsedResume): Promise<ParsedResume> {
  if (!resume.rawText || resume.rawText.trim().length < 20) return resume;
  try {
    const reparsed = await parseDocumentWithGemini(
      resume.rawText,
      resume.sourceFileName,
      resume.usedOcr,
      'resume'
    );
    if (reparsed.projects.length > 0) {
      return {
        ...resume,
        projects: reparsed.projects,
        skills: reparsed.skills.length > resume.skills.length ? reparsed.skills : resume.skills,
        parsedAt: new Date().toISOString(),
      };
    }
  } catch {
    // Fall back to deterministic PROJECTS section line scan on rawText
  }

  // Deterministic scan for Projects heading if Gemini is unavailable or returned []
  const lines = resume.rawText.split(/\r?\n|(?=\s*[•●▪]\s+)/).map((l) => l.trim()).filter(Boolean);
  const projectHeadingIdx = lines.findIndex((l) => /^(?:academic\s+|personal\s+|key\s+)?projects?\b/i.test(l));
  if (projectHeadingIdx === -1) return resume;

  const stopHeadings = /^(?:education|experience|work\s+history|skills|certifications|achievements|awards|summary)\b/i;
  const extracted: ParsedResume['projects'] = [];
  for (let i = projectHeadingIdx + 1; i < lines.length && extracted.length < 6; i++) {
    const line = lines[i];
    if (stopHeadings.test(line)) break;
    if (line.length < 6) continue;
    const cleaned = line.replace(/^[•●▪\-*\d.)\s]+/, '').trim();
    if (!cleaned || cleaned.length > 140 && extracted.length > 0) continue;
    const titlePart = cleaned.split(/\s+[—–|-]\s+|:\s+/)[0].slice(0, 70).trim();
    if (titlePart.length >= 3) {
      extracted.push({
        name: titlePart,
        description: cleaned !== titlePart ? cleaned : null,
        technologies: resume.skills.filter((sk) => cleaned.toLowerCase().includes(sk.toLowerCase())).slice(0, 5),
        url: null,
      });
    }
  }

  return extracted.length > 0
    ? { ...resume, projects: extracted, parsedAt: new Date().toISOString() }
    : resume;
}

