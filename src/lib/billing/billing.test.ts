import { test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  canUseInterviewPrep,
  creditPackSize,
  hasAutoApplyCredit,
  isBillingProduct,
  isPremiumActive,
  providerConsumesCredit,
  PREMIUM_CREDITS_PER_PERIOD,
} from "./plans";
import { processStripeEvent } from "./webhook";

// ---- plans ----

test("isPremiumActive requires the premium plan and an unexpired period", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  assert.equal(isPremiumActive(null, now), false);
  assert.equal(isPremiumActive({ plan: "free", current_period_end: null }, now), false);
  assert.equal(isPremiumActive({ plan: "premium", current_period_end: "2026-07-01T00:00:00Z" }, now), true);
  assert.equal(isPremiumActive({ plan: "premium", current_period_end: "2026-05-01T00:00:00Z" }, now), false);
});

test("entitlements are open when billing isn't live, enforced when it is", () => {
  assert.equal(canUseInterviewPrep(false, null), true);
  assert.equal(canUseInterviewPrep(true, null), false);
  assert.equal(canUseInterviewPrep(true, { plan: "premium", current_period_end: null }), true);
  assert.equal(hasAutoApplyCredit(false, { auto_apply_credits: 0 }), true);
  assert.equal(hasAutoApplyCredit(true, { auto_apply_credits: 0 }), false);
  assert.equal(hasAutoApplyCredit(true, null), false);
  assert.equal(hasAutoApplyCredit(true, { auto_apply_credits: 1 }), true);
});

test("product helpers", () => {
  assert.equal(isBillingProduct("credits_100"), true);
  assert.equal(isBillingProduct("credits_999"), false);
  assert.equal(creditPackSize("credits_250"), 250);
  assert.equal(creditPackSize("premium_monthly"), null);
  assert.equal(providerConsumesCredit("internal"), false);
  assert.equal(providerConsumesCredit("greenhouse"), true);
});

// ---- webhook ----

interface Recorded {
  upserts: Record<string, unknown>[];
  grants: Record<string, unknown>[];
  recorded: string[];
}

function fakeServiceClient(opts: { seen?: boolean; customerUser?: string | null } = {}) {
  const rec: Recorded = { upserts: [], grants: [], recorded: [] };
  const client = {
    from(table: string) {
      if (table === "stripe_events") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: opts.seen ? { id: "x" } : null }) }) }),
          insert(row: { id: string }) {
            rec.recorded.push(row.id);
            return Promise.resolve({ error: null });
          },
        };
      }
      if (table === "billing_accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: opts.customerUser ? { user_id: opts.customerUser } : null }),
            }),
          }),
          upsert(row: Record<string, unknown>) {
            rec.upserts.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }
      throw new Error(table);
    },
    rpc(_fn: string, args: Record<string, unknown>) {
      rec.grants.push(args);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  return { client, rec };
}

function event(type: string, object: Record<string, unknown>, id = "evt_1"): Stripe.Event {
  return { id, type, data: { object } } as unknown as Stripe.Event;
}

test("a paid credit-pack checkout grants that pack's credits, keyed to the event", async () => {
  const { client, rec } = fakeServiceClient();
  await processStripeEvent(
    client,
    event("checkout.session.completed", {
      client_reference_id: "user-1",
      customer: "cus_1",
      mode: "payment",
      payment_status: "paid",
      metadata: { product: "credits_100" },
    })
  );
  assert.deepEqual(rec.grants, [{ p_user_id: "user-1", p_amount: 100, p_reason: "pack_purchase", p_stripe_event_id: "evt_1" }]);
  assert.deepEqual(rec.recorded, ["evt_1"]);
});

test("an unpaid checkout grants nothing", async () => {
  const { client, rec } = fakeServiceClient();
  await processStripeEvent(
    client,
    event("checkout.session.completed", {
      client_reference_id: "user-1",
      mode: "payment",
      payment_status: "unpaid",
      metadata: { product: "credits_100" },
    })
  );
  assert.equal(rec.grants.length, 0);
});

test("an already-processed event is skipped entirely", async () => {
  const { client, rec } = fakeServiceClient({ seen: true });
  const result = await processStripeEvent(
    client,
    event("checkout.session.completed", { client_reference_id: "user-1", mode: "payment", payment_status: "paid", metadata: { product: "credits_250" } })
  );
  assert.equal(result.handled, false);
  assert.equal(rec.grants.length, 0);
  assert.equal(rec.upserts.length, 0);
});

test("subscription status drives the plan; deletion downgrades to free", async () => {
  const active = fakeServiceClient();
  await processStripeEvent(
    active.client,
    event("customer.subscription.updated", {
      id: "sub_1",
      customer: "cus_1",
      status: "active",
      current_period_end: 1780000000,
      metadata: { user_id: "user-1" },
    })
  );
  assert.equal(active.rec.upserts[0].plan, "premium");
  assert.equal(active.rec.upserts[0].stripe_subscription_id, "sub_1");

  const unpaid = fakeServiceClient();
  await processStripeEvent(
    unpaid.client,
    event("customer.subscription.updated", { id: "sub_1", customer: "cus_1", status: "unpaid", metadata: { user_id: "user-1" } })
  );
  assert.equal(unpaid.rec.upserts[0].plan, "free");

  const deleted = fakeServiceClient({ customerUser: "user-1" });
  await processStripeEvent(deleted.client, event("customer.subscription.deleted", { id: "sub_1", customer: "cus_1", status: "canceled", metadata: {} }));
  assert.equal(deleted.rec.upserts[0].plan, "free");
  assert.equal(deleted.rec.upserts[0].stripe_subscription_id, null);
});

test("each paid Premium invoice grants the period's credits", async () => {
  const { client, rec } = fakeServiceClient({ customerUser: "user-1" });
  await processStripeEvent(
    client,
    event("invoice.paid", { subscription: "sub_1", customer: "cus_1", billing_reason: "subscription_cycle" }, "evt_inv")
  );
  assert.deepEqual(rec.grants, [
    { p_user_id: "user-1", p_amount: PREMIUM_CREDITS_PER_PERIOD, p_reason: "subscription_grant", p_stripe_event_id: "evt_inv" },
  ]);
});

test("an invoice for a customer not yet linked fails so Stripe retries, and is not recorded as processed", async () => {
  const { client, rec } = fakeServiceClient({ customerUser: null });
  await assert.rejects(
    processStripeEvent(client, event("invoice.paid", { subscription: "sub_1", customer: "cus_x", billing_reason: "subscription_create" }))
  );
  assert.equal(rec.recorded.length, 0);
});
