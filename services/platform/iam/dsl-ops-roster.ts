/**
 * @file dsl-ops-roster.ts
 * @description Who on the Academorix Ops roster confirmed a safeguarding-lead change (ACA-2885 s2,
 * owner ruling 30 Nov). In an academy with exactly one owner an Ops operator confirms a `dsl` grant
 * the 90-day rule holds back; the grant path and the drawer then need to know that a confirmer who
 * is not an owner is an operator on the roster now, and the name Ops shows academies for them.
 *
 * The roster is the support service's (`support.listOperators`, internal): read only when a
 * confirmed request names a confirmer who is not an owner of a one-owner academy, so an ordinary
 * owner confirmation never costs a call. An unreachable roster counts nobody (the grant waits, the
 * drawer shows the fallback name): it fails closed.
 *
 * Purpose: the roster read for Ops confirmations.
 * Boundary: user ids and the roster's display names only; never a case or a child.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2885 (s2); services/platform/iam/AGENTS.md.
 */
import { warn } from "encore.dev/log";
import { support } from "~encore/clients";

import { opsConfirmerCandidates, type ConfirmationFact } from "./dsl-nominations-rules";

/** The name an operator reads as when the roster has none (or can't be read). */
export const OPS_FALLBACK_NAME = "Academorix Ops";

/** Roster operators by user id, with the name Ops shows academies. */
export async function operatorRoster(): Promise<Map<string, string>> {
  const { operators } = await support.listOperators();
  return new Map(operators.map((o) => [o.userId, o.name.trim() || OPS_FALLBACK_NAME]));
}

/**
 * The Ops operators among `ids` with their names; empty without a read when `ids` is empty. A roster
 * that can't be read answers empty (fail closed), logged with ids only.
 */
export async function opsNamesOf(ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  try {
    const roster = await operatorRoster();
    const out = new Map<string, string>();
    for (const id of ids) {
      const name = roster.get(id);
      if (name !== undefined) out.set(id, name);
    }
    return out;
  } catch (e: unknown) {
    warn("iam: operator roster not read for a dsl confirmation", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return new Map();
  }
}

/**
 * The Ops operators whose confirmation of one of `confirmations` counts now (one-owner academy,
 * confirmed, open, confirmer not an owner, on the roster): `usableConfirmation`'s `opsConfirmers`.
 */
export async function opsConfirmersOf(
  confirmations: readonly ConfirmationFact[],
  owners: ReadonlySet<string>,
  now: Date,
): Promise<Set<string>> {
  return new Set((await opsNamesOf(opsConfirmerCandidates(confirmations, owners, now))).keys());
}
