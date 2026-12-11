import {
  CompanyInfo,
  InterviewEvaluationReport,
  InterviewMode,
  InterviewQuestionItem,
  InterviewTranscriptEntry,
  JobDescription,
  ParsedResume,
} from '../types/ats';
import { safeParseJsonResponse } from './utils';

export function buildInstantInterviewPlan(params: {
  company: CompanyInfo;
  jd: JobDescription;
  mode: InterviewMode;
  resume: ParsedResume;
}): InterviewQuestionItem[] {
  const realProject = params.resume.projects[0]?.name;
  const realRole = params.resume.experience[0]
    ? `${params.resume.experience[0].title} at ${params.resume.experience[0].company}`
    : null;
  const jdSkills = params.jd.requiredSkills;

  return [
    {
      id: 'q1',
      category: 'Project-Based',
      question: realProject
        ? `Hello${params.resume.name ? ` ${params.resume.name}` : ''}! Welcome to your ${params.mode} AI interview for ${params.jd.title} at ${params.company.name}. To start, tell me about "${realProject}" from your resume — what problem did it solve and what architectural trade-offs did you make?`
        : `Hello${params.resume.name ? ` ${params.resume.name}` : ''}! Welcome to your ${params.mode} AI interview for ${params.jd.title} at ${params.company.name}. Walk me through the most impactful technical project you have built recently.`,
      focusArea: 'Projects & Architecture',
      difficulty: 'Medium',
    },
    {
      id: 'q2',
      category: 'Project-Based',
      question: realRole
        ? `In your role as ${realRole}, what was the toughest debugging or performance bottleneck you resolved, and how did you verify the fix?`
        : `How do you approach debugging, automated testing, and reliability when integrating skills like ${params.resume.skills.slice(0, 3).join(', ') || 'your core stack'}?`,
      focusArea: 'Experience Deep Dive',
      difficulty: 'Medium',
    },
    {
      id: 'q3',
      category: 'Technical',
      question: `This role requires ${jdSkills[0] || 'core software engineering'}. Can you explain a production or project scenario where you applied ${jdSkills[0] || 'this skill'} effectively?`,
      focusArea: jdSkills[0] || 'Core Technical',
      difficulty: 'Medium',
    },
    {
      id: 'q4',
      category: 'Technical',
      question: `How would you design a clean, scalable module using ${jdSkills[1] || jdSkills[0] || 'modern APIs'} and ${jdSkills[2] || 'structured data persistence'} while keeping error handling predictable?`,
      focusArea: jdSkills[1] || 'System Design',
      difficulty: 'Hard',
    },
    {
      id: 'q5',
      category: 'Scenario',
      question: `Suppose you're contributing to ${params.jd.title} at ${params.company.name} and a release triggers an unexpected latency spike under peak traffic. How would you triage and mitigate it step by step?`,
      focusArea: 'Production Triage',
      difficulty: 'Hard',
    },
    {
      id: 'q6',
      category: 'Scenario',
      question: `Imagine requirements for a key feature (${params.jd.summary.slice(0, 80)}) shift mid-sprint with a tight deadline. How do you scope technical trade-offs and communicate with stakeholders?`,
      focusArea: 'Delivery & Trade-offs',
      difficulty: 'Medium',
    },
    {
      id: 'q7',
      category: 'Behavioral',
      question: `Tell me about a time you disagreed with a technical approach on a team or had to take ownership of an ambiguous task. What did you do and what was the outcome?`,
      focusArea: 'Ownership & Collaboration',
      difficulty: 'Medium',
    },
    {
      id: 'q8',
      category: 'Behavioral',
      question: `Describe a time you received critical feedback or mentored someone through a tough problem. How did you handle it and what changed afterward?`,
      focusArea: 'Growth & Communication',
      difficulty: 'Medium',
    },
  ];
}

export async function generateInterviewPlan(params: {
  company: CompanyInfo;
  jd: JobDescription;
  mode: InterviewMode;
  resume: ParsedResume;
}): Promise<InterviewQuestionItem[]> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch('/api/gemini/interview-plan', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        companyName: params.company.name,
        companyIndustry: params.company.industry,
        roleTitle: params.jd.title,
        requiredSkills: params.jd.requiredSkills,
        jdSummary: params.jd.summary,
        mode: params.mode,
        candidateResume: {
          name: params.resume.name,
          currentTitle: params.resume.currentTitle,
          yearsOfExperience: params.resume.yearsOfExperience,
          skills: params.resume.skills.slice(0, 20),
          experience: params.resume.experience.slice(0, 5).map((e) => ({
            title: e.title,
            company: e.company,
            description: e.description,
          })),
          projects: params.resume.projects.slice(0, 5).map((p) => ({
            name: p.name,
            description: p.description,
            technologies: p.technologies,
          })),
        },
      }),
    });
    window.clearTimeout(timeoutId);

    if (res.ok) {
      const parsed = await safeParseJsonResponse<{ questions?: InterviewQuestionItem[] }>(res);
      if (parsed.ok && Array.isArray(parsed.data.questions) && parsed.data.questions.length >= 6) {
        return parsed.data.questions.slice(0, 8);
      }
    }
  } catch {
    window.clearTimeout(timeoutId);
    // Immediate local fallback ensures scheduling never stalls
  }

  return buildInstantInterviewPlan(params);
}

