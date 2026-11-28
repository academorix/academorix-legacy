import {
  billingCatalogueFrom,
  CODE_BILLING_CATALOGUE,
  type BillingCatalogue,
  type CatalogueBook,
  type StoredCatalogueVersion,
} from "@academorix/domain";
import { error as logError, warn as logWarn } from "encore.dev/log";
import { website } from "~encore/clients";

/*
 * What this service charges from (ACA-1543, move 1): the price books, founding offers and trial of
 * the stored catalogue (the website service's approved versions, only while the flag
 * `billing.catalogue.fromRecord` is on there), laid over the code's own by `billingCatalogueFrom`.
 *
 *  - The code stays the seed and the fallback: the flag off, no stored version in force, or an
 *    answer that never came all give `CODE_BILLING_CATALOGUE`, exactly as billing behaved before.
 *  - The stored list is cached for `TTL_MS`. When the website service cannot be asked, the last list
 *    that was read keeps being used (a charge never flips to another price because of an outage);
 *    with none read yet the code answers. Either way a value-free warning is logged.
 *  - Readers ask `billingCatalogue(now)` once per request and pass the answer on, so a quote and
 *    the amount computed from it can never come from two different lists.
 */

const TTL_MS = 30_000;
const RETRY_MS = 5_000;

let last: { list: readonly StoredCatalogueVersion[]; readAt: number } | null = null;
let inflight: Promise<readonly StoredCatalogueVersion[] | null> | null = null;

async function read(): Promise<readonly StoredCatalogueVersion[] | null> {
  try {
    const w = await website.billingCatalogue();
    return w.versions.map((v) => ({
      version: v.version,
      effectiveAt: v.effectiveAt,
      book: v.content as CatalogueBook,
    }));
  } catch (e) {
    logWarn(
      "tenancy: the stored catalogue could not be read; using the last list read, else the code",
      {
        error: e instanceof Error ? e.name : "unknown",
        haveLast: last !== null,
      },
    );
    return null;
  }
}

async function stored(): Promise<readonly StoredCatalogueVersion[]> {
  if (last && Date.now() - last.readAt < TTL_MS) return last.list;
  inflight ??= read().finally(() => {
    inflight = null;
  });
  const list = await inflight;
  // After an unanswered read, ask again in 5 seconds (not on every call), keeping what was read last.
  last = list
    ? { list, readAt: Date.now() }
    : { list: last?.list ?? [], readAt: Date.now() - TTL_MS + RETRY_MS };
  return last.list;
}

/**
 * The approved, scheduled versions as last read (the same cached list billing charges from): the
 * plan-to-app table in force (plan-app-table.ts, PL-5c) is made from it too.
 */
export async function storedCatalogueVersions(): Promise<readonly StoredCatalogueVersion[]> {
  return stored();
}

/** The catalogue billing charges from at `now`. */
export async function billingCatalogue(now: Date = new Date()): Promise<BillingCatalogue> {
  const list = await stored();
  if (list.length === 0) return CODE_BILLING_CATALOGUE;
  const c = billingCatalogueFrom(list, now);
  for (const k of c.skipped)
    logError("tenancy: a stored catalogue version could not be laid over the price books", {
      version: k.version,
      reason: k.reason,
    });
  return c;
}

/** Tests: serve this list (null = read the website service again) and forget what was cached. */
export function overrideStoredCatalogue(list: readonly StoredCatalogueVersion[] | null): void {
  inflight = null;
  last = list ? { list, readAt: Number.POSITIVE_INFINITY } : null;
}
