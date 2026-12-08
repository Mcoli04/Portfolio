import type { InterviewQuestion, QuestionCategory } from "@/lib/tools/interview-questions";

export const CATEGORY_LABELS: Record<QuestionCategory, string> = {
  opening: "Opening",
  motivation: "Motivation",
  skill: "Skills from the job ad",
  behavioral: "Behavioural",
  role: "About the role",
  closing: "Closing",
};

export function InterviewQuestionList({ questions }: { questions: InterviewQuestion[] }) {
  return (
    <ol className="space-y-3">
      {questions.map((q, i) => (
        <li key={i} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">{CATEGORY_LABELS[q.category]}</p>
          <p className="mt-1 font-medium text-slate-900">{q.question}</p>
          <p className="mt-1 text-sm text-slate-500">{q.why}</p>
        </li>
      ))}
    </ol>
  );
}
