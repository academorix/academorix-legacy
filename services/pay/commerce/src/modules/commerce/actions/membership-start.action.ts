import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { MembershipRow, PlanRow } from "../../../database/entities/entities";
import { startMembershipCore } from "./internal.action";
import { resolveIssuer } from "../services/issuer.service";
import { loadNames } from "../services/names.service";
import { userActor } from "../services/op.service";
import { regionalPlanPrice } from "../functions/region-price.function";
import { loadSettings } from "../../settings/functions/settings.function";
import { me, read, staff } from "../services/shared.service";
import type { MembershipContractWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";

/*
 * `POST /commerce/admin/memberships` (backlog J4) — the desk starts a membership on a plan for an
 * athlete who is already in the academy (a migrating academy, or a child added without one).
 *
 *   - `orders.manage` on the athlete's node; the plan's price is the branch's regional price
 *     (same rule as renewal); the payer is the athlete's payer unless one is named;
 *   - `startsOn` is the date the membership runs from;
 *   - `skipFirstInvoice` is the explicit option for a member already paid up elsewhere: no first
 *     invoice and no promo, the period that contains today becomes the current one (a past start
 *     never bills a backlog) and the first bill is the next renewal. Audited as "first invoice
 *     skipped" with the reason (`note`);
 *   - one live membership per athlete and plan: a second start answers failed_precondition;
 *   - idempotent on the key (a retry returns the membership the first call made).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface StartAthleteMembershipRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  planId: string;
  /** The date the membership runs from (YYYY-MM-DD); may be in the past. */
  startsOn: string;
  /** The paying guardian (`usr_…`); defaults to the athlete's payer. */
  payerUserId?: string;
  /** Start without the first invoice. */
  skipFirstInvoice?: boolean;
  /** Why (audit trail), up to 200 characters. */
  note?: string;
}

export const startAthleteMembership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/memberships",
  },
  async (req: StartAthleteMembershipRequest): Promise<MembershipContractWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "orders.manage");
      fromPublicId("athlete", req.athleteId);
      fromPublicId("plan", req.planId);
      if (req.payerUserId) fromPublicId("user", req.payerUserId);
      if (!ISO_DATE.test(req.startsOn) || Number.isNaN(Date.parse(`${req.startsOn}T00:00:00Z`)))
        throw coded.invalidArgument(
          "commerce_membership_start_date_invalid",
          "Give the start date as YYYY-MM-DD",
        );
      if (req.note && req.note.length > 200)
        throw coded.invalidArgument(
          "commerce_membership_note_too_long",
          "Keep the note under 200 characters",
        );
      const names = await loadNames([req.athleteId], []);
      const athlete = names.athlete(req.athleteId);
      // Not there and not yours answer the same.
      if (!athlete)
        throw coded.notFound("commerce_membership_athlete_not_found", "athlete not found");
      staff(a, "orders.manage", athlete.scopePath);
      const payer = req.payerUserId ?? athlete.payerUserId;
      if (!payer)
        throw coded.failedPrecondition(
          "commerce_membership_no_payer",
          "This athlete has no paying guardian yet. Name the payer or link a guardian first.",
        );
      const pre = await read(a, async (em) => ({
        plan: await em.findOne(PlanRow, { id: req.planId as never }),
        live: await em.count(MembershipRow, {
          athleteId: req.athleteId as never,
          planId: req.planId as never,
          status: { $in: ["active", "paused"] },
        }),
        settings: await loadSettings(em),
      }));
      if (!pre.plan) throw coded.notFound("commerce_membership_plan_not_found", "plan not found");
      if (pre.plan.teamId && !athlete.teamIds.includes(pre.plan.teamId))
        throw coded.failedPrecondition(
          "commerce_membership_plan_other_team",
          `${pre.plan.name} is for another team`,
        );
      if (pre.live)
        throw coded.failedPrecondition(
          "commerce_membership_already_live",
          `This athlete already has a live membership on ${pre.plan.name}.`,
        );
      const actor = userActor(a);
      const issuer = await resolveIssuer(actor, athlete.scopeId, pre.settings.currency);
      const price = regionalPlanPrice(pre.plan, issuer.regionId, issuer.currency);
      const m = await startMembershipCore(actor, {
        athleteId: req.athleteId,
        payerUserId: payer,
        scopeId: issuer.scopeId,
        planId: pre.plan.id,
        planName: pre.plan.name,
        priceMinor: price.priceMinor,
        cadence: pre.plan.cadence as "monthly" | "termly" | "annual",
        startsOn: req.startsOn,
        skipFirstInvoice: req.skipFirstInvoice === true,
        note: req.note ?? null,
        // The caller's key, per athlete and plan: a retry returns the same membership.
        sourceKey: `desk:${req.idempotencyKey}`,
      });
      const row = await read(a, (em) => em.findOneOrFail(MembershipRow, { id: m.id as never }));
      return {
        ...m,
        planId: row.planId ?? "",
        cancelAtPeriodEnd: row.cancelAtPeriodEnd,
        pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
      };
    }),
);
