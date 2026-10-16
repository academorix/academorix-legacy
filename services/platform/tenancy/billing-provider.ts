import { createHash } from "node:crypto";

import type { AcademyPlanId, BillingInterval } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { secret } from "encore.dev/config";

import {
  assertFakesAllowed,
  fakeProvidersSelected,
  onRestore,
  previewValue,
} from "../../lib/fakes";

/*
 * Academorix's own subscription billing on the PLATFORM Stripe account (Stripe Billing over the
 * REST API, no SDK). Secrets — names only, a human sets each value per environment:
 *   StripeSecretKey             the platform API key (shared with commerce); outside production
 *                               only a test key (sk_test_ / rk_test_) is accepted
 *   StripeBillingWebhookSecret  the signing secret (whsec_…) of `POST /webhooks/stripe/billing`
 * Prices are found by `lookup_key` (`academorix_<plan>_<interval>_<currency>_<amount>`) and
 * created on first use from `ACADEMY_PLANS`, so a price-list change makes new prices and never
 * edits a live one. With no key in local / test a fake provider answers (deterministic ids,
 * checkout completes at once); elsewhere billing reports "not configured".
 */

const stripeSecretKey = secret("StripeSecretKey");
const billingWebhookSecretValue = secret("StripeBillingWebhookSecret");

function read(s: () => string): string | undefined {
  try {
    return s() || undefined;
  } catch {
    return undefined;
  }
}

export interface ProviderSubscription {
  id: string;
  status: string;
  itemId: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: Date | null;
}

export interface ProviderInvoice {
  id: string;
  number: string | null;
  status: string;
  amountDueMinor: number;
  amountPaidMinor: number;
  currency: string;
  createdAt: string;
  hostedUrl: string | null;
  pdfUrl: string | null;
}

export interface BillingProvider {
  readonly name: "stripe" | "fake";
  /** The recurring price of a plan per interval (found by lookup key, created on first use). */
  price(p: {
    plan: AcademyPlanId;
    planName: string;
    interval: BillingInterval;
    amountMinor: number;
    currency: string;
  }): Promise<string>;
  /** A Stripe Customer for the academy (academy name + our tenant id; no person's data). */
  createCustomer(p: { tenantId: string; name: string }): Promise<string>;
  /** A hosted Checkout page that starts the subscription and collects the card. */
  checkout(p: {
    customerRef: string;
    priceRef: string;
    tenantId: string;
    plan: AcademyPlanId;
    interval: BillingInterval;
    trialEnd: Date | null;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }): Promise<{ url: string; subscription: ProviderSubscription | null }>;
  retrieveSubscription(ref: string): Promise<ProviderSubscription>;
  /** Move the subscription to another price; upgrades are invoiced now, downgrades credited. */
  changePrice(p: {
    subscriptionRef: string;
    itemRef: string;
    priceRef: string;
    plan: AcademyPlanId;
    interval: BillingInterval;
    upgrade: boolean;
    idempotencyKey: string;
  }): Promise<ProviderSubscription>;
  listInvoices(customerRef: string, limit: number): Promise<ProviderInvoice[]>;
  /**
   * Stop (or resume) renewal at the end of the paid period — closing an academy
   * (docs/policies/tenant-erasure.md) stops it; cancelling the closure resumes it.
   */
  setCancelAtPeriodEnd(p: {
    subscriptionRef: string;
    cancel: boolean;
    idempotencyKey: string;
  }): Promise<ProviderSubscription>;
  /** Stripe's hosted customer portal: card update, invoices, cancellation. */
  portal(p: { customerRef: string; returnUrl: string }): Promise<string>;
}

