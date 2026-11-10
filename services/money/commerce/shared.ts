import type { AcademorixPermission } from "@academorix/access";
import { withScope, withTenant } from "../../lib/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import type { AuthData } from "../../lib/auth-data";
import { getOrm } from "./orm";

export type Caller = AuthData & { tenantID: string };

export const me = (): Caller => tenantCaller();

/** Staff gate: the permission anywhere in the caller's grants (the row's scope is checked too). */
export function staff(
  a: Caller,
  perm: AcademorixPermission,
  scopePath: string | null = null,
): void {
  requirePermission(a, perm, scopePath);
}

export const holds = (a: Caller, perm: AcademorixPermission, scopePath: string | null = null) =>
  can(a, perm, scopePath);

/** Tenant-wide read (RLS + tenant filter). */
export async function read<T>(a: Caller, fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withTenant(await getOrm(), a, fn);
}

/** Read limited to the caller's granted scope paths (scoped tables). */
export async function readScoped<T>(a: Caller, fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withScope(await getOrm(), a, (em) => fn(em));
}

export const today = () => new Date().toISOString().slice(0, 10);
