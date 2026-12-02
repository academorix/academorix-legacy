/**
 * @file safeguarding-lead-ops.ts
 * @description The Ops side of confirming a safeguarding-lead change in a one-owner academy (ACA-2885
 * s2, owner ruling 30 Nov): iam's 90-day rule holds a `dsl` grant back until a different owner
 * confirms it, and an academy with exactly one owner has nobody to ask, so an Academorix Ops operator
 * confirms instead. Gated like every operator write here (authority.ts): the Operator Flag, a second
 * factor on this sign-in and the roster capability `support` (anyone else gets `not_found`); the
 * confirm also needs a fresh second factor (`operator_step_up_required`, ACA-2707: the Ops app asks
 * and sends the same request again) and a reason under the live platform rule (`ops.reason.*`).
 *
 *   GET  /support/operator/tenants/:id/safeguarding-lead/confirmations         the academy's open requests
 *   POST /support/operator/safeguarding-lead/confirmations/:confirmationId/confirm   confirm one
 *
 * iam owns the rule and checks the operator again (internal `/internal/ops/iam/safeguarding-lead/*`):
 * the academy comes from the confirmation record, never from this request; Ops can't confirm when the
 * academy has two or more owners, nor when the operator is in the grant or an owner. iam writes the
 * academy's audit line (operator id, the reason); the operator trail here records the request, the
 * academy and the reason. Ids and the operator's words only: never a case or a child.
 *
 * Purpose: the gated Ops routes of the one-owner safeguarding-lead confirmation.
 * Boundary: roster + step-up + reason here; the rule, the write and the audit in iam.
 * Runtime: Encore service (support).
 * Governing contract: Linear ACA-2885 (s2); services/platform/support/AGENTS.md; apps/academorix/ops/AGENTS.md rule 3.
 */
import { api, type Header } from "encore.dev/api";
import { iam } from "~encore/clients";

import { guard } from "../../../../../service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../service-kit/idempotency";
import type {
  OpsDslConfirmationsWire,
  OpsDslConfirmResult,
} from "../../../../../iam/src/modules/grants/actions/dsl-ops-confirm";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import { logOperatorActionQuietly } from "../../operator_roster/services/trail.service";

export const operatorSafeguardingLeadConfirmations = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tenants/:id/safeguarding-lead/confirmations",
  },
  async (req: { id: string }): Promise<OpsDslConfirmationsWire> =>
    guard(async () => {
      await operatorWith("support");
      return iam.opsSafeguardingLeadConfirmations({ tenantId: req.id });
    }),
);

export const operatorConfirmSafeguardingLead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/safeguarding-lead/confirmations/:confirmationId/confirm",
  },
  async (req: {
    confirmationId: string;
    idempotencyKey: Header<"Idempotency-Key">;
    /** Why Ops confirms it (the platform's reason rule, 10 to 500 characters by default). */
    reason: string;
  }): Promise<OpsDslConfirmResult> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `dsl-confirm:${req.confirmationId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await iam.opsConfirmSafeguardingLeadGrant({
            confirmationId: req.confirmationId,
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          // The operator trail: who confirmed which request in which academy, and why (the
          // operator's own words; the grantee's name stays out).
          await logOperatorActionQuietly(
            a,
            out.tenantId,
            "dsl_grant.confirmed",
            `Safeguarding lead confirmation ${req.confirmationId} confirmed for a one-owner academy. Reason: ${reason}`,
            { key: "dsl_grant.confirmation", after: "confirmed" },
          );
          return out;
        },
      );
    }),
);
