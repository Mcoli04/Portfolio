import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { getStripe } from "@/lib/billing/stripe";
import { isBillingProduct, isPremiumActive, isSubscriptionProduct, priceIdFor } from "@/lib/billing/plans";
import type { BillingAccount } from "@/lib/types/database";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const stripe = getStripe();
  if (!stripe) return NextResponse.json({ error: "Billing is not available yet." }, { status: 503 });

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const product = body?.product;
  if (!isBillingProduct(product)) return NextResponse.json({ error: "Unknown product." }, { status: 400 });

  const priceId = priceIdFor(product);
  if (!priceId) return NextResponse.json({ error: "This product isn't available yet." }, { status: 400 });

  const { data: account } = await supabase
    .from("billing_accounts")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle<BillingAccount>();

  if (isSubscriptionProduct(product) && isPremiumActive(account)) {
    return NextResponse.json({ error: "You already have Premium. Manage it from the billing page." }, { status: 409 });
  }

  try {
    let customerId = account?.stripe_customer_id ?? null;
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email, metadata: { user_id: user.id } });
      customerId = customer.id;
      // Linked before checkout starts, so every later webhook (including
      // an invoice.paid that beats checkout.session.completed) can find the user.
      const { error } = await createServiceRoleClient()
        .from("billing_accounts")
        .upsert({ user_id: user.id, stripe_customer_id: customerId, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw new Error(error.message);
    }

    const origin = req.nextUrl.origin;
    const subscription = isSubscriptionProduct(product);
    const session = await stripe.checkout.sessions.create({
      mode: subscription ? "subscription" : "payment",
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      metadata: { user_id: user.id, product },
      ...(subscription ? { subscription_data: { metadata: { user_id: user.id } } } : {}),
      allow_promotion_codes: true,
      success_url: `${origin}/billing?checkout=success`,
      cancel_url: `${origin}/billing?checkout=cancelled`,
    });

    if (!session.url) throw new Error("Stripe did not return a checkout URL.");
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[billing] checkout failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not start checkout. Please try again." }, { status: 500 });
  }
}
