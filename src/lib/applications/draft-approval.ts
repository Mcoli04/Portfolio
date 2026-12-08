import type { SupabaseClient } from "@supabase/supabase-js";
import type { Application } from "@/lib/types/database";

export const MAX_DRAFT_LENGTH = 20000;

export type DraftDecision =
  | { action: "approve"; resumeText?: string; coverLetterText?: string }
  | { action: "discard" };

export type DraftDecisionResult =
  | { ok: true; action: "approve"; application: Application }
  | { ok: true; action: "discard" }
  | { ok: false; status: number; error: string };

/** Validates an untrusted request body into a DraftDecision. */
export function parseDraftDecision(body: unknown): DraftDecision | { error: string } {
  if (!body || typeof body !== "object") return { error: "Request body must be a JSON object." };
  const { action, resumeText, coverLetterText } = body as Record<string, unknown>;
  if (action === "discard") return { action: "discard" };
  if (action !== "approve") return { error: "action must be 'approve' or 'discard'." };

  for (const [name, value] of [
    ["resumeText", resumeText],
    ["coverLetterText", coverLetterText],
  ] as const) {
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim()) return { error: `${name} must be non-empty text.` };
    if (value.length > MAX_DRAFT_LENGTH) return { error: `${name} is too long.` };
  }
  return {
    action: "approve",
    resumeText: resumeText as string | undefined,
    coverLetterText: coverLetterText as string | undefined,
  };
}

/**
 * Applies the user's decision on drafts that are awaiting approval.
 * Approving saves any edits into the exact submitted_documents rows the
 * engine will send, stamps drafts_approved_at, and requeues the
 * application; the engine then sends those documents verbatim. Discarding
 * withdraws the application — nothing is ever sent.
 */
export async function applyDraftDecision(
  supabase: SupabaseClient,
  userId: string,
  applicationId: string,
  decision: DraftDecision
): Promise<DraftDecisionResult> {
  const { data: application, error } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .eq("user_id", userId)
    .maybeSingle<Application>();
  if (error) return { ok: false, status: 500, error: "Could not load application." };
  if (!application) return { ok: false, status: 404, error: "Application not found." };
  if (application.status !== "awaiting_approval") {
    return { ok: false, status: 409, error: "This application isn't waiting for your approval." };
  }

  if (decision.action === "discard") {
    const { error: updateError } = await supabase
      .from("applications")
      .update({ status: "withdrawn" })
      .eq("id", application.id)
      .eq("status", "awaiting_approval");
    if (updateError) return { ok: false, status: 500, error: "Could not discard the application." };
    await supabase.from("application_events").insert({ application_id: application.id, event_type: "DRAFTS_DISCARDED", metadata: {} });
    return { ok: true, action: "discard" };
  }

  if (!application.submitted_resume_id || !application.cover_letter_id) {
    return { ok: false, status: 409, error: "The drafts for this application are missing." };
  }

  const edits: { id: string; text: string }[] = [];
  if (decision.resumeText !== undefined) edits.push({ id: application.submitted_resume_id, text: decision.resumeText });
  if (decision.coverLetterText !== undefined) edits.push({ id: application.cover_letter_id, text: decision.coverLetterText });

  for (const edit of edits) {
    const { error: docError } = await supabase
      .from("submitted_documents")
      .update({ content_text: edit.text })
      .eq("id", edit.id)
      .eq("application_id", application.id);
    if (docError) return { ok: false, status: 500, error: "Could not save your edits." };
  }

  const { data: approved, error: approveError } = await supabase
    .from("applications")
    .update({ status: "queued", drafts_approved_at: new Date().toISOString() })
    .eq("id", application.id)
    .eq("status", "awaiting_approval")
    .select()
    .maybeSingle<Application>();
  if (approveError) return { ok: false, status: 500, error: "Could not approve the application." };
  if (!approved) return { ok: false, status: 409, error: "This application isn't waiting for your approval." };

  await supabase.from("application_events").insert({
    application_id: application.id,
    event_type: "DRAFTS_APPROVED",
    metadata: { editedResume: decision.resumeText !== undefined, editedCoverLetter: decision.coverLetterText !== undefined },
  });
  return { ok: true, action: "approve", application: approved };
}
