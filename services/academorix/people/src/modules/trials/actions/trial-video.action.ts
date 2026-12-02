import {
  guardianDecides,
  PAPER_FORM_ATTESTATION_VERSION,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
  trialVideoOutcome,
  trialVideoConsentGiverError,
  type TrialVideoConsentState,
  type TrialVideoOutcome,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { config, documents, files } from "~encore/clients";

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
import type {
  TrialCandidateViewWire,
  TrialVideoConsentWire,
} from "../../people/functions/wire.function";
import {
  recordsVideoConsent,
  trialistConsentState,
  trialistConsentValid,
  trialVideoConsentWire,
} from "../functions/trial-video-consent.function";
import { trialistAgeOn, trialistConsentAgeOn } from "../functions/trialist-age.function";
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

/**
 * R6 (ACA-2584, CTO ruling FIG-88, 28 Nov): the refusal of a guardian's NEW decision on an adult
 * trialist's video consent (yes or no, in the family app or credited to the guardian at the desk).
 * R8: its own code (`people_trial_video_adult_trialist_decides`), not safety's, whose client text
 * points to a Consent Centre a trialist doesn't have; it names no one.
 */
export const ADULT_TRIALIST_DECIDES = "From 18 a trialist decides their own trial video consent.";

/**
 * R8 (ACA-2584, nit 1): from 18 a paper yes at the desk must be the trialist's own signed form
 * (`givenBy: "trialist"`); anything else ("", "guardian", "paper_form", …) is refused, fail closed.
 */
export const ADULT_TRIALIST_SIGNS_OWN_FORM =
  "From 18 only the trialist's own signed form can be put on file.";

/**
 * R6: refuse a decision credited to the guardian for a trialist of 18 or more, before anything is
 * written or published (so nothing is purged). An unknown age is a child's (`guardianDecides`).
 */
function refuseGuardianDecisionForAdultTrialist(dateOfBirth: string, now: Date): void {
  if (!guardianDecides(trialistAgeOn(dateOfBirth, now)))
    throw coded.failedPrecondition(
      "people_trial_video_adult_trialist_decides",
      ADULT_TRIALIST_DECIDES,
    );
}

/**
 * R6 (ACA-2584; twin of main hotfix #4, 2a494e4a73): a yes is never taken for a trialist whose birth
 * date can't be read: who gives it (the guardian or the trialist) can't be told, so neither fits
 * (`trialVideoConsentGiverError` on `trialistConsentAgeOn`, fails closed). Refused before anything
 * is written or published. A refusal still goes through (it only protects the trialist).
 */
function refuseYesForUnreadableTrialistAge(granted: boolean, dateOfBirth: string, now: Date): void {
  if (!granted) return;
  const age = trialistConsentAgeOn(dateOfBirth, now);
  if (Number.isFinite(age)) return;
  // The giver rule's own words for an unreadable age ("... date of birth can't be read ...").
  const why = trialVideoConsentGiverError("guardian", age);
  if (why) throw coded.invalidArgument("people_consent_giver_invalid_input", why);
}

async function requireTrialDayOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: "video.trialDay" }, { authData: a })).on;
  if (!on) throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
}

interface RecordTrialVideoConsentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  candidateId: string;
  granted: boolean;
  /**
   * A refusal: who refused (guardian | trialist). A yes is only a paper form on file (ACA-2584,
   * CTO ruling, FIG-88: staff never record the family's consent as theirs): under 18 this is
   * ignored for it; from 18 it must be "trialist", the trialist's own signed form (R8,
   * `people_trial_video_adult_signs_own_form` otherwise). R6: from 18 "guardian" is refused for
   * either (`people_trial_video_adult_trialist_decides`).
   */
  givenBy: string;
  /** Ignored since ACA-2584: a paper form carries the academy's own form version instead. */
  textVersion?: string;
  /**
   * A yes: the guardian's (or the adult trialist's) signed paper form — the scan (the caller's own
   * clean `consent_paper_form` upload) and the academy's consent form version signed.
   */
  paperForm?: { fileId: string; formTemplateId: string; formVersion: number } | null;
  /** The staff attestation was ticked, against PAPER_FORM_ATTESTATION_VERSION. */
  attest?: boolean;
  attestationVersion?: string;
}

