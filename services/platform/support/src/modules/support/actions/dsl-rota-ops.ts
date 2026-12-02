/**
 * @file dsl-rota-ops.ts
 * @description The audited Ops route for the safeguarding-routing dead letters (ACA-2960): the
 * Ops Health screen reads the `safety-dsl-rota` subscription's delivery health and, once every
 * dead-lettered grant change was replayed and handled (runbook incident.md §5b step 5), an operator
 * clears the dead-letter count. Until now that was a call to safety's internal endpoint from Encore
 * Cloud's API explorer, which asks for no reason and writes no audit row. Here it is gated like
 * every operator write (authority.ts): the Operator Flag, a second factor on this sign-in, the
 * roster capability `support` (anyone else gets `not_found`), a fresh second factor
 * (`operator_step_up_required`, the Ops app asks and sends the same request again) and a reason
 * under the live platform rule (`ops.reason.*`). Modelled on `operatorVideoSamplePurge`.
 *
 *   GET  /support/operator/safeguarding/dsl-rota/health               the rota's routing health, counts only
 *   POST /support/operator/safeguarding/dsl-rota/dead-letters/clear   clear the count (step-up + reason)
 *
 * The operator trail keeps who, when, the reason (the operator's own words) and the counts; the
 * clear itself is safety's internal endpoint, which also logs the count at warn level. Nothing here
 * names an academy, a person, a grant, a message or a case: a yes / no, words and numbers only.
 * The route only resets a count; it carries no child data (CTO, 1 Dec: not promoted, normal risk).
 *
 * Purpose: the gated Ops read and clear of the safeguarding-routing delivery health.
 * Boundary: roster + step-up + reason + trail here; the health and the count live in safety.
 * Runtime: Encore service (support).
 * Governing contract: Linear ACA-2960; apps/academorix/docs/src/internal/runbooks/incident.md §5b;
 * apps/academorix/ops/AGENTS.md rule 3.
 */
import { api, type Header } from "encore.dev/api";
import { safety } from "~encore/clients";

import { caller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../service-kit/idempotency";
import type { DslRotaHealth } from "../../../../../../care/safety/src/modules/dsl_rota/functions/dsl-rota-delivery-model";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { requireOperatorFlag } from "../functions/policy.function";
import { idempotencyStore } from "../../../infra/cache";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import {
  logOperatorAction,
  logOperatorActionQuietly,
} from "../../operator_roster/services/trail.service";

/**
 * The rota's routing health now: a yes / no, the reasons and three counts. Every operator reads
 * (like the other Ops Health lines); the answer carries no academy, person, grant or case.
 */
export const operatorDslRotaHealth = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/safeguarding/dsl-rota/health",
  },
  async (): Promise<DslRotaHealth> =>
    guard(async () => {
      // The Operator Flag outside a support session (any roster capability reads, like Ops Health).
      requireOperatorFlag(caller());
      return safety.dslRotaDeliveryHealth();
    }),
);

interface ClearDeadLettersRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Why the count is cleared: the replay was done and handled (the platform's reason rule). */
  reason: string;
}

/** How many dead letters the clear removed from the count. */
export interface ClearDeadLettersResult {
  cleared: number;
}

/**
 * Clears the `safety-dsl-rota` dead-letter count after the replay. The reason goes into the
 * operator trail before anything runs; the count cleared is added once safety answers. A second
 * clear is harmless (it answers 0).
 */
export const operatorClearDslRotaDeadLetters = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/safeguarding/dsl-rota/dead-letters/clear",
  },
  async (req: ClearDeadLettersRequest): Promise<ClearDeadLettersResult> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: "dslRotaDeadLettersClear",
          key: req.idempotencyKey,
        },
        async () => {
          await logOperatorAction(
            a,
            null,
            "dsl_rota.dead_letters_clear_requested",
            `Clear the safeguarding routing dead-letter count: ${reason}`,
          );
          const out = await safety.clearDslRotaDeadLetters();
          // Counts only. The clear happened (and safety logged it), so a trail failure here is
          // logged, never thrown.
          await logOperatorActionQuietly(
            a,
            null,
            "dsl_rota.dead_letters_cleared",
            `Safeguarding routing dead-letter count cleared: ${out.cleared}.`,
            { key: "dsl_rota.dead_letters", after: out.cleared },
          );
          return { cleared: out.cleared };
        },
      );
    }),
);
