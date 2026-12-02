import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { addDaysIso, isEmail } from "@academorix/domain";
import { api, APIError, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { createAthleteFlow, type CreateAthleteRequest } from "./athletes.action";
import { idempotencyStore } from "../../../infra/cache";
import { quickAddGuardian } from "./quick-add.action";
import { getOrm } from "../../../database/orm";
import type { CreateAthleteResultWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * Guest / tourist athletes (spec 058 E.21, requirement R-25). A visiting child who books bookable
 * sessions without a roster place, with the guardian's consents on record, until a last day.
 *
 *   POST /people/athletes/guest        register a guest: the child + one guardian (the family invite
 *                                      goes out as with quick-add) + consents + the visit window
 *   GET  /internal/people/guest-athletes   which of these athletes are guests today (scheduling lets
 *                                      them book without a roster place; commerce funds them by PAYG
 *                                      or a single pack, never an allowance)
 *
 * The athlete is an ordinary `athletes` row (the create flow, plan limit and duplicate check apply),
 * with no enrollment. `guest_visits` says "guest of this academy until <day>" and that the guardian
 * accepted the visitor terms (required). ACA-2584 (CTO ruling, FIG-88): the desk never records the
 * guardian's photo or emergency treatment consent (`people_guest_consent_paper_only`): the family
 * answers in the app's Consent Centre, or staff put the signed paper form on file through safety.
 * The guest's photo / medical answer is read from the Consent Centre (the mirror, in force); a desk
 * tick stored before the ruling is legacy paper, never the guardian's (photo doesn't count until it
 * is handed over; emergency treatment counts as legacy paper on file). Registering needs
 * `athletes.create` at the caller's home scope, like quick-add. A guest is never a team member: no
 * roster, no attendance register entry, no allowance, no medical notes captured here.
 */

/** Longest visit window the desk can set (days from today, inclusive). */
export const MAX_GUEST_DAYS = 90;
export const DEFAULT_GUEST_DAYS = 14;

export interface RegisterGuestRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athlete: { firstName: string; lastName: string; dateOfBirth: string; gender: string };
  guardian: {
    email: string;
    firstName?: string;
    lastName?: string;
    relationship?: string;
  };
  consent: {
    /** The consent text version the guardian accepted. */
    version: string;
    /** The academy's visitor terms: required. */
    terms: boolean;
    /**
     * Refused when true (ACA-2584): the desk never records the guardian's photo or emergency
     * treatment consent. Send false; the family answers in the app, or put the paper form on file.
     */
    photo: boolean;
    medical: boolean;
  };
  /** Last day the guest may book (YYYY-MM-DD); default 14 days, at most 90. */
  validUntil?: string | null;
}

export interface GuestVisitWire {
  athleteId: string;
  validUntil: string;
  consentVersion: string;
  photoConsent: boolean;
  medicalConsent: boolean;
}

export interface RegisterGuestResultWire extends CreateAthleteResultWire {
  guest: GuestVisitWire;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const VERSION = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);

/** The visit window checked: today or later, at most `MAX_GUEST_DAYS` ahead. */
export function guestWindow(validUntil: string | null | undefined, today: string): string {
  if (!validUntil) return addDaysIso(today, DEFAULT_GUEST_DAYS);
  if (!DAY.test(validUntil) || Number.isNaN(Date.parse(validUntil)))
    throw coded.invalidArgument(
      "people_validuntil_must_be_date_yyyy_mm_dd",
      "validUntil must be a date (YYYY-MM-DD)",
    );
  if (validUntil < today)
    throw coded.invalidArgument(
      "people_visit_cannot_end_in_past",
      "The visit can't end in the past",
    );
  if (validUntil > addDaysIso(today, MAX_GUEST_DAYS))
    throw coded.invalidArgument(
      "people_guest_visit_lasts_at_most_days",
      `A guest visit lasts at most ${MAX_GUEST_DAYS} days`,
    );
  return validUntil;
}

