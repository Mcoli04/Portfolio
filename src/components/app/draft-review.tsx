"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function DraftReview({
  applicationId,
  resumeText,
  coverLetterText,
}: {
  applicationId: string;
  resumeText: string;
  coverLetterText: string;
}) {
  const router = useRouter();
  const [resume, setResume] = useState(resumeText);
  const [coverLetter, setCoverLetter] = useState(coverLetterText);
  const [busy, setBusy] = useState<"approve" | "discard" | null>(null);

  async function decide(action: "approve" | "discard") {
    setBusy(action);
    try {
      const body =
        action === "discard"
          ? { action }
          : {
              action,
              ...(resume !== resumeText ? { resumeText: resume } : {}),
              ...(coverLetter !== coverLetterText ? { coverLetterText: coverLetter } : {}),
            };
      const res = await fetch(`/api/applications/${applicationId}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");

      if (action === "discard") toast.success("Application discarded — nothing was sent.");
      else if (data.status === "submitted") toast.success("Application sent.");
      else if (data.status === "manual_required") toast.info(data.outcome?.reason ?? "This application needs your input.");
      else toast.success("Approved — your application is being sent.");
      router.push("/applications");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong.");
      setBusy(null);
    }
  }

  const emptyDraft = !resume.trim() || !coverLetter.trim();

  return (
    <div className="space-y-6">
      <label className="block">
        <span className="text-sm font-semibold text-slate-900">Tailored CV</span>
        <textarea
          value={resume}
          onChange={(e) => setResume(e.target.value)}
          rows={16}
          className="mt-2 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs leading-relaxed text-slate-700 focus:border-brand-500 focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-900">Cover letter</span>
        <textarea
          value={coverLetter}
          onChange={(e) => setCoverLetter(e.target.value)}
          rows={12}
          className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm leading-relaxed text-slate-700 focus:border-brand-500 focus:outline-none"
        />
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button onClick={() => decide("approve")} disabled={busy !== null || emptyDraft}>
          {busy === "approve" ? "Sending..." : "Approve & send"}
        </Button>
        <Button variant="outline" onClick={() => decide("discard")} disabled={busy !== null}>
          {busy === "discard" ? "Discarding..." : "Don't apply"}
        </Button>
      </div>
      <p className="text-xs text-slate-400">Whatever is in these boxes when you approve is exactly what gets sent.</p>
    </div>
  );
}
