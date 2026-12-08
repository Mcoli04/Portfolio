import Stripe from "stripe";
import { env, isBillingConfigured } from "@/lib/config";
import { BILLING_PRODUCTS, priceIdFor, type BillingProduct } from "./plans";

let client: Stripe | null = null;

/** Returns null when billing isn't configured — callers must treat billing as unavailable. */
export function getStripe(): Stripe | null {
  if (!isBillingConfigured) return null;
  if (!client) client = new Stripe(env.stripeSecretKey!, { apiVersion: "2025-02-24.acacia" });
  return client;
}

export interface DisplayPrice {
  product: BillingProduct;
  amount: string;
  interval: string | null;
}

/**
 * Real prices, read from the Stripe Price objects themselves — the app
 * never hardcodes an amount that could drift from what Stripe charges.
 * A product whose price isn't configured or can't be read is simply absent.
 */
export async function getDisplayPrices(): Promise<Partial<Record<BillingProduct, DisplayPrice>>> {
  const stripe = getStripe();
  if (!stripe) return {};

  const entries = await Promise.all(
    BILLING_PRODUCTS.map(async (product) => {
      const priceId = priceIdFor(product);
      if (!priceId) return null;
      try {
        const price = await stripe.prices.retrieve(priceId);
        if (price.unit_amount == null) return null;
        const amount = new Intl.NumberFormat("en-MT", { style: "currency", currency: price.currency.toUpperCase() }).format(
          price.unit_amount / 100
        );
        return [product, { product, amount, interval: price.recurring?.interval ?? null }] as const;
      } catch (error) {
        console.error(`[billing] could not load price for ${product}`, error instanceof Error ? error.message : error);
        return null;
      }
    })
  );

  return Object.fromEntries(entries.filter((e): e is NonNullable<typeof e> => e !== null));
}
