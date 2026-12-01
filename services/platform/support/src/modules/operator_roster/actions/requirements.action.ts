// Academorix file contract:
// Purpose: requirements action, part of the operator_roster module.
// Boundary: what requirements.action declares and nothing the rest of the operator_roster module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import type {
  OpsRequirementDetailWire,
  OpsRequirementRowWire,
} from "../../../../../tenancy/src/modules/requirements/actions/requirements-ops.action";
import { operatorWith } from "../services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { logOperatorActionQuietly } from "../services/trail.service";

/*
 * The Ops review queue for self-service requirements (ACA-2165), the operator's side of
 * tenancy's requirements (`/internal/ops/tenancy/requirements/*`; apps/academorix/ops/AGENTS.md rule 3).
 * Gated exactly like the identity review (17.5): the Operator Flag, a second factor on this sign-in
 * and the roster capability `verification_review` (`support` does not imply it); anyone else gets
 * `not_found`, as if the routes did not exist. A decision also needs a fresh second factor
 * (`operator_step_up_required`). Responses carry ids, keys, statuses, the masked number and signed
 * links (5 minutes): never a document or a full number. Tenancy writes the academy's audit record
 * (ids and words, never the reason) and the academy is told by notification; the decision also
 * lands in the operator trail (the item and the status change, never the reason's text).
 *
 *   GET  /support/operator/requirements                    the queue (filters: status, key, search)
 *   GET  /support/operator/requirements/:itemId            one item: academy, masked number, trail, documents
 *   POST /support/operator/requirements/:itemId/decision   approve | ask_again | reject, with a reason
 */

/** `verification_review` on the roster; a decision also needs a fresh second factor. */
const gate = (stepUp = false): Promise<AuthData> => operatorWith("verification_review", { stepUp });

export const operatorRequirementsQueue = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/requirements",
  },
  async (req: {
    /** Default `in_review`; any status lists what was decided. */
    status?: string;
    key?: string;
    /** Part of the academy's name. */
    search?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: OpsRequirementRowWire[]; nextCursor: string | null }> =>
    guard(async () => {
      await gate();
      return tenancy.opsRequirementsQueue({
        ...(req.status ? { status: req.status } : {}),
        ...(req.key ? { key: req.key } : {}),
        ...(req.search ? { search: req.search } : {}),
        ...(req.cursor ? { cursor: req.cursor } : {}),
        ...(req.limit ? { limit: req.limit } : {}),
      });
    }),
);

export const operatorRequirement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/requirements/:itemId",
  },
  async (req: { itemId: string }): Promise<OpsRequirementDetailWire> =>
    guard(async () => {
      await gate();
      return tenancy.opsRequirement({ itemId: req.itemId });
    }),
);

export const operatorDecideRequirement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/requirements/:itemId/decision",
  },
  async (req: {
    itemId: string;
    idempotencyKey: Header<"Idempotency-Key">;
    /** approve | ask_again | reject */
    decision: string;
    /** Required to ask again or reject (3 to 500 characters); the academy reads it. */
    reason?: string;
  }): Promise<OpsRequirementDetailWire> =>
    guard(async () => {
      const a = await gate(true);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `requirement-decision:${req.itemId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await tenancy.opsDecideRequirement({
            itemId: req.itemId,
            decision: req.decision,
            ...(req.reason !== undefined ? { reason: req.reason } : {}),
          });
          // The operator trail: who decided what on which academy's item (the reason's text stays
          // in the item's trail, which the academy reads; it is free text, so never copied here).
          await logOperatorActionQuietly(
            a,
            out.academy.id,
            `requirement.${req.decision}`,
            `Requirement ${out.item.key} (${req.itemId}) of attempt ${out.item.attempt}: ${out.item.status}`,
            { key: "requirement.status", after: out.item.status },
          );
          return out;
        },
      );
    }),
);
