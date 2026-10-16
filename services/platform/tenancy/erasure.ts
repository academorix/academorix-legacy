import { withGlobal, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { billingProvider } from "./billing-provider";
import { idempotencyStore } from "./cache";
import { ScopeRow, TenantRow, type Tenant } from "./entities";
import { tenantErasureRequested } from "./events";
import { getOrm } from "./orm";
import { subscriptionRow } from "./subscription-row";

/*
 * Closing an academy (docs/policies/tenant-erasure.md, owner decision 2026-10-15).
 *
 *   GET  /tenancy/closure                    the academy's closure state (any member: the banner)
 *   POST /tenancy/close                      the owner: a fresh second factor (identity step-up,
 *                                            ≤ 10 minutes old) + the academy's name typed exactly
 *   POST /tenancy/close/cancel               the owner brings it back (works while read-only);
 *                                            a closure Academorix support started is cancelled
 *                                            by support only
 *   POST /internal/tenancy/erasure/request   a platform operator, with a reason — the Support
 *   POST /internal/tenancy/erasure/cancel    Service checks the roster and audits (support/erasure.ts)
 *
 * `closing` is a 30-day grace period: every write is refused (planState → lib/read-only.ts,
 * "This academy is closing"), reads and data exports keep working, renewal of the Academorix
 * subscription stops at the end of the paid period. Then the hourly sweep (erasure-run.ts)
 * starts the erasure every service performs for its own data.
 */

export const GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

export type ClosureSource = "owner" | "operator";

export interface ClosureWire {
  /** active | setup | suspended | closing */
  status: string;
  closingAt: string | null;
  /** When erasure starts (closingAt + 30 days); null unless closing. */
  eraseAfter: string | null;
  /** Who started the closure: owner | operator; null unless closing. */
  source: ClosureSource | null;
}

export interface ClosureViewWire extends ClosureWire {
  /** The academy's name — what the owner must type to confirm. */
  academyName: string;
  /** The caller may close the academy (the owner; not under support access). */
  canClose: boolean;
  /** The caller may cancel this closure (the owner, for a closure the owner started). */
  canCancel: boolean;
  /** The reason support gave, for an operator closure (owners / admins only). */
  reason: string | null;
}

const wire = (t: Tenant): ClosureWire => ({
  status: t.status,
  closingAt: t.closingAt?.toISOString() ?? null,
  eraseAfter: t.eraseAfter?.toISOString() ?? null,
  source: t.status === "closing" ? ((t.closureSource as ClosureSource | null) ?? null) : null,
});

/** The academy's root scope path (audit scope for academy-wide facts). */
export async function academyRootPath(tenantId: string): Promise<string> {
  const root = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(ScopeRow, { parentId: null }, { orderBy: { createdAt: "asc" } }),
  );
  return root?.path ?? "root";
}

/** Stop (cancel = true) or resume Academorix renewal. Best effort: an outage never blocks the closure. */
async function setRenewal(tenantId: string, cancel: boolean, key: string): Promise<void> {
  try {
    const provider = billingProvider();
    if (!provider) return;
    const orm = await getOrm();
    const sub = await withTenant(orm, { tenantID: tenantId }, (em) => subscriptionRow(em));
    if (!sub?.subscription_ref || sub.cancel_at_period_end === cancel) return;
    const s = await provider.setCancelAtPeriodEnd({
      subscriptionRef: sub.subscription_ref,
      cancel,
      idempotencyKey: `closure:${tenantId}:${cancel ? "stop" : "resume"}:${key}`,
    });
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE tenant_subscriptions SET cancel_at_period_end = ?
          WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
        [s.cancelAtPeriodEnd],
      ),
    );
  } catch (e) {
    warn("closure: could not change subscription renewal", { tenantId, cancel, error: String(e) });
  }
}

/** Move an academy into `closing`. Repeating it while closing is a no-op returning the state. */
export async function beginClosing(
  tenantId: string,
  source: ClosureSource,
  reason: string | null,
  now = new Date(),
): Promise<{ closure: ClosureWire; changed: boolean }> {
  const out = await withGlobal(await getOrm(), async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t) throw APIError.notFound("academy not found");
    if (t.status === "closing") return { t, changed: false };
    if (t.status !== "active" && t.status !== "setup")
      throw APIError.failedPrecondition("This academy can't be closed in its current state");
    t.status = "closing";
    t.closingAt = now;
    t.eraseAfter = new Date(now.getTime() + GRACE_DAYS * DAY_MS);
    t.closureSource = source;
    t.closureReason = reason;
    await em.flush();
    return { t, changed: true };
  });
  if (out.changed) {
    await tenantErasureRequested.publish({
      version: 1,
      dedupeKey: `erasure:${tenantId}:${out.t.closingAt!.toISOString()}:requested`,
      tenantId,
      kind: "requested",
      source,
      eraseAfter: out.t.eraseAfter!.toISOString(),
      retention: null,
      service: null,
      occurredAt: now.toISOString(),
    });
    await setRenewal(tenantId, true, out.t.closingAt!.toISOString());
  }
  return { closure: wire(out.t), changed: out.changed };
}

