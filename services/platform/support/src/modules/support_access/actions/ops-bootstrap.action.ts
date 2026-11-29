// Academorix file contract:
// Purpose: ops bootstrap action, part of the support_access module.
// Boundary: what ops-bootstrap.action declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { newPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { info } from "encore.dev/log";
import { identity } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { readAppSecret } from "../../../../../../lib/secrets";
import { OperatorRosterChangeRow, OperatorRosterRow } from "../../../../entities";
import { OPERATOR_ENROL_WINDOW_MS } from "./internal.action";
import { getOrm } from "../../../../orm";

/*
 * The first Ops operators (ACA-2142). The roster is empty on a new environment and only an operator with `roster` can add
 * one, so the very first ones come from a secret a human sets: `OpsBootstrapOperators`, up to five email addresses
 * separated by commas, spaces or new lines. It replaces the old "no caller" route of `assertRosterAuthority` (a request
 * with no caller is now always refused).
 *
 * Applied ONCE: only when the secret is set, the roster is empty AND the roster has never had a change recorded (so
 * removing everyone later never lets the secret add them again). Each address must be a VERIFIED account (identity's
 * `verifiedUsersByEmail`: an unverified account with someone's address proves nothing); an address with no account yet is
 * left for the next run (the owner signs up, then the cron picks it up). The new operators get `roster` and `support`, a
 * seven-day enrolment window for their first second factor (`enrolUntil`, set here), and one `operator_roster_changes` row
 * each (the operator trail, `changedBy` null, reason "ops bootstrap"). Nothing here logs an address, only counts.
 */

const opsBootstrapOperators = secret("OpsBootstrapOperators");

export const BOOTSTRAP_CAPABILITIES = ["roster", "support"] as const;
export const BOOTSTRAP_REASON = "ops bootstrap (OpsBootstrapOperators)";
const MAX_OPERATORS = 5;

/** The addresses in the secret: lower case, `@` required, no duplicates, at most five (the rest are ignored). */
export function parseBootstrapEmails(raw: string | undefined | null): string[] {
  return [
    ...new Set(
      (raw ?? "")
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)),
    ),
  ].slice(0, MAX_OPERATORS);
}

export interface BootstrapDeps {
  emails: string[];
  /** Verified accounts for these addresses (identity). */
  resolve(emails: string[]): Promise<{ email: string; userId: string }[]>;
  now(): Date;
}

export type BootstrapResult =
  | { applied: number }
  | { applied: 0; reason: "unset" | "roster_not_empty" | "roster_was_used" | "no_account_yet" };

const defaultDeps = (): BootstrapDeps => ({
  emails: parseBootstrapEmails(readAppSecret(opsBootstrapOperators)),
  resolve: async (emails) => (await identity.verifiedUsersByEmail({ emails })).users,
  now: () => new Date(),
});

type Found = { email: string; userId: string };

/** Pure: given how the roster stands and who has a verified account, what happens. */
export function decideBootstrap(
  state: { rosterCount: number; changeCount: number },
  found: readonly Found[],
): { users: Found[] } | { reason: "roster_not_empty" | "roster_was_used" | "no_account_yet" } {
  if (state.rosterCount > 0) return { reason: "roster_not_empty" };
  // The trail is append-only, so a row there means the roster was used once: the secret never applies again.
  if (state.changeCount > 0) return { reason: "roster_was_used" };
  const users = [...new Map(found.map((u) => [u.userId, u])).values()];
  return users.length === 0 ? { reason: "no_account_yet" } : { users };
}

/** The writes: one roster row and one trail row per operator (inside the caller's transaction). */
export async function writeBootstrap(
  em: EntityManager,
  users: readonly Found[],
  now: Date,
): Promise<void> {
  for (const u of users) {
    em.create(OperatorRosterRow, {
      userId: u.userId as never,
      name: "",
      capabilities: [...BOOTSTRAP_CAPABILITIES],
      addedBy: null,
      addedAt: now,
      // The bootstrap sets the enrolment window itself: the new operator enrols a first second factor within 7 days.
      enrolUntil: new Date(now.getTime() + OPERATOR_ENROL_WINDOW_MS),
    });
    em.create(OperatorRosterChangeRow, {
      id: newPublicId("event") as never,
      userId: u.userId as never,
      change: "added",
      capabilities: [...BOOTSTRAP_CAPABILITIES],
      changedBy: null,
      reason: BOOTSTRAP_REASON,
      changedAt: now,
    });
  }
  await em.flush();
}

/** The decision and the writes under one lock, inside the caller's transaction (exported so tests can roll it back). */
export async function bootstrapIn(
  em: EntityManager,
  found: readonly Found[],
  now: Date,
): Promise<BootstrapResult> {
  // One at a time: two runs at once must not both see an empty roster.
  await em.execute("select pg_advisory_xact_lock(hashtextextended('support:ops-bootstrap', 0))");
  const d = decideBootstrap(
    {
      rosterCount: await em.count(OperatorRosterRow, {}),
      changeCount: await em.count(OperatorRosterChangeRow, {}),
    },
    found,
  );
  if ("reason" in d) return { applied: 0, reason: d.reason };
  await writeBootstrap(em, d.users, now);
  return { applied: d.users.length };
}

/** Apply the bootstrap if (and only if) it is still due. Safe to call any number of times, at once or not. */
export async function applyOpsBootstrap(
  deps: BootstrapDeps = defaultDeps(),
): Promise<BootstrapResult> {
  if (deps.emails.length === 0) return { applied: 0, reason: "unset" };
  const found = await deps.resolve(deps.emails);
  const result = await withGlobal(await getOrm(), (em) => bootstrapIn(em, found, deps.now()));
  if (result.applied > 0) info("ops bootstrap applied", { operators: result.applied });
  return result;
}

export interface BootstrapWire {
  applied: number;
  /** Why nothing was applied (absent when something was). */
  reason?: "unset" | "roster_not_empty" | "roster_was_used" | "no_account_yet";
}

/** Internal: run the bootstrap once now (the cron calls it; a human may too). Returns counts and a reason word only. */
export const opsBootstrap = api(
  { expose: false, method: "POST", path: "/internal/support/ops-bootstrap" },
  async (): Promise<BootstrapWire> => guard(async () => applyOpsBootstrap()),
);
