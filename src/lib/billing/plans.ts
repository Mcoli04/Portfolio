import { stripePriceIds } from "@/lib/config";
import type { BillingAccount } from "@/lib/types/database";

export type BillingProduct = "premium_monthly" | "premium_yearly" | "credits_100" | "credits_250";

export const BILLING_PRODUCTS: BillingProduct[] = ["premium_monthly", "premium_yearly", "credits_100", "credits_250"];

/** Granted once per account (see 0011_billing_and_draft_approval.sql — keep in sync). */
export const FREE_STARTER_CREDITS = 5;
/** Granted on every paid Premium invoice (first payment and each renewal). */
export const PREMIUM_CREDITS_PER_PERIOD = 100;

export const CREDIT_PACK_SIZES: Record<"credits_100" | "credits_250", number> = {
  credits_100: 100,
  credits_250: 250,
};

export function isBillingProduct(value: unknown): value is BillingProduct {
  return typeof value === "string" && (BILLING_PRODUCTS as string[]).includes(value);
}

export function isSubscriptionProduct(product: BillingProduct): boolean {
  return product === "premium_monthly" || product === "premium_yearly";
}

export function creditPackSize(product: string | null | undefined): number | null {
  if (product === "credits_100" || product === "credits_250") return CREDIT_PACK_SIZES[product];
  return null;
}

/** The Stripe Price configured for a product, or null when that product isn't for sale yet. */
export function priceIdFor(product: BillingProduct): string | null {
  const id = stripePriceIds[product];
  return id && id.trim() ? id.trim() : null;
}

const PREMIUM_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due"]);

export function isPremiumSubscriptionStatus(status: string | null | undefined): boolean {
  return !!status && PREMIUM_SUBSCRIPTION_STATUSES.has(status);
}

export function isPremiumActive(account: Pick<BillingAccount, "plan" | "current_period_end"> | null, now: Date = new Date()): boolean {
  if (!account || account.plan !== "premium") return false;
  if (!account.current_period_end) return true;
  return new Date(account.current_period_end).getTime() > now.getTime();
}

/**
 * Entitlement checks take `billingLive` explicitly: when billing isn't
 * configured nothing can be bought, so nothing is withheld either.
 */
export function canUseInterviewPrep(billingLive: boolean, account: Pick<BillingAccount, "plan" | "current_period_end"> | null, now?: Date): boolean {
  return !billingLive || isPremiumActive(account, now);
}

export function hasAutoApplyCredit(billingLive: boolean, account: Pick<BillingAccount, "auto_apply_credits"> | null): boolean {
  return !billingLive || (account?.auto_apply_credits ?? 0) > 0;
}

/** The demo sandbox ("internal") never submits anywhere real, so it never costs a credit. */
export function providerConsumesCredit(providerKey: string): boolean {
  return providerKey !== "internal";
}
