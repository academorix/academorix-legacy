import {
  ageOn,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
  trialVideoOutcome,
  trialVideoConsentGiverError,
  type TrialVideoConsentState,
  type TrialVideoOutcome,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { guard, coded, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { Caller } from "../../athletes/services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  RegistrationRow,
  TeamRefRow,
  TrialCandidateRow,
  TrialSlotRow,
  type TeamRef,
  type TrialCandidateEntity,
  type TrialSlotEntity,
} from "../../../database/entities/entities";
import { trialVideoConsentChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import type { TrialCandidateViewWire } from "../../people/functions/wire.function";
import {
  recordsVideoConsent,
  trialistConsentState,
  trialistConsentValid,
} from "../functions/trial-video-consent.function";
import { auditTarget, candidateOr404, candidateView, trialReach } from "./trials.action";
import { gate } from "../../people/functions/gate.function";

/*
 * Trial-day assessment from video (AI scope wave 2, `video.trialDay`, off everywhere; DPIA video
 * §15). people owns the trial registration, so it owns the two facts video-analysis needs:
 *
 * 1. The video consent on the trial registration (`recordTrialVideoConsent`): the guardian's for
 *    a child, the trialist's own from 18, recorded by the front desk (`leads.manage`) or a
 *    registration reviewer at the team. A refusal or withdrawal publishes
 *    `trial-video-consent-changed`, and video-analysis deletes that trialist's clips and stats.
 * 2. Where each trial stands (`trialVideoContext` as the caller, `trialVideoOutcomes` for the
 *    daily purge): open / joined / closed without joining, and whether the consent is valid.
 *
 * Only `registrations.review` at the trial's team reads the context; anyone else gets not_found.
 * Flag off: every endpoint here is not_found and nothing is recorded.
 */

const NOT_FOUND = "not found";

async function requireTrialDayOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: "video.trialDay" }, { authData: a })).on;
  if (!on) throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
}

interface RecordTrialVideoConsentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  candidateId: string;
  granted: boolean;
  /** guardian | trialist */
  givenBy: string;
  /**
   * The consent text version the staff showed (`apps/academorix/help/src/internal/policies/ai-consent-texts.md` B10). A grant
   * needs the current one; a refusal or withdrawal never does.
   */
  textVersion?: string;
}

/**
 * `recordTrialVideoConsent` — the trial registration's video consent (granted, refused or
 * withdrawn). Granting checks the giver against the trialist's age today and needs the request
 * to name the current consent text (`TRIAL_VIDEO_CONSENT_TEXT_VERSION`, the words the console
 * showed), so every stored consent traces to a text; another or no version answers
 * failed_precondition. A refusal is always accepted. Audited as `trial_booking.saved`
 * (`videoConsent`, the decision, who gave it and the text version).
 */
export const recordTrialVideoConsent = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/video-consent",
  },
  async (req: RecordTrialVideoConsentRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      await requireTrialDayOn(a);
      const reach = trialReach(a);
      if (typeof req.granted !== "boolean")
        throw coded.invalidArgument(
          "people_say_whether_consent_was_given",
          "Say whether the consent was given",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordTrialVideoConsent",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { c, s, t } = await candidateOr404(em, reach, req.candidateId);
            if (!recordsVideoConsent(a, t))
              throw coded.permissionDenied(
                "people_your_role_cant_record_trials_video_consent",
                "your role can't record the trial's video consent",
              );
            const now = new Date();
            const giver = trialVideoConsentGiverError(req.givenBy, ageOn(c.child.dateOfBirth, now));
            if (giver && (req.granted || !["guardian", "trialist"].includes(req.givenBy)))
              throw withCode(
                APIError.invalidArgument(giver).withDetails({
                  fields: [{ field: "givenBy", message: giver }],
                }),
                "people_consent_giver_invalid_input",
              );
            if (req.granted && req.textVersion !== TRIAL_VIDEO_CONSENT_TEXT_VERSION)
              throw coded.failedPrecondition(
                "people_consent_text_changed_reload_show_current_text",
                "The consent text changed. Reload, show the current text and record the answer again",
              );
            const prior = c.videoConsent ?? null;
            c.videoConsent = {
              granted: req.granted,
              givenBy: req.givenBy as "guardian" | "trialist",
              recordedByUserId: a.userID,
              recordedAt: now.toISOString(),
              textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
            };
            c.updatedAt = now;
            await em.flush();
            return { c, t, prior, view: candidateView(a, c, s, t, now) };
          });
          const { c, t, prior: before, view } = out;
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: auditTarget(c, t),
            changes: [
              {
                field: "videoConsent",
                before: before ? { granted: before.granted, givenBy: before.givenBy } : null,
                after: {
                  granted: req.granted,
                  givenBy: req.givenBy,
                  textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
                },
                class: "pii",
              },
            ],
            reason: req.granted ? "Trial video consent recorded" : "Trial video consent refused",
            idempotencyKey: req.idempotencyKey,
          });
          // A refusal / withdrawal: video-analysis deletes the trialist's clips and stats.
          if (!req.granted)
            await trialVideoConsentChanged.publish({
              version: 1,
              tenantId: a.tenantID,
              candidateId: c.id,
              slotId: c.slotId,
              granted: false,
              occurredAt: new Date().toISOString(),
            });
          return view;
        },
      );
    }),
);

