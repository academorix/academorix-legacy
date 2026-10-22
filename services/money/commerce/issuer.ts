import { maskTaxNumber, missingTaxDetails, taxRegimeFor, type TaxRegime } from "@academorix/domain";
import { tenancy } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import type { Actor } from "./op";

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
    crNumber: string | null;
    address: string;
  } | null;
  inheritedFrom: string | null;
  regime: TaxRegime;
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
      currency: fallbackCurrency,
      missing: ["Invoicing entity"],
      scopePath: r.scopePath,
      scopeId: r.scopeId,
      regionId: r.regionId,
    };
  const e = r.entity;
  return {
    entity: {
      id: e.id,
      legalName: e.legalName,
      country: e.country,
      type: e.type,
      vatNumber: e.vatNumber,
      crNumber: e.crNumber,
      address: e.address,
    },
    inheritedFrom: r.inheritedFrom,
    regime: taxRegimeFor(e.country),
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
