import {
  entityTaxRegime,
  localDateIn,
  timezoneForCountry,
  type TaxPolicy,
} from "@academorix/domain";
import { settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coded } from "../../../../../../lib/errors";

/*
 * Venue income, slice 3: a quote's VAT rate is the academy's own, never the manager's. Tenancy answers which
 * invoicing entity a scope bills through (its own or inherited); the entity's country, VAT status and effective date
 * decide the rate for the academy's calendar day (`entityTaxRegime`, the same call commerce makes when it issues an
 * invoice). Nothing here guesses a rate: no entity, or a tax number that does not fit its country, is a refusal.
 */

export interface AcademyVat {
  /** Basis points: 0 while the entity is not (yet) registered for VAT, else the country's rate. */
  rateBps: number;
  /** The entity's IANA time zone (its country): the calendar day its VAT registration date is judged on, as commerce does. */
  timeZone: string;
  /** The entity's calendar day at `now` (YYYY-MM-DD) in that zone. */
  day: string;
}

/** The VAT rate and calendar of the academy that invoices at `scopePath`, read as the caller. */
export async function academyVat(a: AuthData, scopePath: string, now: Date): Promise<AcademyVat> {
  const r = await tenancy.invoicingEntity({ scopePath }, { authData: a });
  if (!r.entity)
    throw coded.failedPrecondition(
      "facilities_hire_quote_needs_invoicing_entity",
      "set the academy's invoicing entity before making a quote",
    );
  const e = r.entity;
  const timeZone = timezoneForCountry(e.country);
  const day = localDateIn(now, timeZone);
  const tax = entityTaxRegime(
    e.country,
    e.vatNumber,
    e.vatStatus as "unconfirmed" | "not_registered" | "registered" | undefined,
    e.vatEffectiveFrom,
    day,
  );
  // A tax number that does not fit the country is a typo to fix, never a silent 0% (commerce refuses to invoice too).
  if (tax.vatStatus === "invalid")
    throw coded.failedPrecondition(
      "facilities_hire_quote_needs_invoicing_entity",
      "the academy's invoicing entity has a tax number that does not fit its country: correct it before making a quote",
    );
  return { rateBps: tax.regime.rateBps, timeZone, day };
}

/**
 * How the academy rounds VAT: its setting `tax.rounding` ("line", the default, or "document"), read the way commerce
 * reads it (`salesPolicyFrom`: anything but "document" is "line"). The invoice follows it, so a quote must too. Settings
 * that cannot answer fall back to "line", commerce's own default.
 */
export async function academyTaxRounding(a: AuthData): Promise<TaxPolicy["rounding"]> {
  if (!a.tenantID) return "line";
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId: a.tenantID,
      prefix: "tax.",
    });
    return entries.find((e) => e.key === "tax.rounding")?.value === "document"
      ? "document"
      : "line";
  } catch {
    return "line";
  }
}
