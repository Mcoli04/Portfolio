import type { SupabaseClient } from "@supabase/supabase-js";
import type { Application, AnswerLibraryEntry, Job, Profile, ResumeVersion } from "@/lib/types/database";
import { tailorCvForJob } from "@/lib/ai/cv-tailoring";
import { generateCoverLetter } from "@/lib/ai/cover-letter";
import { answerQuestion } from "@/lib/ai/answer-questions";
import { normalizeAnswerForField } from "./answer-normalization";
import { isIdentityRole, isDocumentRole, resolveIdentityFieldValue, hasDocumentData } from "./identity-fields";
import { syncPendingQuestions, getApplicationOnlyAnswers } from "./pending-questions";
import { normalizeApplicationOnlyAnswer } from "./application-only-answer";
import { getApplicationProvider } from "./provider-registry";
import { selectChannel } from "./channel-selection";
import type { ApplicationProvider, CandidateApplicationData, FormField } from "./types";
import { isBillingConfigured } from "@/lib/config";
import { hasAutoApplyCredit, providerConsumesCredit } from "@/lib/billing/plans";

export type EngineOutcome =
  | { status: "submitted"; externalApplicationId?: string; provider: string }
  | { status: "manual_required"; reason: string }
  | { status: "awaiting_approval"; reason: string }
  | { status: "failed"; reason: string };

export interface EngineOptions {
  /**
   * Whether Auto Apply credits are checked before, and charged after, a
   * real submission. Defaults to whether billing is configured: with no
   * way to buy credits, none are required.
   */
  enforceCredits?: boolean;
}

interface RunContext {
  supabase: SupabaseClient;
  application: Application;
  job: Job;
  profile: Profile;
  resumeVersion: ResumeVersion | null;
  /**
   * Test-only override for provider selection — bypasses selectProvider(job)
   * so tests can exercise getApplicationForm()/answerQuestion() wiring
   * against a fake provider without needing a real, live one. Production
   * call sites (api/applications/apply/route.ts, application-worker.ts)
   * never set this, so selectProvider(job) governs every real request
   * exactly as before.
   */
  provider?: ApplicationProvider;
}

async function logEvent(
  supabase: SupabaseClient,
  applicationId: string,
  eventType: string,
  metadata: Record<string, unknown> = {}
) {
  const { error } = await supabase
    .from("application_events")
    .insert({ application_id: applicationId, event_type: eventType, metadata });

  if (error) {
    console.error(`[engine] failed to log application event ${eventType}`, error.message);
  }
}

/**
 * Decides which channel handles a job, following the decision tree in
 * spec §16: demo jobs always go to the internal sandbox; otherwise API →
 * configured ATS → permitted browser automation → authorised email →
 * manual. A provider that isn't actually LIVE is skipped rather than used,
 * so the engine never fabricates a submission through a fake channel.
 *
 * Browser automation is additionally gated on
 * BrowserAutomationApplicationProvider.isDomainAllowed(): a job having an
 * application_url is not by itself enough to attempt automation — that
 * would mean every real job with no verified submission provider (e.g. a
 * freshly-ingested Greenhouse job) launches a real browser on a swipe. Only
 * an employer/domain someone has explicitly reviewed and allowlisted
 * (BROWSER_AUTOMATION_ALLOWED_DOMAINS) reaches submitLive(); everything
 * else with no other channel returns null here and resolves to
 * manual_required with that job's real application_url, without ever
 * touching Playwright.
 *
 * This is a thin wrapper around channel-selection.ts's selectChannel() —
 * the one authoritative implementation of this decision tree, also used by
 * jobs/auto-apply-supported.ts to compute the persisted auto_apply_supported
 * flag, so the two can never drift out of sync. Unwrapping the result back
 * to a plain ApplicationProvider | null here preserves this function's
 * existing external behavior/signature exactly — every call site (this
 * file, api/applications/apply/route.ts via engine.run(), the worker, the
 * admin retry route) is unaffected by the refactor.
 */
