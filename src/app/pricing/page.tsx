import Link from "next/link";
import type { Metadata } from "next";
import { isBillingConfigured } from "@/lib/config";
import { getDisplayPrices } from "@/lib/billing/stripe";
import { PREMIUM_CREDITS_PER_PERIOD } from "@/lib/billing/plans";
import { Button } from "@/components/ui/button";
import { PublicHeader } from "@/components/marketing/public-header";
import { FeatureList, FREE_FEATURES, PREMIUM_FEATURES, priceLabel } from "@/components/billing/plan-cards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing | Sqwer",
  description: "Start free. Upgrade to Premium for interview prep and monthly Auto Apply credits, or buy credits as you go.",
};

export default async function PricingPage() {
  const prices = await getDisplayPrices();
  const premiumPrice = priceLabel(prices, "premium_monthly");
  const yearlyPrice = priceLabel(prices, "premium_yearly");
  const packs = [
    { size: 100, price: priceLabel(prices, "credits_100") },
    { size: 250, price: priceLabel(prices, "credits_250") },
  ].filter((p) => p.price);

  return (
    <main className="min-h-screen bg-gradient-to-b from-brand-50 via-white to-white">
      <PublicHeader />
      <section className="mx-auto max-w-4xl px-6 pb-8 pt-10 text-center">
        <h1 className="text-4xl font-extrabold tracking-tight text-slate-900">Start free. Pay for results.</h1>
        <p className="mt-4 text-slate-600">
          A credit is used only when an application is actually submitted to an employer.
        </p>
        {!isBillingConfigured && (
          <p className="mt-4 text-sm text-slate-500">Paid plans are launching soon — everything is free in the meantime.</p>
        )}
      </section>

      <section className="mx-auto grid max-w-4xl gap-6 px-6 pb-12 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Free</h2>
          <p className="mt-1 text-3xl font-bold text-slate-900">€0</p>
          <FeatureList items={FREE_FEATURES} />
          <Link href="/signup" className="mt-6 block">
            <Button variant="outline" className="w-full">
              Get started
            </Button>
          </Link>
        </div>
        <div className="rounded-2xl border-2 border-brand-500 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Premium</h2>
          <p className="mt-1 text-3xl font-bold text-slate-900">{premiumPrice ?? "Coming soon"}</p>
          {yearlyPrice && <p className="text-xs text-slate-500">or {yearlyPrice}</p>}
          <FeatureList items={PREMIUM_FEATURES} />
          <Link href={isBillingConfigured ? "/billing" : "/signup"} className="mt-6 block">
            <Button className="w-full">{isBillingConfigured ? "Upgrade" : "Get started free"}</Button>
          </Link>
        </div>
      </section>

      {packs.length > 0 && (
        <section className="mx-auto max-w-4xl px-6 pb-20">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Need more applications?</h2>
            <p className="mt-1 text-sm text-slate-500">
              Buy Auto Apply credit packs any time — on Free or on top of Premium&apos;s {PREMIUM_CREDITS_PER_PERIOD} per period.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm font-medium text-slate-700">
              {packs.map((p) => (
                <span key={p.size} className="rounded-full bg-slate-100 px-4 py-2">
                  {p.size} credits · {p.price}
                </span>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
