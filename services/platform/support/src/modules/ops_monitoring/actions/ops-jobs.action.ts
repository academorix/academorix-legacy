// Academorix file contract:
// Purpose: Technical ops endpoints: the cron catalogue with queue state and the dead-letter retry.
// Boundary: what ops-jobs.action declares and nothing the rest of the ops_monitoring module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";

import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../support/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { CRON_CATALOGUE } from "../functions/cron-catalogue.function";
import { rosterOf } from "../../support/actions/operator.action";
import { logOperatorAction, operatorFor } from "../../support/actions/operator-console.action";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import type { OperatorJobsWire } from "../../support/functions/wire.function";

/*
 * Technical ops (ACA-505): background jobs running or finished in the last 24 hours, the
 * dead-letter queue (deliveries whose retries are exhausted) and every cron with its schedule.
 * Same gate as every operator route — Operator Flag outside a session + second factor; a retry
 * also needs roster `support` and a reason, and lands in the operator trail and the academy's
 * audit log. Notifications hands over ids, academy, channel / kind, counts and scrubbed error
 * text only: no recipient, title, body or job label reaches the console.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export const operatorJobs = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/jobs" },
  async (): Promise<OperatorJobsWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      const [view, roster] = await Promise.all([
        notifications.opsJobsView().catch((e: unknown) => {
          warn("support: jobs view unavailable", {
            error: e instanceof Error ? e.message : "error",
          });
          return null;
        }),
        rosterOf(a.userID),
      ]);
      const ids = view
        ? [...new Set([...view.deadLetters, ...view.jobs].map((x) => x.tenantId))].slice(0, 100)
        : [];
      const names = new Map(
        ids.length
          ? (
              await tenancy.operatorDirectory({ ids, limit: ids.length }).catch(() => ({
                tenants: [],
              }))
            ).tenants.map((t) => [t.id, t.name])
          : [],
      );
      const named = <T extends { tenantId: string }>(x: T) => ({
        ...x,
        tenantName: names.get(x.tenantId) ?? null,
      });
      return {
        deadLetters: view ? view.deadLetters.map(named) : null,
        jobs: view ? view.jobs.map(named) : null,
        crons: [...CRON_CATALOGUE],
        canRetry: !!roster?.capabilities.includes("support"),
      };
    }),
);

/** Send one dead-lettered delivery again now. Roster `support`, a reason; trail + audit. */
export const operatorRetryDeadLetter = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/jobs/dead-letters/:id/retry",
  },
  async (req: Idem & { id: string; reason: string }): Promise<{ id: string; status: string }> =>
    guard(async () => {
      const a = await operatorFor(true);
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `operatorRetryDeadLetter:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await notifications.opsRetryDeadLetter({ id: req.id });
          await logOperatorAction(a, r.tenantId, "delivery.retried", `${req.id} — ${reason}`);
          await recordAudit(a, r.tenantId, {
            action: "delivery.retried",
            scopePath: "root",
            target: { type: "delivery", id: req.id, label: "Notification delivery" },
            changes: [{ field: "status", before: "failed", after: r.status, class: "public" }],
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          info("support: operator retried a dead letter", {
            operator: a.userID,
            tenant: r.tenantId,
            status: r.status,
          });
          return { id: req.id, status: r.status };
        },
      );
    }),
);
