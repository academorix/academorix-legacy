import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "./auth-data";

/*
 * The two types 47 and 11 service files declare for themselves. Import them instead of writing
 * `type Caller = AuthData & { tenantID: string }` and `type Em = EntityManager` again.
 *
 *   Caller  the session of a request that has entered an academy: AuthData with a tenant.
 *           This is what `tenantCaller()` (lib/authz.ts) returns.
 *   Em      the entity manager a `withTenant` / `withScope` callback receives.
 */

export type Caller = AuthData & { tenantID: string };

export type Em = EntityManager;

/** Narrows an AuthData to a Caller without a cast: true when the session has an academy. */
export function isTenantCaller(a: AuthData | null | undefined): a is Caller {
  return a != null && typeof a.tenantID === "string" && a.tenantID !== "";
}
