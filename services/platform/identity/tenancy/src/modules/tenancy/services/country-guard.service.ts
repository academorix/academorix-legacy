import {
  evidenceBooks,
  isPriceBookId,
  quoteOnBook,
  quotedPeriodMinor,
  resolveChargeBook,
  ACADEMY_PLANS,
  type AcademyPlanId,
  type PriceBookId,
  offeredPeriodMinor,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import { auditRecorded } from "../../../../../../audit/src/infra/topics";
import { systemAuditMessage } from "#lib/system-audit";
import type { BillingProvider } from "../../billing/services/billing-provider.service";
import { getOrm } from "../../../database/orm";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { activeOfferOf, pricingQuoteOf } from "../actions/plans.action";
import { subscriptionRow } from "../functions/subscription-row.function";

/*
 * Billing-country guard (row 20.17, owner decision 2026-10-18: a VPN gains nothing). The price
 * book comes from the pinned billing country. When the payer's card issuer, Checkout billing
 * address or VAT country maps to a MORE expensive book, the subscription moves to that book's
 * Price for the same plan and interval (prorated), is flagged `country_mismatch`, audited and
 * logged for ops. A cheaper book never applies. Idempotent by construction: the move updates the
 * pinned book, so a replayed event finds nothing more expensive; Stripe's idempotency key covers
 * a crash between the Stripe update and our write.
 */

export type CountryGuardOutcome = "none" | "moved" | "flagged";

const UNKNOWN = "unknown";

export async function applyCountryGuard(
  p: BillingProvider,
  input: {
    tenantId: string;
    customerRef: string;
    subscriptionRef?: string | null;
    /** A country the event itself carries (the attached card). */
    extraCountries?: (string | null | undefined)[];
    eventId: string;
  },
): Promise<CountryGuardOutcome> {
  const orm = await getOrm();
  const { tenantId } = input;
  const state = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await subscriptionRow(em);
    if (!row || row.customer_ref !== input.customerRef) return null;
    const root = await em.execute<{ path: string }[]>(
      `SELECT path::text AS path FROM scopes WHERE tenant_id = ?::uuid AND nlevel(path) = 1 LIMIT 1`,
      [fromPublicId("tenant", tenantId)],
    );
    return {
      row,
      quote: await pricingQuoteOf(em, row),
      root: root[0]?.path ?? "root",
      // L13 review: an academy inside its founding lock keeps the founding price of the new book.
      offer: await activeOfferOf(em),
    };
  });
  // The academy has no live subscription line yet: customer.subscription.created runs the guard again.
  if (!state?.row.item_ref || !state.row.subscription_ref) return "none";
  const { row } = state;
  // What is charged now: the stored pin where there is one (an unauthored book still bills as
  // pinned), else the quote for the billing country.
  const pinned =
    row.price_book && isPriceBookId(row.price_book)
      ? {
          book: row.price_book,
          version: row.price_book_version ?? state.quote.version,
          currency: row.currency ?? state.quote.currency,
        }
      : state.quote;
  const { subscription_ref: subRef, item_ref: itemRef } = row;
  if (!subRef || !itemRef || !row.plan || !row.billing_interval) return "none";

  const ev = await p.chargeEvidence({
    customerRef: input.customerRef,
    subscriptionRef: input.subscriptionRef ?? subRef,
  });
  const countries = [
    ...ev.cardCountries,
    ev.addressCountry,
    ...ev.taxCountries,
    ...(input.extraCountries ?? []),
  ];
  const target: PriceBookId = resolveChargeBook(pinned.book, evidenceBooks(countries));
  if (target === pinned.book) return "none";

  const plan: AcademyPlanId = row.plan;
  const interval = row.billing_interval;
  const cat = await billingCatalogue();
  const to = quoteOnBook(target, pinned, cat.versions);
  const amountMinor = to
    ? ((state.offer ? offeredPeriodMinor(state.offer, plan, interval, to) : null) ??
      quotedPeriodMinor(to, plan, interval, cat.versions))
    : null;
  let moved = false;
  let failure: string | null = null;
  if (!to || amountMinor === null) failure = `the ${target} book has no price for ${plan}`;
  else {
    try {
      const priceRef = await p.price({
        plan,
        planName: ACADEMY_PLANS[plan].name,
        interval,
        book: to.book,
        version: to.version,
        amountMinor,
        currency: to.currency,
      });
      await p.changePrice({
        subscriptionRef: subRef,
        itemRef,
        priceRef,
        plan,
        interval,
        upgrade: true,
        proration: "create_prorations",
        priceBook: to.book,
        idempotencyKey: `${tenantId}:country:${pinned.book}>${target}:${subRef}`,
      });
      moved = true;
    } catch (e) {
      failure = e instanceof Error ? e.message : "provider error";
    }
  }

  const seen = [
    `card ${[...new Set(ev.cardCountries)].join("/") || UNKNOWN}`,
    `address ${ev.addressCountry ?? UNKNOWN}`,
    `VAT ${[...new Set(ev.taxCountries)].join("/") || "none"}`,
  ].join(", ");
  const note =
    `${seen}; pinned ${row.billing_country ?? UNKNOWN} on the ${pinned.book} book. ` +
    (moved
      ? `Moved to the ${target} book (${to!.currency}), prorated.`
      : `Not moved (${failure}); still on the ${pinned.book} book.`);

  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE tenant_subscriptions
          SET review_flag = 'country_mismatch', review_note = ?, review_flagged_at = now(),
              price_book = COALESCE(?, price_book),
              price_book_version = COALESCE(?, price_book_version),
              currency = COALESCE(?, currency), updated_at = now()
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
      [note, moved ? to!.book : null, moved ? to!.version : null, moved ? to!.currency : null],
    ),
  );
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Stripe billing", {
      action: "billing.country_mismatch",
      scopePath: state.root,
      target: { type: "settings", id: `${tenantId}:billing`, label: "Billing" },
      changes: [
        {
          field: "price_book",
          before: pinned.book,
          after: moved ? target : pinned.book,
          class: "public",
        },
      ],
      reason: note,
      dedupeKey: `country_mismatch:${input.eventId}`,
    }),
  );
  // The ops alert: a stable message for the log-based alert rule (ids and countries only).
  warn("ops alert: billing country mismatch", {
    tenant: tenantId,
    pinned: pinned.book,
    target,
    moved,
  });
  return moved ? "moved" : "flagged";
}
