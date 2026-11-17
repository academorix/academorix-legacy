// Academorix file contract:
// Purpose: shared function, part of the front_desk module.
// Boundary: what shared.function declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { localDateOf, zonedWallToUtc, addDays } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { scheduling } from "~encore/clients";
import { coded } from "../../../../../../lib/errors";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { hasRoleOn } from "../../../../../../lib/relations";

/** Desk roles work every door; head coaches their own teams' (`reception.checkin`, iam). */
export function canCheckInAt(a: AuthData, scopePath: string): boolean {
  return can(a, "reception.checkin", scopePath) || hasRoleOn(a, "head_coach", scopePath);
}

/** The caller may see this session at the desk (desk role on it, or its head coach). */
export function canSeeSession(a: AuthData, scopePath: string): boolean {
  return can(a, "reception.use", scopePath) || canCheckInAt(a, scopePath);
}

/** Holds a desk role anywhere, or is a head coach somewhere (board access). */
export function deskOrHeadCoach(a: AuthData): boolean {
  return can(a, "reception.use", null) || a.grants.some((g) => g.role === "head_coach");
}

/** reception.use or visitors.manage (the visitor log and day passes). */
export function requireDeskOrVisitors(a: AuthData, what: string): void {
  if (!can(a, "reception.use", null) && !can(a, "visitors.manage", null))
    throw coded.permissionDenied("front_desk_your_role_cannot", `your role can't ${what}`);
}

/** The academy's time zone (scheduling's calendar). */
export async function deskTimeZone(): Promise<string> {
  const now = new Date().toISOString();
  return (await scheduling.occupancy({ from: now, to: now })).timeZone;
}

export interface DeskDay {
  date: string;
  timeZone: string;
  start: Date;
  end: Date;
  today: string;
}

/** A local academy day as an instant range. */
export async function deskDay(date?: string): Promise<DeskDay> {
  const timeZone = await deskTimeZone();
  const today = localDateOf(new Date(), timeZone);
  const d = date ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d))
    throw coded.invalidArgument("front_desk_date_is_yyyy_mm_dd", "date is YYYY-MM-DD");
  return {
    date: d,
    timeZone,
    today,
    start: zonedWallToUtc(`${d}T00:00`, timeZone),
    end: zonedWallToUtc(`${addDays(d, 1)}T00:00`, timeZone),
  };
}

/** Remember the tenant for the redaction cron (`desk_tenants`, global by design, ids only). */
export async function rememberTenant(em: EntityManager, tenantId: string): Promise<void> {
  await em.execute("INSERT INTO desk_tenants (tenant_id) VALUES (?) ON CONFLICT DO NOTHING", [
    tenantId.slice(tenantId.indexOf("_") + 1),
  ]);
}
