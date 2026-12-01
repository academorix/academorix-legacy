import { fromPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { isOwnerOrAdmin } from "../../../../../../platform/service-kit/relations";
import { InvoiceRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Internal: which of these athletes had money paid on one of their invoices since a time (ACA-688, the usage check of an athlete
 * import's undo, lead ruling 1c). People's undo keeps an athlete a family has paid for after the import. Ids only, never an amount,
 * invoice or payer. Owners and admins only (the undo's own rule). A payment is a card, wallet or desk payment on the ledger.
 */

const MAX_ATHLETES = 500;
const PAYMENT_KINDS = ["card_payment", "wallet_payment", "desk_payment"];

/** A Postgres array literal for `ANY(?::uuid[])` and `ANY(?::text[])`: the driver would expand a JS array into a list. */
const pgArray = (items: readonly string[]): string => `{${items.join(",")}}`;

export const athletesPaidSince = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/athletes-paid-since" },
  async (req: { athleteIds: string[]; since: string }): Promise<{ athleteIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isOwnerOrAdmin(a))
        throw coded.permissionDenied(
          "people_import_owner_or_admin_only",
          "only an academy owner or admin can undo an import",
        );
      const ids = [...new Set(req.athleteIds)];
      if (ids.length > MAX_ATHLETES)
        throw coded.invalidArgument(
          "commerce_most_2",
          `at most ${MAX_ATHLETES} athletes at a time`,
        );
      if (ids.some((id) => !tryFromPublicId("athlete", id)))
        throw coded.invalidArgument("commerce_athlete_not_found", "unknown athlete");
      const since = new Date(req.since);
      if (!Number.isFinite(since.getTime()))
        throw coded.invalidArgument("commerce_bad_since", "since is not a time");
      if (!ids.length) return { athleteIds: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const invoices = await em.find(
          InvoiceRow,
          { athleteId: { $in: ids } },
          { fields: ["id", "athleteId"] },
        );
        if (!invoices.length) return { athleteIds: [] };
        const athleteOf = new Map<string, string>();
        for (const inv of invoices)
          if (inv.athleteId) athleteOf.set(fromPublicId("invoice", inv.id), inv.athleteId);
        const rows = await em.execute<{ invoice_id: string }[]>(
          `SELECT DISTINCT t.invoice_id::text AS invoice_id
             FROM ledger_transactions t
            WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND t.invoice_id = ANY(?::uuid[])
              AND t.kind = ANY(?::text[])
              AND t.at >= ?`,
          [pgArray([...athleteOf.keys()]), pgArray(PAYMENT_KINDS), since],
        );
        const paid = new Set<string>();
        for (const r of rows) {
          const athlete = athleteOf.get(r.invoice_id);
          if (athlete) paid.add(athlete);
        }
        return { athleteIds: [...paid] };
      });
    }),
);
