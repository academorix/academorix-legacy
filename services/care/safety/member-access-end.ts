/**
 * @file member-access-end.ts
 * @description Ending a person's access to one academy, safety's half (ACA-2769 c1). identity
 * orchestrates the removal (academy-removal.ts `endAccess`: the membership, grants, sessions, API
 * keys, people's guardian links) and calls `endIssuedPickupCodes` for what safety holds that would
 * outlive it: a live one-time pickup code the person issued. A code is a bearer secret handed to
 * someone at the gate; it would still release a child after the person who issued it lost their
 * access (removed, left, deprovisioned, or deleted their account). Every live code they issued in
 * the academy is cancelled (`cancelled_at`, the same column a guardian's own cancel writes) and
 * each cancellation audited with ids only.
 *
 * Purpose: cancel the person's live pickup codes in the caller's academy.
 * Boundary: internal only (`expose: false`), bound by the caller's AuthData for THAT academy (RLS
 * keeps every statement inside it); identity has already decided who may end whose access. No code,
 * hint, name or reason about the person is read into the audit: ids and a count only. Not gated on
 * the pickup module: a code issued before the module was switched off is still cancelled. A second
 * call is a no-op (a cancelled code is no longer live).
 * Runtime: Encore service (safety).
 * Governing contract: Linear ACA-2769; AGENTS.md rule 10 and the PII table (pickup codes).
 */
import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { recordAudit } from "./audit-publish";
import { getOrm } from "./orm";

/** `POST /internal/safety/pickup-codes/end` request. */
export interface EndIssuedPickupCodesRequest {
  /** The person losing access (`usr_…`). */
  subjectUserId: string;
}

/** What was cancelled: a count only. */
export interface EndIssuedPickupCodesWire {
  codesCancelled: number;
}

/** Why the codes were cancelled (audit only; no table column). */
export const END_CODES_REASON = "the person who issued it no longer has access to the academy";

/**
 * Cancel every live pickup code (not used, not cancelled, not expired) the person issued in the
 * caller's academy, auditing each with ids only. The audit is published inside the transaction,
 * so a failed publish rolls the cancellation back and the caller's retry repeats it whole.
 */
export const endIssuedPickupCodes = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/safety/pickup-codes/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndIssuedPickupCodesRequest): Promise<EndIssuedPickupCodesWire> =>
    guard(async () => {
      const a = tenantCaller();
      const subjectUuid = tryFromPublicId("user", req.subjectUserId);
      if (!subjectUuid) throw coded.invalidArgument("safety_invalid_argument", "a user id");
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const cancelled = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
        const rows = await em.execute<
          { id: string; athlete_id: string; scope_path: string | null }[]
        >(
          `WITH c AS (
             UPDATE pickup_codes SET cancelled_at = now()
              WHERE tenant_id = ?::uuid AND issued_by = ?::uuid
                AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
              RETURNING id, athlete_id)
           SELECT c.id::text AS id, c.athlete_id::text AS athlete_id, x.scope_path
             FROM c LEFT JOIN athletes x ON x.id = c.athlete_id`,
          [tenantUuid, subjectUuid],
        );
        for (const r of rows) {
          const codeId = toPublicId("pickupCode", r.id);
          await recordAudit(a, a.tenantID, {
            action: "pickup_code.cancelled",
            scopePath: r.scope_path ?? a.grantedPaths[0] ?? "root",
            target: {
              type: "pickup_person",
              id: codeId,
              label: null,
              athleteId: toPublicId("athlete", r.athlete_id),
            },
            reason: END_CODES_REASON,
            dedupeKey: `pickup_code.cancelled:${codeId}`,
          });
        }
        return rows.length;
      });
      return { codesCancelled: cancelled };
    }),
);
