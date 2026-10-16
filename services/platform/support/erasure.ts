import { fromPublicId, withGlobal } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { OperatorRosterRow } from "./entities";
import { getOrm } from "./orm";
import { requireOperatorFlag } from "./policy";
import type { OperatorErasureWire } from "./wire";

/*
 * Closing an academy from the Operator Console (docs/policies/tenant-erasure.md: "a platform
 * operator, with a reason, audited"). Operator Flag + a second factor on this sign-in
 * (`requireOperatorFlag`) + the `support` capability; anyone else gets `not_found`.
 *
 *   GET  /support/operator/erasures                       closing / erasing / erased academies and
 *                                                         each service's erasure report (counts,
 *                                                         table names, dates — never content)
 *   POST /support/operator/tenants/:tenantId/close         start the 30-day closing grace period
 *   POST /support/operator/tenants/:tenantId/close/cancel  cancel it (an operator closure is
 *                                                         cancelled by an operator only)
 *
 * Both writes need a written reason, recorded in the academy's audit log with the operator as
 * the actor; the owner sees the closure (and the reason) in Settings → Data & privacy.
 */

async function requireSupportOperator(): Promise<AuthData> {
  const a = caller();
  requireOperatorFlag(a);
  const roster = await withGlobal(await getOrm(), (em) =>
    em.findOne(OperatorRosterRow, { userId: a.userID as never }),
  );
  if (!roster?.capabilities.includes("support")) throw APIError.notFound("not found");
  return a;
}

function reasonOf(raw: string | undefined): string {
  const reason = raw?.trim() ?? "";
  if (!reason) throw APIError.invalidArgument("Give the reason (it is recorded in the academy's audit log)");
  if (reason.length > 500) throw APIError.invalidArgument("Keep the reason under 500 characters");
  return reason;
}

export const operatorErasures = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/erasures" },
  async (): Promise<{ academies: OperatorErasureWire[] }> =>
    guard(async () => {
      await requireSupportOperator();
      return tenancy.erasureOverview();
    }),
);

interface OperatorClosureRequest {
  tenantId: string;
  idempotencyKey: Header<"Idempotency-Key">;
  reason: string;
}

export const operatorCloseAcademy = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/tenants/:tenantId/close" },
  async (req: OperatorClosureRequest): Promise<{ status: string; eraseAfter: string | null }> =>
    guard(async () => {
      const a = await requireSupportOperator();
      fromPublicId("tenant", req.tenantId);
      const reason = reasonOf(req.reason);
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `operatorClose:${a.userID}:${req.tenantId}`, key: req.idempotencyKey },
        async () => {
          const before = (await tenancy.erasureOverview()).academies.some(
            (x) => x.tenantId === req.tenantId,
          );
          const c = await tenancy.operatorRequestErasure({ tenantId: req.tenantId, reason });
          if (!before) {
            await recordAudit(a, req.tenantId, {
              action: "tenant.closure_requested",
              scopePath: "",
              target: { type: "settings", id: `${req.tenantId}:closure`, label: "Academy closure" },
              changes: [
                { field: "status", before: "active", after: "closing", class: "public" },
                { field: "eraseAfter", before: null, after: c.eraseAfter, class: "public" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
            info("support: operator closed an academy", { operator: a.userID, tenantId: req.tenantId });
          }
          return { status: c.status, eraseAfter: c.eraseAfter };
        },
      );
    }),
);

export const operatorCancelClosure = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:tenantId/close/cancel",
  },
  async (req: OperatorClosureRequest): Promise<{ status: string; eraseAfter: string | null }> =>
    guard(async () => {
      const a = await requireSupportOperator();
      fromPublicId("tenant", req.tenantId);
      const reason = reasonOf(req.reason);
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `operatorCancelClose:${a.userID}:${req.tenantId}`, key: req.idempotencyKey },
        async () => {
          const was = (await tenancy.erasureOverview()).academies.find(
            (x) => x.tenantId === req.tenantId,
          );
          if (was && was.status !== "closing")
            throw APIError.failedPrecondition("Erasure has started; it can no longer be cancelled");
          const c = await tenancy.operatorCancelErasure({ tenantId: req.tenantId });
          if (was) {
            await recordAudit(a, req.tenantId, {
              action: "tenant.closure_cancelled",
              scopePath: "",
              target: { type: "settings", id: `${req.tenantId}:closure`, label: "Academy closure" },
              changes: [{ field: "status", before: "closing", after: c.status, class: "public" }],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
            info("support: operator cancelled an academy closure", {
              operator: a.userID,
              tenantId: req.tenantId,
            });
          }
          return { status: c.status, eraseAfter: c.eraseAfter };
        },
      );
    }),
);
