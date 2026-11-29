import { withScope } from "@academorix/db";
import { likePattern, parseSearchRequest } from "@academorix/domain";
import { raw } from "@mikro-orm/core";
import { api, type Query } from "encore.dev/api";

import { can, tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { LeadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { gate } from "../../people/functions/gate";

/*
 * Command-center search, leads (row 2.69, §10.13): leads by the contact's full name, under the
 * caller's granted scopes — the leads board's reach (`leads.manage`). Empty without it, so the
 * merged ⌘K search never fails. Only the name and stage leave — no email, phone or child.
 * The match expression is exactly the trigram index's (migration 7).
 */

/** The search contract's hit (`SearchHitBase` in @academorix/domain), spelled out for Encore. */
export interface LeadSearchHitWire {
  kind: "lead";
  id: string;
  /** The contact's full name. */
  title: string;
  /** The pipeline stage (`new`, `contacted` …). */
  subtitle: string | null;
  scopeId: string | null;
}

/** `GET /people/search/leads?q=` — up to `limit` (1–10, default 5) leads, latest activity first. */
export const searchLeads = api(
  { expose: true, auth: true, method: "GET", path: "/people/search/leads" },
  async (req: {
    q: Query<"q">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: LeadSearchHitWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      const parsed = parseSearchRequest(req.q, req.limit);
      if ("error" in parsed) throw coded.invalidArgument("people_invalid_argument", parsed.error);
      if (!can(a, "leads.manage", null)) return { items: [] };
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const rows = await em.find(
          LeadRow,
          {
            [raw(
              (al) =>
                `((${al}.contact->>'firstName') || ' ' || (${al}.contact->>'lastName')) ILIKE ?`,
              [likePattern(parsed.term)],
            )]: [],
          },
          { orderBy: { updatedAt: "desc" }, limit: parsed.limit },
        );
        return {
          items: rows.map((l) => ({
            kind: "lead" as const,
            id: l.id,
            title: `${l.contact.firstName} ${l.contact.lastName}`,
            subtitle: l.stage,
            scopeId: l.scopeId,
          })),
        };
      });
    }),
);
