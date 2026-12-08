"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { BillingProduct } from "@/lib/billing/plans";

async function redirectTo(endpoint: string, body?: Record<string, unknown>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error(data.error ?? "Something went wrong.");
  window.location.href = data.url;
}

export function CheckoutButton({
  product,
  label,
  variant = "primary",
  disabled,
}: {
  product: BillingProduct;
  label: string;
  variant?: "primary" | "outline";
  disabled?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant={variant}
      className="w-full"
      disabled={disabled || loading}
      onClick={async () => {
        setLoading(true);
        try {
          await redirectTo("/api/billing/checkout", { product });
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Could not start checkout.");
          setLoading(false);
        }
      }}
    >
      {loading ? "Redirecting..." : label}
    </Button>
  );
}

export function ManageBillingButton() {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        try {
          await redirectTo("/api/billing/portal");
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Could not open billing.");
          setLoading(false);
        }
      }}
    >
      {loading ? "Opening..." : "Manage subscription & invoices"}
    </Button>
  );
}
