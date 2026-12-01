import { warn } from "encore.dev/log";
import { accounts as identity, people, tenancy } from "~encore/clients";

import type { PayerRefWire } from "../functions/wire.function";

/*
 * Display names for billing rows. Commerce stores ids only; names are fetched per request,
 * read-only and in the caller's tenant: athletes (and guardians' contact records) from people
 * (`/internal/people/billing-names`), users — payers and staff — from identity's academy
 * members (`/internal/identity/contacts`). Call it OUTSIDE a writeOp transaction. A failure degrades to "Unknown"
 * names — money reads never fail because a name lookup did.
 */

export interface BillingAthlete {
  id: string;
  name: string;
  status: string;
  scopeId: string;
  scopePath: string;
  payerUserId: string | null;
  /** The guardian whose invite has been accepted (people's active link), null while none has. */
  claimedGuardianUserId?: string | null;
  teamId: string | null;
  teamName: string | null;
  branchName: string | null;
  teamIds: string[];
}

export interface Names {
  athlete(id: string | null | undefined): BillingAthlete | undefined;
  athleteName(id: string | null | undefined): string;
  payer(userId: string): PayerRefWire;
}

export const UNKNOWN = "Unknown";

export async function loadNames(
  athleteIds: readonly (string | null | undefined)[],
  userIds: readonly (string | null | undefined)[],
  labels: ReadonlyMap<string, string> = new Map(),
): Promise<Names> {
  const aIds = [...new Set(athleteIds.filter((x): x is string => !!x))];
  const uIds = [...new Set(userIds.filter((x): x is string => !!x && !labels.has(x)))];
  let athletes = new Map<string, BillingAthlete>();
  let users = new Map<string, { name: string; email: string }>();
  const logWarn = (e: unknown) => {
    warn("commerce: billing names unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  };
  const [p, c] = await Promise.all([
    aIds.length || uIds.length
      ? people.billingNames({ athleteIds: aIds, userIds: uIds }).catch(logWarn)
      : null,
    uIds.length ? identity.contacts({ userIds: uIds }).catch(logWarn) : null,
  ]);
  if (p) {
    athletes = new Map(p.athletes.map((x) => [x.id, x]));
    users = new Map(p.users.map((u) => [u.userId, { name: u.name, email: u.email }]));
  }
  for (const u of c?.contacts ?? [])
    if (u.name) users.set(u.userId, { name: u.name, email: u.email });
  return {
    athlete: (id) => (id ? athletes.get(id) : undefined),
    athleteName: (id) => (id ? (athletes.get(id)?.name ?? UNKNOWN) : UNKNOWN),
    payer: (userId) => {
      const label = labels.get(userId);
      if (label) return { userId, name: label, email: "" };
      const u = users.get(userId);
      return { userId, name: u?.name || UNKNOWN, email: u?.email ?? "" };
    },
  };
}

/** Scope id → name for the caller's visible tree (tenancy's context); empty when unavailable. */
export async function scopeNames(): Promise<Map<string, string>> {
  try {
    const c = await tenancy.context();
    return new Map(c.scopes.map((x) => [x.id, x.name]));
  } catch (e) {
    warn("commerce: scope names unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return new Map();
  }
}
