import {
  entityTaxRegime,
  localDateIn,
  timezoneForCountry,
  maskTaxNumber,
  missingTaxDetails,
  taxRegimeFor,
  type TaxRegime,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { withCode } from "../../../../../../lib/errors";
import { tenancy } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { raiseFinanceAlert } from "../actions/alerts";
import type { Actor } from "./op";
import { getOrm } from "../../../database/orm";

/*
 * VAT by the scope's business entity: tenancy answers which entity a scope invoices through
 * (own or inherited); the entity's country picks the regime (UAE 5%, KSA 15% + ZATCA, …) and the
 * invoice currency. A scope with no entity bills at 0% in the tenant's currency and says so.
 */

const CURRENCY_BY_COUNTRY: Record<string, string> = { AE: "AED", SA: "SAR", BH: "BHD", OM: "OMR" };

export interface Issuer {
  entity: {
    id: string;
    legalName: string;
    country: string;
    type: string;
    vatNumber: string | null;
    vatStatus?: string;
    vatEffectiveFrom?: string | null;
    crNumber: string | null;
    address: string;
  } | null;
  inheritedFrom: string | null;
  regime: TaxRegime;
  /**
   * `registered`: the entity has a valid tax number, VAT is charged. `not_registered`: no number,
   * rate 0 and no VAT row. `invalid`: a number that does not fit the country, issuing is refused.
   */
  vatStatus: "registered" | "not_registered" | "invalid";
  currency: string;
  missing: string[];
  scopePath: string;
  /** The scope's commercial region (nearest branch's), for regional plan prices; null = none. */
  regionId: string | null;
}

export interface IssuerViewWire {
  entityId: string;
  legalName: string;
  country: string;
  regime: {
    country: string;
    name: string;
    rateBps: number;
    taxNumberLabel: string;
    eInvoicing: string | null;
  };
  vatNumberMasked: string;
  inheritedFrom: string | null;
  missing: string[];
}

export async function resolveIssuer(
  actor: Actor,
  scope: string | { path: string },
  fallbackCurrency: string,
): Promise<Issuer & { scopeId: string }> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  const r = await tenancy.invoicingEntity(
    typeof scope === "string" ? { scopeId: scope } : { scopePath: scope.path },
    {
      authData,
    },
  );
  if (!r.entity)
    return {
      entity: null,
      inheritedFrom: null,
      regime: { ...taxRegimeFor(""), name: "No invoicing entity" },
      vatStatus: "not_registered",
      currency: fallbackCurrency,
      missing: ["Invoicing entity"],
      scopePath: r.scopePath,
      scopeId: r.scopeId,
      regionId: r.regionId,
    };
  const e = r.entity;
  // The academy's calendar day decides whether a registration date has been reached.
  const day = localDateIn(new Date(), timezoneForCountry(e.country));
  const tax = entityTaxRegime(
    e.country,
    e.vatNumber,
    e.vatStatus as "unconfirmed" | "not_registered" | "registered" | undefined,
    e.vatEffectiveFrom,
    day,
  );
  return {
    entity: {
      id: e.id,
      legalName: e.legalName,
      country: e.country,
      type: e.type,
      vatNumber: e.vatNumber,
      vatStatus: e.vatStatus,
      vatEffectiveFrom: e.vatEffectiveFrom,
      crNumber: e.crNumber,
      address: e.address,
    },
    inheritedFrom: r.inheritedFrom,
    // VAT only when the entity has a tax number (the fees-step answer): else rate 0, no VAT row.
    regime: tax.regime,
    vatStatus: tax.vatStatus,
    currency: CURRENCY_BY_COUNTRY[e.country] ?? fallbackCurrency,
    missing: missingTaxDetails({
      country: e.country,
      type: e.type as "company" | "individual",
      vatNumber: e.vatNumber,
      crNumber: e.crNumber,
    }),
    scopePath: r.scopePath,
    scopeId: r.scopeId,
    regionId: r.regionId,
  };
}

