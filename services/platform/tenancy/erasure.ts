import { withGlobal, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { requireFreshSecondFactor } from "../../lib/step-up";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { TenantRow, type Tenant } from "./entities";
import { tenantErasureRequested } from "./events";
import { getOrm } from "./orm";

/*
 * Closing an academy (docs/policies/tenant-erasure.md). Slice 1: the `closing` state and its
 * versioned event — nothing is deleted here. The 30-day grace period is read-only (planState
 * reports it, so lib/read-only.ts refuses writes) and cancellable. Once it ends, the hourly
 * erasureSweep moves the academy to `erasing` (no way back) and publishes `due`; per-service
 * erasure handlers subscribe to that (later slices).
 *
 *   GET  /tenancy/close                      the closure state (owner), for Settings → Data & privacy
 *   POST /tenancy/close                      the owner (settings.ownership.transfer) types the academy name
 *   POST /tenancy/close/cancel               the owner brings it back (works while read-only)
 *   POST /internal/tenancy/erasure/request   a platform operator, with a reason (support checks the roster)
 *   POST /internal/tenancy/erasure/sweep     cron (jobs.ts): closing → erasing + `due` after the grace period
 *
 * The owner path also needs a fresh second factor (lib/step-up.ts): one proved at sign-in or with
 * POST /identity/me/step-up in the last ten minutes. The operator path is checked by support.
 */

export const GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

export interface ClosureWire {
  status: string;
  closingAt: string | null;
  eraseAfter: string | null;
}

interface CloseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy's name, typed by the owner as the confirmation. */
  academyName: string;
}

const wire = (t: Tenant): ClosureWire => ({
  status: t.status,
  closingAt: t.closingAt?.toISOString() ?? null,
  eraseAfter: t.eraseAfter?.toISOString() ?? null,
});

/** Move an academy into `closing`. Repeating it while closing is a no-op returning the state. */
export async function beginClosing(
  tenantId: string,
  source: "owner" | "operator",
  reason: string | null,
): Promise<{ closure: ClosureWire; changed: boolean }> {
  const orm = await getOrm();
  const out = await withGlobal(orm, async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t) throw APIError.notFound("academy not found");
    if (t.status === "closing") return { t, changed: false };
    if (t.status !== "active" && t.status !== "setup")
      throw APIError.failedPrecondition("This academy can't be closed in its current state");
    const now = new Date();
    t.status = "closing";
    t.closingAt = now;
    t.eraseAfter = new Date(now.getTime() + GRACE_DAYS * DAY_MS);
    t.closureSource = source;
    t.closureReason = reason;
    await em.flush();
    return { t, changed: true };
  });
  if (out.changed)
    await tenantErasureRequested.publish({
      version: 1,
      dedupeKey: `erasure:${tenantId}:${out.t.closingAt!.toISOString()}:requested`,
      tenantId,
      kind: "requested",
      source,
      eraseAfter: out.t.eraseAfter!.toISOString(),
      occurredAt: new Date().toISOString(),
    });
  return { closure: wire(out.t), changed: out.changed };
}

/** `GET /tenancy/close` — the academy's closure state (owner only; a read, so it works while read-only). */
export const closureStatus = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/close" },
  async (): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.ownership.transfer", null);
      const t = await withTenant(await getOrm(), a, (em) =>
        em.findOne(TenantRow, { id: a.tenantID as never }),
      );
      if (!t) throw APIError.notFound("academy not found");
      return wire(t);
    }),
);

export const closeAcademy = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/close" },
  async (req: CloseRequest): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.ownership.transfer", null);
      // A fresh second factor: at sign-in or POST /identity/me/step-up, in the last few minutes.
      requireFreshSecondFactor(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "closeAcademy", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const name = await withTenant(
            orm,
            a,
            async (em) => (await em.findOne(TenantRow, { id: a.tenantID as never }))?.name,
          );
          if (!name || req.academyName.trim() !== name)
            throw APIError.invalidArgument("Type the academy's name exactly to confirm");
          const { closure, changed } = await beginClosing(a.tenantID, "owner", null);
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "tenant.closure_requested",
              scopePath: "root",
              target: { type: "settings", id: `${a.tenantID}:closure`, label: "Academy closure" },
              changes: [{ field: "status", before: "active", after: "closing", class: "public" }],
              reason: "Owner closed the academy",
              idempotencyKey: req.idempotencyKey,
            });
          return closure;
        },
      );
    }),
);

