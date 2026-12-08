import { containsTerm, extractKeywords } from "./keywords";

export interface AtsCheck {
  id: string;
  label: string;
  passed: boolean;
  tip: string;
}

export interface AtsCheckResult {
  /** 0–100 overall estimate. */
  score: number;
  /** null when no job description was given. */
  keywordScore: number | null;
  matched: string[];
  missing: string[];
  checks: AtsCheck[];
  wordCount: number;
}

const SECTION_PATTERNS: { id: string; label: string; pattern: RegExp }[] = [
  { id: "experience", label: "Experience section", pattern: /\b(experience|employment|work history|career history)\b/i },
  { id: "education", label: "Education section", pattern: /\b(education|qualifications|academic)\b/i },
  { id: "skills", label: "Skills section", pattern: /\b(skills|competencies|technical skills)\b/i },
];

/**
 * An honest, explainable estimate of how well a CV will parse and match in
 * an applicant tracking system. Every point of the score comes from a
 * check the user can see — keyword coverage against the job description
 * and basic structure — not from a hidden model.
 */
export function checkResumeForAts(resumeText: string, jobDescription: string): AtsCheckResult {
  const resume = resumeText.trim();
  const wordCount = resume ? resume.split(/\s+/).length : 0;

  const checks: AtsCheck[] = [
    {
      id: "email",
      label: "Email address",
      passed: /[^\s@]+@[^\s@]+\.[^\s@]+/.test(resume),
      tip: "Add your email near the top so recruiters can reach you.",
    },
    {
      id: "phone",
      label: "Phone number",
      passed: /(\+?\d[\d\s().-]{6,}\d)/.test(resume),
      tip: "Add a phone number, including the country code (e.g. +356).",
    },
    ...SECTION_PATTERNS.map(({ id, label, pattern }) => ({
      id,
      label,
      passed: pattern.test(resume),
      tip: `Use a clear "${label.replace(" section", "")}" heading — ATS software looks for standard section names.`,
    })),
    {
      id: "dates",
      label: "Dates for your roles",
      passed: /\b(19|20)\d{2}\b/.test(resume),
      tip: "Include start and end years for each role (e.g. 2021 – 2024).",
    },
    {
      id: "length",
      label: "Length between 250 and 1,200 words",
      passed: wordCount >= 250 && wordCount <= 1200,
      tip:
        wordCount < 250
          ? "Your CV looks short. Add detail on what you did and achieved in each role."
          : "Your CV looks long. Trim older or less relevant roles to keep it focused.",
    },
    {
      id: "metrics",
      label: "Measurable results",
      passed: /\d+\s?%|€\s?\d|\$\s?\d|\b\d{2,}\b/.test(resume.replace(/\b(19|20)\d{2}\b/g, "")),
      tip: "Add numbers to your achievements (e.g. 'cut processing time by 30%').",
    },
  ];

  const keywords = jobDescription.trim() ? extractKeywords(jobDescription, 20) : [];
  const matched = keywords.filter((k) => containsTerm(resume, k));
  const missing = keywords.filter((k) => !containsTerm(resume, k));
  const keywordScore = keywords.length ? Math.round((matched.length / keywords.length) * 100) : null;

  const structureScore = (checks.filter((c) => c.passed).length / checks.length) * 100;
  const score = Math.round(keywordScore === null ? structureScore : keywordScore * 0.7 + structureScore * 0.3);

  return { score: resume ? score : 0, keywordScore, matched, missing, checks, wordCount };
}
