import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { rememberTenant } from "./campaigns";
import { getOrm } from "../../../database/orm";

export type Caller = AuthData & { tenantID: string };

export const me = (): Caller => tenantCaller();

/** The academy root path of the caller's grants (audit scope). */
export const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

/** Run inside the caller's tenant (RLS + `app.tenant_id` from AuthData). */
export async function inTenant<T>(a: Caller, fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withTenant(await getOrm(), a, async (em) => {
    await rememberTenant(em, a.grantedPaths[0]?.split(".")[0] ?? null);
    return fn(em);
  });
}

/** Display names for user ids (identity, per read; never stored). */
export async function namesOf(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (uniq.length === 0) return new Map();
  try {
    const r = await identity.contacts({ userIds: uniq });
    return new Map(r.contacts.map((c) => [c.userId, c.name]));
  } catch {
    return new Map();
  }
}
