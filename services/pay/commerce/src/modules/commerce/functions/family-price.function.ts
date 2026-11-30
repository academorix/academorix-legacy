import { familyPrice, vatIncludedFor } from "@academorix/domain";

import { resolveIssuer } from "../services/issuer.service";
import type { Actor } from "../services/op.service";
import { tenantValues } from "../../settings/listeners/settings-read.listener";
import { salesPolicyAt } from "../../tax/services/tax-policy.service";
import type { FamilyPriceWire } from "./wire.function";

/*
 * Billing day 1, item 9: prices shown to families with VAT included (and the VAT part), per
 * business entity (`commerce.prices.vatIncluded`; an entity not listed follows its country: UAE and
 * Saudi include VAT). Quotes and the offers list use `familyPriceAt`; invoices say which way their
 * entity shows prices (`pricesVatIncluded`). The VAT maths is the invoice's own (`computeTax`), on
 * the price entry the academy uses (`tax.priceEntry`); integer minor units. A ZATCA issuer's
 * documents are unchanged: this is display only.
 */

export const VAT_INCLUDED_KEY = "commerce.prices.vatIncluded";

/**
 * A pricer for many prices at one scope (one issuer and settings read): each catalogue price (as
 * entered) as the family sees it. The issuer's `regionId` comes along for regional plan prices.
 */
export async function familyPricerAt(
  actor: Actor,
  scope: string | { path: string },
  currency: string,
): Promise<{
  regionId: string | null;
  currency: string;
  price: (amountMinor: number) => FamilyPriceWire;
}> {
  const issuer = await resolveIssuer(actor, scope, currency);
  const [sales, values] = await Promise.all([
    salesPolicyAt(actor, issuer.scopeId),
    tenantValues(actor.tenantID),
  ]);
  const vatIncluded = vatIncludedFor(
    values.get(VAT_INCLUDED_KEY),
    issuer.entity?.id ?? null,
    issuer.entity?.country ?? null,
  );
  const rateBps = issuer.vatStatus === "registered" ? issuer.regime.rateBps : 0;
  return {
    regionId: issuer.regionId,
    currency: issuer.currency,
    price: (amountMinor) =>
      familyPrice({
        amountMinor,
        currency: issuer.currency,
        rateBps,
        entry: sales.entry,
        vatIncluded,
      }),
  };
}

/** A catalogue price (as entered) at a scope, as its family sees it. */
export async function familyPriceAt(
  actor: Actor,
  scope: string | { path: string },
  amountMinor: number,
  currency: string,
): Promise<FamilyPriceWire> {
  const issuer = await resolveIssuer(actor, scope, currency);
  const [sales, values] = await Promise.all([
    salesPolicyAt(actor, issuer.scopeId),
    tenantValues(actor.tenantID),
  ]);
  return familyPrice({
    amountMinor,
    currency,
    rateBps: issuer.vatStatus === "registered" ? issuer.regime.rateBps : 0,
    entry: sales.entry,
    vatIncluded: vatIncludedFor(
      values.get(VAT_INCLUDED_KEY),
      issuer.entity?.id ?? null,
      issuer.entity?.country ?? null,
    ),
  });
}

/** The country an invoice's prices follow: its frozen supplier, else its currency's home. */
export const invoiceCountry = (snapshotCountry: string | null | undefined, currency: string) =>
  snapshotCountry ?? (currency === "SAR" ? "SA" : currency === "AED" ? "AE" : null);
