import { withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { caller, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { TrinketRow } from "./entities";
import { checkId, rootOf, trinketWire } from "./helpers";
import { getOrm } from "./orm";
import type { TrinketListWire, TrinketWire } from "./wire";

interface CreateTrinketRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  kind: string;
}

/** Every trinket in the drawer, newest first. `structure.view`. */
export const listTrinkets = api(
  { expose: true, auth: true, method: "GET", path: "/trinkets" },
  async (req: { kind?: Query<"kind"> }): Promise<TrinketListWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(TrinketRow, req.kind ? { kind: req.kind } : {});
        return { items: rows.map((r) => trinketWire(r as never)) };
      });
    }),
);

/**
 * One trinket by id.
 * A bad id is refused before the database is used.
 */
export const getTrinket = api(
  { expose: true, auth: true, method: "GET", path: "/trinkets/:id", tags: ["safety-read"] },
  async ({ id }: { id: string }): Promise<TrinketWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      checkId(id);
      return withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(TrinketRow, { id } as never);
        if (!row) throw coded.notFound("trinkets_trinket_not_found", "trinket not found");
        return trinketWire(row as never);
      });
    }),
);

/** Put a trinket in the drawer. `structure.edit`. */
export const createTrinket = api(
  { expose: true, auth: true, method: "POST", path: "/trinkets" },
  async (req: CreateTrinketRequest): Promise<TrinketWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      const name = req.name.trim();
      if (!name) throw coded.invalidArgument("trinkets_name_required", "give the trinket a name");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `createTrinket:${req.kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(TrinketRow, { name, kind: req.kind } as never);
            await em.flush();
            return trinketWire(row as never);
          });
          await recordAudit(a, a.tenantID, {
            action: "trinket.created",
            scopePath: rootOf(a.grantedPaths),
            target: { type: "trinket", id: out.id },
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

/** Rename a trinket. The permission is checked inside the replay today. */
export const renameTrinket = api(
  { expose: true, auth: true, method: "PUT", path: "/trinkets/:id/name" },
  async (req: {
    id: string;
    name: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<TrinketWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `renameTrinket:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "structure.edit", null);
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(TrinketRow, { id: req.id } as never);
            if (!row) throw coded.notFound("trinkets_trinket_not_found", "trinket not found");
            if (row.name === req.name) return trinketWire(row as never);
            row.name = req.name;
            await em.flush();
            return trinketWire(row as never);
          });
          await recordAudit(a, a.tenantID, {
            action: "trinket.renamed",
            scopePath: rootOf(a.grantedPaths),
            target: { type: "trinket", id: out.id },
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

/** Take a trinket out of the drawer for good. */
export const archiveTrinket = api(
  { expose: true, auth: true, method: "DELETE", path: "/trinkets/:id" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ archived: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveTrinket",
          key: req.idempotencyKey,
        },
        async () => {
          return withTenant(await getOrm(), a, async (em) => {
            const n = await em.nativeDelete(TrinketRow, { id: req.id } as never);
            return { archived: n > 0 };
          });
        },
      );
    }),
);

/** Called by the sweep job, not by a person. */
export const trinketInternal = api(
  { expose: false, path: "/internal/trinkets" },
  async (): Promise<{ ok: boolean }> => ({ ok: true }),
);

/** A raw feed. */
export const trinketFeed = api.raw(
  { expose: true, auth: false, method: "GET", path: "/trinkets/feed" },
  async (_req, res) => {
    res.end("ok");
  },
);

/** Move a trinket between two drawers: two transactions with a call between them. */
export const moveTrinket = api(
  { expose: true, auth: true, method: "POST", path: "/trinkets/:id/move" },
  async (req: {
    id: string;
    to: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ moved: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "moveTrinket",
          key: req.idempotencyKey,
        },
        async () => {
          const found = await withTenant(await getOrm(), a, async (em) =>
            em.findOne(TrinketRow, { id: req.id } as never),
          );
          if (!found) throw coded.notFound("trinkets_trinket_not_found", "trinket not found");
          await withTenant(await getOrm(), a, async (em) => {
            await em.flush();
          });
          return { moved: true };
        },
      );
    }),
);

/** The caller's own trinkets (no academy needed). */
export const myTrinkets = api(
  { expose: true, auth: true, method: "GET", path: "/trinkets/mine" },
  async (): Promise<TrinketListWire> =>
    guard(async () => {
      const a = caller();
      return { items: [{ id: a.userID, name: "mine", kind: "personal" }] };
    }),
);

/** A POST with no idempotency key and no audit line. */
export const bumpTrinket = api(
  { expose: true, auth: true, method: "POST", path: "/trinkets/:id/bump" },
  async (req: { id: string }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      return withTenant(await getOrm(), a, async (em) => {
        await em.nativeUpdate(TrinketRow, { id: req.id } as never, {} as never);
        return { ok: true };
      });
    }),
);
