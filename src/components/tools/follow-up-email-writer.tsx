"use client";

import { useState } from "react";
import { toast } from "sonner";
import { generateFollowUpEmail, type FollowUpEmail, type FollowUpStage } from "@/lib/tools/follow-up-email";

const field = "mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-700 focus:border-brand-500 focus:outline-none";

const STAGES: { value: FollowUpStage; label: string }[] = [
  { value: "after_applying", label: "Just applied" },
  { value: "after_interview", label: "Thank you after an interview" },
  { value: "no_response", label: "Haven't heard back" },
];

export function FollowUpEmailWriter() {
  const [form, setForm] = useState({ candidateName: "", company: "", role: "", contactName: "", highlight: "" });
  const [stage, setStage] = useState<FollowUpStage>("after_interview");
  const [email, setEmail] = useState<FollowUpEmail | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  const highlightLabel =
    stage === "after_interview"
      ? "Something you discussed (optional)"
      : stage === "no_response"
        ? "Anything new since you applied (optional)"
        : "One line on why you're a fit (optional)";

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setEmail(generateFollowUpEmail({ ...form, stage }));
        }}
      >
        <div className="flex flex-wrap gap-2">
          {STAGES.map((s) => (
            <button
              type="button"
              key={s.value}
              onClick={() => setStage(s.value)}
              className={
                stage === s.value
                  ? "rounded-full bg-brand-600 px-3 py-1.5 text-xs font-medium text-white"
                  : "rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600"
              }
            >
              {s.label}
            </button>
          ))}
        </div>
        <label className="block text-sm font-semibold text-slate-900">
          Your name
          <input value={form.candidateName} onChange={set("candidateName")} className={field} required />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-900">
            Company
            <input value={form.company} onChange={set("company")} className={field} required />
          </label>
          <label className="block text-sm font-semibold text-slate-900">
            Role
            <input value={form.role} onChange={set("role")} className={field} required />
          </label>
        </div>
        <label className="block text-sm font-semibold text-slate-900">
          Contact name <span className="font-normal text-slate-400">(optional)</span>
          <input value={form.contactName} onChange={set("contactName")} className={field} />
        </label>
        <label className="block text-sm font-semibold text-slate-900">
          {highlightLabel}
          <input value={form.highlight} onChange={set("highlight")} className={field} />
        </label>
        <button type="submit" className="h-11 rounded-xl bg-brand-600 px-5 text-sm font-medium text-white hover:bg-brand-700">
          Write my email
        </button>
      </form>

      {email && (
        <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Subject</p>
          <p className="font-medium text-slate-900">{email.subject}</p>
          <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700">{email.body}</pre>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`);
              toast.success("Copied.");
            }}
            className="mt-4 h-9 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Copy email
          </button>
        </div>
      )}
    </div>
  );
}
