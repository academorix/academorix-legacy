import { withGlobal } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { caller, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { operatorFactorSatisfied, OPERATOR_FACTOR_REQUIRED } from "../../lib/support-access";
import type { AuthData } from "../../lib/auth-data";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { eraseAfter, eraseDue, nameConfirmed } from "./closure-rules";
import { TenantRow } from "./entities";
import { tenantErasureRequested } from "./events";
import { getOrm } from "./orm";

/*
 * Tenant closure (docs/policies/tenant-erasure.md). Starting a closure sets the academy to
 * `closing` with `erase_after = now + 30 days`: read-only (`planState`), cancellable, export still
 * available. The daily sweep then publishes `tenant-erasure-requested` v1 and marks it `erasing`.
 * `tenants` is the global registry, so these run against it directly; the tenant is always the
 * caller's own (AuthData) or, for an operator, the one named in the audited request.
 *
 * shortcut: "fresh 2FA" is the sign-in having completed a second factor (AuthData.secondFactor);
 * a re-prompt at close time needs a step-up flow identity does not have yet — a later slice.
 */

export interface ClosureWire {
  /** active | setup | suspended | closing | erasing */
  status: string;
  requestedAt: string | null;
  eraseAfter: string | null;
}

function wire(t: TenantRow): ClosureWire {
  return {
    status: t.status,
    requestedAt: t.closingRequestedAt?.toISOString() ?? null,
    eraseAfter: t.eraseAfter?.toISOString() ?? null,
  };
}

async function load(id: string): Promise<TenantRow> {
  const orm = await getOrm();
  return withGlobal(orm, async (em) => {
    const t = await em.findOne(TenantRow, { id: id as never });
    if (!t) throw APIError.notFound("academy not found");
    return t;
  });
}

/** `closing` is the only state a closure may start from or be cancelled to; erasing is final. */
async function start(
  a: AuthData,
  tenantId: string,
  reason: string | null,
  typedName: string | null,
): Promise<ClosureWire> {
  const orm = await getOrm();
  const now = new Date();
  const out = await withGlobal(orm, async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t) throw APIError.notFound("academy not found");
    if (typedName !== null && !nameConfirmed(typedName, t.name))
      throw APIError.invalidArgument("type the academy name exactly to confirm");
    if (t.status === "erasing")
      throw APIError.failedPrecondition("this academy is already being erased");
    if (t.status === "closing") return { before: t.status, wire: wire(t) };
    const before = t.status;
    t.status = "closing";
    t.closingRequestedAt = now;
    t.eraseAfter = eraseAfter(now);
    t.closingRequestedBy = a.userID;
    t.closingReason = reason;
    await em.flush();
    return { before, wire: wire(t) };
  });
  if (out.before !== "closing")
    await recordAudit(a, tenantId, {
      action: "tenant.closure.requested",
      scopePath: "root",
      target: { type: "tenant", id: tenantId },
      changes: [{ field: "status", before: out.before, after: "closing", class: "public" }],
      reason,
    });
  return out.wire;
}

async function cancel(a: AuthData, tenantId: string): Promise<ClosureWire> {
  const orm = await getOrm();
  const out = await withGlobal(orm, async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t) throw APIError.notFound("academy not found");
    if (t.status === "erasing")
      throw APIError.failedPrecondition("erasure has started and can't be cancelled");
    if (t.status !== "closing") return { changed: false, wire: wire(t) };
    t.status = "active";
    t.closingRequestedAt = null;
    t.eraseAfter = null;
    t.closingRequestedBy = null;
    t.closingReason = null;
    await em.flush();
    return { changed: true, wire: wire(t) };
  });
  if (out.changed)
    await recordAudit(a, tenantId, {
      action: "tenant.closure.cancelled",
      scopePath: "root",
      target: { type: "tenant", id: tenantId },
      changes: [{ field: "status", before: "closing", after: "active", class: "public" }],
    });
  return out.wire;
}

/** The academy owner, who signed in with a second factor. */
function requireOwner(a: AuthData): void {
  if (!a.grants.some((g) => g.role === "owner"))
    throw APIError.permissionDenied("only the academy owner can close the academy");
  if (!a.secondFactor)
    throw APIError.permissionDenied("sign in with your second factor to close the academy");
}

// `closing` is read-only for everyone, so these two carry READ_ONLY_EXEMPT (lib/read-only.ts —
// Encore needs the literal): the owner must still be able to cancel.

/** `GET /tenancy/closure` — where the academy stands. */
export const closureState = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/closure" },
  async (): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireOwner(a);
      return wire(await load(a.tenantID));
    }),
);

/** `POST /tenancy/closure` — owner closes the academy: 30-day read-only grace, then erasure. */
export const closeAcademy = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/closure",
    tags: ["read-only-exempt"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** The academy name, typed exactly. */
    academyName: string;
  }): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireOwner(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "closeAcademy", key: req.idempotencyKey },
        () => start(a, a.tenantID, null, req.academyName),
      );
    }),
);

/** `POST /tenancy/closure/cancel` — owner changes their mind during the grace. */
export const cancelClosure = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/closure/cancel",
    tags: ["read-only-exempt"],
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireOwner(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "cancelClosure", key: req.idempotencyKey },
        () => cancel(a, a.tenantID),
      );
    }),
);

function requireOperator(a: AuthData): void {
  if (a.operator !== true || a.actingFor) throw APIError.notFound("not found");
  if (!operatorFactorSatisfied(a)) throw APIError.permissionDenied(OPERATOR_FACTOR_REQUIRED);
}

/** Internal, for the Operator Console: close an academy with a written reason. Audited. */
export const operatorClose = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/closure/start" },
  async (req: { tenantId: string; reason: string }): Promise<ClosureWire> =>
    guard(async () => {
      const a = caller();
      requireOperator(a);
      const reason = req.reason.trim();
      if (reason.length < 10 || reason.length > 500)
        throw APIError.invalidArgument("give a reason (10 to 500 characters)");
      return start(a, req.tenantId, reason, null);
    }),
);

/** Internal, for the Operator Console: cancel a closure during the grace. Audited. */
export const operatorCancelClosure = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/closure/cancel" },
  async (req: { tenantId: string }): Promise<ClosureWire> =>
    guard(async () => {
      const a = caller();
      requireOperator(a);
      return cancel(a, req.tenantId);
    }),
);

/**
 * Daily (jobs.ts): publish `tenant-erasure-requested` for every closing academy whose grace is
 * over, then mark it `erasing`. Publish first: a crash between the two re-publishes next run, and
 * subscribers are idempotent (at-least-once).
 */
export const closureSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/closure-sweep" },
  async (): Promise<{ requested: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const now = new Date();
      const closing = await withGlobal(orm, (em) => em.find(TenantRow, { status: "closing" }));
      let requested = 0;
      for (const t of closing) {
        if (!eraseDue(t.status, t.eraseAfter ?? null, now)) continue;
        await tenantErasureRequested.publish({
          version: 1,
          tenantId: t.id as string,
          requestedAt: (t.closingRequestedAt ?? now).toISOString(),
          occurredAt: now.toISOString(),
        });
        await withGlobal(orm, async (em) => {
          const row = await em.findOne(TenantRow, { id: t.id as never });
          if (row?.status === "closing") {
            row.status = "erasing";
            await em.flush();
          }
        });
        requested += 1;
      }
      return { requested };
    }),
);
