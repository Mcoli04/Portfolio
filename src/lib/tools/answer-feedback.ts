import { containsTerm } from "./keywords";

export interface AnswerFeedback {
  rating: "needs_work" | "good" | "strong";
  wordCount: number;
  star: { situation: boolean; action: boolean; result: boolean };
  hasMetrics: boolean;
  usesFirstPerson: boolean;
  mentionsSkill: boolean | null;
  strengths: string[];
  tips: string[];
}

const SITUATION = /\b(when|while|at my (last|previous)|in my (last|previous|current)|we were|the (team|company|project) (was|had)|there was)\b/i;
const ACTION = /\b(i (decided|built|created|led|organi[sz]ed|set up|introduced|designed|analy[sz]ed|wrote|spoke|negotiated|fixed|implemented|trained|managed|proposed|took))\b/i;
const RESULT = /\b(as a result|result(ed)? in|which (meant|led)|outcome|we (saved|reduced|increased|grew|cut|achieved|delivered)|in the end|ended up)\b/i;

/**
 * Structural feedback on a practice answer: length, STAR shape, specifics,
 * and whether it speaks to the skill being asked about. It judges only the
 * shape of what the user wrote — it never adds facts or rewrites the answer.
 */
export function assessAnswer(answer: string, options: { skill?: string } = {}): AnswerFeedback {
  const text = answer.trim();
  const wordCount = text ? text.split(/\s+/).length : 0;
  const star = { situation: SITUATION.test(text), action: ACTION.test(text), result: RESULT.test(text) };
  const hasMetrics = /\d+\s?%|€\s?\d|\$\s?\d|\b\d+\s?(hours|days|weeks|months|people|clients|customers|tickets|projects)\b/i.test(text);
  const usesFirstPerson = /\bi\b/i.test(text);
  const mentionsSkill = options.skill ? containsTerm(text, options.skill) : null;

  const strengths: string[] = [];
  const tips: string[] = [];

  if (wordCount < 60) tips.push("It's short. Aim for 150–300 words (about 1–2 minutes spoken) so there's room for context, what you did, and the outcome.");
  else if (wordCount > 400) tips.push("It's long. Cut background detail and get to what you did sooner — interviewers lose the thread after ~2 minutes.");
  else strengths.push("Good length for a spoken answer.");

  if (star.situation) strengths.push("Sets up the situation.");
  else tips.push("Open with the situation: where you were and what the problem was, in one or two sentences.");
  if (star.action) strengths.push("Explains what you did.");
  else tips.push('Spell out the actions YOU took ("I analysed…", "I proposed…"), not just what happened.');
  if (star.result) strengths.push("Ends with an outcome.");
  else tips.push("Finish with the result — what changed because of what you did.");

  if (hasMetrics) strengths.push("Uses concrete numbers.");
  else tips.push("Add a number if you truthfully have one (time saved, % improvement, people helped).");

  if (!usesFirstPerson && wordCount > 0) tips.push('Say "I", not only "we" — they\'re hiring you, so make your own part clear.');
  if (mentionsSkill === false) tips.push(`The question is about "${options.skill}". Name it and show how you used it.`);

  const score =
    Number(star.situation) + Number(star.action) * 2 + Number(star.result) * 2 + Number(hasMetrics) + Number(wordCount >= 60 && wordCount <= 400);
  const rating = score >= 6 ? "strong" : score >= 3 ? "good" : "needs_work";

  return { rating, wordCount, star, hasMetrics, usesFirstPerson, mentionsSkill, strengths, tips };
}