export function selectProvider(job: Job): ApplicationProvider | null {
  const selection = selectChannel({
    isDemoSource: job.source === "demo",
    applicationMethod: job.application_method,
    applicationProvider: job.application_provider,
    applicationEmail: job.application_email,
    applicationUrl: job.application_url,
  });
  return selection.kind === "none" ? null : selection.provider;
}

/**
 * Orchestrates one application end to end (spec §16, §22, §35). Every stage
 * writes an application_events row so the tracker and admin dashboard have
 * a full audit trail, and the applications row is only ever marked
 * "submitted" once the chosen provider actually confirmed it.
 */
export class ApplicationAutomationEngine {
  private readonly enforceCredits: boolean;

  constructor(options: EngineOptions = {}) {
    this.enforceCredits = options.enforceCredits ?? isBillingConfigured;
  }

  async run(ctx: RunContext): Promise<EngineOutcome> {
    const { supabase, application, job, profile, resumeVersion } = ctx;

    if (!profile.auto_apply_authorized) {
      await logEvent(supabase, application.id, "MANUAL_ACTION_REQUIRED", { reason: "auto_apply_not_authorized" });
      return { status: "manual_required", reason: "Auto Apply has not been authorized for this account." };
    }

    await logEvent(supabase, application.id, "APPLICATION_STARTED", { jobId: job.id });

    if (!resumeVersion) {
      await this.markManual(supabase, application, "No parsed CV is available to submit.", { clearChannel: true });
      return { status: "manual_required", reason: "No CV on file." };
    }
    await logEvent(supabase, application.id, "CV_SELECTED", { resumeVersionId: resumeVersion.id });

    const provider = ctx.provider ?? selectProvider(job);
    if (!provider) {
      // No LIVE submission channel exists for this job (e.g. Greenhouse
      // stays NOT_CONFIGURED until a real employer partnership grants
      // Apply API access) — but that's a submission-authorization fact,
      // not a reason to also throw away read-only visibility into the
      // employer's form. Best-effort, side-effect-only: never changes the
      // manual_required outcome below, never attempts submission.
      await this.inspectRawProviderFormForPendingQuestions(supabase, application, job, profile, resumeVersion);
      await this.markManual(supabase, application, "No supported automatic application channel for this job.", {
        clearChannel: true,
      });
      return { status: "manual_required", reason: "No automatic application channel available." };
    }

    let resumeText: string;
    let coverLetterText: string;
    let submittedResumeDocId: string | undefined;
    let coverLetterDocId: string | undefined;

    if (application.drafts_approved_at) {
      // The user approved (and possibly edited) these exact drafts. Send
      // those — never silently regenerate different documents they didn't see.
      const approved = await this.loadApprovedDrafts(supabase, application);
      if (!approved) {
        await supabase.from("applications").update({ drafts_approved_at: null }).eq("id", application.id);
        const reason = "The CV and cover letter you approved could not be found. Please review the application again.";
        await this.markManual(supabase, application, reason, { channel: { method: job.application_method, provider: provider.key } });
        return { status: "manual_required", reason };
      }
      ({ resumeText, coverLetterText, submittedResumeDocId, coverLetterDocId } = approved);
      await logEvent(supabase, application.id, "APPROVED_DRAFTS_USED", { approvedAt: application.drafts_approved_at });
    } else {
      const baseResumeText = resumeVersion.parsed_data ? summarizeParsedCv(resumeVersion.parsed_data as never, profile) : profileToResumeText(profile);

      const tailored = await tailorCvForJob(baseResumeText, resumeVersion.parsed_data, job);
      const { data: submittedResumeDoc } = await supabase
        .from("submitted_documents")
        .insert({
          application_id: application.id,
          user_id: profile.id,
          doc_type: "resume",
          content_text: tailored.text,
          tailored: tailored.tailored,
        })
        .select()
        .single();
      await logEvent(supabase, application.id, "CV_TAILORED", { tailored: tailored.tailored });

      const coverLetter = await generateCoverLetter(profile, job);
      const { data: coverLetterDoc } = await supabase
        .from("submitted_documents")
        .insert({
          application_id: application.id,
          user_id: profile.id,
          doc_type: "cover_letter",
          content_text: coverLetter.text,
          tailored: coverLetter.aiAssisted,
        })
        .select()
        .single();
      await logEvent(supabase, application.id, "COVER_LETTER_CREATED", { aiAssisted: coverLetter.aiAssisted });

      resumeText = tailored.text;
      coverLetterText = coverLetter.text;
      submittedResumeDocId = submittedResumeDoc?.id;
      coverLetterDocId = coverLetterDoc?.id;
    }

    const answerResolution = await this.resolveApplicationAnswers(supabase, application, job, profile, provider, {
      resumeText,
      coverLetterText,
    });
    if (answerResolution.blocked) return answerResolution.outcome;

    if (profile.review_drafts_before_submit && !application.drafts_approved_at) {
      const reason = "Your tailored CV and cover letter are ready. Review and approve them to send this application.";
      await supabase
        .from("applications")
        .update({
          status: "awaiting_approval",
          manual_required: false,
          error_message: null,
          submitted_resume_id: submittedResumeDocId,
          cover_letter_id: coverLetterDocId,
          application_method: job.application_method,
          application_provider: provider.key,
        })
        .eq("id", application.id);
      await logEvent(supabase, application.id, "DRAFTS_READY_FOR_APPROVAL", { provider: provider.key });
      await supabase.from("notifications").insert({
        user_id: profile.id,
        type: "drafts_ready_for_approval",
        title: "Application ready to review",
        body: `Your application for ${job.title} at ${job.company_name} is ready. Approve it to send.`,
        metadata: { jobId: job.id, applicationId: application.id },
      });
      return { status: "awaiting_approval", reason };
    }

    const chargesCredit = this.enforceCredits && providerConsumesCredit(provider.key);
    if (chargesCredit) {
      const { data: account, error: accountError } = await supabase
        .from("billing_accounts")
        .select("auto_apply_credits")
        .eq("user_id", profile.id)
        .maybeSingle();
      if (accountError) console.error("[engine] could not read billing account", accountError.message);
      if (!hasAutoApplyCredit(true, account ?? null)) {
        const reason = "You're out of Auto Apply credits. Buy more on the Billing page, or apply on the company's site.";
        await this.markManual(supabase, application, reason, {
          channel: { method: job.application_method, provider: provider.key },
          metadata: { blockedReason: "no_auto_apply_credits" },
        });
        return { status: "manual_required", reason };
      }
    }

    const candidate: CandidateApplicationData = {
      fullName: profile.full_name ?? profile.email,
      firstName: profile.first_name ?? undefined,
      lastName: profile.last_name ?? undefined,
      email: profile.email,
      phone: profile.phone ?? undefined,
      resumeText,
      resumeFileName: resumeVersion.file_name,
      coverLetterText,
      answers: answerResolution.answers,
    };

    await supabase
      .from("applications")
      .update({
        status: "applying",
        submitted_resume_id: submittedResumeDocId,
        cover_letter_id: coverLetterDocId,
        application_method: job.application_method,
        application_provider: provider.key,
      })
      .eq("id", application.id);

    const result = await provider.submitApplication(job, candidate);

    if (result.success) {
      await supabase
        .from("applications")
        .update({
          status: "submitted",
          external_application_id: result.externalApplicationId,
          submitted_at: new Date().toISOString(),
          manual_required: false,
          error_message: null,
        })
        .eq("id", application.id);
      await logEvent(supabase, application.id, "APPLICATION_SUBMITTED", { provider: provider.key, externalApplicationId: result.externalApplicationId });

      if (chargesCredit) {
        // Charged only after the employer confirmed receipt. A failure here
        // must not turn a real submission into an error for the user.
        const { error: chargeError } = await supabase.rpc("charge_auto_apply_credit", { p_application_id: application.id });
        if (chargeError) console.error("[engine] failed to charge Auto Apply credit", chargeError.message);
        else await logEvent(supabase, application.id, "AUTO_APPLY_CREDIT_CHARGED", {});
      }

      const verified = result.externalApplicationId ? await provider.verifySubmission(result.externalApplicationId) : true;
      if (verified) {
        await logEvent(supabase, application.id, "APPLICATION_CONFIRMED", { provider: provider.key });
      }

      await supabase.from("notifications").insert({
        user_id: profile.id,
        type: "application_submitted",
        title: "Application submitted",
        body: `Your application for ${job.title} at ${job.company_name} was submitted successfully.`,
        metadata: { jobId: job.id, applicationId: application.id },
      });

      return { status: "submitted", externalApplicationId: result.externalApplicationId, provider: provider.key };
    }

    if (result.manualRequired) {
      await this.markManual(supabase, application, result.errorMessage ?? "Manual completion required.");
      return { status: "manual_required", reason: result.errorMessage ?? "Manual completion required." };
    }

    await supabase
      .from("applications")
      .update({ status: "failed", error_message: result.errorMessage ?? "Unknown error" })
      .eq("id", application.id);
    await logEvent(supabase, application.id, "APPLICATION_FAILED", { error: result.errorMessage });

    await supabase.from("notifications").insert({
      user_id: profile.id,
      type: "application_failed",
      title: "Application couldn't be completed",
      body: `We couldn't submit your application for ${job.title} at ${job.company_name}. You can retry, apply manually, or pass.`,
      metadata: { jobId: job.id, applicationId: application.id },
    });

    return { status: "failed", reason: result.errorMessage ?? "Unknown error" };
  }