export const cancelClosing = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/close/cancel",
    // READ_ONLY_EXEMPT (lib/read-only.ts) — Encore needs the literal here; it is the way out.
    tags: ["read-only-exempt"],
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.ownership.transfer", null);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "cancelClosing", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { t, closingAt } = await withGlobal(orm, async (em) => {
            // Locked so a concurrent erasureSweep can't flip it to `erasing` underneath us.
            const row = await em.findOne(
              TenantRow,
              { id: a.tenantID as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row) throw APIError.notFound("academy not found");
            if (row.status !== "closing") return { t: row, closingAt: null };
            const was = row.closingAt;
            row.status = "active";
            row.closingAt = null;
            row.eraseAfter = null;
            row.closureSource = null;
            row.closureReason = null;
            await em.flush();
            return { t: row, closingAt: was };
          });
          if (closingAt) {
            await tenantErasureRequested.publish({
              version: 1,
              dedupeKey: `erasure:${a.tenantID}:${closingAt.toISOString()}:cancelled`,
              tenantId: a.tenantID,
              kind: "cancelled",
              source: "owner",
              eraseAfter: null,
              occurredAt: new Date().toISOString(),
            });
            await recordAudit(a, a.tenantID, {
              action: "tenant.closure_cancelled",
              scopePath: "root",
              target: { type: "settings", id: `${a.tenantID}:closure`, label: "Academy closure" },
              changes: [{ field: "status", before: "closing", after: "active", class: "public" }],
              reason: "Owner cancelled the closure",
              idempotencyKey: req.idempotencyKey,
            });
          }
          return wire(t);
        },
      );
    }),
);

/** Internal, for the Support Service's Operator Console, which checks the roster first. */
export const operatorRequestErasure = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/request" },
  async (req: { tenantId: string; reason: string }): Promise<ClosureWire> =>
    guard(async () => {
      const reason = req.reason?.trim();
      if (!reason) throw APIError.invalidArgument("a reason is required");
      return (await beginClosing(req.tenantId, "operator", reason)).closure;
    }),
);

/** Whether a closing academy's grace period has ended. */
export const erasureDue = (t: Pick<Tenant, "status" | "eraseAfter">, now: Date): boolean =>
  t.status === "closing" && !!t.eraseAfter && t.eraseAfter.getTime() <= now.getTime();

/**
 * Cron (jobs.ts): every closing academy past `eraseAfter` becomes `erasing` and `due` is
 * published. The rows are locked FOR UPDATE (a concurrent cancel waits) and `due` is published
 * before the status commits: a failed publish rolls the flip back and the next run retries; a
 * failed commit after a publish republishes the same `dedupeKey`, which handlers dedupe on.
 */
export const erasureSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/sweep" },
  async (): Promise<{ due: number }> =>
    guard(async () => {
      const now = new Date();
      return withGlobal(await getOrm(), async (em) => {
        const rows = (
          await em.find(
            TenantRow,
            { status: "closing", eraseAfter: { $lte: now } },
            { lockMode: LockMode.PESSIMISTIC_WRITE },
          )
        ).filter((t) => erasureDue(t, now));
        for (const t of rows) {
          await tenantErasureRequested.publish({
            version: 1,
            dedupeKey: `erasure:${t.id}:${t.closingAt?.toISOString() ?? "unknown"}:due`,
            tenantId: t.id as string,
            kind: "due",
            source: t.closureSource ?? "owner",
            eraseAfter: t.eraseAfter!.toISOString(),
            occurredAt: now.toISOString(),
          });
          t.status = "erasing";
        }
        await em.flush();
        return { due: rows.length };
      });
    }),
);
