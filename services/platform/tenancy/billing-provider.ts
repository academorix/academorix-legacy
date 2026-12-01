import { createHash } from "node:crypto";

import {
  BILLING_CYCLE_ANCHOR_CONFIG,
  VIDEO_MINUTES_PER_UNIT,
  type AcademyPlanId,
  type BillingInterval,
} from "@academorix/domain";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { assertFakesAllowed, fakeProviders, PREVIEW_SIGNING } from "../../lib/provider-mode";
import { readAppSecret } from "../../lib/secrets";
import { assertResponseLivemode, checkStripeKey, stripeKeyKind } from "../../lib/stripe-mode";
import { coded } from "../../lib/errors";
import { cardOf, type ProviderCard } from "./ops-billing-card-rule";

export type { ProviderCard } from "./ops-billing-card-rule";

/*
 * Academorix's own subscription billing on the PLATFORM Stripe account (Stripe Billing over the
 * REST API, no SDK). Secrets — names only, a human sets each value per environment:
 *   StripeSecretKey             the platform API key (shared with commerce); outside production
 *                               only a test key (sk_test_ / rk_test_) is accepted
 *   StripeBillingWebhookSecret  the signing secret (whsec_…) of `POST /webhooks/stripe/billing`
 * Prices are found by `lookup_key` (`academorix_<plan>_<interval>_<book>_v<version>_<currency>_<amount>_vatex`)
 * and created on first use from the regional price books (@academorix/domain `price-books`), so a price-list change makes new prices and never
 * edits a live one. No tax is charged on Academorix's own invoices (owner, 2026-11-14: Figentra is
 * not VAT-registered): Checkout never turns on Stripe automatic tax and no tax rate is attached, so
 * an academy pays exactly the listed amount. Prices keep `tax_behavior: exclusive` (the amount is
 * the net price if tax ever applies); the `_vatex` suffix means a price made earlier without a tax
 * behaviour is never reused. With no key in local / test a fake provider answers (deterministic ids,
 * checkout completes at once); elsewhere billing reports "not configured".
 */

const stripeSecretKey = secret("StripeSecretKey");
const billingWebhookSecretValue = secret("StripeBillingWebhookSecret");

/**
 * ACA-2161: the one Idempotency-Key for an academy's Stripe Customer, whichever path creates it
 * first (a checkout, or an Ops coupon on an academy that has never been to checkout): the same key
 * returns the same Customer, so a retry or a race never leaves two.
 */