  /**
   * Resolves every field on the employer's application form into
   * candidate.answers. Three disjoint kinds of field, each with its own
   * source of truth: document fields (type "file") are satisfied by the
   * already-prepared resume/cover letter; identity fields (role full_name/
   * first_name/last_name/email/phone) resolve only from structured profile
   * data; everything else is a screening question resolved ONLY through
   * answerQuestion()'s verified Answer Library matching — never CV-derived
   * or AI-generated content. A provider with no form is untouched
   * (identical to the previous no-op behavior). A required field of any
   * kind that can't be safely resolved stops the run before
   * submitApplication() is ever called; an optional one is simply omitted
   * rather than guessed.
   */
  /**
   * The shared per-field resolution logic used both by a real submission
   * attempt (resolveApplicationAnswers, below) and by read-only inspection
   * when no live submission channel exists at all
   * (inspectRawProviderFormForPendingQuestions) — one implementation, so
   * the identity/document/screening-question branching can never drift
   * between the two call sites. Does not fetch the form itself and does
   * not decide what happens with the result (mark manual, persist,
   * build candidate.answers) — callers own that.
   */
  private async resolveFormFields(
    supabase: SupabaseClient,
    profile: Profile,
    form: { fields: FormField[] },
    documents: { resumeText: string; coverLetterText: string | null },
applicationId?: string
  ) : Promise<{
    resolvedQuestions: { field: FormField; answer: string; sourceEntryId: string }[];
    resolvedIdentity: { field: FormField; answer: string; role: string }[];
    unansweredRequired: { field: FormField; reason: string }[];
  }> {
    const applicationOnlyAnswers = applicationId
  ? await getApplicationOnlyAnswers(supabase, applicationId)
  : [];
    const { data: libraryRows } = await supabase
      .from("answer_library")
      .select("*")
      .eq("user_id", profile.id)
      .eq("verified", true)
      .returns<AnswerLibraryEntry[]>();
    const library = libraryRows ?? [];

    // Looked up once, directly by key — not via answerQuestion()'s per-field
    // regex classification of each field's label, which routes many real
    // sponsorship phrasings to a different key ("sponsorship_requirement").
    // Boolean work-authorization resolution always cites this entry (if
    // any) as its audit-trail source, regardless of how a given field is
    // worded — the fact itself always comes from profile.work_authorization.
    const workAuthorizationEntry = library.find((e) => e.question_key === "work_authorization" && e.verified);

    const resolvedQuestions: { field: FormField; answer: string; sourceEntryId: string }[] = [];
    const resolvedIdentity: { field: FormField; answer: string; role: string }[] = [];
    const unansweredRequired: { field: FormField; reason: string }[] = [];

    for (const field of form.fields) {
      // Document fields (type "file") are never screening questions and
      // never contribute a candidate.answers entry — the actual document
      // is already on the candidate object (resumeText/resumeFileBuffer/
      // coverLetterText), which each provider's own submission code reads
      // directly. This branch only confirms the relevant document exists;
      // a file field this app has no recognized data for (role omitted,
      // or an unsupported document type) can never be synthesized.
      if (field.type === "file") {
        const satisfied = isDocumentRole(field.role) ? hasDocumentData(field.role, documents) : false;
        if (!satisfied && field.required) {
          unansweredRequired.push({
            field,
            reason: field.role === "resume" || field.role === "cover_letter" ? `missing_${field.role}_document` : "unrecognized_file_field",
          });
        }
        continue;
      }

      // Identity fields resolve ONLY from structured profile data — never
      // via answerQuestion()/the Answer Library, so a field asking for
      // "Full Name" or "Email" can never be misclassified as a screening
      // question with no verified answer. first_name/last_name come only
      // from profile.first_name/last_name — never split from full_name.
      if (isIdentityRole(field.role)) {
        const value = resolveIdentityFieldValue(field.role, profile);
        if (value) {
          resolvedIdentity.push({ field, answer: value, role: field.role });
        } else if (field.required) {
          unansweredRequired.push({ field, reason: "missing_structured_identity_data" });
        }
        continue;
      }

      // role is "screening_question" (the default when omitted) — unchanged pipeline.
      const applicationOnly = applicationOnlyAnswers.find(
  (answer) => answer.field_id === field.id
);

if (applicationOnly) {
  const normalizedApplicationOnly = normalizeApplicationOnlyAnswer(
    field,
    applicationOnly
  );

  if (normalizedApplicationOnly.ok) {
    resolvedQuestions.push({
      field,
      answer: normalizedApplicationOnly.value,
      sourceEntryId: "application_only",
    });
    continue;
  }

  if (field.required) {
    unansweredRequired.push({
      field,
      reason: normalizedApplicationOnly.reason,
    });
    continue;
  }
}
      const result = await answerQuestion(field.label, library);
      const normalized = normalizeAnswerForField(field, result, {
        workAuthorization: profile.work_authorization,
        workAuthorizationEntryId: workAuthorizationEntry?.id ?? null,
      });
      if (normalized.ok) {
        resolvedQuestions.push({ field, answer: normalized.value, sourceEntryId: normalized.sourceEntryId });
      } else if (field.required) {
        unansweredRequired.push({ field, reason: normalized.reason });
      }
      // Optional field with no safe normalized answer: silently omitted, never fabricated.
    }

    return { resolvedQuestions, resolvedIdentity, unansweredRequired };
  }