const fakeId = (prefix: string, key: string) =>
  `${prefix}_fake_${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

const DAY_MS = 86_400_000;

/** Test double: no network; checkout completes immediately with an active (or trialing) subscription. */
export const fakeBillingProvider: BillingProvider = {
  name: "fake",
  async price(p) {
    return fakeId("price", `${p.plan}:${p.interval}:${p.currency}:${p.amountMinor}`);
  },
  async createCustomer(p) {
    return fakeId("cus", `billing:${p.tenantId}`);
  },
  async checkout(p) {
    const now = Date.now();
    const sub: ProviderSubscription = {
      id: fakeId("sub", p.idempotencyKey),
      status: p.trialEnd ? "trialing" : "active",
      itemId: fakeId("si", p.idempotencyKey),
      currentPeriodEnd: p.trialEnd ?? new Date(now + (p.interval === "month" ? 30 : 365) * DAY_MS),
      cancelAtPeriodEnd: false,
      trialEnd: p.trialEnd,
    };
    return { url: p.successUrl, subscription: sub };
  },
  async retrieveSubscription(ref) {
    return {
      id: ref,
      status: "active",
      itemId: fakeId("si", ref),
      currentPeriodEnd: new Date(Date.now() + 30 * DAY_MS),
      cancelAtPeriodEnd: false,
      trialEnd: null,
    };
  },
  async changePrice(p) {
    return {
      id: p.subscriptionRef,
      status: "active",
      itemId: p.itemRef,
      currentPeriodEnd: new Date(Date.now() + (p.interval === "month" ? 30 : 365) * DAY_MS),
      cancelAtPeriodEnd: false,
      trialEnd: null,
    };
  },
  async listInvoices() {
    return [];
  },
  async setCancelAtPeriodEnd(p) {
    return {
      id: p.subscriptionRef,
      status: "active",
      itemId: fakeId("si", p.subscriptionRef),
      currentPeriodEnd: new Date(Date.now() + 30 * DAY_MS),
      cancelAtPeriodEnd: p.cancel,
      trialEnd: null,
    };
  },
  async portal(p) {
    return p.returnUrl;
  },
};

interface StripeSub {
  id: string;
  status: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number | null;
  trial_end?: number | null;
  items?: { data?: { id: string; current_period_end?: number | null }[] };
}

const at = (s: number | null | undefined) => (s ? new Date(s * 1000) : null);

/** Stripe's Subscription object → what we keep (ids, status, dates). */
export function subscriptionOf(s: StripeSub): ProviderSubscription {
  const item = s.items?.data?.[0];
  return {
    id: s.id,
    status: s.status,
    itemId: item?.id ?? null,
    // Newer API versions moved the period onto the item.
    currentPeriodEnd: at(s.current_period_end ?? item?.current_period_end),
    cancelAtPeriodEnd: !!s.cancel_at_period_end,
    trialEnd: at(s.trial_end),
  };
}

function stripeBilling(key: string): BillingProvider {
  async function req<T>(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, string | number | undefined>,
    idempotencyKey?: string,
  ): Promise<T> {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(body ?? {})) if (v !== undefined) form.append(k, String(v));
    const headers: Record<string, string> = { authorization: `Bearer ${key}` };
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    const r = await fetch(
      `https://api.stripe.com/v1/${path}`,
      method === "GET"
        ? { headers }
        : {
            method,
            headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
            body: form.toString(),
          },
    );
    const json = (await r.json()) as T & { error?: { code?: string; type?: string } };
    if (!r.ok)
      throw APIError.unavailable(
        `billing provider: ${json.error?.code ?? json.error?.type ?? r.status}`,
      );
    return json;
  }
  return {
    name: "stripe",
    async price(p) {
      const lookup = `academorix_${p.plan}_${p.interval}_${p.currency.toLowerCase()}_${p.amountMinor}`;
      const found = await req<{ data: { id: string }[] }>(
        "GET",
        `prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(lookup)}`,
      );
      if (found.data[0]) return found.data[0].id;
      const created = await req<{ id: string }>(
        "POST",
        "prices",
        {
          currency: p.currency.toLowerCase(),
          unit_amount: p.amountMinor,
          "recurring[interval]": p.interval,
          "product_data[name]": `Academorix ${p.planName}`,
          "product_data[metadata][plan]": p.plan,
          lookup_key: lookup,
          "metadata[plan]": p.plan,
        },
        `price:${lookup}`,
      );
      return created.id;
    },
    async createCustomer(p) {
      const c = await req<{ id: string }>(
        "POST",
        "customers",
        { name: p.name, "metadata[tenant_id]": p.tenantId },
        `billing-customer:${p.tenantId}`,
      );
      return c.id;
    },
    async checkout(p) {
      const s = await req<{ url: string }>(
        "POST",
        "checkout/sessions",
        {
          mode: "subscription",
          customer: p.customerRef,
          client_reference_id: p.tenantId,
          "line_items[0][price]": p.priceRef,
          "line_items[0][quantity]": 1,
          success_url: p.successUrl,
          cancel_url: p.cancelUrl,
          "subscription_data[metadata][tenant_id]": p.tenantId,
          "subscription_data[metadata][plan]": p.plan,
          "subscription_data[metadata][interval]": p.interval,
          "subscription_data[trial_end]": p.trialEnd
            ? Math.floor(p.trialEnd.getTime() / 1000)
            : undefined,
          "metadata[tenant_id]": p.tenantId,
        },
        p.idempotencyKey,
      );
      // The subscription exists once the payer finishes; the signed webhook reports it.
      return { url: s.url, subscription: null };
    },
    async retrieveSubscription(ref) {
      return subscriptionOf(
        await req<StripeSub>("GET", `subscriptions/${encodeURIComponent(ref)}`),
      );
    },
    async changePrice(p) {
      return subscriptionOf(
        await req<StripeSub>(
          "POST",
          `subscriptions/${encodeURIComponent(p.subscriptionRef)}`,
          {
            "items[0][id]": p.itemRef,
            "items[0][price]": p.priceRef,
            proration_behavior: p.upgrade ? "always_invoice" : "create_prorations",
            "metadata[plan]": p.plan,
            "metadata[interval]": p.interval,
          },
          p.idempotencyKey,
        ),
      );
    },
    async listInvoices(customerRef, limit) {
      const r = await req<{
        data: {
          id: string;
          number: string | null;
          status: string | null;
          amount_due: number;
          amount_paid: number;
          currency: string;
          created: number;
          hosted_invoice_url?: string | null;
          invoice_pdf?: string | null;
        }[];
      }>(
        "GET",
        `invoices?customer=${encodeURIComponent(customerRef)}&limit=${Math.min(100, Math.max(1, limit))}`,
      );
      return r.data.map((i) => ({
        id: i.id,
        number: i.number,
        status: i.status ?? "draft",
        amountDueMinor: i.amount_due,
        amountPaidMinor: i.amount_paid,
        currency: i.currency.toUpperCase(),
        createdAt: new Date(i.created * 1000).toISOString(),
        hostedUrl: i.hosted_invoice_url ?? null,
        pdfUrl: i.invoice_pdf ?? null,
      }));
    },
    async setCancelAtPeriodEnd(p) {
      return subscriptionOf(
        await req<StripeSub>(
          "POST",
          `subscriptions/${encodeURIComponent(p.subscriptionRef)}`,
          { cancel_at_period_end: p.cancel ? "true" : "false" },
          p.idempotencyKey,
        ),
      );
    },
    async portal(p) {
      const s = await req<{ url: string }>("POST", "billing_portal/sessions", {
        customer: p.customerRef,
        return_url: p.returnUrl,
      });
      return s.url;
    },
  };
}

