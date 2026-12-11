import { jsPDF } from 'jspdf';
import {
  CompanyInfo,
  CompanyMatchResult,
  GitHubVerificationResult,
  InterviewRecord,
  JobDescription,
  LinkedInVerificationResult,
  MastraVerificationReport,
  ParsedResume,
  PortfolioCheckResult,
} from '../types/ats';

function formatIcsUtc(iso: string): string {
  const d = new Date(iso);
  return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

export function downloadInterviewIcs(interview: InterviewRecord) {
  const startIso = interview.scheduledFor;
  const endIso = new Date(new Date(startIso).getTime() + interview.durationMinutes * 60_000).toISOString();

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vantage ATS//AI Interview Scheduler//EN',
    'BEGIN:VEVENT',
    `UID:${interview.id}@vantage-ats`,
    `DTSTAMP:${formatIcsUtc(new Date().toISOString())}`,
    `DTSTART:${formatIcsUtc(startIso)}`,
    `DTEND:${formatIcsUtc(endIso)}`,
    `SUMMARY:AI Interview - ${interview.companyName} (${interview.roleTitle})`,
    `DESCRIPTION:Mode: ${interview.mode}\\nInterviewer: ${interview.interviewerName}\\nTopics: ${interview.requiredSkills.join(', ')}`,
    'LOCATION:Vantage ATS AI Interview Room',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${interview.companyName.replace(/\s+/g, '_')}_AI_Interview.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function addPdfFooters(doc: jsPDF, leftLabel: string) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(218, 224, 235);
    doc.line(marginX, pageHeight - 36, pageWidth - marginX, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(leftLabel, marginX, pageHeight - 22);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, pageHeight - 22, { align: 'right' });
  }
}