// --- internal: what video-analysis needs ----------------------------------------------------------

export interface TrialVideoCandidateWire {
  id: string;
  firstName: string;
  lastName: string;
  age: number;
  status: string;
  decision: string | null;
  registrationId: string | null;
  registrationStatus: string | null;
  /** open | joined | closed */
  outcome: TrialVideoOutcome;
  /** When a closed trial closed (the decision, the no-show or the request's decision). */
  closedAt: string | null;
  consentValid: boolean;
  /**
   * valid | ask_again | refused | missing (ACA-2125). Only `refused` (an explicit no or a
   * withdrawal) deletes; `ask_again` (an older consent text) blurs and keeps.
   */
  consentState: TrialVideoConsentState;
}

export interface TrialVideoContextWire {
  slotId: string;
  teamId: string;
  teamName: string;
  sportKey: string;
  startsAt: string;
  endsAt: string;
  /** The trialist asked for (by candidate or registration id), when one was. */
  candidateId: string | null;
  candidates: TrialVideoCandidateWire[];
}

async function registrationStatuses(em: EntityManager, cs: readonly TrialCandidateEntity[]) {
  const ids = [...new Set(cs.flatMap((c) => (c.registrationId ? [c.registrationId] : [])))];
  const rows = ids.length
    ? await em.find(RegistrationRow, { id: { $in: ids as never[] } }, { filters: { scope: false } })
    : [];
  return new Map(rows.map((r) => [r.id as string, r]));
}

function candidateFacts(
  c: TrialCandidateEntity,
  reg: { status: string; decidedAt?: Date | null } | undefined,
  now: Date,
): TrialVideoCandidateWire {
  const registrationStatus = reg?.status ?? null;
  const outcome = trialVideoOutcome({
    status: c.status,
    decision: c.decision ?? null,
    registrationStatus,
  });
  const closedAt =
    outcome !== "closed"
      ? null
      : (registrationStatus === "declined" || registrationStatus === "withdrawn") && reg?.decidedAt
        ? reg.decidedAt
        : c.updatedAt;
  return {
    id: c.id,
    firstName: c.child.firstName,
    lastName: c.child.lastName,
    age: ageOn(c.child.dateOfBirth, now),
    status: c.status,
    decision: c.decision ?? null,
    registrationId: (c.registrationId as string | null) ?? null,
    registrationStatus,
    outcome,
    closedAt: closedAt ? closedAt.toISOString() : null,
    consentValid: trialistConsentValid(c, now),
    consentState: trialistConsentState(c, now),
  };
}

