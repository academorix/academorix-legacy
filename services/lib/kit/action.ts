import type { withTenant } from "@academorix/db";

import type { AuditInput } from "../audit";
import type { AuthData } from "../auth-data";

/*
 * Types of the handlers the generator wraps (docs/plans/encore-generator-study-2026-11.md).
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

/**
 * What a write says about itself. No `action` and no `idempotencyKey`: the wrapper puts the
 * declaration's audit action in as a literal and adds the request's key, so a handler cannot
 * record another action than the one declared.
 */
export type AuditDraft = Omit<AuditInput, "action" | "idempotencyKey">;

/** A write's result: the response, and the audit to record (`null` = nothing changed, no line). */
export interface ActionResult<Res> {
  out: Res;
  audit: AuditDraft | null;
}
