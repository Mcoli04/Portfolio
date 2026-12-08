import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isBillingConfigured } from "@/lib/config";
import { getDisplayPrices } from "@/lib/billing/stripe";
import { isPremiumActive, priceIdFor } from "@/lib/billing/plans";
import { CheckoutButton, ManageBillingButton } from "@/components/billing/checkout-button";
import { FeatureList, PREMIUM_FEATURES, priceLabel } from "@/components/billing/plan-cards";
import type { BillingAccount, CreditLedgerEntry } from "@/lib/types/database";

export const dynamic = "force-dynamic";

const LEDGER_LABELS: Record<CreditLedgerEntry["reason"], string> = {
  signup_grant: "Welcome credits",
  pack_purchase: "Credit pack purchased",
  subscription_grant: "Premium credits",
  auto_apply: "Application submitted",
  admin_adjustment: "Adjustment",
};

export default async function BillingPage({ searchParams }: { searchParams: { checkout?: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: account }, { data: ledger }] = await Promise.all([
    supabase.from("billing_accounts").select("*").eq("user_id", user.id).maybeSingle<BillingAccount>(),
    supabase
      .from("credit_ledger")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20)
      .returns<CreditLedgerEntry[]>(),
  ]);

  const prices = await getDisplayPrices();
  const premium = isPremiumActive(account);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-100 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-slate-900">Billing</h1>
        <p className="text-sm text-slate-500">Your plan and Auto Apply credits.</p>
      </header>

      <div className="mx-auto max-w-3xl space-y-6 p-6">
        {searchParams.checkout === "success" && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            Payment received. Your plan and credits update within a few seconds — refresh if they haven&apos;t yet.
          </div>
        )}

        {!isBillingConfigured && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            Paid plans aren&apos;t available yet. Until they are, every feature is open and Auto Apply isn&apos;t limited by credits.
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Current plan</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">{premium ? "Premium" : "Free"}</p>
            {premium && account?.current_period_end && (
              <p className="mt-1 text-xs text-slate-500">
                {account.subscription_status === "canceled" ? "Ends" : "Renews"}{" "}
                {new Date(account.current_period_end).toLocaleDateString()}
              </p>
            )}
            {account?.stripe_customer_id && isBillingConfigured && (
              <div className="mt-4">
                <ManageBillingButton />
              </div>
            )}
          </div>
          <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Auto Apply credits</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">{account?.auto_apply_credits ?? 0}</p>
            <p className="mt-1 text-xs text-slate-500">
              One credit is used only when an application is actually submitted to an employer — never for drafts,
              questions, or applications you finish yourself.
            </p>
          </div>
        </section>

        {isBillingConfigured && !premium && priceIdFor("premium_monthly") && (
          <section className="rounded-2xl border border-brand-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Upgrade to Premium</h2>
            <FeatureList items={PREMIUM_FEATURES} />
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <CheckoutButton product="premium_monthly" label={`Monthly${priceLabel(prices, "premium_monthly") ? ` · ${priceLabel(prices, "premium_monthly")}` : ""}`} />
              {priceIdFor("premium_yearly") && (
                <CheckoutButton
                  product="premium_yearly"
                  variant="outline"
                  label={`Yearly${priceLabel(prices, "premium_yearly") ? ` · ${priceLabel(prices, "premium_yearly")}` : ""}`}
                />
              )}
            </div>
            <p className="mt-3 text-xs text-slate-400">Have a student or promo code? Enter it at checkout.</p>
          </section>
        )}

        {isBillingConfigured && (priceIdFor("credits_100") || priceIdFor("credits_250")) && (
          <section className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Buy Auto Apply credits</h2>
            <p className="mt-1 text-sm text-slate-500">Credits never expire. Pay only for the applications you need.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {priceIdFor("credits_100") && (
                <CheckoutButton
                  product="credits_100"
                  variant="outline"
                  label={`100 credits${priceLabel(prices, "credits_100") ? ` · ${priceLabel(prices, "credits_100")}` : ""}`}
                />
              )}
              {priceIdFor("credits_250") && (
                <CheckoutButton
                  product="credits_250"
                  variant="outline"
                  label={`250 credits${priceLabel(prices, "credits_250") ? ` · ${priceLabel(prices, "credits_250")}` : ""}`}
                />
              )}
            </div>
          </section>
        )}

        {!!ledger?.length && (
          <section className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Credit history</h2>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {ledger.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between py-2">
                  <span className="text-slate-600">
                    {LEDGER_LABELS[entry.reason]}
                    <span className="ml-2 text-xs text-slate-400">{new Date(entry.created_at).toLocaleDateString()}</span>
                  </span>
                  <span className={entry.delta > 0 ? "font-medium text-emerald-600" : "font-medium text-slate-500"}>
                    {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