function createStyledPdfDoc(params: {
  wordmark?: string;
  bannerTitle: string;
  bannerSubtitle: string;
  bannerMeta: string;
}): {
  doc: jsPDF;
  yRef: { current: number };
  addHeading: (title: string) => void;
  addBody: (text: string, bold?: boolean, muted?: boolean) => void;
  addSpacer: (pts?: number) => void;
} {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const maxWidth = pageWidth - marginX * 2;

  // Dark Navy Header Banner (#0b0f17)
  doc.setFillColor(11, 15, 23);
  doc.rect(0, 0, pageWidth, 112, 'F');

  if (params.wordmark) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(marginX, 16, 86, 18, 4, 4, 'F');
    doc.setTextColor(11, 15, 23);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(params.wordmark.slice(0, 14), marginX + 43, 28, { align: 'center' });
  }

  const titleY = params.wordmark ? 52 : 36;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(params.bannerTitle.slice(0, 72), marginX, titleY);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(params.bannerSubtitle.slice(0, 96), marginX, titleY + 20);

  doc.setTextColor(20, 184, 166);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(params.bannerMeta.slice(0, 100), marginX, titleY + 38);

  const yRef = { current: 134 };

  const ensureSpace = (needed: number) => {
    if (yRef.current + needed > pageHeight - 52) {
      doc.addPage();
      yRef.current = 48;
    }
  };

  const addHeading = (title: string) => {
    ensureSpace(28);
    yRef.current += 6;
    doc.setTextColor(15, 76, 129);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(title, marginX, yRef.current);
    yRef.current += 16;
  };

  const addBody = (text: string, bold = false, muted = false) => {
    if (muted) doc.setTextColor(100, 116, 139);
    else doc.setTextColor(32, 38, 52);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(9.5);
    const lines = doc.splitTextToSize(text, maxWidth) as string[];
    for (const line of lines) {
      ensureSpace(15);
      doc.text(line, marginX, yRef.current);
      yRef.current += 13.5;
    }
  };

  const addSpacer = (pts = 8) => {
    yRef.current += pts;
  };

  return { doc, yRef, addHeading, addBody, addSpacer };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildCandidateDossierPdfBlob(params: {
  resume: ParsedResume;
  github: GitHubVerificationResult | null;
  linkedin: LinkedInVerificationResult;
  portfolio: PortfolioCheckResult;
  mastraReport: MastraVerificationReport | null;
  targetMatch: CompanyMatchResult | null;
  allMatches?: CompanyMatchResult[];
  aiOverallSummary?: string | null;
}): Blob {
  const { resume, github, linkedin, portfolio, mastraReport, targetMatch, allMatches, aiOverallSummary } = params;

  const candidateName = resume.name || 'Candidate Profile';
  const currentTitle = resume.currentTitle || resume.experience[0]?.title || 'Candidate';
  const companyName = mastraReport?.targetCompanyName || targetMatch?.company.name || 'TSIT Digital';
  const roleTitle = mastraReport?.targetRoleTitle || targetMatch?.bestJd.title || currentTitle;
  const verdictLabel = mastraReport?.overallVerdict || 'Partially verified';
  const matchScore = targetMatch?.score ?? mastraReport?.domainRelevance ?? 0;
  const yearsLabel =
    resume.yearsOfExperience !== null ? `${resume.yearsOfExperience} yrs exp` : `${resume.experience.length} role(s)`;

  const { doc, addHeading, addBody, addSpacer } = createStyledPdfDoc({
    wordmark: 'Vantage ATS',
    bannerTitle: candidateName,
    bannerSubtitle: `${currentTitle}  |  ${companyName} — ${roleTitle}`,
    bannerMeta: `Stage: ${verdictLabel}  |  Top Match Score: ${matchScore}/100  |  ${yearsLabel}`,
  });

  const contactLine = [
    `Email: ${resume.email || 'Not listed'}`,
    `Phone: ${resume.phone || 'Not listed'}`,
    `Location: ${resume.location || 'Not listed'}`,
  ].join('  |  ');

  addBody(contactLine);
  addBody(`Source: ${resume.sourceFileName}${resume.usedOcr ? ' (OCR)' : ''}  |  Verified by Mastra AI`);
  addSpacer(8);

  addHeading('AI EXECUTIVE SUMMARY & SCORE BREAKDOWN');
  addBody(
    aiOverallSummary ||
      mastraReport?.executiveAssessment ||
      resume.summary ||
      `${candidateName} parsed from ${resume.sourceFileName} with ${resume.skills.length} extracted skills.`
  );
  addBody(
    `Technical Fit: ${mastraReport?.technicalFit ?? targetMatch?.skillOverlapScore ?? 0}%  |  Experience Alignment: ${
      mastraReport?.experienceAlignment ?? targetMatch?.yearsScore ?? 0
    }%  |  Domain Relevance: ${mastraReport?.domainRelevance ?? targetMatch?.score ?? 0}%  |  Verification Readiness: ${
      mastraReport?.verificationReadiness ?? 50
    }%`,
    true
  );
  addSpacer(8);

  addHeading('SKILLS & KEYWORDS');
  addBody(`Skills (${resume.skills.length}): ${resume.skills.join(', ') || 'None extracted'}`);
  if (resume.keywords && resume.keywords.length > 0) {
    addBody(`Keywords: ${resume.keywords.slice(0, 20).join(', ')}`);
  }
  addSpacer(8);

  addHeading('EXPERIENCE');
  if (resume.experience.length === 0) {
    addBody('No work experience roles extracted from the resume.');
  } else {
    for (const exp of resume.experience) {
      addBody(
        `${exp.title} — ${exp.company} (${[exp.startDate, exp.endDate].filter(Boolean).join(' - ') || exp.duration || 'Dates unlisted'})`,
        true
      );
      if (exp.description) {
        addBody(exp.description);
      }
    }
  }
  addSpacer(8);

  addHeading('EDUCATION & CERTIFICATIONS');
  if (resume.education.length === 0) {
    addBody('No education entries listed.');
  } else {
    for (const ed of resume.education) {
      addBody(`• ${ed.degree} — ${ed.institution}${ed.year ? ` (${ed.year})` : ''}`);
    }
  }
  if (resume.certifications.length > 0) {
    addBody(`Certifications: ${resume.certifications.join(' · ')}`);
  }
  addSpacer(8);

  if (resume.projects.length > 0) {
    addHeading('PROJECTS');
    for (const proj of resume.projects.slice(0, 6)) {
      addBody(
        `• ${proj.name}${proj.technologies.length > 0 ? ` [${proj.technologies.join(', ')}]` : ''}`,
        true
      );
      if (proj.description) addBody(proj.description);
    }
    addSpacer(8);
  }

  addHeading('VERIFICATION RESULTS (MASTRA AI)');
  addBody(
    github?.status === 'verified'
      ? `GitHub: ${github.evidenceStatus} (@${github.username}) · ${github.coveragePercent}% technical coverage (${github.verifiedTechnicalCount}/${github.technicalSkillCount}) · ${github.totalContributions} yearly contributions · ${github.repos.length} public repos. ${github.privateRepoNote}`
      : `GitHub: ${github?.errorMessage || 'No GitHub link found in the resume'}`
  );
  addBody(
    linkedin.profileUrl
      ? `LinkedIn: ${linkedin.status} (${linkedin.profileUrl}) — ${mastraReport?.linkedinSummary || linkedin.summaryMessage}`
      : `LinkedIn: ${linkedin.status}${linkedin.noLinkedInConfirmed ? ' (Candidate confirmed no LinkedIn)' : ''}`
  );
  addBody(
    portfolio.url
      ? `Portfolio: ${portfolio.url} — ${mastraReport?.portfolioSummary || portfolio.message}`
      : 'Portfolio: No portfolio URL found in the resume'
  );
  addSpacer(8);

  const matchRows = (allMatches && allMatches.length > 0 ? allMatches : targetMatch ? [targetMatch] : []).slice(0, 10);
  if (matchRows.length > 0) {
    addHeading('TOP ROLE MATCH SCORES');
    for (const m of matchRows) {
      const statusLabel = m.score >= m.bestJd.minMatchScore ? 'Matched' : 'Below threshold';
      addBody(
        `• ${m.company.name} — ${m.bestJd.title} (${m.bestJd.department}): ${m.score}% (Threshold: ${m.bestJd.minMatchScore}%, ${statusLabel})`,
        true
      );
      if (m.aiReason) addBody(`  ${m.aiReason}`);
    }
  }

  addPdfFooters(doc, `Generated ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · Vantage ATS`);
  return doc.output('blob');
}

