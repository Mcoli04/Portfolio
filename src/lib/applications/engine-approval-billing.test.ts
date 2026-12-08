import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApplicationAutomationEngine } from "./engine";
import { BaseApplicationProvider } from "./providers/base";
import type { ApplicationForm, CandidateApplicationData, SubmissionResult } from "./types";
import type { Application, Job, Profile, ResumeVersion } from "@/lib/types/database";

interface Doc {
  id: string;
  application_id: string;
  doc_type: "resume" | "cover_letter";
  content_text: string;
}

interface State {
  applicationUpdates: Record<string, unknown>[];
  events: string[];
  docs: Doc[];
  credits: number | null;
  rpcCalls: { fn: string; args: Record<string, unknown> }[];
}

function fakeSupabase(state: State): SupabaseClient {
  let docCounter = 0;
  return {
    from(table: string) {
      if (table === "applications") {
        return {
          update(payload: Record<string, unknown>) {
            return {
              eq() {
                state.applicationUpdates.push(payload);
                return Promise.resolve({ data: null, error: null });
              },
            };
          },
        };
      }
      if (table === "application_events") {
        return {
          insert(row: { event_type: string }) {
            state.events.push(row.event_type);
            return Promise.resolve({ error: null });
          },
        };
      }
      if (table === "notifications") {
        return { insert: () => Promise.resolve({ error: null }) };
      }
      if (table === "submitted_documents") {
        return {
          insert(row: Omit<Doc, "id">) {
            const doc = { ...row, id: `doc-${++docCounter}` };
            state.docs.push(doc);
            return { select: () => ({ single: () => Promise.resolve({ data: doc, error: null }) }) };
          },
          select() {
            const filters: { appId?: string; ids?: string[] } = {};
            const builder = {
              eq(_col: string, value: string) {
                filters.appId = value;
                return builder;
              },
              in(_col: string, ids: string[]) {
                filters.ids = ids;
                return Promise.resolve({
                  data: state.docs.filter((d) => d.application_id === filters.appId && ids.includes(d.id)),
                  error: null,
                });
              },
            };
            return builder;
          },
        };
      }
      if (table === "billing_accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: state.credits === null ? null : { auto_apply_credits: state.credits }, error: null }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    rpc(fn: string, args: Record<string, unknown>) {
      state.rpcCalls.push({ fn, args });
      return Promise.resolve({ data: true, error: null });
    },
  } as unknown as SupabaseClient;
}

class FakeProvider extends BaseApplicationProvider {
  submitted: CandidateApplicationData[] = [];
  constructor(readonly key: string, private succeed = true) {
    super();
  }
  readonly name = "Fake";
  protected isConfigured() {
    return true;
  }
  async getApplicationForm(): Promise<ApplicationForm | null> {
    return null;
  }
  protected async submitLive(_job: Job, candidate: CandidateApplicationData): Promise<SubmissionResult> {
    this.submitted.push(candidate);
    return this.succeed ? { success: true, externalApplicationId: "EXT-1" } : { success: false, errorMessage: "employer rejected" };
  }
}

const job = { id: "job-1", source: "test", title: "Analyst", company_name: "Acme", description: "A role.", application_method: "ats" } as unknown as Job;
const resumeVersion = { id: "rv-1", parsed_data: null, file_name: "cv.pdf" } as unknown as ResumeVersion;

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: "user-1",
    email: "c@example.com",
    full_name: "Candidate",
    headline: null,
    phone: null,
    skills: ["Excel"],
    job_titles: [],
    years_experience: null,
    auto_apply_authorized: true,
    review_drafts_before_submit: false,
    ...overrides,
  } as unknown as Profile;
}

function application(overrides: Partial<Application> = {}): Application {
  return { id: "app-1", user_id: "user-1", job_id: "job-1", drafts_approved_at: null, ...overrides } as unknown as Application;
}

function newState(credits: number | null = 3): State {
  return { applicationUpdates: [], events: [], docs: [], credits, rpcCalls: [] };
}

