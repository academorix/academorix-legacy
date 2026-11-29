import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import { firstNameOf } from "./site-staff";

/*
 * The website asks (sites revamp, board CoachConsent): the staff facts marketing needs to ask
 * staff whether they may be shown on the academy website ("Ask more staff") and to show a staff
 * member their own Website profile in the app.
 *
 *   siteStaffRoster   internal, no caller: the academy's active staff records with an account
 *                     (ref, user id, first name), for "Ask more staff" when the editor names no one.
 *   siteStaffSelf     internal, no caller: the active staff record of ONE member (their ref, first
 *                     name, surname and role title), for their own Website profile.
 *
 * Marketing passes the tenant from its own caller's session and, for `siteStaffSelf`, the
 * caller's own user id; never client input. Neither is public: the website only ever gets what
 * site-coaches.ts decides (the editor's words and the member's own answer).
 */

/** Records read per roster (an academy's staff list; the ask is capped well below this). */
export const MAX_ROSTER = 200;

interface Profile {
  staffId: string;
  userId: string | null;
  name: string;
  title?: string;
  status?: string;
}

const active = (p: Profile) => (p.status ?? "active") === "active" && !!p.userId;

/** The surname as the record keeps it: every word after the first (pure). */
export const surnameOf = (name: string): string => name.trim().split(/\s+/).slice(1).join(" ");

export interface SiteRosterEntry {
  ref: string;
  userId: string;
  firstName: string;
}

/** `POST /internal/tenancy/site-staff-roster` — active staff with an account, by name. */
export const siteStaffRoster = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-staff-roster" },
  async (req: { tenantId: string }): Promise<{ staff: SiteRosterEntry[] }> =>
    guard(async () =>
      withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<{ profile: Profile }[]>(
          `SELECT profile FROM structure_staff
            WHERE tenant_id = ?::uuid AND coalesce(profile->>'status', 'active') = 'active'
              AND profile->>'userId' IS NOT NULL
            ORDER BY profile->>'name', staff_id LIMIT ?`,
          [fromPublicId("tenant", req.tenantId), MAX_ROSTER],
        );
        return {
          staff: rows
            .map((r) => r.profile)
            .filter(active)
            .flatMap((p) => {
              const id = tryFromPublicId("staff", p.staffId);
              return id
                ? [
                    {
                      ref: toPublicId("staff", id),
                      userId: p.userId!,
                      firstName: firstNameOf(p.name),
                    },
                  ]
                : [];
            }),
        };
      }),
    ),
);

export interface SiteStaffSelfWire {
  ref: string;
  firstName: string;
  surname: string;
  /** The role title the academy keeps on the record ("Head football coach"); "" when none. */
  title: string;
}

/** `POST /internal/tenancy/site-staff-self` — one member's own active staff record, or null. */
export const siteStaffSelf = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-staff-self" },
  async (req: { tenantId: string; userId: string }): Promise<{ staff: SiteStaffSelfWire | null }> =>
    guard(async () => {
      fromPublicId("user", req.userId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<{ profile: Profile }[]>(
          `SELECT profile FROM structure_staff
            WHERE tenant_id = ?::uuid AND profile->>'userId' = ?
            ORDER BY staff_id LIMIT 5`,
          [fromPublicId("tenant", req.tenantId), req.userId],
        );
        const p = rows.map((r) => r.profile).find(active);
        const id = p ? tryFromPublicId("staff", p.staffId) : null;
        if (!p || !id) return { staff: null };
        return {
          staff: {
            ref: toPublicId("staff", id),
            firstName: firstNameOf(p.name),
            surname: surnameOf(p.name),
            title: String(p.title ?? "")
              .trim()
              .slice(0, 80),
          },
        };
      });
    }),
);
