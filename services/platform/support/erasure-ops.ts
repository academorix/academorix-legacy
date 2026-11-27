import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { operatorWith } from "./authority";
import { idempotencyStore } from "./cache";
import { academyOf, operatorFor } from "./operator-console";
import { operatorReason } from "./settings-read";
import { logOperatorAction } from "./trail";

/*
 * Operator-started academy erasure (ACA-2110; pilot agreement v1.3 clause 9.3,
 * docs/policies/tenant-erasure.md). The exit path when an academy's agreement ends and it does
 * not continue: an operator closes the academy for it, which starts the same chain as the owner's
 * own closure — `closing` (read-only, the owner may still cancel) → `due` → every service's
 * erasure run, files' objects first (services/platform/files/erasure.ts) → `erased`.
 *
 *   GET  /support/operator/tenants/:id/erasure   the state, dates and which services have reported
 *   POST /support/operator/tenants/:id/erasure   start it: the roster's `support` capability, a fresh
 *                                                second factor, a reason, the academy's name typed
 *                                                exactly, and optionally the day the agreement ended
 *
 * With `endedAt`, tenancy brings the grace period forward so the 90-day deadline from that day
 * holds (`exitEraseAfter`); the answer carries the deadline for the operator to see. The request
 * is written to the operator trail BEFORE tenancy commits, then audited on the academy's chain.
 * Nothing from the academy's records is read or returned: names of services and dates only.
 */

const DAY_MS = 86_400_000;
const EXIT_DEADLINE_DAYS = 90;

export interface OperatorErasureStatusWire {
  status: string;
  source: string | null;
  closingAt: string | null;
  eraseAfter: string | null;
  erasedAt: string | null;
  reported: string[];
  waiting: string[];
}

export interface OperatorErasureStartWire extends OperatorErasureStatusWire {
  /** Clause 9.3: the day erasure must be complete by (90 days after `endedAt`); null without it. */
  deadline: string | null;
  changed: boolean;
}

interface StartRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  reason: string;
  /** The academy's name, typed by the operator as the confirmation. */
  academyName: string;
  /** ISO date the academy's agreement ended (optional). */
  endedAt?: string | null;
}

/** The deadline 90 days after a valid past date, or null (tenancy re-checks and refuses). */
export function exitDeadlineOf(endedAt: string | null | undefined): string | null {
  if (!endedAt) return null;
  const t = new Date(endedAt).getTime();
  if (Number.isNaN(t)) return null;
  return new Date(t + EXIT_DEADLINE_DAYS * DAY_MS).toISOString();
}

export const operatorErasure = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/tenants/:id/erasure" },
  async (req: { id: string }): Promise<OperatorErasureStatusWire> =>
    guard(async () => {
      await operatorFor(false);
      const t = await academyOf(req.id);
      return tenancy.operatorErasureStatus({ tenantId: t.id });
    }),
);

export const startOperatorErasure = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/tenants/:id/erasure" },
  async (req: StartRequest): Promise<OperatorErasureStartWire> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = await operatorReason(req.reason);
      const t = await academyOf(req.id);
      if ((req.academyName ?? "").trim() !== t.name)
        throw coded.invalidArgument(
          "support_type_academy_name_exactly_to_confirm",
          "Type the academy's name exactly to confirm",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `erasure:${a.userID}:${t.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = await tenancy.operatorErasureStatus({ tenantId: t.id });
          await logOperatorAction(
            a,
            t.id,
            "tenant.closure_requested",
            `Close and erase the academy${req.endedAt ? ` (agreement ended ${req.endedAt})` : ""}: ${reason}`,
          );
          await tenancy.operatorRequestErasure({
            tenantId: t.id,
            reason,
            endedAt: req.endedAt ?? null,
          });
          const after = await tenancy.operatorErasureStatus({ tenantId: t.id });
          const changed = before.status !== after.status;
          if (changed) {
            await recordAudit(a, t.id, {
              action: "tenant.closure_requested",
              scopePath: "root",
              target: { type: "settings", id: `${t.id}:closure`, label: "Academy closure" },
              changes: [
                { field: "status", before: before.status, after: after.status, class: "public" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
            info("support: operator started academy erasure", { operator: a.userID, tenant: t.id });
          }
          return { ...after, deadline: exitDeadlineOf(req.endedAt), changed };
        },
      );
    }),
);