export function downloadCandidateDossierPdf(params: Parameters<typeof buildCandidateDossierPdfBlob>[0]) {
  const blob = buildCandidateDossierPdfBlob(params);
  const safeName = (params.resume.name || 'Candidate_Profile').replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(blob, `${safeName}_Candidate_Profile.pdf`);
}

export function buildJdPdfBlob(company: CompanyInfo, jd: JobDescription): Blob {
  const workMode = jd.workMode || 'Hybrid';
  const wordmark = company.id === 'tsit-digital' ? 'TSIT Digital' : company.name;

  const { doc, addHeading, addBody, addSpacer } = createStyledPdfDoc({
    wordmark,
    bannerTitle: jd.title,
    bannerSubtitle: `${company.name} (${company.domain})`,
    bannerMeta: `${jd.department}  |  ${jd.location}  |  ${workMode}  |  ${jd.employmentType}  |  ${jd.experienceRange}`,
  });

  addBody(`Minimum Match Threshold: ${jd.minMatchScore}%  |  Employer: ${company.name} (${company.industry})`, true);
  addSpacer(6);

  addHeading('ROLE SUMMARY');
  addBody(jd.summary);
  addSpacer(8);

  addHeading('RESPONSIBILITIES');
  for (const item of jd.responsibilities) {
    addBody(`• ${item}`);
  }
  addSpacer(8);

  addHeading('REQUIRED SKILLS');
  addBody(jd.requiredSkills.join(' · '));
  addSpacer(6);

  addHeading('PREFERRED SKILLS');
  addBody(jd.preferredSkills.join(' · '));
  addSpacer(8);

  addHeading('QUALIFICATIONS');
  for (const item of jd.qualifications) {
    addBody(`• ${item}`);
  }
  addSpacer(8);

  addHeading('HOW TO APPLY');
  addBody(
    'Apply -> AI screening and match -> Verification -> AI interview -> Hiring team review -> Offer',
    true
  );
  addBody(
    `Upload your resume once inside the portal to compute your fit against ${company.name}’s ${jd.title} role (target ${jd.minMatchScore}%+), run verification, and schedule your AI interview.`
  );
  addSpacer(6);
  addBody('Illustrative job description for demonstration.', false, true);

  const dateLabel = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  addPdfFooters(doc, `${company.name} · ${jd.title} · Generated ${dateLabel}`);
  return doc.output('blob');
}