test("review_drafts_before_submit: drafts are prepared, the application waits for approval, nothing is submitted", async () => {
  const state = newState();
  const provider = new FakeProvider("greenhouse");
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: true }).run({
    supabase: fakeSupabase(state),
    application: application(),
    job,
    profile: profile({ review_drafts_before_submit: true }),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "awaiting_approval");
  assert.equal(provider.submitted.length, 0);
  const last = state.applicationUpdates.at(-1)!;
  assert.equal(last.status, "awaiting_approval");
  assert.equal(last.submitted_resume_id, "doc-1");
  assert.equal(last.cover_letter_id, "doc-2");
  assert.ok(state.events.includes("DRAFTS_READY_FOR_APPROVAL"));
  assert.equal(state.rpcCalls.length, 0, "no credit is charged for drafts");
});

test("approved drafts are sent verbatim, including the user's edits — never regenerated", async () => {
  const state = newState();
  state.docs.push(
    { id: "r-1", application_id: "app-1", doc_type: "resume", content_text: "MY EDITED CV" },
    { id: "c-1", application_id: "app-1", doc_type: "cover_letter", content_text: "MY EDITED LETTER" }
  );
  const provider = new FakeProvider("greenhouse");
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: false }).run({
    supabase: fakeSupabase(state),
    application: application({ drafts_approved_at: "2026-01-01T00:00:00Z", submitted_resume_id: "r-1", cover_letter_id: "c-1" }),
    job,
    profile: profile({ review_drafts_before_submit: true }),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "submitted");
  assert.equal(provider.submitted[0].resumeText, "MY EDITED CV");
  assert.equal(provider.submitted[0].coverLetterText, "MY EDITED LETTER");
  assert.equal(state.docs.length, 2, "no new documents were generated");
  assert.ok(state.events.includes("APPROVED_DRAFTS_USED"));
});

test("approved drafts that can't be found stop the run instead of sending unseen documents", async () => {
  const state = newState();
  const provider = new FakeProvider("greenhouse");
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: false }).run({
    supabase: fakeSupabase(state),
    application: application({ drafts_approved_at: "2026-01-01T00:00:00Z", submitted_resume_id: "gone", cover_letter_id: "gone-too" }),
    job,
    profile: profile(),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "manual_required");
  assert.equal(provider.submitted.length, 0);
  assert.equal(state.docs.length, 0);
  assert.ok(state.applicationUpdates.some((u) => u.drafts_approved_at === null), "approval is cleared so the user reviews again");
});

test("with billing enforced, a confirmed submission charges exactly one credit afterwards", async () => {
  const state = newState(2);
  const provider = new FakeProvider("greenhouse");
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: true }).run({
    supabase: fakeSupabase(state),
    application: application(),
    job,
    profile: profile(),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "submitted");
  assert.deepEqual(state.rpcCalls, [{ fn: "charge_auto_apply_credit", args: { p_application_id: "app-1" } }]);
});

test("with billing enforced, zero credits stops before submission with a clear reason", async () => {
  for (const credits of [0, null]) {
    const state = newState(credits);
    const provider = new FakeProvider("greenhouse");
    const outcome = await new ApplicationAutomationEngine({ enforceCredits: true }).run({
      supabase: fakeSupabase(state),
      application: application(),
      job,
      profile: profile(),
      resumeVersion,
      provider,
    });

    assert.equal(outcome.status, "manual_required");
    assert.match(outcome.status === "manual_required" ? outcome.reason : "", /out of Auto Apply credits/);
    assert.equal(provider.submitted.length, 0);
    assert.equal(state.rpcCalls.length, 0);
  }
});

test("a failed submission is never charged", async () => {
  const state = newState(2);
  const provider = new FakeProvider("greenhouse", false);
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: true }).run({
    supabase: fakeSupabase(state),
    application: application(),
    job,
    profile: profile(),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "failed");
  assert.equal(state.rpcCalls.length, 0);
});

test("the demo sandbox provider never needs or uses credits", async () => {
  const state = newState(0);
  const provider = new FakeProvider("internal");
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: true }).run({
    supabase: fakeSupabase(state),
    application: application(),
    job,
    profile: profile(),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "submitted");
  assert.equal(state.rpcCalls.length, 0);
});

test("with billing not enforced, nothing is checked or charged", async () => {
  const state = newState(0);
  const provider = new FakeProvider("greenhouse");
  const outcome = await new ApplicationAutomationEngine({ enforceCredits: false }).run({
    supabase: fakeSupabase(state),
    application: application(),
    job,
    profile: profile(),
    resumeVersion,
    provider,
  });

  assert.equal(outcome.status, "submitted");
  assert.equal(state.rpcCalls.length, 0);
});