/**
 * `recordTrialVideoConsent` — staff put the family's SIGNED PAPER FORM on file (a yes), or record a
 * refusal or withdrawal the family made. ACA-2584 (CTO ruling, FIG-88): staff can never record the
 * consent as if the guardian (or the trialist) gave it, so a yes needs the scan, the academy's
 * consent form version and the attestation (`people_trial_video_paper_form_required`) and is stored
 * as `paper_form` ("Paper form on file", valid for the feature); the guardian confirms or
 * withdraws it themself (`setMyTrialVideoConsent`). Once the guardian answered in the family app,
 * staff can't put paper over it (`people_trial_video_decided_by_guardian`, as safety refuses it).
 * R8 (D1): from 18 the trialist decides. A desk decision credited to the trialist (their own
 * refusal, or their own signed form, which a paper yes from 18 must be) is theirs: the guardian's
 * answers from the trialist's childhood neither block it nor are carried over onto it, so it takes
 * effect (an own yes is valid, an own no is recorded as the trialist's).
 * A refusal is always accepted and publishes `trial-video-consent-changed` (video-analysis deletes
 * the trialist's clips and stats). Audited as `trial_booking.saved` with ids, the form version and
 * the decision only. The record and its audit commit first; the scan is bound to the trialist's
 * record only after that, and a retry with the same scan finds its own paper form and only binds
 * the scan (no second record or audit), so a failure never burns the upload.
 */
