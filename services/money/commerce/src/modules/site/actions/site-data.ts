import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import { maySiteFees } from "../functions/site-fees-rule";
import { offerRefsState } from "./site-offers";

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
 *   siteChoicesAllowed   internal, as the signed-in editor: a plan, an offer or a camp may be
 *                        chosen, and a programme's fee shown, only by someone who prices plans or
 *                        runs finance (review F6, `maySiteFees`). Offers: site-offers.ts.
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

/**
 * Of the refs, those the caller may put on the site; `fees` says whether any price may be. Plans
 * (`pln_…`), offers (`sibling`, `dsc_…`) and camps (`prd_…`) are all fees, so one rule: pricing or
 * finance staff. `unavailable` (only when there is any) names an offer that has ended or is off,
 * and a camp that is no longer sold: such a choice cannot be saved (board EditorSectionFees).
 * `today` is the academy's day (`YYYY-MM-DD`); marketing reads its zone.
 */
export const siteChoicesAllowed = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/site-choices-allowed" },
  async (req: {
    refs: string[];
    today?: string;
  }): Promise<{
    allowed: string[];
    fees: boolean;
    unavailable?: { ref: string; why: "ended" | "off" }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!maySiteFees(a)) return { allowed: [], fees: false };
      const refs = req.refs.slice(0, 200);
      const ids = refs.flatMap((r) => uuidOf(r) ?? []);
      const others = refs.filter(
        (r) => r === "sibling" || r.startsWith("dsc_") || r.startsWith("prd_"),
      );
      if (!ids.length && !others.length) return { allowed: [], fees: true };
      const today = req.today && /^\d{4}-\d{2}-\d{2}$/.test(req.today) ? req.today : undefined;
      return withTenant(await getOrm(), a, async (em) => {
        const rows = ids.length
          ? await em.execute<{ id: string }[]>(
              `SELECT id::text AS id FROM membership_plans WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[])`,
              [fromPublicId("tenant", a.tenantID), pgArray(ids)],
            )
          : [];
        const ok = new Set(rows.map((r) => toPublicId("plan", r.id)));
        const states = others.length
          ? await offerRefsState(
              em,
              a.tenantID,
              others,
              today ?? new Date().toISOString().slice(0, 10),
            )
          : { exist: new Set<string>(), unavailable: [] };
        for (const r of states.exist) ok.add(r);
        return {
          allowed: refs.filter((r) => ok.has(r)),
          fees: true,
          ...(states.unavailable.length ? { unavailable: states.unavailable } : {}),
        };
      });
    }),
);
