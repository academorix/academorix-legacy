import { api, APIError, type Query } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { InvoiceRow, OrderRow } from "./entities";
import { holds, me, readScoped } from "./shared";

/*
 * Command-center search, commerce half (spec 051 2.4): invoices (`finance.manage`) and orders
 * (`orders.manage`) by number, under the caller's granted scopes. The console merges this with
 * `GET /people/search`. Only the number and status leave — no names, amounts or payer ids.
 */

export interface CommerceSearchHitWire {
  kind: "invoice" | "order";
  id: string;
  /** The invoice / order number. */
  title: string;
  subtitle: string | null;
}

/** `GET /commerce/search?q=` — up to `limit` (1–10, default 5) hits per kind; empty without either permission. */
export const searchCommerce = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/search" },
  async (req: {
    q: Query<"q">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: CommerceSearchHitWire[] }> =>
    guard(async () => {
      const a = me();
      const needle = req.q?.trim() ?? "";
      if (needle.length < 2) throw APIError.invalidArgument("q needs 2+ characters");
      if (needle.length > 80) throw APIError.invalidArgument("q is too long");
      if (
        req.limit !== undefined &&
        (!Number.isInteger(req.limit) || req.limit < 1 || req.limit > 10)
      )
        throw APIError.invalidArgument("limit is 1–10");
      const limit = req.limit ?? 5;
      const [invoices, orders] = [holds(a, "finance.manage"), holds(a, "orders.manage")];
      if (!invoices && !orders) return { items: [] };
      // Escape LIKE wildcards: the needle is literal text.
      const like = `%${needle.replace(/[\\%_]/g, "\\$&")}%`;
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
