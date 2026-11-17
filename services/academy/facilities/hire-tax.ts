import { entityTaxRegime, localDateIn, timezoneForCountry } from "@academorix/domain";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";

/*
 * Venue income, slice 3: a quote's VAT rate is the academy's own, never the manager's. Tenancy answers which
 * invoicing entity a scope bills through (its own or inherited); the entity's country, VAT status and effective date
 * decide the rate for the academy's calendar day (`entityTaxRegime`, the same call commerce makes when it issues an
 * invoice). Nothing here guesses a rate: no entity, or a tax number that does not fit its country, is a refusal.
 */

export interface AcademyVat {
  /** Basis points: 0 while the entity is not (yet) registered for VAT, else the country's rate. */
  rateBps: number;
  /** The academy's IANA time zone (its entity's country): its calendar day, not the UTC day, numbers a quote. */
  timeZone: string;
  /** The academy's calendar day at `now` (YYYY-MM-DD) in that zone. */
  day: string;
  /** The calendar year of `day`: the year of the QT-<year>-NNNN number. */
  year: number;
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
  return { rateBps: tax.regime.rateBps, timeZone, day, year: Number(day.slice(0, 4)) };
}