export function getJdPdfFilename(company: CompanyInfo, jd: JobDescription): string {
  const prefix = company.id === 'tsit-digital' ? 'TSIT' : company.name.replace(/[^a-zA-Z0-9_-]+/g, '-');
  const safeRole = jd.title.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${prefix}_${safeRole}_JD.pdf`;
}

export function downloadJdPdf(company: CompanyInfo, jd: JobDescription) {
  const blob = buildJdPdfBlob(company, jd);
  triggerBlobDownload(blob, getJdPdfFilename(company, jd));
}

export function downloadInterviewReportPdf(interview: InterviewRecord) {
  if (!interview.report) return;
  const r = interview.report;

  const { doc, addHeading, addBody, addSpacer } = createStyledPdfDoc({
    wordmark: 'AI Interview',
    bannerTitle: `${interview.companyName} — AI Interview Report`,
    bannerSubtitle: `Role: ${interview.roleTitle} (${interview.mode})`,
    bannerMeta: `Recommendation: ${r.recommendation}  |  Score: ${r.overallScore}/100`,
  });

  addBody(
    `Mode: ${interview.mode}  |  Duration: ${Math.floor(r.timeTakenSeconds / 60)}m ${r.timeTakenSeconds % 60}s  |  Questions Answered: ${r.questionsAnswered}`
  );
  addBody(`Date: ${interview.scheduledDate} ${interview.startTime} (${interview.timeZone})`);
  addSpacer(8);

  addHeading('OVERALL EVALUATION & SCORE BREAKDOWN');
  addBody(
    `Overall Score: ${r.overallScore}/100 (${r.recommendation})  |  Technical: ${r.technicalKnowledge}%  |  Communication: ${r.communication}%  |  Problem Solving: ${r.problemSolving}%  |  Role Fit: ${r.roleFit}%`,
    true
  );
  addSpacer(8);

  addHeading('STRENGTHS');
  for (const s of r.strengths) addBody(`• ${s}`);
  addSpacer(8);

  addHeading('AREAS TO IMPROVE');
  for (const a of r.areasToImprove) addBody(`• ${a}`);
  addSpacer(8);

  addHeading('PER-QUESTION FEEDBACK');
  r.perQuestionFeedback.forEach((item, idx) => {
    addBody(`Q${idx + 1} (${item.score}/100): ${item.question}`, true);
    addBody(`Answer: ${item.candidateAnswer}`);
    addBody(`Feedback: ${item.feedback}`);
    addBody(`Ideal Answer Hint: ${item.idealAnswerHint}`);
    addSpacer(6);
  });

  addPdfFooters(doc, `Interview Evaluation · ${interview.companyName}`);
  const blob = doc.output('blob');
  triggerBlobDownload(blob, `${interview.companyName.replace(/\s+/g, '_')}_Interview_Report.pdf`);
}
