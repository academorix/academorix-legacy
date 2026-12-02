/**
 * Kit handed out at registration (ACA-1912 follow-up, CTO ruling 30 Nov): the retry of a
 * dead-lettered kit put-back. The relay (`registration-kit-outbox.ts`) gives a put-back up after
 * its tenth failure, or the first refusal no retry can change, and raises the ops alert
 * (`people.kit_reversal_dead_letter`, ids only: the academy, the registration, the row). Once the
 * cause is fixed, someone puts the registration's dead-lettered rows back on the relay's queue:
 *
 * - An academy admin: `POST /people/registrations/:id/kit/put-backs/retry`, with `workflows.manage`
 *   (the permission that already governs stuck background processes, owner and admin) on the
 *   registration's scope. A request of another academy answers not_found (RLS), never a hint; an
 *   operator outside an Impersonation Session never reaches an academy's rows here.
 * - A platform operator: through the Support Service's operator route
 *   (`support/ops-jobs.ts`, roster `support`, a reason, the operator trail), which calls the
 *   internal `opsRetryRegistrationKitPutBack` here with the registration only; people finds the
 *   academy holding its put-back rows (`registration_kit_outbox_tenant_of`, migration 26: one
 *   tenant id under the bypass for one statement) and works inside it under RLS.
 *
 * Re-queueing makes a dead-lettered row due now with a fresh attempt budget, under the same key:
 * commerce replays a reversal it already took and puts each issued line back at most once, so a
 * retry never puts kit back twice. Rows still retrying or finished are left alone, so asking again
 * changes nothing (and the Idempotency-Key replays the first answer). Never gated by a module: the
 * put-back always runs, so stock always comes back.
 *
 * Audited as `registration.kit_put_back_retried` with ids and counts only (never a child's name,
 * a size or a product); a call that re-queued nothing writes no audit event.
 */
import { fromPublicId, toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";

import type { AuditInput } from "../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import type { RegistrationKitPutBackRetryWire } from "../../people/functions/wire.function";
import { requeueKitPutBacks } from "./registration-kit-outbox";
import { registrationOr404 } from "./registrations.action";

/** The audit action of a retry that re-queued at least one row. */
export const KIT_PUT_BACK_RETRIED = "registration.kit_put_back_retried";

const notFound = () => coded.notFound("people_registration_not_found", "registration not found");

/** The audit event of a retry: ids and counts only. */
function retryAudit(
  registrationId: string,
  scopePath: string,
  requeued: number,
  idempotencyKey: string,
  reason: string | null,
): AuditInput {
  return {
    action: KIT_PUT_BACK_RETRIED,
    scopePath,
    target: { type: "registration", id: registrationId, label: "Registration kit put-back" },
    changes: [{ field: "requeued", after: requeued, class: "public" }],
    reason,
    idempotencyKey,
  };
}

interface RetryRegistrationKitPutBackRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The registration (`rgn_…`) the dead-letter alert named. */
  id: string;
}

/**
 * `POST /people/registrations/:id/kit/put-backs/retry`: put the registration's dead-lettered kit
 * put-backs back on the relay's queue. Academy admins (`workflows.manage` on the registration's
 * scope); audited; idempotent.
 */
export const retryRegistrationKitPutBack = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/registrations/:id/kit/put-backs/retry",
  },
  async (req: RetryRegistrationKitPutBackRequest): Promise<RegistrationKitPutBackRetryWire> =>
    guard(async () => {
      const a = tenantCaller();
      // Operator power never confers academy access (spec 046, criterion 3.5): an operator uses
      // the Support Service's route, inside the operator trail.
      if (a.operator === true && !a.actingFor)
        throw coded.notFound("operator_not_in_session", "not found");
      if (!tryFromPublicId("registration", req.id)) throw notFound();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "retryRegistrationKitPutBack",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const reg = await registrationOr404(em, req.id);
            if (!can(a, "workflows.manage", reg.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_retry_kit_put_backs",
                "your role can't retry a kit put-back",
              );
            return { scopePath: reg.scopePath, ...(await requeueKitPutBacks(em, reg.id)) };
          });
          if (out.requeued.length > 0) {
            await recordAudit(
              a,
              a.tenantID,
              retryAudit(req.id, out.scopePath, out.requeued.length, req.idempotencyKey, null),
            );
            logRetry(a, a.tenantID, req.id, out.requeued);
          }
          return { registrationId: req.id, requeued: out.requeued.length, open: out.open };
        },
      );
    }),
);

/** One log line per retry that re-queued rows: ids and counts only. */
function logRetry(
  a: Pick<AuthData, "userID">,
  tenantId: string,
  registrationId: string,
  outboxIds: string[],
) {
  info("people: registration kit put-back re-queued", {
    code: "people.kit_reversal_requeued",
    tenantId,
    registrationId,
    outboxIds,
    by: a.userID,
  });
}

/** The internal retry's answer: the academy holding the rows (for the operator trail) and counts. */
interface OpsKitPutBackRetryResponse {
  tenantId: string;
  registrationId: string;
  requeued: number;
  open: number;
}

/**
 * Internal, for the Support Service's operator route (it checks the operator, the roster, the
 * reason, and writes the operator trail and the academy's audit entry): put a registration's
 * dead-lettered kit put-backs back on the queue, in the academy that holds them. A registration
 * with no put-back row anywhere answers not_found. Answers the academy for the trail.
 */
export const opsRetryRegistrationKitPutBack = api(
  { expose: false, method: "POST", path: "/internal/ops/people/registration-kit/put-backs/retry" },
  async (req: { registrationId: string }): Promise<OpsKitPutBackRetryResponse> =>
    guard(async () => {
      if (!tryFromPublicId("registration", req.registrationId)) throw notFound();
      const registrationUuid = fromPublicId("registration", req.registrationId);
      const orm = await getOrm();
      const found = await withGlobal(orm, (em) =>
        em.execute<{ tenant_id: string | null }[]>(
          `SELECT registration_kit_outbox_tenant_of(?::uuid)::text AS tenant_id`,
          [registrationUuid],
        ),
      );
      const tenantUuid = found[0]?.tenant_id ?? null;
      if (tenantUuid === null) throw notFound();
      const tenantId = toPublicId("tenant", tenantUuid);
      const out = await withTenant(orm, { tenantID: tenantId }, (em) =>
        requeueKitPutBacks(em, req.registrationId),
      );
      return {
        tenantId,
        registrationId: req.registrationId,
        requeued: out.requeued.length,
        open: out.open,
      };
    }),
);
