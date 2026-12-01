import { withGlobal } from "@academorix/db";
import {
  billingCatalogueFrom,
  type BillingCatalogue,
  type CatalogueBook,
} from "@academorix/domain";
import { error as logError } from "encore.dev/log";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { CatalogueVersionRow } from "../../../database/entities/entities";
import { fromRecordOn } from "../../catalogue/services/catalogue-resolver.service";
import { structureProblems } from "../../catalogue/functions/catalogue-rule.function";
import { getOrm } from "../../../database/orm";

/*
 * `POST /internal/website/billing-catalogue` — the stored catalogue as billing (tenancy) reads it
 * (ACA-1543, move 1). Internal; prices and terms only, no person. With the flag
 * `billing.catalogue.fromRecord` off it answers an empty list (`on: false`): billing then charges
 * from the code. With it on, every approved, scheduled version that still parses as a catalogue,
 * with its effective instant; tenancy lays them over the code's price books
 * (`billingCatalogueFrom` in @academorix/domain) and decides what is in force when, so a price
 * quoted on the site and a price charged are made of the same stored content. A version that does
 * not parse is left out and logged (billing keeps the version before it), never served.
 */
export interface BillingCatalogueVersion {
  version: number;
  /** ISO instant the version takes effect. */
  effectiveAt: string;
  /** The catalogue (`CatalogueBook`), as stored. */
  content: unknown;
}

export interface BillingCatalogueWire {
  on: boolean;
  versions: BillingCatalogueVersion[];
}

/** The stored versions billing may read: none while the flag is off. */
export async function storedForBilling(): Promise<BillingCatalogueWire> {
  if (!(await fromRecordOn())) return { on: false, versions: [] };
  const rows = await withGlobal(await getOrm(), (em) =>
    em.find(CatalogueVersionRow, { state: "scheduled" }),
  );
  const versions: BillingCatalogueVersion[] = [];
  for (const r of rows) {
    if (!r.effectiveAt) continue;
    if (structureProblems(r.content).length) {
      logError("website: a stored catalogue version does not parse; billing leaves it out", {
        version: r.version,
      });
      continue;
    }
    versions.push({
      version: r.version,
      effectiveAt: r.effectiveAt.toISOString(),
      content: r.content,
    });
  }
  versions.sort((a, b) => a.version - b.version);
  return { on: true, versions };
}

/**
 * What billing charges at `at`, made the way tenancy makes it. The public catalogue reads this too
 * (its yearly amounts), so a site price and a charged price come from one place.
 */
export async function billingCatalogueAt(at: Date = new Date()): Promise<BillingCatalogue> {
  const stored = await storedForBilling();
  const c = billingCatalogueFrom(
    stored.versions.map((v) => ({
      version: v.version,
      effectiveAt: v.effectiveAt,
      book: v.content as CatalogueBook,
    })),
    at,
  );
  for (const k of c.skipped)
    logError("website: a stored catalogue version could not be laid over the price books", {
      version: k.version,
      reason: k.reason,
    });
  return c;
}

export const billingCatalogue = api(
  { expose: false, method: "POST", path: "/internal/website/billing-catalogue" },
  async (): Promise<BillingCatalogueWire> => guard(storedForBilling),
);