  /**
   * Best-effort, read-only inspection for when no LIVE submission channel
   * exists at all (selectProvider() returned null) — so required-question
   * metadata isn't silently lost just because no provider is currently
   * authorized to submit. Looks up the provider DIRECTLY by key,
   * bypassing getStatus()/isConfigured() on purpose: whether a provider
   * may be trusted to submit and whether it may be asked to describe its
   * own form are different questions, and this only ever answers the
   * second one. Never calls submitApplication()/submitLive(), never
   * changes the manual_required outcome/reason the caller sets — this is
   * purely a side effect on application_pending_questions. Fails closed:
   * any error anywhere in here is swallowed so inspection can never turn
   * a clean manual_required into a crash.
   *
   * Document data: a cover letter is always freshly authored per
   * application — there is no pre-existing record of one the way there
   * is a resume — so nothing has genuinely produced one yet at this point
   * in run() (tailoring/generation happen later, and never will for a job
   * with no live channel). Rather than generate one just to check a box
   * (wasting a real OpenAI call for a job that structurally can never be
   * submitted) or invent placeholder text, cover_letter-role fields are
   * always treated as unresolved here — genuinely unknown, not fabricated
   * as present. A resume is different: resumeVersion is already a real,
   * confirmed fact by this point in run() (checked earlier), so a
   * resume-role field is resolved from the same real profile/CV data
   * (profileToResumeText/summarizeParsedCv) already used to build the
   * tailoring input elsewhere in this file — not invented text, just the
   * untailored real content.
   */
  private async inspectRawProviderFormForPendingQuestions(
    supabase: SupabaseClient,
    application: Application,
    job: Job,
    profile: Profile,
    resumeVersion: ResumeVersion
  ): Promise<void> {
    try {
      const rawProvider = job.application_provider ? getApplicationProvider(job.application_provider) : null;
      if (!rawProvider) return;

      const form = await rawProvider.getApplicationForm(job);
      if (!form || form.requiresHumanVerification) return;

      const realResumeText = resumeVersion.parsed_data
        ? summarizeParsedCv(resumeVersion.parsed_data as never, profile)
        : profileToResumeText(profile);

      const { unansweredRequired } = await this.resolveFormFields(
  supabase,
  profile,
  form,
  {
    resumeText: realResumeText,
    // Never fabricated: no cover letter has actually been produced at
    // this point, so any required cover_letter-role field correctly
    // comes back unresolved rather than falsely satisfied.
    coverLetterText: null,
  },
  application.id
);

      await syncPendingQuestions(supabase, application.id, unansweredRequired);
    } catch (error) {
      console.error("[engine] read-only form inspection failed", error instanceof Error ? error.message : error);
    }
  }

