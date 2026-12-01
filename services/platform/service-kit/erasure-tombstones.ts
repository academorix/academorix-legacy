import { fromPublicId, toPublicId } from "@academorix/db";

/*
 * Erasure tombstones (Legal v2.2 T09 "restored backup tombstones"; apps/academorix/help/src/internal/policies/tenant-erasure.md).
 * Pure: files stores them (platform/files/src/modules/files/actions/erasure-tombstones.action.ts), tenancy acts on them
 * (tenancy/erasure-tombstones.ts), and this module says what a tombstone is and what it asks for.
 *
 * A tombstone is written when an academy's erasure starts (`due`), to object storage outside every
 * academy's prefix, so neither the erasure itself nor a database restored from an earlier backup
 * removes it. Each day tenancy compares them with the academies it holds: one a restore brought
 * back (its row says active, setup, suspended or closing again) is erased again. A tombstone is
 * kept until every backup older than its erasure has rolled off.
 */

export const TOMBSTONE_DIR = "erasure-tombstones/";

/**
 * Days a tombstone is kept after its academy was erased: the longest backup rotation the DPA
 * allows (90 days) and a margin, so no restorable copy outlives its tombstone.
 */
export const TOMBSTONE_KEEP_DAYS = 120;

const DAY_MS = 86_400_000;

/** What a tombstone says: the academy and when its erasure started. Ids and dates only. */
export interface ErasureTombstone {
  tenantId: string;
  /** When the closure started (`closing_at`), if known. */
  closingAt: string | null;
  /** When `due` was published (erasure started). */
  erasingSince: string;
  /** owner | operator | trial_expiry. */
  source: string;
}

export const tombstoneKey = (tenantId: string): string =>
  `${TOMBSTONE_DIR}${fromPublicId("tenant", tenantId)}.json`;

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

const field = (v: unknown, k: string): unknown =>
  typeof v === "object" && v !== null && k in v ? Reflect.get(v, k) : undefined;

/** A stored object read back as a tombstone, or null when it is not one (it is then ignored). */
export function parseTombstone(name: string, raw: string): ErasureTombstone | null {
  const m = /^erasure-tombstones\/([0-9a-f-]{36})\.json$/.exec(name);
  if (!m) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  let tenantId: string;
  try {
    tenantId = toPublicId("tenant", m[1]!);
  } catch {
    return null;
  }
  const erasingSince = field(v, "erasingSince");
  const closingAt = field(v, "closingAt");
  const source = field(v, "source");
  if (field(v, "tenantId") !== tenantId || !isIso(erasingSince)) return null;
  return {
    tenantId,
    closingAt: isIso(closingAt) ? closingAt : null,
    erasingSince,
    source: typeof source === "string" && source ? source : "owner",
  };
}

/**
 * What the daily sweep does with one tombstone, given the academy's row as tenancy holds it now:
 *   replay  the row says the academy is live again (active, setup, suspended or closing): a restore
 *           brought it back, so erasure starts again
 *   remove  erased long enough ago that no backup older than the erasure can remain
 *   keep    erasing, erased recently, or no row at all (nothing of it to erase here)
 */
export function tombstoneAction(
  t: ErasureTombstone,
  tenant: { status: string; erasedAt: Date | null } | null,
  now: Date,
): "replay" | "remove" | "keep" {
  if (!tenant) return "keep";
  if (["active", "setup", "suspended", "closing"].includes(tenant.status)) return "replay";
  if (tenant.status !== "erased") return "keep";
  const since = tenant.erasedAt?.getTime() ?? Date.parse(t.erasingSince);
  return now.getTime() - since >= TOMBSTONE_KEEP_DAYS * DAY_MS ? "remove" : "keep";
}
