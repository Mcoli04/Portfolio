import { extractKeywords } from "./keywords";

export type QuestionCategory = "opening" | "motivation" | "skill" | "behavioral" | "role" | "closing";

export interface InterviewQuestion {
  question: string;
  category: QuestionCategory;
  /** Why an interviewer asks this — what a good answer shows. */
  why: string;
  /** For skill questions: the job-description term it's about. */
  skill?: string;
}

const BEHAVIORAL: { cue: RegExp; question: string; why: string }[] = [
  {
    cue: /\b(team|collaborat|cross-functional|stakeholder)/i,
    question: "Tell me about a time you worked with a difficult colleague or stakeholder. How did you handle it?",
    why: "Tests collaboration and how you handle friction without escalating.",
  },
  {
    cue: /\b(customer|client|guest|player|patient)/i,
    question: "Describe a time you turned around an unhappy customer or client.",
    why: "Shows empathy, ownership and problem-solving under pressure.",
  },
  {
    cue: /\b(deadline|fast-paced|pressure|deliver|priorit)/i,
    question: "Tell me about a time you had several urgent tasks at once. How did you decide what to do first?",
    why: "Tests prioritisation and composure when things pile up.",
  },
  {
    cue: /\b(lead|manag|mentor|supervis|coach)/i,
    question: "Give an example of when you led others through a change or a tough project.",
    why: "Looks for leadership you've actually exercised, formally or informally.",
  },
  {
    cue: /\b(data|analy|report|metric|kpi)/i,
    question: "Tell me about a decision you made based on data. What did the data show and what happened?",
    why: "Tests whether you use evidence rather than gut feel.",
  },
  {
    cue: /\b(improv|optimi|process|efficien|automat)/i,
    question: "Describe a process you improved. What was the before and after?",
    why: "Shows initiative and the ability to measure impact.",
  },
];

const FALLBACK_BEHAVIORAL = [
  {
    question: "Tell me about a mistake you made at work and what you learned from it.",
    why: "Tests self-awareness and accountability.",
  },
  {
    question: "Describe a time you had to learn something new quickly.",
    why: "Shows adaptability and how you approach unfamiliar work.",
  },
  {
    question: "Tell me about an achievement you're proud of and your specific part in it.",
    why: "Lets you show impact — be clear about what YOU did.",
  },
];

/**
 * Likely interview questions for a role, generated deterministically from
 * the job title and description — no AI, no invented facts about the
 * employer. Skill questions come straight from the terms the description
 * emphasises; behavioural questions are chosen by what the ad mentions.
 */
export function generateInterviewQuestions(input: { jobTitle: string; company?: string; jobDescription: string }): InterviewQuestion[] {
  const title = input.jobTitle.trim() || "this";
  const company = input.company?.trim();
  const description = input.jobDescription;
  const titleWords = new Set(title.toLowerCase().split(/\s+/));

  const questions: InterviewQuestion[] = [
    {
      category: "opening",
      question: `Tell me about yourself and why you're interested in this ${title} role.`,
      why: "Your 60–90 second pitch: current role, most relevant experience, and why this job is the logical next step.",
    },
    {
      category: "motivation",
      question: company ? `Why do you want to work at ${company}?` : "What attracts you to this role and company?",
      why: "Checks you've researched them. Mention something specific about the company, not just the job.",
    },
  ];

  const skills = extractKeywords(description, 12)
    .filter((k) => !k.split(" ").every((w) => titleWords.has(w)))
    .slice(0, 4);
  for (const skill of skills) {
    questions.push({
      category: "skill",
      skill,
      question: `This role involves ${skill}. Walk me through a time you used it — what did you do and what was the result?`,
      why: `"${skill}" is emphasised in the job description, so expect them to probe it.`,
    });
  }

  const behavioral = BEHAVIORAL.filter((b) => b.cue.test(description)).slice(0, 3);
  for (const b of behavioral) questions.push({ category: "behavioral", question: b.question, why: b.why });
  for (const b of FALLBACK_BEHAVIORAL.slice(0, Math.max(0, 3 - behavioral.length))) {
    questions.push({ category: "behavioral", question: b.question, why: b.why });
  }

  if (/\b(senior|lead|head|manager|principal|director)\b/i.test(title)) {
    questions.push({
      category: "role",
      question: "How do you set direction and standards for the people around you?",
      why: "Senior roles are judged on how you multiply others' output, not just your own.",
    });
  } else if (/\b(junior|graduate|intern|trainee|entry|assistant)\b/i.test(title)) {
    questions.push({
      category: "role",
      question: "What have you learned recently on your own, and how did you go about it?",
      why: "For early-career roles, curiosity and learning speed matter more than experience.",
    });
  } else {
    questions.push({
      category: "role",
      question: `What would you focus on in your first 90 days as ${title}?`,
      why: "Tests whether you understand the role's priorities and can plan.",
    });
  }

  questions.push({
    category: "closing",
    question: "Do you have any questions for us?",
    why: "Always say yes. Ask about the team, what success looks like in 6 months, or the biggest challenge in the role.",
  });

  return questions;
}
