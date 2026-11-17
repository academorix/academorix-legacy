import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { identity, people } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import type { Caller } from "../../lib/kit/action";
import { getOrm } from "./orm";

/*
 * What the inbox, preferences, announcements and delivery-log handlers share (it was the top of
 * the hand-written api.ts, which the generator now writes). Nothing here is an endpoint.
 */

export type { Caller };

/** The session's caller with the active tenant (the hand-written endpoints read it themselves). */
export const me = (): Caller => tenantCaller();

/** One tenant transaction for a hand-written endpoint. */
export const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);

export const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";

/** Display names of academy members (identity; names only, never stored here). */
export async function namesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))].slice(0, 500);
  if (uniq.length === 0) return new Map();
  try {
    const r = await identity.contacts({ userIds: uniq });
    return new Map(r.contacts.map((c) => [c.userId, c.name]));
  } catch {
    return new Map();
  }
}

/** Guardians: the children per-child preferences apply to (people's relationships + names). */
export async function childrenOf(): Promise<{ athleteId: string; name: string }[]> {
  try {
    const rel = await people.relationships();
    if (rel.childIds.length === 0) return [];
    const r = await people.athleteSummaries({ ids: rel.childIds });
    return r.athletes.map((x) => ({ athleteId: x.id, name: `${x.firstName} ${x.lastName}` }));
  } catch {
    return [];
  }
}
