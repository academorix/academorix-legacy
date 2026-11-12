import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { can, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { getOrm } from "./orm";

/** A uuid list as one Postgres array literal for `= ANY(?::uuid[])` (the ORM would expand an array). */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

/*
 * What an academy website may show about the membership plans the academy chose, one by one, in
 * its site document (plan sites-builder-2026-11-12 §6, review F1). A price in integer minor units
 * and a period only: never the plan's name or description (written for staff and families who
 * already belong) — the site shows the label the academy typed instead.
 *
 *   sitePlans            internal, no caller: marketing passes the tenant it resolved from the
 *                        website host (never client input) and the chosen refs. Active plans only.
 *   siteChoicesAllowed   internal, as the signed-in editor: a plan may be chosen, and a programme's
 *                        fee shown, only by someone who prices plans or runs finance (review F6).
 */

export interface SitePlanFacts {
  ref: string;
  cadence: "monthly" | "termly" | "annual";
  /** Per period, before VAT; integer minor units. */
  amountMinor: number;
  currency: string;
}

const uuidOf = (ref: string): string | null => {
  try {
    return fromPublicId("plan", ref);
  } catch {
    return null;
  }
};

/** Who may put a price on the public website: the staff who price plans or run finance. */
export const maySiteFees = (a: AuthData): boolean =>
  can(a, "discounts.manage", null) || can(a, "finance.manage", null);

export const sitePlans = api(
  { expose: false, method: "POST", path: "/internal/commerce/site-plans" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ plans: SitePlanFacts[] }> =>
    guard(async () => {
      const ids = req.refs.slice(0, 50).flatMap((r) => uuidOf(r) ?? []);
      if (!ids.length) return { plans: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<
          { id: string; cadence: string; price_minor: string | number; currency: string }[]
        >(
          `SELECT id::text AS id, cadence, price_minor, currency FROM membership_plans
            WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[]) AND active`,
          [fromPublicId("tenant", req.tenantId), pgArray(ids)],
        ),
      );
      return {
        plans: rows.flatMap((r) => {
          const amount = Number(r.price_minor);
          if (!Number.isSafeInteger(amount) || amount < 0) return [];
          if (!["monthly", "termly", "annual"].includes(r.cadence)) return [];
          if (!/^[A-Z]{3}$/.test(r.currency)) return [];
          return [
            {
              ref: toPublicId("plan", r.id),
              cadence: r.cadence as SitePlanFacts["cadence"],
              amountMinor: amount,
              currency: r.currency,
            },
          ];
        }),
      };
    }),
);

/** Of the plan refs, those the caller may put on the site; `fees` says whether any price may be. */
export const siteChoicesAllowed = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/site-choices-allowed" },
  async (req: { refs: string[] }): Promise<{ allowed: string[]; fees: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!maySiteFees(a)) return { allowed: [], fees: false };
      const ids = req.refs.slice(0, 200).flatMap((r) => uuidOf(r) ?? []);
      if (!ids.length) return { allowed: [], fees: true };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ id: string }[]>(
          `SELECT id::text AS id FROM membership_plans WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[])`,
          [fromPublicId("tenant", a.tenantID), pgArray(ids)],
        ),
      );
      const ok = new Set(rows.map((r) => toPublicId("plan", r.id)));
      return { allowed: req.refs.filter((r) => ok.has(r)), fees: true };
    }),
);
