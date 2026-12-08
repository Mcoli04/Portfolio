"use client";

import { useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { checkResumeForAts } from "@/lib/tools/ats-check";
import { cn } from "@/lib/utils";

const field = "mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-700 focus:border-brand-500 focus:outline-none";

export function AtsChecker() {
  const [resume, setResume] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const result = useMemo(() => (submitted ? checkResumeForAts(resume, jobDescription) : null), [submitted, resume, jobDescription]);

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(true);
        }}
      >
        <label className="block text-sm font-semibold text-slate-900">
          Your CV (paste the text)
          <textarea value={resume} onChange={(e) => setResume(e.target.value)} rows={12} className={field} required />
        </label>
        <label className="block text-sm font-semibold text-slate-900">
          Job description <span className="font-normal text-slate-400">(optional, for keyword matching)</span>
          <textarea value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} rows={8} className={field} />
        </label>
        <button type="submit" className="h-11 rounded-xl bg-brand-600 px-5 text-sm font-medium text-white hover:bg-brand-700">
          Check my CV
        </button>
        <p className="text-xs text-slate-400">Runs in your browser — your CV isn&apos;t uploaded or stored.</p>
      </form>

      {result && (
        <div className="space-y-5 rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Estimated ATS score</p>
            <p className="text-5xl font-extrabold text-slate-900">
              {result.score}
              <span className="text-xl text-slate-400">/100</span>
            </p>
            {result.keywordScore !== null && (
              <p className="mt-1 text-sm text-slate-500">
                Matches {result.matched.length} of {result.matched.length + result.missing.length} key terms from the job description.
              </p>
            )}
          </div>

          {result.missing.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-slate-900">Missing keywords</p>
              <p className="text-xs text-slate-500">Add the ones that are genuinely true for you, in your own words.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {result.missing.map((k) => (
                  <span key={k} className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          )}
          {result.matched.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-slate-900">Matched keywords</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {result.matched.map((k) => (
                  <span key={k} className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          )}

          <ul className="space-y-2">
            {result.checks.map((c) => (
              <li key={c.id} className="flex gap-2 text-sm">
                {c.passed ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />}
                <span className={cn(c.passed ? "text-slate-700" : "text-slate-900")}>
                  {c.label}
                  {!c.passed && <span className="block text-xs text-slate-500">{c.tip}</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-400">
            An estimate based on the checks above. Real ATS systems vary, but these are the things they commonly look for.
          </p>
        </div>
      )}
    </div>
  );
}