export const registerGuestAthlete = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/athletes/guest" },
  async (req: RegisterGuestRequest): Promise<RegisterGuestResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const guardian = quickAddGuardian(req);
      if (!isEmail(guardian.email))
        throw coded.invalidArgument("people_enter_valid_email", "Enter a valid email");
      if (!req.consent?.terms)
        throw coded.invalidArgument(
          "people_guardian_must_accept_visitor_terms",
          "The guardian must accept the visitor terms",
        );
      if (req.consent.photo === true || req.consent.medical === true)
        throw coded.permissionDenied(
          "people_guest_consent_paper_only",
          "Staff can't record a guest's photo or medical consent. The family answers in the app, or upload their signed paper form.",
        );
      if (!VERSION.test(req.consent.version ?? ""))
        throw coded.invalidArgument(
          "people_record_consent_text_version_guardian_accepted",
          "Record the consent text version the guardian accepted",
        );
      const validUntil = guestWindow(req.validUntil, todayIso());
      const full: CreateAthleteRequest = {
        idempotencyKey: req.idempotencyKey,
        athlete: req.athlete,
        guardians: [guardian],
        documents: [],
        enrollment: null,
        membership: null,
      };
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "registerGuestAthlete",
          key: req.idempotencyKey,
        },
        async () => {
          const created = await createAthleteFlow(a, full);
          const athleteUuid = fromPublicId("athlete", created.athlete.id);
          const orm = await getOrm();
          await withTenant(orm, a, async (em) => {
            const [row] = await em.execute<{ scope_id: string; scope_path: string }[]>(
              `SELECT scope_id::text AS scope_id, scope_path::text AS scope_path FROM athletes
                WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ?`,
              [athleteUuid],
            );
            if (!row) throw APIError.internal("athlete not found after creating it");
            requirePermission(a, "athletes.create", row.scope_path);
            await em.execute(
              `INSERT INTO guest_visits (id, tenant_id, scope_id, scope_path, athlete_id,
                 consent_version, consent_photo, consent_medical, consent_terms, valid_until,
                 created_by, created_at)
               VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::ltree, ?,
                 ?, ?, ?, true, ?, ?, now())
               ON CONFLICT (tenant_id, athlete_id) DO NOTHING`,
              [
                fromPublicId("guestVisit", newPublicId("guestVisit")),
                row.scope_id,
                row.scope_path,
                athleteUuid,
                req.consent.version,
                false,
                false,
                validUntil,
                fromPublicId("user", a.userID),
              ],
            );
          });
          return {
            ...created,
            guest: {
              athleteId: created.athlete.id,
              validUntil,
              consentVersion: req.consent.version,
              // Nobody decided yet: the family answers in the Consent Centre (ACA-2584).
              photoConsent: false,
              medicalConsent: false,
            },
          };
        },
      );
    }),
);

export interface GuestAthletesRequest {
  athleteIds: string[];
}

/**
 * Internal: which of these athletes are guests whose visit has not ended (`validUntil` ≥ today).
 * Scheduling asks before a roster check; the answer says nothing about anyone not asked about.
 */
export const guestAthletesInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/guest-athletes" },
  async (req: GuestAthletesRequest): Promise<{ guests: GuestVisitWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)]
        .slice(0, 200)
        .map((id) => fromPublicId("athlete", id));
      if (!ids.length) return { guests: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<
          {
            athlete_id: string;
            valid_until: string;
            consent_version: string;
            consent_photo: boolean;
            consent_medical: boolean;
          }[]
        >(
          // ACA-2584: the Consent Centre's answer IN FORCE (the mirror; a lapsed photo yes is a
          // no, ACA-1883). Before the hand-over a desk tick is a staff-recorded legacy yes, never
          // the guardian's: it counts only where the Consent Centre would count it with no
          // wording version, so emergency treatment (an unversioned kind) yes, photo (asked again
          // under the academy's policy, unknown here) no until it is handed over and mirrored.
          `SELECT g.athlete_id::text AS athlete_id, g.valid_until::text AS valid_until,
                  g.consent_version,
                  COALESCE(p.granted AND (p.in_force_until IS NULL OR p.in_force_until > now()),
                           false) AS consent_photo,
                  COALESCE(m.granted AND (m.in_force_until IS NULL OR m.in_force_until > now()),
                           g.consent_medical) AS consent_medical
             FROM guest_visits g
             LEFT JOIN athlete_consents p ON p.athlete_id = g.athlete_id AND p.kind = 'photo'
             LEFT JOIN athlete_consents m
                    ON m.athlete_id = g.athlete_id AND m.kind = 'emergency_treatment'
            WHERE g.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND g.athlete_id = ANY(?::uuid[]) AND g.valid_until >= ?::date`,
          [`{${ids.join(",")}}`, todayIso()],
        ),
      );
      return {
        guests: rows.map((r) => ({
          athleteId: toPublicId("athlete", r.athlete_id),
          validUntil: r.valid_until,
          consentVersion: r.consent_version,
          photoConsent: r.consent_photo,
          medicalConsent: r.consent_medical,
        })),
      };
    }),
);