let override: BillingProvider | null = null;

/**
 * The one test seam (docs/plans/provider-fakes.md): swap the billing provider for a fake.
 * Refuses outside `encore test` and PR previews.
 */
export function overrideBillingProvider(impl: BillingProvider) {
  assertFakesAllowed("overrideBillingProvider");
  override = impl;
  onRestore(restoreBillingProvider);
}

export const restoreBillingProvider = () => {
  override = null;
};

/**
 * The configured billing provider, or null when this environment has none (no key outside
 * local / test). A live key is refused outside production.
 */
export function billingProvider(): BillingProvider | null {
  if (override) return override;
  const env = appMeta().environment;
  // A PR preview always answers the deterministic `fake` provider, whatever secrets it holds.
  if (fakeProvidersSelected(env)) return fakeBillingProvider;
  const key = read(stripeSecretKey);
  if (!key) return env.cloud === "local" || env.type === "test" ? fakeBillingProvider : null;
  const live = key.startsWith("sk_live_") || key.startsWith("rk_live_");
  if (live && env.type !== "production")
    throw APIError.failedPrecondition(
      "a live Stripe key is refused outside production (test mode only)",
    );
  return stripeBilling(key);
}

/** The billing webhook's signing secret, or undefined (then every delivery is refused). */
export const billingWebhookSecret = () =>
  previewValue("stripeBillingWebhook") ?? read(billingWebhookSecretValue);