export function customerIdempotencyKey(tenantId: string): string {
  return `billing-customer:${tenantId}`;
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

export interface ChargeEvidence {
  /** Our tenant id from the Customer's metadata. */
  tenantId: string | null;
  cardCountries: string[];
  addressCountry: string | null;
  taxCountries: string[];
}

export interface BillingProvider {
  readonly name: "stripe" | "fake";
  /**
   * The recurring price of a plan per interval on a price book version (found by lookup key,
   * created on first use; a new version or amount makes a new Price, a live one is never edited).
   */
  price(p: {
    plan: AcademyPlanId;
    planName: string;
    interval: BillingInterval;
    book: string;
    version: number;
    amountMinor: number;
    currency: string;
  }): Promise<string>;
  /**
   * A Stripe Customer for the academy (academy name + our tenant id; no person's data). ACA-2161:
   * the Idempotency-Key is the caller's (`customerIdempotencyKey`), so a retried checkout or Ops
   * coupon returns the same Customer instead of creating a second one.
   */
  createCustomer(p: {
    tenantId: string;
    name: string;
    priceBook: string;
    billingCountry: string | null;
    idempotencyKey: string;
  }): Promise<string>;
  /** A hosted Checkout page that starts the subscription and collects the card. */
  checkout(p: {
    customerRef: string;
    priceRef: string;
    tenantId: string;
    plan: AcademyPlanId;
    interval: BillingInterval;
    /** Stamped as metadata (Stripe Radar reads `price_book`). */
    priceBook: string;
    billingCountry: string | null;
    trialEnd: Date | null;
    /**
     * D19 / M3: renew on the 1st of the month, 00:00:00 UTC (Stripe's
     * `billing_cycle_anchor_config`, worked out when the subscription is created, so a session
     * completed after the month turns never carries a stale anchor); the first period is
     * prorated up to it (sandbox, 2026-11-14: accepted; AED 249 quoted AED 141.10 from 14 Nov to
     * 1 Dec). Not sent with a trial: Checkout refuses both ("You may only specify one of these
     * parameters: billing_cycle_anchor, trial_end", sandbox 2026-11-14), so an academy that
     * converts from a trial is billed from the day its trial ends. Aligning those to the 1st with
     * a subscription schedule is after launch (decision, 2026-11-14). Monthly plans only: a yearly
     * plan starts on the day it is bought and renews a year later (review, 2026-11-14).
     */
    anchorOnFirst?: boolean;
    /** ACA-2135: an operator's coupon (`coupon()`) waiting for the first subscription; applied by Checkout. */
    couponRef?: string | null;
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
    /** Overrides the upgrade / downgrade default (the country guard prorates, never invoices at once). */
    proration?: "always_invoice" | "create_prorations";
    /** Stamped on the Subscription as `price_book` metadata. */
    priceBook?: string;
    idempotencyKey: string;
  }): Promise<ProviderSubscription>;
  /**
   * Where the payer is: the card issuing country, Checkout's billing address and the VAT / TRN
   * country, read from the Customer (and the Subscription's own default card). Countries only.
   */
  chargeEvidence(p: {
    customerRef: string;
    subscriptionRef?: string | null;
  }): Promise<ChargeEvidence>;
  listInvoices(customerRef: string, limit: number): Promise<ProviderInvoice[]>;
  /** ACA-2634: the Customer's default card (brand, last four, expiry); null when none is set. */
  defaultCard(customerRef: string): Promise<ProviderCard | null>;
  /** Stripe's hosted customer portal: card update, invoices, cancellation. */
  portal(p: { customerRef: string; returnUrl: string }): Promise<string>;
  /**
   * An operator credit (ops console, #62): a customer-balance credit the next invoices use up.
   * `amountMinor` > 0 in the customer's currency; returns the balance transaction id.
   */
  credit(p: {
    customerRef: string;
    amountMinor: number;
    currency: string;
    description: string;
    idempotencyKey: string;
  }): Promise<string>;
  /**
   * ACA-2135: an operator's coupon (ops console, audited): `percentOff` off the subscription for
   * `months` months (Stripe `duration: repeating`). Returns the coupon id; the same idempotency key
   * returns the same coupon.
   */
  coupon(p: {
    percentOff: number;
    months: number;
    name: string;
    tenantId: string;
    idempotencyKey: string;
  }): Promise<string>;
  /** ACA-2135: put a coupon on a running subscription (it replaces any discount it had). */
  applyCoupon(p: {
    subscriptionRef: string;
    couponRef: string;
    idempotencyKey: string;
  }): Promise<void>;
  /**
   * A one-time Checkout payment for an AI top-up pack (row 20.32). `paid` is true when the
   * provider settled it at once (the fake); Stripe reports it by `checkout.session.completed`.
   */
  topUpCheckout(p: TopUpCheckoutInput): Promise<{ url: string; sessionRef: string; paid: boolean }>;
  /**
   * ACA-750: a self-serve add-on's recurring price (found by lookup key, created on first use) in the
   * academy's price-book currency, with the plan's interval; a live price is never edited.
   */
  addOnPrice(p: AddOnPriceInput): Promise<string>;
  /**
   * ACA-750: start a bought add-on as its own Subscription on the academy's Customer (never a line of
   * the plan subscription, so a plan, interval or price-book change never has to move it), charged
   * now with the plan subscription's card. `error_if_incomplete`: a declined card starts nothing.
   */
  startAddOnSubscription(p: StartAddOnSubscriptionInput): Promise<AddOnSubscription>;
  /** ACA-750: the academy's add-on Subscriptions that have not ended (ours: metadata kind add_on). */
  addOnSubscriptions(customerRef: string): Promise<AddOnSubscription[]>;
  /** ACA-750: stop an add-on Subscription at the end of its paid period, or no longer stop it. */
  setAddOnCancelAtPeriodEnd(p: {
    subscriptionRef: string;
    cancel: boolean;
    idempotencyKey?: string;
  }): Promise<AddOnSubscription>;
  /** ACA-750: end an add-on Subscription now (the plan subscription itself was cancelled). */
  cancelAddOnSubscriptionNow(p: { subscriptionRef: string; idempotencyKey: string }): Promise<void>;
}

/** One add-on Subscription (ACA-750): ids, the add-on id, a status and dates only. */
export interface AddOnSubscription {
  id: string;
  addOn: string;
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface AddOnPriceInput {
  addOn: string;
  addOnName: string;
  interval: BillingInterval;
  book: string;
  version: number;
  amountMinor: number;
  currency: string;
}

export interface StartAddOnSubscriptionInput {
  customerRef: string;
  priceRef: string;
  /** The running plan subscription: its card pays the add-on. */
  planSubscriptionRef: string;
  tenantId: string;
  addOn: string;
  interval: BillingInterval;
  /** The member buying it (usr_…), stamped as metadata. */
  purchasedBy: string;
  idempotencyKey: string;
}

export interface TopUpCheckoutInput {
  customerRef: string;
  tenantId: string;
  pack: string;
  credits: number;
  amountMinor: number;
  currency: string;
  /** The user starting the purchase (usr_…), stamped as metadata for the grant. */
  purchasedBy: string;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
  /**
   * Which allowance the pack tops up (owner decision 2026-11-12): absent / "ai_top_up" = Sidekick
   * (AI credits; `credits` = credits or old answers), "video_top_up" = Video Analytics (`credits`
   * = videos). Only the Checkout line's name and our metadata change; no provider setting does.
   */
  kind?: "ai_top_up" | "video_top_up";
}

const fakeId = (prefix: string, key: string) =>
  `${prefix}_fake_${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

const DAY_MS = 86_400_000;

/** The fake's add-on Subscriptions (local / test only), by id. */
const fakeAddOnSubs = new Map<string, AddOnSubscription & { customerRef: string }>();
const fakeAddOnView = (s: AddOnSubscription): AddOnSubscription => ({
  id: s.id,
  addOn: s.addOn,
  status: s.status,
  currentPeriodEnd: s.currentPeriodEnd,
  cancelAtPeriodEnd: s.cancelAtPeriodEnd,
});

/** Test double: no network; checkout completes immediately with an active (or trialing) subscription. */
export const fakeBillingProvider: BillingProvider = {
  name: "fake",
  async price(p) {
    return fakeId(
      "price",
      `${p.plan}:${p.interval}:${p.book}:${p.version}:${p.currency}:${p.amountMinor}`,
    );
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
  async chargeEvidence() {
    return { tenantId: null, cardCountries: [], addressCountry: null, taxCountries: [] };
  },
  async listInvoices() {
    return [];
  },
  async defaultCard() {
    return null;
  },
  async portal(p) {
    return p.returnUrl;
  },
  async credit(p) {
    return fakeId("cbtxn", p.idempotencyKey);
  },
  async coupon(p) {
    return fakeId("coupon", p.idempotencyKey);
  },
  async applyCoupon() {},
  async topUpCheckout(p) {
    return { url: p.successUrl, sessionRef: fakeId("cs", p.idempotencyKey), paid: true };
  },
  async addOnPrice(p) {
    return fakeId(
      "price",
      `addon:${p.addOn}:${p.interval}:${p.book}:${p.version}:${p.currency}:${p.amountMinor}`,
    );
  },
  async startAddOnSubscription(p) {
    const id = fakeId("sub", `addon:${p.idempotencyKey}`);
    const found = fakeAddOnSubs.get(id);
    if (found) return fakeAddOnView(found);
    const sub = {
      id,
      addOn: p.addOn,
      status: "active",
      currentPeriodEnd: new Date(Date.now() + (p.interval === "month" ? 30 : 365) * DAY_MS),
      cancelAtPeriodEnd: false,
      customerRef: p.customerRef,
    };
    fakeAddOnSubs.set(id, sub);
    return fakeAddOnView(sub);
  },
  async addOnSubscriptions(customerRef) {
    return [...fakeAddOnSubs.values()]
      .filter((s) => s.customerRef === customerRef && s.status !== "canceled")
      .map(fakeAddOnView);
  },
  async setAddOnCancelAtPeriodEnd(p) {
    const sub = fakeAddOnSubs.get(p.subscriptionRef);
    if (!sub) throw APIError.unavailable("billing provider: resource_missing");
    sub.cancelAtPeriodEnd = p.cancel;
    return fakeAddOnView(sub);
  },
  async cancelAddOnSubscriptionNow(p) {
    const sub = fakeAddOnSubs.get(p.subscriptionRef);
    if (sub) sub.status = "canceled";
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

interface StripeCustomer {
  metadata?: Record<string, string>;
  address?: { country?: string | null } | null;
  invoice_settings?: {
    default_payment_method?: {
      card?: {
        country?: string | null;
        brand?: string | null;
        last4?: string | null;
        exp_month?: number | null;
        exp_year?: number | null;
      };
    } | null;
  } | null;
  tax_ids?: { data?: { country?: string | null }[] };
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

type CheckoutInput = Parameters<BillingProvider["checkout"]>[0];

/**
 * The Checkout Session form (row 20.13). No `payment_method_types`: Stripe's dynamic payment
 * methods show the card plus Apple Pay / Google Pay where the dashboard has them on, with
 * 3-D Secure as the bank asks. No tax is added (no automatic tax, no tax rate: Figentra is not
 * VAT-registered). Checkout still collects the billing address (saved back to the customer) and
 * the academy's VAT / TRN number when it has one: the country guard reads both as evidence.
 */
type PriceInput = Parameters<BillingProvider["price"]>[0];

/**
 * The price's lookup key. `_vatex`: the amount is before VAT (owner decision 2026-11-11, launch
 * session), so a price created before tax_behavior was set never matches and is never reused.
 */
export const priceLookupKey = (p: PriceInput): string =>
  `academorix_${p.plan}_${p.interval}_${p.book}_v${p.version}_${p.currency.toLowerCase()}_${p.amountMinor}_vatex`;

/** The form that creates a recurring plan price on Stripe: before VAT (`tax_behavior: exclusive`). */
export function priceForm(p: PriceInput): Record<string, string | number> {
  return {
    currency: p.currency.toLowerCase(),
    unit_amount: p.amountMinor,
    tax_behavior: "exclusive",
    "recurring[interval]": p.interval,
    "product_data[name]": `Academorix ${p.planName}`,
    "product_data[metadata][plan]": p.plan,
    lookup_key: priceLookupKey(p),
    "metadata[plan]": p.plan,
    "metadata[price_book]": p.book,
    "metadata[price_book_version]": p.version,
  };
}

export function checkoutSessionForm(p: CheckoutInput): Record<string, string | number | undefined> {
  return {
    mode: "subscription",
    customer: p.customerRef,
    client_reference_id: p.tenantId,
    "line_items[0][price]": p.priceRef,
    "line_items[0][quantity]": 1,
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    billing_address_collection: "required",
    "customer_update[address]": "auto",
    "customer_update[name]": "auto",
    "tax_id_collection[enabled]": "true",
    // The academy pays its own price book's amount, never a converted one: Adaptive Pricing is
    // off per session, whatever the Dashboard setting (it would otherwise show a foreign card a
    // converted local price, also on cross-border subscriptions).
    "adaptive_pricing[enabled]": "false",
    "subscription_data[metadata][tenant_id]": p.tenantId,
    "subscription_data[metadata][plan]": p.plan,
    "subscription_data[metadata][interval]": p.interval,
    // Radar reads these. (Checkout takes `payment_intent_data` in payment mode only; the
    // Customer and Subscription carry the same two keys.)
    "subscription_data[metadata][price_book]": p.priceBook,
    "subscription_data[metadata][billing_country]": p.billingCountry ?? undefined,
    "subscription_data[trial_end]": p.trialEnd
      ? Math.floor(p.trialEnd.getTime() / 1000)
      : undefined,
    // ACA-2135: an operator's coupon waiting for the first subscription.
    "discounts[0][coupon]": p.couponRef ?? undefined,
    // Monthly plans without a trial only. No note above the pay button: Checkout's `custom_text`
    // is one fixed string, while the page picks its language from the browser, so the console
    // says it in the academy's language before Checkout opens (`console.plan.page.firstCharge*`).
    ...(p.anchorOnFirst && !p.trialEnd && p.interval === "month"
      ? {
          "subscription_data[billing_cycle_anchor_config][day_of_month]":
            BILLING_CYCLE_ANCHOR_CONFIG.day_of_month,
          "subscription_data[billing_cycle_anchor_config][hour]": BILLING_CYCLE_ANCHOR_CONFIG.hour,
          "subscription_data[billing_cycle_anchor_config][minute]":
            BILLING_CYCLE_ANCHOR_CONFIG.minute,
          "subscription_data[billing_cycle_anchor_config][second]":
            BILLING_CYCLE_ANCHOR_CONFIG.second,
          "subscription_data[proration_behavior]": "create_prorations",
        }
      : {}),
    "metadata[tenant_id]": p.tenantId,
  };
}

/** The Checkout Session form of an AI top-up pack: a one-time payment, priced inline. */
export function topUpSessionForm(
  p: TopUpCheckoutInput,
): Record<string, string | number | undefined> {
  const kind = p.kind ?? "ai_top_up";
  // A video pack is sold in footage hours (D5); `credits` is its size in 2-hour videos.
  const hours = (p.credits * VIDEO_MINUTES_PER_UNIT) / 60;
  const name =
    kind === "video_top_up"
      ? `Academorix Video Analytics · ${hours} footage ${hours === 1 ? "hour" : "hours"}`
      : `Academorix AI credits · ${p.credits}`;
  return {
    mode: "payment",
    customer: p.customerRef,
    client_reference_id: p.tenantId,
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": p.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": p.amountMinor,
    // The pack price is a net price like the plans; no tax is added (no automatic tax, no tax
    // rate: Figentra is not VAT-registered, owner 2026-11-14), so the academy pays this amount.
    "line_items[0][price_data][tax_behavior]": "exclusive",
    // A pack is charged in the academy's own currency, never converted (Adaptive Pricing off).
    "adaptive_pricing[enabled]": "false",
    "line_items[0][price_data][product_data][name]": name,
    "line_items[0][price_data][product_data][metadata][pack]": p.pack,
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    billing_address_collection: "required",
    "customer_update[address]": "auto",
    "customer_update[name]": "auto",
    "metadata[tenant_id]": p.tenantId,
    "metadata[kind]": kind,
    "metadata[pack]": p.pack,
    "metadata[purchased_by]": p.purchasedBy,
    "payment_intent_data[metadata][tenant_id]": p.tenantId,
    "payment_intent_data[metadata][kind]": kind,
  };
}

/** ACA-750: an add-on price's lookup key (same scheme as the plans', `addon_` before the id). */
export const addOnPriceLookupKey = (p: AddOnPriceInput): string =>
  `academorix_addon_${p.addOn}_${p.interval}_${p.book}_v${p.version}_${p.currency.toLowerCase()}_${p.amountMinor}_vatex`;

/** ACA-750: the form that creates an add-on's recurring price: before VAT, like the plans. */
export function addOnPriceForm(p: AddOnPriceInput): Record<string, string | number> {
  return {
    currency: p.currency.toLowerCase(),
    unit_amount: p.amountMinor,
    tax_behavior: "exclusive",
    "recurring[interval]": p.interval,
    "product_data[name]": `Academorix ${p.addOnName}`,
    "product_data[metadata][add_on]": p.addOn,
    lookup_key: addOnPriceLookupKey(p),
    "metadata[add_on]": p.addOn,
    "metadata[price_book]": p.book,
    "metadata[price_book_version]": p.version,
  };
}

/**
 * ACA-750: the form that starts an add-on Subscription. No `plan` metadata (the webhook reads that
 * for the plan subscription only); `kind: add_on` tells the webhook it is an add-on's.
 */
export function addOnSubscriptionForm(
  p: StartAddOnSubscriptionInput,
  paymentMethod: string | null,
): Record<string, string | number | undefined> {
  return {
    customer: p.customerRef,
    "items[0][price]": p.priceRef,
    "items[0][quantity]": 1,
    payment_behavior: "error_if_incomplete",
    default_payment_method: paymentMethod ?? undefined,
    "metadata[tenant_id]": p.tenantId,
    "metadata[kind]": "add_on",
    "metadata[add_on]": p.addOn,
    "metadata[purchased_by]": p.purchasedBy,
  };
}

type StripeAddOnSub = StripeSub & { metadata?: Record<string, string> | null };

/** Stripe's Subscription object of an add-on → what billing keeps. */
export function addOnSubscriptionOf(s: StripeAddOnSub): AddOnSubscription {
  const sub = subscriptionOf(s);
  return {
    id: sub.id,
    addOn: s.metadata?.add_on ?? "",
    status: sub.status,
    currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
  };
}

function stripeBilling(key: string): BillingProvider {
  async function req<T>(
    method: "GET" | "POST" | "DELETE",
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
    const keyKind = stripeKeyKind(key);
    if (keyKind)
      assertResponseLivemode(json, keyKind, () =>
        APIError.unavailable("billing provider answered in the wrong mode; refused"),
      );
    return json;
  }
  return {
    name: "stripe",
    async price(p) {
      const lookup = priceLookupKey(p);
      const found = await req<{ data: { id: string }[] }>(
        "GET",
        `prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(lookup)}`,
      );
      if (found.data[0]) return found.data[0].id;
      const created = await req<{ id: string }>("POST", "prices", priceForm(p), `price:${lookup}`);
      return created.id;
    },
    async createCustomer(p) {
      const c = await req<{ id: string }>(
        "POST",
        "customers",
        {
          name: p.name,
          "metadata[tenant_id]": p.tenantId,
          "metadata[price_book]": p.priceBook,
          "metadata[billing_country]": p.billingCountry ?? undefined,
        },
        p.idempotencyKey,
      );
      return c.id;
    },
    async checkout(p) {
      const s = await req<{ url: string }>(
        "POST",
        "checkout/sessions",
        checkoutSessionForm(p),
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
            proration_behavior: p.proration ?? (p.upgrade ? "always_invoice" : "create_prorations"),
            "metadata[plan]": p.plan,
            "metadata[price_book]": p.priceBook,
            "metadata[interval]": p.interval,
          },
          p.idempotencyKey,
        ),
      );
    },
    async chargeEvidence(p) {
      const c = await req<StripeCustomer>(
        "GET",
        `customers/${encodeURIComponent(p.customerRef)}?expand[]=invoice_settings.default_payment_method&expand[]=tax_ids`,
      );
      const cards = [c.invoice_settings?.default_payment_method?.card?.country];
      if (p.subscriptionRef) {
        const s = await req<{
          default_payment_method?: { card?: { country?: string | null } } | null;
        }>(
          "GET",
          `subscriptions/${encodeURIComponent(p.subscriptionRef)}?expand[]=default_payment_method`,
        );
        cards.push(s.default_payment_method?.card?.country);
      }
      return {
        tenantId: c.metadata?.tenant_id ?? null,
        cardCountries: cards.filter((x): x is string => !!x),
        addressCountry: c.address?.country ?? null,
        taxCountries: (c.tax_ids?.data ?? []).map((t) => t.country).filter((x): x is string => !!x),
      };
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
    async defaultCard(customerRef) {
      const c = await req<StripeCustomer>(
        "GET",
        `customers/${encodeURIComponent(customerRef)}?expand[]=invoice_settings.default_payment_method`,
      );
      const card = c.invoice_settings?.default_payment_method?.card;
      return card
        ? cardOf({
            brand: card.brand,
            last4: card.last4,
            expMonth: card.exp_month,
            expYear: card.exp_year,
          })
        : null;
    },
    async portal(p) {
      const s = await req<{ url: string }>("POST", "billing_portal/sessions", {
        customer: p.customerRef,
        return_url: p.returnUrl,
      });
      return s.url;
    },
    async credit(p) {
      // A negative balance transaction is a credit (Stripe applies it to the next invoices).
      const t = await req<{ id: string }>(
        "POST",
        `customers/${encodeURIComponent(p.customerRef)}/balance_transactions`,
        {
          amount: -Math.abs(p.amountMinor),
          currency: p.currency.toLowerCase(),
          description: p.description.slice(0, 350),
        },
        p.idempotencyKey,
      );
      return t.id;
    },
    async coupon(p) {
      const c = await req<{ id: string }>(
        "POST",
        "coupons",
        {
          percent_off: p.percentOff,
          duration: "repeating",
          duration_in_months: p.months,
          name: p.name.slice(0, 40),
          "metadata[tenant_id]": p.tenantId,
          "metadata[source]": "ops",
        },
        p.idempotencyKey,
      );
      return c.id;
    },
    async applyCoupon(p) {
      await req<StripeSub>(
        "POST",
        `subscriptions/${encodeURIComponent(p.subscriptionRef)}`,
        { "discounts[0][coupon]": p.couponRef },
        p.idempotencyKey,
      );
    },
    async topUpCheckout(p) {
      const s = await req<{ id: string; url: string }>(
        "POST",
        "checkout/sessions",
        topUpSessionForm(p),
        p.idempotencyKey,
      );
      return { url: s.url, sessionRef: s.id, paid: false };
    },
    async addOnPrice(p) {
      const lookup = addOnPriceLookupKey(p);
      const found = await req<{ data: { id: string }[] }>(
        "GET",
        `prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(lookup)}`,
      );
      if (found.data[0]) return found.data[0].id;
      const created = await req<{ id: string }>(
        "POST",
        "prices",
        addOnPriceForm(p),
        `price:${lookup}`,
      );
      return created.id;
    },
    async startAddOnSubscription(p) {
      // The plan subscription's own card (Checkout saved it there); the Customer's default otherwise.
      const plan = await req<{ default_payment_method?: string | null }>(
        "GET",
        `subscriptions/${encodeURIComponent(p.planSubscriptionRef)}`,
      );
      return addOnSubscriptionOf(
        await req<StripeAddOnSub>(
          "POST",
          "subscriptions",
          addOnSubscriptionForm(p, plan.default_payment_method ?? null),
          p.idempotencyKey,
        ),
      );
    },
    async addOnSubscriptions(customerRef) {
      const r = await req<{ data: StripeAddOnSub[] }>(
        "GET",
        `subscriptions?customer=${encodeURIComponent(customerRef)}&status=all&limit=100`,
      );
      return r.data
        .filter(
          (s) =>
            s.metadata?.kind === "add_on" &&
            s.status !== "canceled" &&
            s.status !== "incomplete_expired",
        )
        .map(addOnSubscriptionOf);
    },
    async setAddOnCancelAtPeriodEnd(p) {
      return addOnSubscriptionOf(
        await req<StripeAddOnSub>(
          "POST",
          `subscriptions/${encodeURIComponent(p.subscriptionRef)}`,
          { cancel_at_period_end: p.cancel ? "true" : "false" },
          p.idempotencyKey,
        ),
      );
    },
    async cancelAddOnSubscriptionNow(p) {
      await req<StripeAddOnSub>(
        "DELETE",
        `subscriptions/${encodeURIComponent(p.subscriptionRef)}`,
        undefined,
        p.idempotencyKey,
      );
    },
  };
}

let billingOverride: BillingProvider | null = null;

/**
 * The test seam (provider-fakes brief): `fakeStripeBilling()` swaps the provider. Refuses outside
 * `encore test` and previews.
 */
export function overrideBillingProvider(impl: BillingProvider | null) {
  if (impl) assertFakesAllowed("overrideBillingProvider");
  billingOverride = impl;
}

/**
 * The configured billing provider, or null when this environment has none (no key outside
 * local / test). A live key is refused outside production.
 */
export function billingProvider(): BillingProvider | null {
  if (billingOverride) return billingOverride;
  // A preview (row 14.25, services/lib/provider-mode.ts) answers from the deterministic fake.
  if (fakeProviders()) return fakeBillingProvider;
  const env = appMeta().environment;
  const key = readAppSecret(stripeSecretKey)?.trim() || undefined;
  if (!key) return env.cloud === "local" || env.type === "test" ? fakeBillingProvider : null;
  const verdict = checkStripeKey(key, "primary", env);
  if (!verdict.ok)
    throw coded.failedPrecondition(
      verdict.reason === "unrecognised"
        ? "tenancy_failed_precondition"
        : "tenancy_live_stripe_key_is_refused_outside",
      verdict.message,
    );
  return stripeBilling(key);
}

/** The billing webhook's signing secret, or undefined (then every delivery is refused). */
export const billingWebhookSecret = () =>
  fakeProviders() ? PREVIEW_SIGNING.stripeWebhook : readAppSecret(billingWebhookSecretValue);
