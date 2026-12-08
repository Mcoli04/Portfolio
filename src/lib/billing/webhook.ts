import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { creditPackSize, isPremiumSubscriptionStatus, PREMIUM_CREDITS_PER_PERIOD } from "./plans";

export type WebhookResult = { handled: boolean; note: string };

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

async function userIdForCustomer(supabase: SupabaseClient, customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const { data } = await supabase
    .from("billing_accounts")
    .select("user_id")
    .eq("stripe_customer_id", customerId)
    .maybeSingle();
  return (data?.user_id as string | undefined) ?? null;
}

async function updateAccount(supabase: SupabaseClient, userId: string, fields: Record<string, unknown>) {
  const { error } = await supabase
    .from("billing_accounts")
    .upsert({ user_id: userId, ...fields, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(`billing_accounts update failed: ${error.message}`);
}

async function grantCredits(supabase: SupabaseClient, userId: string, amount: number, reason: string, eventId: string) {
  const { error } = await supabase.rpc("grant_auto_apply_credits", {
    p_user_id: userId,
    p_amount: amount,
    p_reason: reason,
    p_stripe_event_id: eventId,
  });
  if (error) throw new Error(`grant_auto_apply_credits failed: ${error.message}`);
}

async function applySubscription(supabase: SupabaseClient, subscription: Stripe.Subscription, deleted: boolean): Promise<WebhookResult> {
  const customerId = idOf(subscription.customer);
  const userId = subscription.metadata?.user_id || (await userIdForCustomer(supabase, customerId));
  if (!userId) return { handled: false, note: "subscription has no known user" };

  const premium = !deleted && isPremiumSubscriptionStatus(subscription.status);
  await updateAccount(supabase, userId, {
    plan: premium ? "premium" : "free",
    stripe_customer_id: customerId,
    stripe_subscription_id: deleted ? null : subscription.id,
    subscription_status: deleted ? "canceled" : subscription.status,
    current_period_end: subscription.current_period_end ? new Date(subscription.current_period_end * 1000).toISOString() : null,
  });
  return { handled: true, note: `plan=${premium ? "premium" : "free"}` };
}

/**
 * Applies one verified Stripe event to billing state. Safe to call more
 * than once for the same event: already-recorded events are skipped, credit
 * grants are idempotent per event id in the database, and subscription
 * updates set absolute state. The event is only recorded as processed after
 * everything succeeded, so a failure here lets Stripe's retry try again.
 */
export async function processStripeEvent(supabase: SupabaseClient, event: Stripe.Event): Promise<WebhookResult> {
  const { data: seen } = await supabase.from("stripe_events").select("id").eq("id", event.id).maybeSingle();
  if (seen) return { handled: false, note: "duplicate event" };

  let result: WebhookResult = { handled: false, note: `ignored ${event.type}` };

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id || session.metadata?.user_id;
      if (!userId) {
        result = { handled: false, note: "checkout session has no user" };
        break;
      }
      const customerId = idOf(session.customer);
      if (customerId) await updateAccount(supabase, userId, { stripe_customer_id: customerId });

      const packSize = creditPackSize(session.metadata?.product);
      if (session.mode === "payment" && packSize && session.payment_status === "paid") {
        await grantCredits(supabase, userId, packSize, "pack_purchase", event.id);
        result = { handled: true, note: `granted ${packSize} credits` };
      } else {
        result = { handled: true, note: "customer linked" };
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
      result = await applySubscription(supabase, event.data.object as Stripe.Subscription, false);
      break;
    case "customer.subscription.deleted":
      result = await applySubscription(supabase, event.data.object as Stripe.Subscription, true);
      break;
    case "invoice.paid": {
      const invoice = event.data.object as Stripe.Invoice;
      const isSubscriptionPayment =
        !!invoice.subscription && (invoice.billing_reason === "subscription_create" || invoice.billing_reason === "subscription_cycle");
      if (!isSubscriptionPayment) break;
      const userId =
        invoice.subscription_details?.metadata?.user_id || (await userIdForCustomer(supabase, idOf(invoice.customer)));
      if (!userId) {
        // Not recorded as processed: Stripe retries, by which time the
        // checkout event has linked the customer. Dropping it would lose
        // credits the user paid for.
        throw new Error("invoice.paid for a customer not yet linked to a user");
      }
      await grantCredits(supabase, userId, PREMIUM_CREDITS_PER_PERIOD, "subscription_grant", event.id);
      result = { handled: true, note: `granted ${PREMIUM_CREDITS_PER_PERIOD} credits` };
      break;
    }
  }

  const { error } = await supabase.from("stripe_events").insert({ id: event.id, type: event.type });
  if (error && error.code !== "23505") throw new Error(`stripe_events insert failed: ${error.message}`);
  return result;
}
