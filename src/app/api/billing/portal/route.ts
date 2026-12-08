import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/billing/stripe";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const stripe = getStripe();
  if (!stripe) return NextResponse.json({ error: "Billing is not available yet." }, { status: 503 });

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: account } = await supabase
    .from("billing_accounts")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!account?.stripe_customer_id) {
    return NextResponse.json({ error: "No billing history yet." }, { status: 404 });
  }

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: account.stripe_customer_id,
      return_url: `${req.nextUrl.origin}/billing`,
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[billing] portal failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not open the billing portal." }, { status: 500 });
  }
}