export const recordTrialVideoConsent = api(
  {
    expose: true,
    sensitive: true,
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
      const paper = req.granted ? paperFormOf(req) : null;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordTrialVideoConsent",
          key: req.idempotencyKey,
        },
        async () => {
          if (paper) {
            const form = await documents.consentFormVersion({
              templateId: paper.formTemplateId,
              version: paper.formVersion,
            });
            if (!form.found) throw paperFormRequired();
          }
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { c, s, t } = await candidateOr404(em, reach, req.candidateId);
            if (!recordsVideoConsent(a, t))
              throw coded.permissionDenied(
                "people_your_role_cant_record_trials_video_consent",
                "your role can't record the trial's video consent",
              );
            const now = new Date();
            // R6 (main hotfix #4): no yes for a trialist whose age can't be read (fails closed).
            refuseYesForUnreadableTrialistAge(req.granted, c.child.dateOfBirth, now);
            // R6: from 18 nothing at the desk is credited to the guardian: a refusal (or a paper
            // form) said to be the guardian's is refused before anything is written or published,
            // so the adult's clips are never purged on it. The trialist's own refusal, and their
            // own signed form, still go through.
            if (req.givenBy === "guardian")
              refuseGuardianDecisionForAdultTrialist(c.child.dateOfBirth, now);
            const adult = !guardianDecides(trialistAgeOn(c.child.dateOfBirth, now));
            // R8 (nit 1): from 18 a paper yes is the trialist's own signed form or nothing.
            if (paper && adult && req.givenBy !== "trialist")
              throw coded.invalidArgument(
                "people_trial_video_adult_signs_own_form",
                ADULT_TRIALIST_SIGNS_OWN_FORM,
              );
            // R8 (D1): from 18 a decision credited to the trialist is their own. The guardian's
            // answers from the trialist's childhood (a no kept on the record, their own yes in the
            // app) neither block it nor are carried over onto it.
            const adultOwn = adult && req.givenBy === "trialist";
            const prior = c.videoConsent ?? null;
            // A retry after the scan failed to bind: the paper form and its audit are committed,
            // so only the scan is bound below (the upload is not burned).
            if (
              paper &&
              prior?.givenBy === "paper_form" &&
              prior.paperForm?.fileId === paper.fileId &&
              prior.paperForm.attestedByUserId === a.userID
            )
              return { c, resumed: true, view: candidateView(a, c, s, t, now) };
            // CTO rules R1/R2 (ACA-2584): the guardian's own no in the family app stands over
            // paper and the desk, whatever their dates. It is kept on every later staff write;
            // a paper form after it is stored as received, waiting for the guardian to confirm
            // (`trialVideoPaperPending`), and video stays off.
            const refusal = adultOwn
              ? null
              : await guardianRefusalOf(em, c.registrationId ?? null, prior);
            const ownYes =
              !adultOwn &&
              refusal === null &&
              prior?.granted === true &&
              (await decidedByGuardian(em, c.registrationId ?? null, prior));
            // Over the guardian's own yes there is nothing to add.
            if (paper && ownYes)
              throw coded.failedPrecondition(
                "people_trial_video_decided_by_guardian",
                "The guardian has answered this consent in the app. Only they can change it.",
              );
            // D3: a desk refusal over the guardian's own no changes nothing: the guardian's
            // decision (and who made it) stays the record. Not from 18 for the trialist's own
            // refusal (R8): `refusal` is null then, so theirs is recorded.
            if (!paper && refusal !== null && prior?.granted === false)
              return { c, resumed: true, view: candidateView(a, c, s, t, now) };
            if (!paper) {
              const giver = trialVideoConsentGiverError(
                req.givenBy,
                trialistAgeOn(c.child.dateOfBirth, now),
              );
              if (giver && !["guardian", "trialist"].includes(req.givenBy))
                throw withCode(
                  APIError.invalidArgument(giver).withDetails({
                    fields: [{ field: "givenBy", message: giver }],
                  }),
                  "people_consent_giver_invalid_input",
                );
            }
            const kept = refusal ? { guardianRefusal: refusal } : {};
            c.videoConsent = paper
              ? {
                  granted: true,
                  givenBy: "paper_form",
                  recordedByUserId: a.userID,
                  recordedAt: now.toISOString(),
                  textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
                  paperForm: {
                    fileId: paper.fileId,
                    formTemplateId: paper.formTemplateId,
                    formVersion: paper.formVersion,
                    attestedByUserId: a.userID,
                    attestedAt: now.toISOString(),
                    attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
                    // R8: whose form it is (from 18 only the trialist's own reaches here).
                    signedBy: adultOwn ? "trialist" : "guardian",
                  },
                  ...kept,
                }
              : {
                  granted: false,
                  givenBy: req.givenBy === "trialist" ? "trialist" : "guardian",
                  recordedByUserId: a.userID,
                  recordedAt: now.toISOString(),
                  textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
                  ...kept,
                };
            c.updatedAt = now;
            await em.flush();
            // Audited with the record, before it commits (as safety records a paper form).
            await recordAudit(a, a.tenantID, {
              action: "trial_booking.saved",
              scopePath: t.scopePath,
              target: auditTarget(c, t),
              changes: [
                {
                  field: "videoConsent",
                  before: prior ? { granted: prior.granted, givenBy: prior.givenBy } : null,
                  after: paper
                    ? {
                        granted: true,
                        givenBy: "paper_form",
                        fileId: paper.fileId,
                        formTemplateId: paper.formTemplateId,
                        formVersion: paper.formVersion,
                        attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
                        signedBy: adultOwn ? "trialist" : "guardian",
                        pendingGuardianConfirmation: refusal !== null,
                      }
                    : { granted: false, givenBy: c.videoConsent?.givenBy ?? null },
                  class: "pii",
                },
              ],
              reason: paper
                ? refusal
                  ? "Trial video paper form received after the guardian's no; waiting for the guardian to confirm"
                  : adultOwn
                    ? "Trial video paper form signed by the adult trialist put on file"
                    : "Trial video paper form put on file"
                : adultOwn
                  ? "Trial video consent refused by the adult trialist"
                  : "Trial video consent refused",
              idempotencyKey: req.idempotencyKey,
            });
            return { c, resumed: false, view: candidateView(a, c, s, t, now) };
          });
          const { c, view } = out;
          // Committed with its audit: now the scan belongs to this trialist's record; no reader is
          // granted (signed per read). A failure here leaves the upload free for the retry.
          if (paper)
            await files.attachFiles({
              fileIds: [paper.fileId],
              ownerId: c.id,
              readers: [],
              purposes: [PAPER_FORM_PURPOSE],
            });
          // A refusal / withdrawal: video-analysis deletes the trialist's clips and stats (a
          // desk refusal over the guardian's own no changed nothing and says nothing again).
          if (!paper && !out.resumed) await publishRefusal(a.tenantID, c);
          return view;
        },
      );
    }),
);

