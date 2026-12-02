/**
 * @file staff-standing.ts
 * @description Staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec): the
 * academy records a staff member's standing, and the server enforces the ruling from it.
 *
 *   GET /safety/staff/:staffId/standing   the recorded standing (safety.manage)
 *   PUT /safety/staff/:staffId/standing   record it: volunteer yes / no and the date of birth, kept
 *                                         only as the day they turn 18 (safety.manage; flag
 *                                         `safety.staffStanding`)
 *
 * What the standing does, all on the server:
 *  - the credential and background-check gate is the same for everyone (`requiredCredentialsFor`
 *    has no exemption path), so nothing here relaxes it;
 *  - `staffClearance` answers `canLead` from it, and scheduling refuses a session (or a private
 *    session) whose staff would all be under 18 or volunteers (`requireAdultInCharge`); safety
 *    refuses to start one that already is (`advanceSession`);
 *  - iam keeps it with the member's grants version (`iam.setStaffLimits`) and strips medical,
 *    safeguarding and payroll permissions from their grants on every request, whatever role they
 *    hold (`platform/service-kit/staff-limits.ts`); safety also never shows or gives them a
 *    safeguarding case.
 *
 * Flag: `safety.staffStanding` gates the WRITE only (on in staging, off in development and
 * production). Turned off after use, a recorded standing keeps limiting (fails closed): nothing
 * here ever widens access, and while the flag is off no one can lift a standing either.
 * Audit: `staff.standing_set` with the two yes / no answers (volunteer, under 18); never a date.
 * Governing contract: Linear ACA-1372.
 */
import {
  adultOnToKeep,
  canBeInCharge,
  isUnder18,
  parseIsoDate,
  type StaffStanding,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { config, iam } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { gate } from "../functions/gate";
import { idempotencyStore } from "../../../infra/cache";
import { rememberTenant, today, type Caller } from "../../read_model/services/core.service";
import { StaffRow, StaffStandingRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { standingsOf } from "../services/staff-standing.service";

/** The capability flag that gates recording a standing (ACA-1372). */
export const STAFF_STANDING_FLAG = "safety.staffStanding";

export interface StaffStandingWire {
  staffId: string;
  volunteer: boolean;
  /** Under 18 today. */
  under18: boolean;
  /** The day they turn 18 while that is ahead; null for an adult. Never the date of birth. */
  adultOn: string | null;
  /** May be the adult in charge of a session (18 or over and not a volunteer). */
  canLead: boolean;
  /** Recorded by the academy (false = no record: an adult employee). */
  recorded: boolean;
}

interface StandingParams {
  staffId: string;
}

interface SaveStandingRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  staffId: string;
  volunteer: boolean;
  /** `YYYY-MM-DD`, or null for an adult. Used once to work out the 18th birthday; never kept. */
  dateOfBirth: string | null;
}

const notFound = () => coded.notFound("safety_staff_member_not_found", "staff member not found");

/** `safety_staff_standing_off` while the flag is off for the caller's academy (fails closed). */
async function requireStandingOn(a: Caller): Promise<void> {
  const on = await config.capabilityFlag({ key: STAFF_STANDING_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on)
    throw coded.failedPrecondition(
      "safety_staff_standing_off",
      "Recording staff under 18 and volunteers isn't switched on for this academy",
    );
}

function wire(staffId: string, s: StaffStanding | undefined, day: string): StaffStandingWire {
  return {
    staffId,
    volunteer: s?.volunteer ?? false,
    under18: isUnder18(s, day),
    adultOn: s?.adultOn && day < s.adultOn ? s.adultOn : null,
    canLead: canBeInCharge(s, day),
    recorded: !!s,
  };
}

/** The adultOn to keep for a request, or `safety_staff_standing_invalid`. */
export function adultOnForRequest(dateOfBirth: unknown, day: string): string | null {
  if (dateOfBirth === null || dateOfBirth === undefined) return null;
  let dob: string;
  try {
    dob = parseIsoDate(dateOfBirth, "dateOfBirth");
  } catch {
    throw coded.invalidArgument(
      "safety_staff_standing_invalid",
      "Enter the date of birth as a calendar date like 2009-05-01",
    );
  }
  if (dob > day)
    throw coded.invalidArgument(
      "safety_staff_standing_invalid",
      "The date of birth can't be in the future",
    );
  return adultOnToKeep(dob, day);
}

/** `GET /safety/staff/:staffId/standing`: the recorded standing (safety.manage). */
export const staffStanding = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/staff/:staffId/standing",
  },
  async ({ staffId }: StandingParams): Promise<StaffStandingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("credentials", a.tenantID);
      requirePermission(a, "safety.manage", null);
      fromPublicId("staff", staffId);
      return withTenant(await getOrm(), a, async (em) => {
        const s = await em.findOne(StaffRow, { id: staffId as never });
        if (!s) throw notFound();
        return wire(staffId, (await standingsOf(em, [staffId])).get(staffId), today());
      });
    }),
);

/** `PUT /safety/staff/:staffId/standing`: record a volunteer and / or an under 18. */
export const saveStaffStanding = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/staff/:staffId/standing",
  },
  async (req: SaveStandingRequest): Promise<StaffStandingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("credentials", a.tenantID);
      requirePermission(a, "safety.manage", null);
      await requireStandingOn(a);
      fromPublicId("staff", req.staffId);
      if (typeof req.volunteer !== "boolean")
        throw coded.invalidArgument("safety_staff_standing_invalid", "Say whether they volunteer");
      const day = today();
      const adultOn = adultOnForRequest(req.dateOfBirth, day);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveStaffStanding",
          key: req.idempotencyKey,
        },
        async () => {
          await rememberTenant(a.tenantID);
          return withTenant(await getOrm(), a, async (em) => {
            const s = await em.findOne(StaffRow, { id: req.staffId as never });
            if (!s) throw notFound();
            const now = new Date();
            const row = await em.findOne(StaffStandingRow, { staffId: req.staffId as never });
            if (row) {
              row.volunteer = req.volunteer;
              row.adultOn = adultOn;
              row.updatedBy = a.userID as never;
              row.updatedAt = now;
            } else
              em.create(StaffStandingRow, {
                staffId: req.staffId as never,
                tenantId: a.tenantID as never,
                volunteer: req.volunteer,
                adultOn,
                updatedBy: a.userID as never,
                updatedAt: now,
              });
            await em.flush();
            // iam strips the limited permissions from their grants on every request from now on.
            // Inside the transaction: if iam can't be told, nothing is recorded here either.
            if (s.userId)
              await iam.setStaffLimits({
                userId: s.userId as string,
                volunteer: req.volunteer,
                adultOn,
              });
            const standing: StaffStanding = { volunteer: req.volunteer, adultOn };
            await recordAudit(a, a.tenantID, {
              action: "staff.standing_set",
              scopePath: a.grantedPaths[0] ?? "",
              target: { type: "staff", id: s.id, label: s.name },
              changes: [
                { field: "volunteer", after: req.volunteer, class: "public" },
                { field: "under18", after: isUnder18(standing, day), class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return wire(req.staffId, standing, day);
          });
        },
      );
    }),
);
