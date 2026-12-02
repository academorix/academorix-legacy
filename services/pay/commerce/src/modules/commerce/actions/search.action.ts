import { likePattern, parseSearchRequest } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import { InvoiceRow, OrderRow } from "../../../database/entities/entities";
import { holds, me, readScoped } from "../services/shared.service";

/*
 * Command-center search, commerce half (spec 051 2.4): invoices (`finance.manage`) and orders
 * (`orders.manage`) by number, under the caller's granted scopes. The console merges this with
 * `GET /people/search`. Only the number and status leave — no names, amounts or payer ids.
 */

/** The search contract's hit (`SearchHitBase` in @academorix/domain), spelled out for Encore. */
export interface CommerceSearchHitWire {
  kind: "invoice" | "order";
  id: string;
  /** The invoice / order number. */
  title: string;
  subtitle: string | null;
}

/** `GET /commerce/search?q=` — up to `limit` (1–10, default 5) hits per kind; empty without either permission. */
export const searchCommerce = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/search" },
  async (req: {
    q: Query<"q">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: CommerceSearchHitWire[] }> =>
    guard(async () => {
      const a = me();
      const parsed = parseSearchRequest(req.q, req.limit);
      if ("error" in parsed)
        throw coded.invalidArgument("commerce_search_invalid_input", parsed.error);
      const { term, limit } = parsed;
      const [invoices, orders] = [holds(a, "finance.manage"), holds(a, "orders.manage")];
      if (!invoices && !orders) return { items: [] };
      const like = likePattern(term);
      return readScoped(a, async (em) => {
        const items: CommerceSearchHitWire[] = [];
        if (invoices)
          for (const r of await em.find(
            InvoiceRow,
            { number: { $ilike: like } },
            { orderBy: { number: "desc" }, limit },
          ))
            items.push({ kind: "invoice", id: r.id, title: r.number, subtitle: r.status });
        if (orders)
          for (const r of await em.find(
            OrderRow,
            { number: { $ilike: like } },
            { orderBy: { number: "desc" }, limit },
          ))
            items.push({ kind: "order", id: r.id, title: r.number, subtitle: r.status });
        return { items };
      });
    }),
);
