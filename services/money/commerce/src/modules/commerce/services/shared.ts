import type { AcademorixPermission } from "@academorix/iam";
import { withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { can, requirePermission, tenantCaller } from "../../../../../../lib/authz";
import type { AuthData } from "../../../../../../lib/auth-data";
import { moneyGate } from "../functions/gate";
import { getOrm } from "../../../database/orm";

export type Caller = AuthData & { tenantID: string };

export const me = (): Caller => tenantCaller();

/** The caller of an orders / refunds / returns endpoint, after the `payments` module gate (ACA-2235). */
export async function paymentsCaller(): Promise<Caller> {
  const a = me();
  await moneyGate.requireModule("payments", a.tenantID);
  return a;
}

/** The same for the two order reads the Desk tab takes payments on: a cashier with mobile payments on is let through. */
export async function deskOrdersCaller(): Promise<Caller> {
  const a = me();
  await moneyGate.requirePaymentsOrDesk(a.tenantID);
  return a;
}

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