/** Bring a closing academy back to `active`. `source` must match who started it. */
export async function endClosing(
  tenantId: string,
  by: ClosureSource,
  now = new Date(),
): Promise<{ closure: ClosureWire; changed: boolean }> {
  const out = await withGlobal(await getOrm(), async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t) throw APIError.notFound("academy not found");
    if (t.status !== "closing") return { t, closingAt: null as Date | null };
    if (t.closureSource === "operator" && by !== "operator")
      throw APIError.permissionDenied(
        "Academorix support started this closure, so only support can cancel it. Contact support",
      );
    const closingAt = t.closingAt;
    t.status = "active";
    t.closingAt = null;
    t.eraseAfter = null;
    t.closureSource = null;
    t.closureReason = null;
    await em.flush();
    return { t, closingAt };
  });
  if (out.closingAt) {
    await tenantErasureRequested.publish({
      version: 1,
      dedupeKey: `erasure:${tenantId}:${out.closingAt.toISOString()}:cancelled`,
      tenantId,
      kind: "cancelled",
      source: by,
      eraseAfter: null,
      retention: null,
      service: null,
      occurredAt: now.toISOString(),
    });
    await setRenewal(tenantId, false, out.closingAt.toISOString());
  }
  return { closure: wire(out.t), changed: out.closingAt !== null };
}

const ownerMayClose = (a: AuthData) =>
  !a.actingFor && can(a, "settings.ownership.transfer", null);

/** `GET /tenancy/closure` — the closure state; any member (the console shows a banner). */
export const closureState = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/closure" },
  async (): Promise<ClosureViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: a.tenantID as never }),
      );
      if (!t) throw APIError.notFound("academy not found");
      const owner = ownerMayClose(a);
      const closing = t.status === "closing";
      return {
        ...wire(t),
        academyName: t.name,
        canClose: owner && (t.status === "active" || t.status === "setup"),
        canCancel: owner && closing && t.closureSource !== "operator",
        reason:
          closing && can(a, "settings.tenant.edit", null) ? (t.closureReason ?? null) : null,
      };
    }),
);

interface CloseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy's name, typed by the owner as the confirmation. */
  academyName: string;
}

/** Same name, ignoring case, surrounding spaces and runs of spaces (not a security check). */
export function nameMatches(typed: string, name: string): boolean {
  const norm = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  return typed.length > 0 && norm(typed) === norm(name);
}

export const closeAcademy = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/close" },
  async (req: CloseRequest): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (a.actingFor)
        throw APIError.permissionDenied("Support access can't close an academy");
      requirePermission(a, "settings.ownership.transfer", null);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "closeAcademy", key: req.idempotencyKey },
        async () => {
          const t = await withGlobal(await getOrm(), (em) =>
            em.findOne(TenantRow, { id: a.tenantID as never }),
          );
          if (!t) throw APIError.notFound("academy not found");
          if (!nameMatches(req.academyName ?? "", t.name))
            throw APIError.invalidArgument("Type the academy's name exactly to confirm");
          // A fresh second factor on this session (identity step-up, ≤ 10 minutes old).
          const fresh =
            a.sessionID !== null &&
            (await identity.stepUpFresh({ sessionId: a.sessionID, userId: a.userID })).fresh;
          if (!fresh)
            throw APIError.permissionDenied(
              "Confirm with a code from your authenticator app first",
            ).withDetails({ fields: [{ field: "step_up", message: "required" }] });
          const { closure, changed } = await beginClosing(a.tenantID, "owner", null);
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "tenant.closure_requested",
              scopePath: await academyRootPath(a.tenantID),
              target: { type: "settings", id: `${a.tenantID}:closure`, label: "Academy closure" },
              changes: [
                { field: "status", before: t.status, after: "closing", class: "public" },
                { field: "eraseAfter", before: null, after: closure.eraseAfter, class: "public" },
              ],
              reason: "The owner closed the academy",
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
      if (a.actingFor)
        throw APIError.permissionDenied("Support access can't cancel an academy's closure");
      requirePermission(a, "settings.ownership.transfer", null);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "cancelClosing", key: req.idempotencyKey },
        async () => {
          const { closure, changed } = await endClosing(a.tenantID, "owner");
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "tenant.closure_cancelled",
              scopePath: await academyRootPath(a.tenantID),
              target: { type: "settings", id: `${a.tenantID}:closure`, label: "Academy closure" },
              changes: [{ field: "status", before: "closing", after: "active", class: "public" }],
              reason: "The owner cancelled the closure",
              idempotencyKey: req.idempotencyKey,
            });
          return closure;
        },
      );
    }),
);

/**
 * Internal, for the Support Service's Operator Console only (support/erasure.ts checks the
 * Operator Flag + second factor and records the audit with the operator as actor).
 */
export const operatorRequestErasure = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/request" },
  async (req: { tenantId: string; reason: string }): Promise<ClosureWire> =>
    guard(async () => {
      const reason = req.reason?.trim();
      if (!reason) throw APIError.invalidArgument("Give the reason for closing this academy");
      if (reason.length > 500) throw APIError.invalidArgument("Keep the reason under 500 characters");
      return (await beginClosing(req.tenantId, "operator", reason)).closure;
    }),
);

export const operatorCancelErasure = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/cancel" },
  async (req: { tenantId: string }): Promise<ClosureWire> =>
    guard(async () => (await endClosing(req.tenantId, "operator")).closure),
);