  private async resolveApplicationAnswers(
    supabase: SupabaseClient,
    application: Application,
    job: Job,
    profile: Profile,
    provider: ApplicationProvider,
    documents: { resumeText: string; coverLetterText: string }
  ): Promise<{ blocked: true; outcome: EngineOutcome } | { blocked: false; answers: Record<string, string> }> {
    const form = await provider.getApplicationForm(job);
    if (!form) {
      await logEvent(supabase, application.id, "QUESTIONS_COMPLETED", { note: "No dynamic screening questions detected for this channel." });
      return { blocked: false, answers: {} };
    }

    if (form.requiresHumanVerification) {
      // The provider detected something it must not attempt to bypass
      // (CAPTCHA, login wall, MFA) — stop immediately, before the Answer
      // Library is even fetched, so no answer can be resolved and no
      // candidate/submission is ever built for this run.
      const reasonText =
        "This employer's application requires manual human verification (CAPTCHA, login, or MFA) and cannot be completed automatically.";
      await this.markManual(supabase, application, reasonText, {
        channel: { method: job.application_method, provider: provider.key },
        metadata: { blockedReason: "human_verification_required" },
      });
      return { blocked: true, outcome: { status: "manual_required", reason: reasonText } };
    }

    const { resolvedQuestions, resolvedIdentity, unansweredRequired } =
  await this.resolveFormFields(
    supabase,
    profile,
    form,
    documents,
    application.id
  );

    // Persist the exact set of currently-unresolved required fields (full
    // FormField metadata — type, declared select options — not just the
    // label) so a future phase can render a correct answer input, and
    // reconcile away any previously-pending rows that are no longer
    // unresolved (resolved since, or no longer on the form). Phase 1 only
    // — no answering UI or retry route exists yet.
    await syncPendingQuestions(supabase, application.id, unansweredRequired);

    if (unansweredRequired.length > 0) {
      const reasonText = `This employer requires field(s) with no safe answer: ${unansweredRequired
        .map((u) => `"${u.field.label}"`)
        .join(", ")}.`;
      await this.markManual(supabase, application, reasonText, {
        // A real form WAS inspected via this provider, so the channel it
        // would have used is genuine information, unlike the "no provider
        // was ever selected" case which resets to manual/null.
        channel: { method: job.application_method, provider: provider.key },
        metadata: {
          questions: unansweredRequired.map((u) => ({ fieldId: u.field.id, questionText: u.field.label, reason: u.reason })),
        },
      });
      return { blocked: true, outcome: { status: "manual_required", reason: reasonText } };
    }

    if (resolvedIdentity.length > 0) {
      await logEvent(supabase, application.id, "IDENTITY_FIELDS_MAPPED", {
        fields: resolvedIdentity.map((r) => ({ fieldId: r.field.id, role: r.role })),
      });
    }

    if (resolvedQuestions.length > 0) {
      await logEvent(supabase, application.id, "ANSWERS_RESOLVED", {
        answers: resolvedQuestions.map((r) => ({ fieldId: r.field.id, questionText: r.field.label, sourceEntryId: r.sourceEntryId })),
      });
    } else {
      await logEvent(supabase, application.id, "QUESTIONS_COMPLETED", { note: "No dynamic screening questions detected for this channel." });
    }

    const answers = Object.fromEntries(
      [...resolvedQuestions, ...resolvedIdentity].map((r) => [r.field.id, r.answer])
    );
    return { blocked: false, answers };
  }

