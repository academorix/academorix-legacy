// Academorix file contract:
// Purpose: Technical ops endpoints: the cron catalogue with queue state and the dead-letter retry.
// Boundary: what ops-jobs.action declares and nothing the rest of the ops_monitoring module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/**
 * Technical ops for the Ops console (ACA-505): the jobs view, and the operator's retries of a
 * dead-lettered notification delivery and of a dead-lettered registration kit put-back (ACA-1912
 * follow-up). The detailed rules are in the block below the imports.
 */
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { notifications, people, tenancy } from "~encore/clients";

import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../support/functions/audit-publish.function";
import { operatorWithStepUpPolicy } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { CRON_CATALOGUE } from "../functions/cron-catalogue.function";
import { rosterOf } from "../../support/actions/operator.action";
import { logOperatorAction, operatorFor } from "../../support/actions/operator-console.action";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import type {
  OperatorJobsWire,
  OperatorKitPutBackRetryWire,
} from "../../support/functions/wire.function";

/*
 * Technical ops (ACA-505): background jobs running or finished in the last 24 hours, the
 * dead-letter queue (deliveries whose retries are exhausted) and every cron with its schedule.
 * Same gate as every operator route — Operator Flag outside a session + second factor; a retry
 * also needs roster `support` and a reason, and lands in the operator trail and the academy's
 * audit log. Notifications hands over ids, academy, channel / kind, counts and scrubbed error
 * text only: no recipient, title, body or job label reaches the console.
 *
 * The same retry for a dead-lettered registration kit put-back (ACA-1912 follow-up, 30 Nov):
 * people's relay raises `people.kit_reversal_dead_letter` with the academy and the registration;
 * once the cause is fixed, an operator puts that registration's dead-lettered put-backs back on
 * people's queue (`operatorRetryKitPutBack`). Same gate, reason, trail and audit; people answers
 * the academy and counts only.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export const operatorJobs = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/jobs" },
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
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/jobs/dead-letters/:id/retry",
  },
  async (req: Idem & { id: string; reason: string }): Promise<{ id: string; status: string }> =>
    guard(async () => {
      const a = await operatorWithStepUpPolicy("deadLetterRetry");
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

/**
 * Put one registration's dead-lettered kit put-backs back on people's relay queue (ACA-1912).
 * Roster `support`, a reason; trail always, the academy's audit entry when a row was re-queued.
 * Idempotent: the key replays the first answer, and a registration with nothing dead-lettered
 * re-queues nothing.
 */
export const operatorRetryKitPutBack = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/jobs/kit-put-backs/:registrationId/retry",
  },
  async (
    req: Idem & { registrationId: string; reason: string },
  ): Promise<OperatorKitPutBackRetryWire> =>
    guard(async () => {
      const a = await operatorFor(true);
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `operatorRetryKitPutBack:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await people.opsRetryRegistrationKitPutBack({
            registrationId: req.registrationId,
          });
          await logOperatorAction(
            a,
            r.tenantId,
            "registration.kit_put_back_retried",
            `${req.registrationId} (${r.requeued} re-queued) — ${reason}`,
          );
          if (r.requeued > 0)
            await recordAudit(a, r.tenantId, {
              action: "registration.kit_put_back_retried",
              scopePath: "root",
              target: {
                type: "registration",
                id: req.registrationId,
                label: "Registration kit put-back",
              },
              changes: [{ field: "requeued", after: r.requeued, class: "public" }],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
          info("support: operator retried a kit put-back", {
            operator: a.userID,
            tenant: r.tenantId,
            registration: req.registrationId,
            requeued: r.requeued,
          });
          return { registrationId: req.registrationId, requeued: r.requeued, open: r.open };
        },
      );
    }),
);
