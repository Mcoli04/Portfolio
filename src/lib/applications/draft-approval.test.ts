import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyDraftDecision, MAX_DRAFT_LENGTH, parseDraftDecision } from "./draft-approval";

test("parseDraftDecision accepts approve (with optional edits) and discard", () => {
  assert.deepEqual(parseDraftDecision({ action: "discard" }), { action: "discard" });
  assert.deepEqual(parseDraftDecision({ action: "approve" }), { action: "approve", resumeText: undefined, coverLetterText: undefined });
  assert.deepEqual(parseDraftDecision({ action: "approve", coverLetterText: "Hi" }), {
    action: "approve",
    resumeText: undefined,
    coverLetterText: "Hi",
  });
});

test("parseDraftDecision rejects bad input", () => {
  for (const body of [null, "x", { action: "send" }, { action: "approve", resumeText: "  " }, { action: "approve", coverLetterText: 5 }]) {
    assert.ok("error" in parseDraftDecision(body), JSON.stringify(body));
  }
  assert.ok("error" in parseDraftDecision({ action: "approve", resumeText: "x".repeat(MAX_DRAFT_LENGTH + 1) }));
});

function fake(app: Record<string, unknown> | null) {
  const calls = { appUpdates: [] as Record<string, unknown>[], docUpdates: [] as { id: string; text: unknown }[], events: [] as string[] };
  const client = {
    from(table: string) {
      if (table === "applications") {
        return {
          select: () => {
            const b = { eq: () => b, maybeSingle: () => Promise.resolve({ data: app, error: null }) };
            return b;
          },
          update(payload: Record<string, unknown>) {
            calls.appUpdates.push(payload);
            const b = {
              eq: () => b,
              select: () => ({ maybeSingle: () => Promise.resolve({ data: { ...app, ...payload }, error: null }) }),
              then: (r: (v: { error: null }) => void) => r({ error: null }),
            };
            return b;
          },
        };
      }
      if (table === "submitted_documents") {
        return {
          update(payload: { content_text: unknown }) {
            const b = {
              id: "",
              eq(col: string, v: string) {
                if (col === "id") calls.docUpdates.push({ id: v, text: payload.content_text });
                return b;
              },
              then: (r: (v: { error: null }) => void) => r({ error: null }),
            };
            return b;
          },
        };
      }
      if (table === "application_events") {
        return {
          insert(row: { event_type: string }) {
            calls.events.push(row.event_type);
            return Promise.resolve({ error: null });
          },
        };
      }
      throw new Error(table);
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const waiting = { id: "app-1", user_id: "u", status: "awaiting_approval", submitted_resume_id: "r-1", cover_letter_id: "c-1" };

test("approve saves edits to the exact draft rows, stamps approval and requeues", async () => {
  const { client, calls } = fake(waiting);
  const result = await applyDraftDecision(client, "u", "app-1", { action: "approve", coverLetterText: "Edited letter" });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.docUpdates, [{ id: "c-1", text: "Edited letter" }]);
  assert.equal(calls.appUpdates[0].status, "queued");
  assert.ok(calls.appUpdates[0].drafts_approved_at);
  assert.deepEqual(calls.events, ["DRAFTS_APPROVED"]);
});

test("discard withdraws the application and sends nothing", async () => {
  const { client, calls } = fake(waiting);
  const result = await applyDraftDecision(client, "u", "app-1", { action: "discard" });
  assert.deepEqual(result, { ok: true, action: "discard" });
  assert.equal(calls.appUpdates[0].status, "withdrawn");
  assert.equal(calls.docUpdates.length, 0);
});

test("only applications awaiting approval can be decided", async () => {
  const { client } = fake({ ...waiting, status: "submitted" });
  const result = await applyDraftDecision(client, "u", "app-1", { action: "approve" });
  assert.deepEqual(result, { ok: false, status: 409, error: "This application isn't waiting for your approval." });

  const missing = fake(null);
  const notFound = await applyDraftDecision(missing.client, "u", "app-1", { action: "approve" });
  assert.equal(notFound.ok === false && notFound.status, 404);
});
