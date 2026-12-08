import { Check } from "lucide-react";
import type { DisplayPrice } from "@/lib/billing/stripe";
import { FREE_STARTER_CREDITS, PREMIUM_CREDITS_PER_PERIOD, type BillingProduct } from "@/lib/billing/plans";

export const FREE_FEATURES = [
  `${FREE_STARTER_CREDITS} Auto Apply credits to start`,
  "AI job matching & swipe discovery",
  "CV tailoring and cover letters for every application",
  "Approve each application before it's sent",
  "Application tracking",
  "All free tools (ATS checker, interview questions, follow-up emails)",
];

export const PREMIUM_FEATURES = [
  `${PREMIUM_CREDITS_PER_PERIOD} Auto Apply credits every billing period`,
  "Everything in Free",
  "Interview prep for every application: likely questions, talking points from your CV",
  "Answer practice with feedback",
];

export function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="mt-4 space-y-2 text-sm text-slate-600">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function priceLabel(prices: Partial<Record<BillingProduct, DisplayPrice>>, product: BillingProduct): string | null {
  const price = prices[product];
  if (!price) return null;
  return price.interval ? `${price.amount} / ${price.interval}` : price.amount;
}
