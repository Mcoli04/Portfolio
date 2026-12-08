"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CATEGORY_LABELS } from "@/components/tools/interview-question-list";
import type { PrepQuestion } from "@/lib/interview/prep";
import type { AnswerFeedback } from "@/lib/tools/answer-feedback";
import { cn } from "@/lib/utils";

const RATING: Record<AnswerFeedback["rating"], { label: string; className: string }> = {
  strong: { label: "Strong answer", className: "bg-emerald-100 text-emerald-700" },
  good: { label: "Good start", className: "bg-sky-100 text-sky-700" },
  needs_work: { label: "Needs work", className: "bg-amber-100 text-amber-800" },
};

function PracticeBox({ applicationId, question }: { applicationId: string; question: PrepQuestion }) {
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ feedback: AnswerFeedback; coaching: string | null } | null>(null);

  async function submit() {
    setLoading(true);
    try {
      const res = await fetch("/api/interview/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId, question: question.question, answer, skill: question.skill }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not get feedback.");
      setResult(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not get feedback.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <textarea
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        rows={6}
        maxLength={4000}
        placeholder="Type your answer as you'd say it..."
        className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-700 focus:border-brand-500 focus:outline-none"
      />
      <Button size="sm" onClick={submit} disabled={loading || !answer.trim()}>
        {loading ? "Reviewing..." : "Get feedback"}
      </Button>
      {result && (
        <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
          <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", RATING[result.feedback.rating].className)}>
            {RATING[result.feedback.rating].label} · {result.feedback.wordCount} words
          </span>
          {result.feedback.strengths.length > 0 && (
            <ul className="list-inside list-disc text-emerald-700">
              {result.feedback.strengths.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          )}
          {result.feedback.tips.length > 0 && (
            <ul className="list-inside list-disc text-slate-700">
              {result.feedback.tips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          {result.coaching && (
            <div className="border-t border-slate-200 pt-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Coach&apos;s notes</p>
              <p className="mt-1 whitespace-pre-wrap text-slate-700">{result.coaching}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function InterviewPrep({ applicationId, questions }: { applicationId: string; questions: PrepQuestion[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ol className="space-y-3">
      {questions.map((q, i) => (
        <li key={i} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">{CATEGORY_LABELS[q.category]}</p>
          <p className="mt-1 font-medium text-slate-900">{q.question}</p>
          <p className="mt-1 text-sm text-slate-500">{q.why}</p>
          {q.talkingPoint && <p className="mt-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">{q.talkingPoint}</p>}
          {open === i ? (
            <PracticeBox applicationId={applicationId} question={q} />
          ) : (
            <button onClick={() => setOpen(i)} className="mt-3 text-sm font-medium text-brand-600 hover:underline">
              Practise this answer
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}
