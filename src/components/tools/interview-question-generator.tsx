"use client";

import { useState } from "react";
import { generateInterviewQuestions, type InterviewQuestion } from "@/lib/tools/interview-questions";
import { InterviewQuestionList } from "./interview-question-list";

const field = "mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-700 focus:border-brand-500 focus:outline-none";

export function InterviewQuestionGenerator() {
  const [jobTitle, setJobTitle] = useState("");
  const [company, setCompany] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [questions, setQuestions] = useState<InterviewQuestion[] | null>(null);

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setQuestions(generateInterviewQuestions({ jobTitle, company, jobDescription }));
        }}
      >
        <label className="block text-sm font-semibold text-slate-900">
          Job title
          <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={field} required />
        </label>
        <label className="block text-sm font-semibold text-slate-900">
          Company <span className="font-normal text-slate-400">(optional)</span>
          <input value={company} onChange={(e) => setCompany(e.target.value)} className={field} />
        </label>
        <label className="block text-sm font-semibold text-slate-900">
          Job description
          <textarea value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} rows={10} className={field} />
        </label>
        <button type="submit" className="h-11 rounded-xl bg-brand-600 px-5 text-sm font-medium text-white hover:bg-brand-700">
          Generate questions
        </button>
      </form>
      <div>{questions && <InterviewQuestionList questions={questions} />}</div>
    </div>
  );
}
