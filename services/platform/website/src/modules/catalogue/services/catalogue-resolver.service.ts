// Academorix file contract:
// Purpose: Resolves the one catalogue in force: the code price book while the flag is off, the approved version in force when it is on.
// Boundary: what catalogue-resolver.service declares and nothing the rest of the catalogue module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";
import {
  CODE_CATALOGUE_BOOK,
  PRICING_CATALOGUE_VERSION,
  PRICING_DECIDED_ON,
  type CatalogueBook,
} from "@academorix/domain";
import { error as logError, warn as logWarn } from "encore.dev/log";
import { config } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { CatalogueVersionRow } from "../../site_control/models/entities.model";
import { structureProblems, versionInForce } from "../../../../catalogue-rule";
import { type CatalogueMeta } from "../../../../catalogue-wire";
import { getOrm } from "../../../../orm";

/*
 * THE one resolver: "the catalogue in force at time T". One function, one switch.
 *
 *   flag `billing.catalogue.fromRecord` OFF (the default everywhere): the code price book, exactly as
 *     billing, Stripe and the site read it today.
 *   flag ON: the approved version with the latest `effective_at` not after T; with none, the code book.
 *
 * Because the public catalogue endpoint and the promotions' {price} / {months} read only this, and
 * billing is to read only this before the flag is turned on, a site price and a charged price can
 * never differ. Billing's own readers are NOT rewired in this pass (see README, "Before the flag").
 */

const CATALOGUE_FROM_RECORD_FLAG = "billing.catalogue.fromRecord";

/** The flag, asked as the platform (no academy, no member): the global layer only. */
export async function fromRecordOn(): Promise<boolean> {
  return config
    .capabilityFlag(
      { key: CATALOGUE_FROM_RECORD_FLAG },
      { authData: authAs({ tenantID: null, name: "Academorix website catalogue" }) },
    )
    .then((r) => r.on)
    .catch((e: unknown) => {
      // The flag service did not answer: the code price book is served (the safe default). Say so, value-free.
      logWarn("website: the catalogue flag could not be read; serving the code price book", {
        flag: CATALOGUE_FROM_RECORD_FLAG,
        error: e instanceof Error ? e.name : "unknown",
      });
      return false;
    });
}

export interface InForce {
  book: CatalogueBook;
  meta: CatalogueMeta;
}

export const codeCatalogue = (): InForce => ({
  book: CODE_CATALOGUE_BOOK,
  meta: {
    version: PRICING_CATALOGUE_VERSION,
    decidedOn: PRICING_DECIDED_ON,
    source: "code",
    effectiveAt: null,
  },
});

export async function catalogueInForce(at: Date = new Date()): Promise<InForce> {
  if (!(await fromRecordOn())) return codeCatalogue();
  return (await recordInForce(at)) ?? codeCatalogue();
}

/**
 * The approved version in force at `at` from the record, or null (none yet). A stored version that
 * no longer parses as a catalogue is never served: the code book answers and the fault is logged.
 */
export async function recordInForce(at: Date = new Date()): Promise<InForce | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.find(CatalogueVersionRow, { state: "scheduled" }),
  );
  const cur = versionInForce(
    rows.map((r) => ({
      version: r.version,
      state: r.state,
      effectiveAt: r.effectiveAt ?? null,
      approvedAt: r.approvedAt ?? null,
      content: r.content,
    })),
    at,
  );
  if (!cur) return null;
  if (structureProblems(cur.content).length) {
    logError("website: the stored catalogue version does not parse; serving the code book", {
      version: cur.version,
    });
    return null;
  }
  return {
    book: cur.content as CatalogueBook,
    meta: {
      version: cur.version,
      decidedOn: cur.approvedAt ? cur.approvedAt.toISOString().slice(0, 10) : null,
      source: "record",
      effectiveAt: cur.effectiveAt!.toISOString(),
    },
  };
}
