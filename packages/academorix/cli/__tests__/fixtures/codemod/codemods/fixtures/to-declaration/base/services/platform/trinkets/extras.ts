import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { TrinketRow } from "./entities";
import { announceShipped, drawerLimit, rootOf, trinketWire } from "./helpers";
import { getOrm } from "./orm";
import type { TrinketWire } from "./wire";

export interface SummaryWire {
  total: number;
  kinds: string[];
}

interface ShipRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

interface TokenRequest {
  token: Header<"Idempotency-Key">;
  id: string;
}

/** Totals for the drawer. The answer is worked out after the read. */
export const trinketSummary = api(
  { expose: true, auth: true, method: "GET", path: "/trinkets/summary" },
  async (): Promise<SummaryWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      const rows = await withTenant(await getOrm(), a, async (em) => em.find(TrinketRow, {}));
      const kinds = [...new Set(rows.map((r) => (r as unknown as { kind: string }).kind))];
      return { total: rows.length, kinds };
    }),
);

/** Ship a trinket: a limit read first, a notice after the commit, an answer after the audit line. */
export const shipTrinket = api(
  { expose: true, auth: true, method: "POST", path: "/trinkets/:id/ship" },
  async (req: ShipRequest): Promise<{ shipped: string }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `shipTrinket:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const limit = await drawerLimit(a.tenantID);
          const out = await withTenant(await getOrm(), a, async (em) => {
            const n = await em.count(TrinketRow, {});
            if (n > limit)
              throw coded.invalidArgument("trinkets_drawer_full", "the drawer is full");
            return { id: req.id, scopePath: rootOf(a.grantedPaths) };
          });
          await announceShipped(out.id);
          await recordAudit(a, a.tenantID, {
            action: "trinket.shipped",
            scopePath: out.scopePath,
            target: { type: "trinket", id: out.id },
            idempotencyKey: req.idempotencyKey,
          });
          return { shipped: out.id };
        },
      );
    }),
);

/** Any member may look one up; the rule that decides is in the body. */
export const lookupTrinket = api(
  { expose: true, auth: true, method: "GET", path: "/trinkets/lookup/:id" },
  async (req: { id: string }): Promise<TrinketWire | null> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        if (!can(a, "structure.view", null)) return null;
        const row = await em.findOne(TrinketRow, { id: req.id } as never);
        return row ? trinketWire(row as never) : null;
      });
    }),
);

/** The idempotency key is a body field here, so it is not generated. */
export const tokenTrinket = api(
  { expose: true, auth: true, method: "POST", path: "/trinkets/:id/token" },
  async (req: TokenRequest): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "tokenTrinket", key: req.token },
        async () => withTenant(await getOrm(), a, async () => ({ ok: true })),
      );
    }),
);
