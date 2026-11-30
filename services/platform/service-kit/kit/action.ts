import type { withGlobal, withTenant } from "@academorix/db";

import type { AuditInput } from "../audit";
import type { AuthData } from "../auth-data";

/*
 * Types of the handlers the generator wraps (cbc6fc6270:docs/plans/encore-generator-study-2026-11.md).
 * A handler is a plain function `(ctx, req, prepared) => Promise<ActionResult<Res>>` for a write
 * and `(ctx, req) => Promise<Res>` for a read. It imports nothing from `encore.dev` and calls no
 * `guard`, `idempotent`, `withTenant` or `recordAudit`: the generated wrapper in `api.ts` does,
 * in the order the declaration fixes, so a handler can be tested with a fake `em`.
 */

/** The EntityManager of the tenant transaction (`withTenant`). */
export type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** The session's AuthData with the active tenant present (`tenantCaller()`). */
export type Caller = AuthData & { tenantID: string };

export interface ActionContext {
  a: Caller;
  em: Em;
}

/** The EntityManager of a global transaction (`withGlobal`: no tenant is set). */
export type GlobalEm = Parameters<Parameters<typeof withGlobal>[1]>[0];

/**
 * What the handler of an endpoint with `permission: "none"` gets (an internal endpoint with no session,
 * such as a cron target): no `a`, because there is no caller, and no tenant. `em` comes from one
 * `withGlobal` transaction; it is absent when the declaration says `db: false` (a read that opens none).
 */
export interface NoCallerContext {
  em?: GlobalEm;
}

/**
 * What a write says about itself. No `action` and no `idempotencyKey`: the wrapper puts the
 * declaration's audit action in as a literal and adds the request's key, so a handler cannot
 * record another action than the one declared.
 */
export type AuditDraft = Omit<AuditInput, "action" | "idempotencyKey">;

/**
 * One changed record a write announces to live tables once it has committed (`meta.live` on the
 * declaration; the wrapper publishes `record-changed` for each entry). `op` copies the literals of
 * `RecordChangedV1["op"]` (services/platform/live/src/infra/topics.ts) so the kit imports nothing from a service.
 */
export interface LiveChange {
  /** The record's ltree path from the stored row (the tenant root for tenant-wide records). */
  scopePath: string;
  /** The record's public id (`ath_…`). */
  id: string;
  op: "create" | "update" | "delete" | "archive";
}

/**
 * A write's result: the response, the audit to record (`null` = nothing changed, no line) and,
 * for a declaration with `meta.live`, the records the write changed.
 */
export interface ActionResult<Res> {
  out: Res;
  audit: AuditDraft | null;
  live?: LiveChange[];
}