const PAPER_FORM_PURPOSE = "consent_paper_form";

/**
 * Did the guardian answer this trial video consent themself in the family app
 * (`setMyTrialVideoConsent`): the current decision is the guardian's, recorded by the trial
 * request's own guardian account. A refusal the desk recorded for the family is not.
 */
async function decidedByGuardian(
  em: EntityManager,
  registrationId: string | null,
  prior: TrialCandidateEntity["videoConsent"],
): Promise<boolean> {
  if (!prior || prior.givenBy !== "guardian" || !registrationId) return false;
  const reg = await em.findOne(
    RegistrationRow,
    { id: registrationId },
    { filters: { scope: false } },
  );
  return !!reg && reg.guardian.userId === prior.recordedByUserId;
}

/**
 * The guardian's own standing no on this trial record (R1), or null: the one kept on it, or the
 * current decision when it is the guardian's own no in the family app. Carried over every staff
 * write; cleared only by the guardian's own yes (`setMyTrialVideoConsent`).
 */
async function guardianRefusalOf(
  em: EntityManager,
  registrationId: string | null,
  prior: TrialCandidateEntity["videoConsent"],
): Promise<{ userId: string; at: string } | null> {
  if (!prior) return null;
  if (prior.guardianRefusal) return prior.guardianRefusal;
  if (prior.granted || !(await decidedByGuardian(em, registrationId, prior))) return null;
  return { userId: prior.recordedByUserId, at: prior.recordedAt };
}

function paperFormRequired() {
  return coded.invalidArgument(
    "people_trial_video_paper_form_required",
    "Upload the signed paper form, choose its form version and confirm you hold it.",
  );
}

/** The paper form a staff yes must carry (ACA-2584), checked; anything missing is refused. */
function paperFormOf(req: RecordTrialVideoConsentRequest): {
  fileId: string;
  formTemplateId: string;
  formVersion: number;
} {
  const p = req.paperForm;
  if (!p || req.attest !== true || !Number.isInteger(p.formVersion)) throw paperFormRequired();
  if (req.attestationVersion !== PAPER_FORM_ATTESTATION_VERSION)
    throw coded.failedPrecondition(
      "safety_paper_form_attestation_changed",
      "The confirmation wording changed. Reload, read it and confirm again.",
    );
  fromPublicId("file", p.fileId);
  fromPublicId("documentTemplate", p.formTemplateId);
  return { fileId: p.fileId, formTemplateId: p.formTemplateId, formVersion: p.formVersion };
}

async function publishRefusal(tenantId: string, c: TrialCandidateEntity): Promise<void> {
  await trialVideoConsentChanged.publish({
    version: 1,
    tenantId,
    candidateId: c.id,
    slotId: c.slotId,
    granted: false,
    occurredAt: new Date().toISOString(),
  });
}

interface SetMyTrialVideoConsentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  candidateId: string;
  granted: boolean;
  /** The consent text version on screen (TRIAL_VIDEO_CONSENT_TEXT_VERSION); a yes needs it. */
  textVersion?: string;
}

