import { addDaysIso, trialSessionsFor } from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { tenantRoot, userActor, writeOp } from "../../commerce/services/op.service";
import {
  bookingPolicySettings,
  tenantValues,
} from "../../settings/listeners/settings-read.listener";
import { isPayingGuardian } from "../../commerce/services/guardians.service";
import { loadNames } from "../../commerce/services/names.service";
import { holds, me, staff } from "../../commerce/services/shared.service";
import { lockAthleteUnits } from "../listeners/consumption.listener";
import { payerOfAthlete } from "./extras.action";
import { grantUnits, policyInEffect } from "../services/units.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Billing day 1, item 6 — the SOW's free trial ("book a complimentary session without consuming
 * paid entitlement"). The academy sets how many free sessions a new child may try per programme
 * (`trial.sessions`: the most specific programme path wins, else the default; 0 = none). The desk
 * gives it once per athlete, ever:
 *
 *   POST /commerce/admin/entitlements/trial    orders.manage — a `trial` lot of the programme's
 *                                              sessions, usable only in that programme, valid for
 *                                              the policy's credit expiry; never charged, never
 *                                              deferred revenue. Keyed `trial:<athlete>`.
 *
 * The lot then funds bookings like any other (allowance first, then lots by expiry), so a trial
 * child marked present draws it instead of becoming an extra (risk R9). Ids only.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface GrantTrialRequest extends Idem {
  /** ath_… */
  athleteId: string;
  /** The programme (the team's scope path) the trial is for. */
  programmePath: string;
  /** The paying guardian (usr_…) the lot belongs to; defaults to the athlete's known payer. */
  payerUserId?: string | null;
}

export interface TrialGrantWire {
  grantId: string;
  athleteId: string;
  units: number;
  programmePath: string;
  expiresOn: string;
}

const PATH = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

export const grantTrial = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/entitlements/trial",
    tags: ["financial"],
  },
  async (req: GrantTrialRequest): Promise<TrialGrantWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      const athlete = fromPublicId("athlete", req.athleteId);
      if (!PATH.test(req.programmePath))
        throw coded.invalidArgument(
          "commerce_trial_programme_path_invalid",
          "programmePath is a scope path",
        );
      staff(a, "orders.manage", req.programmePath);
      if (req.payerUserId) fromPublicId("user", req.payerUserId);
      // Review L4: the child must exist in this academy and be inside the staff member's reach
      // (anything else is not_found: no existence leak), and a named payer must be one of the
      // child's guardians (active or pending link, never suspended).
      const child = (await loadNames([req.athleteId], [])).athlete(req.athleteId);
      if (!child || !holds(a, "orders.manage", child.scopePath))
        throw coded.notFound("commerce_athlete_not_found", "athlete not found");
      if (req.payerUserId && !(await isPayingGuardian(a.tenantID, req.payerUserId, req.athleteId)))
        throw coded.failedPrecondition(
          "commerce_trial_payer_not_guardian",
          "The payer must be a guardian of this child: pick one of the child's guardians",
        );
      const units = trialSessionsFor(
        (await tenantValues(a.tenantID)).get("trial.sessions"),
        req.programmePath,
      );
      if (units <= 0)
        throw coded.failedPrecondition(
          "commerce_no_trial_for_programme",
          "This programme offers no free trial (Settings: free trial sessions)",
        );
      return writeOp(
        userActor(a),
        { op: "grantTrial", key: req.idempotencyKey, request: req },
        async (tx) => {
          await lockAthleteUnits(tx, athlete);
          const payer = req.payerUserId
            ? fromPublicId("user", req.payerUserId)
            : await payerOfAthlete(tx, athlete);
          if (!payer)
            throw coded.failedPrecondition(
              "commerce_no_payer_is_known_for_this_athlete",
              "No payer is known for this athlete yet; name the guardian for the trial",
            );
          const policy =
            (await policyInEffect(tx.em, tx.today, req.programmePath))?.policy ??
            (await bookingPolicySettings(tx.tenantID));
          const expiresOn = addDaysIso(tx.today, policy.creditExpiryDays - 1);
          const r = await grantUnits(tx, {
            key: `trial:${athlete}`,
            source: "trial",
            athleteUuid: athlete,
            payerUuid: payer,
            units,
            validFrom: tx.today,
            expiresOn,
            eligibility: { scopePaths: [req.programmePath] },
            reason: "Free trial",
          });
          if (!r.created)
            throw coded.failedPrecondition(
              "commerce_trial_already_used",
              "This child has already had the free trial",
            );
          await tx.audit({
            action: "entitlement.trial_granted",
            scopePath: await tenantRoot(tx),
            target: { type: "session_units", id: req.athleteId, athleteId: req.athleteId },
            changes: [
              { field: "units", after: units, class: "public" },
              { field: "programmePath", after: req.programmePath, class: "public" },
            ],
          });
          return {
            grantId: toPublicId("entitlementGrant", r.grantUuid!),
            athleteId: req.athleteId,
            units,
            programmePath: req.programmePath,
            expiresOn,
          };
        },
      );
    }),
);