export function issuerView(i: Issuer): IssuerViewWire | null {
  if (!i.entity) return null;
  return {
    entityId: i.entity.id,
    legalName: i.entity.legalName,
    country: i.entity.country,
    regime: { ...i.regime },
    vatNumberMasked: maskTaxNumber(i.entity.vatNumber),
    inheritedFrom: i.inheritedFrom,
    missing: i.missing,
  };
}

/**
 * What the invoicing entity still lacks before an invoice may be issued: its legal name, its
 * address, and — when it gave a tax number — a number that fits its country. Empty = may issue. A
 * scope with NO entity keeps billing at 0% (the existing behaviour); an academy that has an entity
 * must complete it. The names are plain words for the error a person reads.
 */
export function issueBlockers(i: Issuer): string[] {
  return issueBlockerIds(i).map((b) => BLOCKER_WORDS[b]);
}

/** What an entity still needs to issue, as stable ids (clients word them in the reader's language). */
export type IssueBlocker = "legalName" | "address" | "taxNumber";

const BLOCKER_WORDS: Record<IssueBlocker, string> = {
  legalName: "legal name",
  address: "address",
  taxNumber: "a valid tax number for its country",
};

/** `issueBlockers` as stable ids: what `invoicing_entity_incomplete` carries in `details.missing`. */
export function issueBlockerIds(i: Issuer): IssueBlocker[] {
  if (!i.entity) return [];
  const out: IssueBlocker[] = [];
  if (!i.entity.legalName.trim()) out.push("legalName");
  if (!i.entity.address.trim()) out.push("address");
  if (i.vatStatus === "invalid") out.push("taxNumber");
  return out;
}

/**
 * Refuse issuing like `assertCanIssue`, but first leave a finance alert staff can see (the renewal
 * cron, late fees and every other issue path), written after the refusal has rolled the caller back
 * (so it is not lost with it, and no second connection is taken while the caller holds its locks). One
 * alert per entity per day.
 */
/**
 * Write the `issuing_blocked` alert for an entity that cannot issue (one per entity per day), in its
 * own short transaction. Awaited by the daily run (the guaranteed path) and fired a moment after a
 * refusal (the fast path). No-op when the entity can issue.
 */
export async function raiseIssuingBlockedAlert(
  tenantID: string,
  i: Issuer,
  day: string,
): Promise<void> {
  const missing = issueBlockers(i);
  if (!missing.length || !i.entity) return;
  const entityId = i.entity.id;
  const detail = `Invoices cannot be issued: the invoicing entity "${i.entity.legalName || "(no name)"}" still needs ${missing.join(", ")} (Settings → Business entities). Renewals and fees wait until it is complete.`;
  await withTenant(await getOrm(), { tenantID }, (em) =>
    raiseFinanceAlert(em, {
      kind: "issuing_blocked",
      detail,
      dedupeKey: `issuing_blocked:${entityId}:${day}`,
    }),
  );
}

export async function assertCanIssueOrAlert(
  tenantID: string,
  i: Issuer,
  day: string,
): Promise<void> {
  const missing = issueBlockers(i);
  if (missing.length && i.entity) {
    // After the caller's transaction, not inside it: the refusal rolls the caller back, and the alert is
    // written on its own connection a moment later without the caller waiting for it (a second
    // connection taken while the caller holds the academy's row lock could stall the pool under a
    // burst). Best effort: an alert that cannot be written never hides the refusal.
    setTimeout(() => {
      void raiseIssuingBlockedAlert(tenantID, i, day).catch(() => undefined);
    }, 200);
  }
  assertCanIssue(i);
}

/** Refuse issuing with a stable, actionable error naming what is missing. */
export function assertCanIssue(i: Issuer): void {
  const missing = issueBlockers(i);
  if (missing.length)
    throw withCode(
      APIError.failedPrecondition(
        `Complete the invoicing entity before issuing invoices: it still needs ${missing.join(", ")} (Settings → Business entities).`,
      ).withDetails({ code: "invoicing_entity_incomplete", missing: issueBlockerIds(i) }),
      "commerce_invoicing_entity_incomplete",
    );
}