/**
 * `setMyTrialVideoConsent` (ACA-2584) — the guardian who made the trial request answers the
 * trial video consent themself, in the family app: a yes CONFIRMS a paper form on file (it becomes
 * their own decision, against the current consent text) or gives it fresh; a no refuses or
 * withdraws it at once (video-analysis deletes the trialist's clips and stats). Only the request's
 * own guardian account (`registrations.guardian.userId`); anyone else answers not_found. Trials
 * with no guardian account keep the paper form as it is. R6: from 18 the trialist decides, so the
 * guardian's yes and no are both refused (`people_trial_video_adult_trialist_decides`) and nothing
 * is purged.
 */
export const setMyTrialVideoConsent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/video-consent/mine",
  },
  async (req: SetMyTrialVideoConsentRequest): Promise<TrialVideoConsentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrialDayOn(a);
      fromPublicId("trialCandidate", req.candidateId);
      if (typeof req.granted !== "boolean")
        throw coded.invalidArgument(
          "people_say_whether_consent_was_given",
          "Say whether the consent was given",
        );
      if (req.granted && req.textVersion !== TRIAL_VIDEO_CONSENT_TEXT_VERSION)
        throw coded.failedPrecondition(
          "people_consent_text_changed_reload_show_current_text",
          "The consent text changed. Reload, show the current text and record the answer again",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setMyTrialVideoConsent",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await em.findOne(
              TrialCandidateRow,
              { id: req.candidateId },
              { filters: { scope: false } },
            );
            const reg = c?.registrationId
              ? await em.findOne(
                  RegistrationRow,
                  { id: c.registrationId },
                  { filters: { scope: false } },
                )
              : null;
            if (!c || !reg || reg.guardian.userId !== a.userID)
              throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
            // A child's consent is the guardian's; from 18 the trialist gives their own (R6): the
            // guardian's yes AND no are refused before anything is written or published, so a
            // guardian's no never purges an adult trialist's clips.
            refuseGuardianDecisionForAdultTrialist(c.child.dateOfBirth, now);
            // R6 (main hotfix #4): no yes for a trialist whose age can't be read (fails closed).
            refuseYesForUnreadableTrialistAge(req.granted, c.child.dateOfBirth, now);
            const before = c.videoConsent ?? null;
            // R1: the guardian's own no is kept on the record over any later staff write; their
            // own yes (confirming a paper form, a pending one included, R2) clears it.
            c.videoConsent = {
              granted: req.granted,
              givenBy: "guardian",
              recordedByUserId: a.userID,
              recordedAt: now.toISOString(),
              textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
              ...(req.granted
                ? {}
                : { guardianRefusal: { userId: a.userID, at: now.toISOString() } }),
            };
            c.updatedAt = now;
            await em.flush();
            return { c, before, scopePath: String(c.scopePath) };
          });
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: out.scopePath,
            target: { type: "trial_booking", id: out.c.id, label: null },
            changes: [
              {
                field: "videoConsent",
                before: out.before
                  ? { granted: out.before.granted, givenBy: out.before.givenBy }
                  : null,
                after: {
                  granted: req.granted,
                  givenBy: "guardian",
                  textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
                },
                class: "pii",
              },
            ],
            reason: req.granted
              ? "Trial video consent confirmed by the guardian"
              : "Trial video consent withdrawn by the guardian",
            idempotencyKey: req.idempotencyKey,
          });
          if (!req.granted) await publishRefusal(a.tenantID, out.c);
          const wire = trialVideoConsentWire(out.c, now);
          if (!wire) throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
          return wire;
        },
      );
    }),
);