export async function runAdaptiveInterviewTurn(params: {
  companyName: string;
  roleTitle: string;
  mode: InterviewMode;
  currentQuestion: string;
  nextQuestion: string | null;
  candidateAnswer: string;
  followUpCount: number;
  candidateSkills: string[];
}): Promise<{ action: 'follow_up' | 'next'; difficultyAdjustment: string; aiReply: string }> {
  const words = params.candidateAnswer.trim().split(/\s+/).filter(Boolean).length;
  if (words < 10 && params.followUpCount === 0) {
    return {
      action: 'follow_up',
      difficultyAdjustment: 'same',
      aiReply: 'Could you give an example or elaborate with a few more technical details?',
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch('/api/gemini/interview-turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(params),
    });
    window.clearTimeout(timeoutId);

    if (res.ok) {
      const parsed = await safeParseJsonResponse<{
        action?: string;
        difficultyAdjustment?: string;
        aiReply?: string;
      }>(res);
      if (parsed.ok && parsed.data.aiReply) {
        return {
          action: parsed.data.action === 'follow_up' && params.followUpCount === 0 ? 'follow_up' : 'next',
          difficultyAdjustment: parsed.data.difficultyAdjustment || 'same',
          aiReply: parsed.data.aiReply,
        };
      }
    }
  } catch {
    window.clearTimeout(timeoutId);
  }

  return {
    action: 'next',
    difficultyAdjustment: 'same',
    aiReply: params.nextQuestion
      ? `Thank you for explaining that. Let's move to the next question: ${params.nextQuestion}`
      : 'Thank you for completing all the questions today. Ending the session and generating your evaluation report.',
  };
}

export async function evaluateInterviewTranscript(params: {
  companyName: string;
  roleTitle: string;
  mode: InterviewMode;
  requiredSkills: string[];
  questions: InterviewQuestionItem[];
  transcript: InterviewTranscriptEntry[];
  timeTakenSeconds: number;
}): Promise<InterviewEvaluationReport> {
  const candidateTurns = params.transcript.filter((t) => t.speaker === 'Candidate');
  const questionsAnswered = candidateTurns.length;

  try {
    const res = await fetch('/api/gemini/interview-evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: params.companyName,
        roleTitle: params.roleTitle,
        mode: params.mode,
        requiredSkills: params.requiredSkills,
        transcript: params.transcript.map((t) => ({
          speaker: t.speaker,
          text: t.text,
          questionIndex: t.questionIndex,
        })),
        timeTakenSeconds: params.timeTakenSeconds,
        questionsAnswered,
      }),
    });

    if (res.ok) {
      const parsed = await safeParseJsonResponse<{ report?: Partial<InterviewEvaluationReport> }>(res);
      const r = parsed.ok ? parsed.data.report : undefined;
      if (r && typeof r.overallScore === 'number') {
        return {
          overallScore: Math.round(r.overallScore),
          technicalKnowledge: Math.round(r.technicalKnowledge ?? r.overallScore),
          communication: Math.round(r.communication ?? r.overallScore),
          problemSolving: Math.round(r.problemSolving ?? r.overallScore),
          roleFit: Math.round(r.roleFit ?? r.overallScore),
          recommendation:
            r.recommendation === 'Strong' || r.recommendation === 'Good' || r.recommendation === 'Needs improvement'
              ? r.recommendation
              : r.overallScore >= 80
              ? 'Strong'
              : r.overallScore >= 60
              ? 'Good'
              : 'Needs improvement',
          strengths: Array.isArray(r.strengths) ? r.strengths : [],
          areasToImprove: Array.isArray(r.areasToImprove) ? r.areasToImprove : [],
          perQuestionFeedback: Array.isArray(r.perQuestionFeedback) ? r.perQuestionFeedback : [],
          timeTakenSeconds: params.timeTakenSeconds,
          questionsAnswered,
          evaluatedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Fallback deterministic report ensures transcript is NEVER lost even on 503
  }

  const avgWords =
    candidateTurns.length > 0
      ? candidateTurns.reduce((acc, t) => acc + t.text.trim().split(/\s+/).length, 0) / candidateTurns.length
      : 0;
  const baseScore = Math.min(88, Math.max(40, Math.round(45 + Math.min(35, avgWords * 0.9) + Math.min(15, questionsAnswered * 2))));

  return {
    overallScore: baseScore,
    technicalKnowledge: baseScore,
    communication: Math.min(92, baseScore + 3),
    problemSolving: Math.max(40, baseScore - 2),
    roleFit: baseScore,
    recommendation: baseScore >= 78 ? 'Strong' : baseScore >= 60 ? 'Good' : 'Needs improvement',
    strengths: [
      `Completed ${questionsAnswered} interview response(s) in ${Math.max(1, Math.round(params.timeTakenSeconds / 60))} minute(s).`,
      'Provided direct responses recorded in the session transcript.',
    ],
    areasToImprove: [
      'Include concrete metrics, trade-offs, and specific examples for technical scenarios.',
    ],
    perQuestionFeedback: candidateTurns.map((turn, idx) => ({
      question: params.questions[turn.questionIndex ?? idx]?.question ?? `Question ${idx + 1}`,
      candidateAnswer: turn.text,
      feedback:
        turn.text.split(/\s+/).length >= 20
          ? 'Detailed response captured cleanly.'
          : 'Brief response; expanding with specific implementation details would strengthen this answer.',
      idealAnswerHint: `Connect your answer directly to ${params.requiredSkills.slice(0, 3).join(', ')} with measurable outcomes.`,
      score: Math.min(90, Math.max(45, Math.round(50 + turn.text.split(/\s+/).length * 1.2))),
    })),
    timeTakenSeconds: params.timeTakenSeconds,
    questionsAnswered,
    evaluatedAt: new Date().toISOString(),
  };
}