  /**
   * The exact drafts the user approved, or null if either is missing — in
   * which case the caller must not fall back to regenerating new ones.
   */
  private async loadApprovedDrafts(
    supabase: SupabaseClient,
    application: Application
  ): Promise<{ resumeText: string; coverLetterText: string; submittedResumeDocId: string; coverLetterDocId: string } | null> {
    if (!application.submitted_resume_id || !application.cover_letter_id) return null;
    const { data: docs, error } = await supabase
      .from("submitted_documents")
      .select("id, doc_type, content_text")
      .eq("application_id", application.id)
      .in("id", [application.submitted_resume_id, application.cover_letter_id]);
    if (error || !docs) return null;
    const resume = docs.find((d) => d.id === application.submitted_resume_id && d.doc_type === "resume");
    const cover = docs.find((d) => d.id === application.cover_letter_id && d.doc_type === "cover_letter");
    if (!resume?.content_text?.trim() || !cover?.content_text?.trim()) return null;
    return {
      resumeText: resume.content_text,
      coverLetterText: cover.content_text,
      submittedResumeDocId: resume.id,
      coverLetterDocId: cover.id,
    };
  }

  /**
   * `clearChannel` resets application_method/application_provider to "manual"/null
   * — pass it only when no provider was ever selected for this run (no CV,
   * or selectProvider() returned null), so a stale value from an earlier
   * attempt (e.g. a provider that used to be reachable before this job's
   * domain was removed from the browser-automation allowlist) can't keep
   * claiming a specific automated channel was used. When a provider WAS
   * actually attempted and it returned manualRequired itself (e.g. it hit
   * a CAPTCHA), or its form was genuinely inspected (`channel`), leave/set
   * the channel fields to reflect what was really tried.
   */
  private async markManual(
    supabase: SupabaseClient,
    application: Application,
    reason: string,
    options: { clearChannel?: boolean; channel?: { method: string; provider: string }; metadata?: Record<string, unknown> } = {}
  ) {
    const updates: Record<string, unknown> = { status: "manual_required", manual_required: true, error_message: reason };
    if (options.clearChannel) {
      updates.application_method = "manual";
      updates.application_provider = null;
    } else if (options.channel) {
      updates.application_method = options.channel.method;
      updates.application_provider = options.channel.provider;
    }
    await supabase.from("applications").update(updates).eq("id", application.id);
    await logEvent(supabase, application.id, "MANUAL_ACTION_REQUIRED", { reason, ...options.metadata });
    await supabase.from("notifications").insert({
      user_id: application.user_id,
      type: "manual_action_required",
      title: "Manual application required",
      body: reason,
      metadata: { applicationId: application.id },
    });
  }
}

function profileToResumeText(profile: Profile): string {
  const lines = [
    profile.full_name ?? profile.email,
    profile.headline ?? "",
    profile.email,
    profile.phone ?? "",
    "",
    "Skills: " + (profile.skills.join(", ") || "n/a"),
    "Experience: " + (profile.job_titles.join(", ") || "n/a"),
    "Years of experience: " + (profile.years_experience ?? "n/a"),
  ];
  return lines.join("\n");
}

function summarizeParsedCv(parsed: { fullName?: string; skills?: string[]; jobTitles?: string[]; employers?: string[] } | null, profile: Profile): string {
  if (!parsed) return profileToResumeText(profile);
  const lines = [
    parsed.fullName ?? profile.full_name ?? profile.email,
    profile.email,
    "",
    "Skills: " + (parsed.skills?.join(", ") || profile.skills.join(", ") || "n/a"),
    "Job titles: " + (parsed.jobTitles?.join(", ") || "n/a"),
    "Employers: " + (parsed.employers?.join(", ") || "n/a"),
  ];
  return lines.join("\n");
}