/** One trialist on the caller's own trial request, with the trial video consent as it stands. */
export interface MyTrialVideoConsentWire {
  candidateId: string;
  childFirstName: string;
  /** null = never asked; `givenBy: paper_form` = a paper form on file the guardian may confirm. */
  consent: TrialVideoConsentWire | null;
  /**
   * R6: the guardian may answer it (`setMyTrialVideoConsent`): while the trialist is a child; from
   * 18 the trialist decides and the guardian only reads it. The server's answer the app follows.
   */
  canDecide: boolean;
}

/**
 * `myTrialVideoConsents` (ACA-2584) — the trialists on the trial requests the caller made as the
 * guardian, each with the trial video consent as it stands, so the family app can show "Paper form
 * on file" and let the guardian confirm or withdraw it (`setMyTrialVideoConsent`, against
 * `textVersion`). Only the request's own guardian account; ids, the child's first name and the
 * consent only, and whether the guardian may answer it (`canDecide`, false from the trialist's
 * 18th birthday, R6). Flag off: not_found, like every endpoint here.
 */
export const myTrialVideoConsents = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/trials/video-consents/mine",
  },
  async (): Promise<{ items: MyTrialVideoConsentWire[]; textVersion: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrialDayOn(a);
      const now = new Date();
      const items = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<{ id: string }[]>(
          `SELECT c.id FROM trial_candidates c
             JOIN registrations r ON r.id = c.registration_id AND r.tenant_id = c.tenant_id
            WHERE c.tenant_id = ?::uuid AND r.guardian->>'userId' = ?
            ORDER BY c.invited_at DESC
            LIMIT 50`,
          [fromPublicId("tenant", a.tenantID), a.userID],
        );
        if (!rows.length) return [];
        const ids = rows.map((r) => toPublicId("trialCandidate", r.id));
        const cs = await em.find(
          TrialCandidateRow,
          { id: { $in: ids } },
          { filters: { scope: false }, orderBy: { invitedAt: "desc" } },
        );
        return cs.map((c) => ({
          candidateId: c.id,
          childFirstName: c.child.firstName,
          consent: trialVideoConsentWire(c, now),
          canDecide: guardianDecides(trialistAgeOn(c.child.dateOfBirth, now)),
        }));
      });
      return { items, textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION };
    }),
);

/**
 * `trialVideoPaperFormFileUrl` (ACA-2584) — a 5-minute link to the scan of the signed trial video
 * paper form: the request's own guardian (it is their form), or staff who may put the form on file
 * at the trial's team. Anyone else, a legacy record with no scan, or no paper form answers
 * not_found.
 */
export const trialVideoPaperFormFileUrl = api(
  {
    expose: true,
    auth: true,
    sensitive: true, // a signed link to a scan with a child's name and a guardian's signature
    method: "GET",
    path: "/people/trials/candidates/:candidateId/video-consent/paper-form/file",
  },
  async ({ candidateId }: { candidateId: string }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireTrialDayOn(a);
      fromPublicId("trialCandidate", candidateId);
      const ref = await withTenant(await getOrm(), a, async (em) => {
        const c = await em.findOne(
          TrialCandidateRow,
          { id: candidateId },
          { filters: { scope: false } },
        );
        if (!c) throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
        const reg = c.registrationId
          ? await em.findOne(
              RegistrationRow,
              { id: c.registrationId },
              { filters: { scope: false } },
            )
          : null;
        const t = await em.findOne(TeamRefRow, { id: c.teamId }, { filters: { scope: false } });
        const mayRead =
          reg?.guardian.userId === a.userID || (t !== null && recordsVideoConsent(a, t));
        const v = c.videoConsent;
        const scan = v?.givenBy === "paper_form" ? (v.paperForm?.fileId ?? null) : null;
        if (!mayRead || !scan) throw coded.notFound("people_trial_video_not_found", NOT_FOUND);
        return { scan, ownerId: c.id };
      });
      return files.ownedFileUrl({
        fileId: ref.scan,
        ownerId: ref.ownerId,
        purpose: PAPER_FORM_PURPOSE,
      });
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
    age: trialistAgeOn(c.child.dateOfBirth, now),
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