async function slotFor(
  em: EntityManager,
  req: { slotId?: string | null; candidateId?: string | null; registrationId?: string | null },
): Promise<{ s: TrialSlotEntity; t: TeamRef; candidateId: string | null } | null> {
  let slotId = req.slotId ?? null;
  let candidateId: string | null = null;
  if (!slotId && req.candidateId) {
    fromPublicId("trialCandidate", req.candidateId);
    const c = await em.findOne(
      TrialCandidateRow,
      { id: req.candidateId as never },
      { filters: { scope: false } },
    );
    if (!c) return null;
    slotId = c.slotId;
    candidateId = c.id;
  }
  if (!slotId && req.registrationId) {
    fromPublicId("registration", req.registrationId);
    const c = await em.findOne(
      TrialCandidateRow,
      { registrationId: req.registrationId as never },
      { filters: { scope: false } },
    );
    if (!c) return null;
    slotId = c.slotId;
    candidateId = c.id;
  }
  if (!slotId) return null;
  fromPublicId("trialSlot", slotId);
  const s = await em.findOne(TrialSlotRow, { id: slotId as never }, { filters: { scope: false } });
  const t = s
    ? await em.findOne(TeamRefRow, { id: s.teamId as never }, { filters: { scope: false } })
    : null;
  return s && t ? { s, t, candidateId } : null;
}

/**
 * The trial session's facts for video-analysis, as the caller: the slot, its trialists (first and
 * last name, age, outcome, consent valid). Only `registrations.review` at the trial's team; anyone
 * else, an unknown id or the flag off answers not_found.
 */
export const trialVideoContext = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/trial-video/context" },
  async (req: {
    slotId?: string | null;
    candidateId?: string | null;
    registrationId?: string | null;
  }): Promise<TrialVideoContextWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrialDayOn(a);
      return withTenant(await getOrm(), a, async (em) => {
        const found = await slotFor(em, req);
        if (!found || !can(a, "registrations.review", found.t.scopePath))
          throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
        const { s, t } = found;
        const cs = await em.find(
          TrialCandidateRow,
          { slotId: s.id as never },
          { filters: { scope: false }, orderBy: { invitedAt: "asc" } },
        );
        const regs = await registrationStatuses(em, cs);
        const now = new Date();
        return {
          slotId: s.id,
          teamId: t.id,
          teamName: t.name,
          sportKey: t.sportKey,
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
          candidateId: found.candidateId,
          candidates: cs.map((c) =>
            candidateFacts(c, c.registrationId ? regs.get(c.registrationId) : undefined, now),
          ),
        };
      });
    }),
);

/**
 * Outcomes for the daily purge (video-analysis' cron, as its system caller for one academy): per
 * trialist, the outcome, when it closed, the session time and where the consent stands. Ids,
 * dates and booleans only. An id that no longer exists comes back as missing (purge it).
 */
export const trialVideoOutcomes = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/trial-video/outcomes" },
  async (req: {
    candidateIds: string[];
  }): Promise<{
    outcomes: {
      candidateId: string;
      outcome: TrialVideoOutcome;
      closedAt: string | null;
      sessionAt: string;
      consentValid: boolean;
      /** Only `refused` deletes (ACA-2125); `ask_again` keeps until the retention date. */
      consentState: TrialVideoConsentState;
    }[];
    missing: string[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.candidateIds ?? [])].slice(0, 500);
      for (const id of ids) fromPublicId("trialCandidate", id);
      if (!ids.length) return { outcomes: [], missing: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const cs = await em.find(
          TrialCandidateRow,
          { id: { $in: ids as never[] } },
          { filters: { scope: false } },
        );
        const slots = await em.find(
          TrialSlotRow,
          { id: { $in: [...new Set(cs.map((c) => c.slotId))] as never[] } },
          { filters: { scope: false } },
        );
        const slotAt = new Map(slots.map((s) => [s.id as string, s.startsAt]));
        const regs = await registrationStatuses(em, cs);
        const now = new Date();
        const outcomes = cs.flatMap((c) => {
          const at = slotAt.get(c.slotId);
          if (!at) return [];
          const f = candidateFacts(
            c,
            c.registrationId ? regs.get(c.registrationId) : undefined,
            now,
          );
          return [
            {
              candidateId: c.id,
              outcome: f.outcome,
              closedAt: f.closedAt,
              sessionAt: at.toISOString(),
              consentValid: f.consentValid,
              consentState: f.consentState,
            },
          ];
        });
        const found = new Set(outcomes.map((o) => o.candidateId));
        return { outcomes, missing: ids.filter((id) => !found.has(id)) };
      });
    }),
);
