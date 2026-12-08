import type { Job, Profile } from "@/lib/types/database";
import { containsTerm } from "@/lib/tools/keywords";
import { generateInterviewQuestions, type InterviewQuestion } from "@/lib/tools/interview-questions";

export interface PrepQuestion extends InterviewQuestion {
  /** Guidance built only from facts on the user's own profile — never invented. */
  talkingPoint: string | null;
}

/** The profile's own wording for a skill (e.g. "SQL"), or null when the profile doesn't mention it. */
function profileSkillMatch(profile: Pick<Profile, "skills" | "job_titles" | "headline">, skill: string): string | null {
  const exact = (profile.skills ?? []).find((s) => containsTerm(s, skill) && s.trim().split(/\s+/).length === skill.split(" ").length);
  if (exact) return exact.trim();
  const sources = [...(profile.skills ?? []), ...(profile.job_titles ?? []), profile.headline ?? ""];
  return sources.some((s) => containsTerm(s, skill)) ? skill : null;
}

export function talkingPointFor(
  question: InterviewQuestion,
  profile: Pick<Profile, "skills" | "job_titles" | "headline" | "years_experience">,
  company: string
): string | null {
  switch (question.category) {
    case "opening": {
      const parts: string[] = [];
      if (profile.job_titles?.[0]) parts.push(`your most recent role as ${profile.job_titles[0]}`);
      if (profile.years_experience) parts.push(`${profile.years_experience} years of experience`);
      if (profile.skills?.length) parts.push(`strengths in ${profile.skills.slice(0, 3).join(", ")}`);
      return parts.length
        ? `From your CV: lead with ${parts.join(", ")}, then say why this role is the natural next step.`
        : "Cover your current situation, your most relevant experience, and why this role is the natural next step.";
    }
    case "motivation":
      return `Name one specific thing about ${company} (a product, value or recent news) and connect it to what you want next.`;
    case "skill": {
      if (!question.skill) return null;
      const onProfile = profileSkillMatch(profile, question.skill);
      return onProfile
        ? `Your CV lists ${onProfile}. Pick one specific example and quantify the result.`
        : `${question.skill} isn't on your CV. If you have related experience, describe it honestly; if not, say how you'd get up to speed. Don't claim experience you don't have.`;
    }
    case "behavioral":
      return "Use STAR: the Situation in a sentence, your Task, the Actions you took, and the Result (with a number if you have one).";
    default:
      return null;
  }
}

/** Interview prep for one application: likely questions, each with grounded guidance. */
export function buildInterviewPrep(job: Pick<Job, "title" | "company_name" | "description" | "requirements" | "responsibilities">, profile: Profile): PrepQuestion[] {
  const jobDescription = [job.description, job.responsibilities, job.requirements].filter(Boolean).join("\n");
  return generateInterviewQuestions({ jobTitle: job.title, company: job.company_name, jobDescription }).map((q) => ({
    ...q,
    talkingPoint: talkingPointFor(q, profile, job.company_name),
  }));
}
