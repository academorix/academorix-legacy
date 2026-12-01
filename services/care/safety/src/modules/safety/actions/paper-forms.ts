import {
  CONSENT_CENTER_KINDS,
  LEGACY_UNATTRIBUTED_ATTESTATION,
  PAPER_FORM_ATTESTATION_VERSION,
  confirmsPaper,
  consentInForceWindow,
  consentTextVersion,
  isConsentCenterKind,
  isPaperFormKind,
  ownLatestDecision,
  type ConsentCenterKind,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { documents, files } from "~encore/clients";

import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { readOnlyError } from "../../../../../../platform/service-kit/read-only";
import { recordAudit } from "../../../../../../platform/files/src/modules/files/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { consentChangeDetails } from "../functions/consent-audit";
import { unversionedPhotoPolicy } from "../../safety_admin/services/consent-policy.service";
import {
  athleteOr404,
  consoleCovers,
  isAthleteOwnLogin,
  isGuardianOf,
  refuseGuardianDecisionForAdult,
  rememberTenant,
  selfAthleteOf,
  type Caller,
  type Em,
} from "../../read_model/services/core.service";
import { AthleteRow, ConsentRow, PaperFormRow } from "../../../database/entities/entities";
import { announceConsent } from "../../family_safety/actions/family.action";
import { getOrm } from "../../../database/orm";
import {
  consentEntries,
  consentSet,
  latestConsent,
  paperFormRef,
} from "../../read_model/functions/views.function";
import type { ConsentSetWire, PaperFormRecordedWire } from "../functions/wire.function";
import { callerName } from "../functions/caller-name";

/*
 * ACA-2584 (CTO ruling, 28 Nov 2026, FIG-88): staff can NEVER record a consent as if the guardian
 * gave it. The one thing staff may do is put the guardian's SIGNED PAPER FORM on file, for photo,
 * medical sharing, emergency treatment and transport only (PAPER_FORM_KINDS):
 *
 * - the scan is a private `consent_paper_form` file the staff member uploaded (attached to this
 *   record for good, never readable through `downloadUrl` by anyone but the uploader);
 * - the academy's consent form and the version signed (a documents template of kind `consent`);
 * - the staff attestation ("I hold the guardian's signed paper form …",
 *   PAPER_FORM_ATTESTATION_VERSION), with who and when.
 *
 * The Consent Centre row it writes says `basis: 'paper'` with the STAFF member as `by_user`; it is
 * never a guardian row. It shows as "Paper form on file" everywhere, counts for the consent-gated
 * features (the ruling makes paper count as on file) and is reported apart from the guardian's own
 * yes. The guardian sees it in the Consent Centre and confirms it (`setConsent` yes: their own row)
 * or withdraws it (`setConsent` no: effective at once). CTO rules (binding): a guardian's own "no"
 * or withdrawal always wins over paper (R1); paper received after it is STORED as "received,
 * waiting for the guardian to confirm" (`pendingPaper`, R2) and turns nothing on until that guardian
 * confirms it in the app. Over a guardian's own yes there is nothing to add
 * (`safety_consent_decided_by_guardian`). Marketing, AI and every other kind are never on paper
 * (`safety_consent_kind_not_on_paper`). R6 (CTO ruling, 28 Nov): from 18 the athlete decides every
 * kind themself, so a guardian's paper form for an adult athlete is refused
 * (`safety_adult_decides_consent`); the answer from their childhood stands until they answer.
 *
 * Who: `guardians.manage` at the athlete's node (the staff who managed guardian links); anyone else
 * gets not_found. The audit records ids, the kind and the form version only, never the form.
 *
 * Order: the record and its audit commit first; the scan is bound to the record (`attachFiles`)
 * only after that, so a failure never burns the upload on a record that doesn't exist. A retry
 * with the same scan finds the record it made and only binds the scan (no second record, no second
 * audit); the same scan can't back another child's or another kind's form
 * (`safety_paper_form_file_in_use`).
 */

export const PAPER_FORM_PURPOSE = "consent_paper_form";

/** Staff who may put a paper form on file for this athlete (and read one back). */
function recordsPaper(a: Caller, scopePath: string): boolean {
  return can(a, "guardians.manage", scopePath);
}

interface RecordPaperFormRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  /** photo | medical_sharing | emergency_treatment | transport */
  kind: string;
  /** The scan: the caller's own clean upload of purpose `consent_paper_form`. */
  fileId: string;
  /** The academy's consent form (documents template of kind `consent`) and the version signed. */
  formTemplateId: string;
  formVersion: number;
  /** The staff attestation was ticked … */
  attest: boolean;
  /** … against this wording (PAPER_FORM_ATTESTATION_VERSION). */
  attestationVersion: string;
}

export const recordPaperConsentForm = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/admin/consents/:athleteId/paper-forms",
  },
  async (req: RecordPaperFormRequest): Promise<PaperFormRecordedWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      if (!isPaperFormKind(req.kind))
        throw coded.invalidArgument(
          "safety_consent_kind_not_on_paper",
          "Only photo, medical sharing, emergency treatment and transport consent can be put on file from a paper form.",
        );
      const kind: ConsentCenterKind = req.kind;
      // A read-only academy keeps the one child-safety grant, as `setConsent` does.
      if (a.tenantReadOnly === true && !READ_ONLY_GRANTABLE_KINDS.has(kind)) throw readOnlyError();
      if (req.attest !== true)
        throw coded.invalidArgument(
          "safety_paper_form_attestation_required",
          "Confirm that you hold the guardian's signed paper form.",
        );
      if (req.attestationVersion !== PAPER_FORM_ATTESTATION_VERSION)
        throw coded.failedPrecondition(
          "safety_paper_form_attestation_changed",
          "The confirmation wording changed. Reload, read it and confirm again.",
        );
      fromPublicId("file", req.fileId);
      fromPublicId("documentTemplate", req.formTemplateId);
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordPaperConsentForm",
          key: req.idempotencyKey,
        },
        async () => {
          const form = await documents.consentFormVersion({
            templateId: req.formTemplateId,
            version: req.formVersion,
          });
          if (!form.found)
            throw coded.invalidArgument(
              "safety_paper_form_template_not_found",
              "Choose the academy's consent form and the version the guardian signed.",
            );
          const policy = await unversionedPhotoPolicy(a.tenantID);
          // Committed before the write's transaction opens (core.ts `rememberTenant`).
          await rememberTenant(a.tenantID);
          const recorded = await withTenant(await getOrm(), a, async (em) => {
            const x = await em.findOne(AthleteRow, { id: req.athleteId });
            // Outside the caller's reach is indistinguishable from an unknown child.
            if (!x || !recordsPaper(a, x.scopePath))
              throw coded.notFound("safety_athlete_not_found", "athlete not found");
            // A retry after the scan failed to bind: the record and its audit are already
            // committed, so only the scan is bound below (the upload is not burned).
            const prior = await em.findOne(PaperFormRow, { fileId: req.fileId });
            if (prior) {
              if (
                prior.athleteId !== x.id ||
                prior.kind !== kind ||
                prior.attestedBy !== a.userID ||
                prior.source !== "upload"
              )
                throw coded.failedPrecondition(
                  "safety_paper_form_file_in_use",
                  "This scan is already on file for another consent. Upload the signed form for this one.",
                );
              return {
                athleteId: x.id,
                kind,
                paperForm: paperFormRef(prior),
                current: consentSet(await consentEntries(em, [x.id]), x.id, x, policy),
              };
            }
            // R6: a guardian's form decides nothing for an athlete of 18 or over.
            refuseGuardianDecisionForAdult(x);
            // Hotfix #6 (ACA-2584): filing a form is deciding. A staff member who is this
            // athlete's own login (an athlete who also works here) never files one for their own
            // record: as for any record outside their reach, not_found and nothing on file. People
            // not answering refuses too (fails closed).
            if (await isAthleteOwnLogin(a, x))
              throw coded.notFound("safety_athlete_not_found", "athlete not found");
            const entries = await consentEntries(em, [x.id]);
            const latest = latestConsent(entries, x.id, kind);
            const own = latest !== null && (latest.basis ?? "person") === "person";
            if (own && latest.granted)
              throw coded.failedPrecondition(
                "safety_consent_decided_by_guardian",
                "The guardian has answered this consent in the app. Only they can change it.",
              );
            // R2: after a guardian's own no (a withdrawal included) the form is kept as received,
            // waiting for that guardian to confirm; the no stands (`standingDecision`, R1).
            const pending = own && !latest.granted;
            const now = new Date();
            const paperFormId = newPublicId("consentPaperForm");
            const paper = em.create(PaperFormRow, {
              id: paperFormId,
              tenantId: a.tenantID,
              athleteId: x.id,
              kind,
              source: "upload",
              fileId: req.fileId,
              formTemplateId: req.formTemplateId,
              formVersion: req.formVersion,
              attestedBy: a.userID,
              attestedByName: await callerName(a),
              attestedAt: now,
              attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
              createdAt: now,
            });
            em.create(ConsentRow, {
              id: newPublicId("consentEntry"),
              tenantId: a.tenantID,
              athleteId: x.id,
              kind,
              granted: true,
              byUser: a.userID,
              byName: await callerName(a),
              at: now,
              note: null,
              textVersion: null,
              basis: "paper",
              paperFormId,
              sourceRef: null,
            });
            await em.flush();
            await recordAudit(a, a.tenantID, {
              action: "consent.paper_form_recorded",
              scopePath: x.scopePath,
              target: { type: "consent", id: x.id, label: kind, athleteId: x.id },
              changes: [
                {
                  field: kind,
                  before: latest?.granted ?? false,
                  after: !pending,
                  class: "internal",
                },
                { field: "basis", after: "paper", class: "public" },
                { field: "pendingGuardianConfirmation", after: pending, class: "public" },
                { field: "paperFormId", after: paperFormId, class: "public" },
                { field: "formTemplateId", after: req.formTemplateId, class: "public" },
                { field: "formVersion", after: req.formVersion, class: "public" },
                { field: "fileId", after: req.fileId, class: "public" },
                {
                  field: "attestationVersion",
                  after: PAPER_FORM_ATTESTATION_VERSION,
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            const all = await consentEntries(em, [x.id]);
            return {
              athleteId: x.id,
              kind,
              paperForm: paperFormRef(paper),
              current: consentSet(all, x.id, x, policy),
            };
          });
          // Committed with its audit: now the scan belongs to this record for good; no reader is
          // granted (signed per read). A failure here leaves the upload free for the retry.
          await files.attachFiles({
            fileIds: [req.fileId],
            ownerId: recorded.paperForm.id,
            readers: [],
            purposes: [PAPER_FORM_PURPOSE],
          });
          return recorded;
        },
      );
      // After the commit, the consumers follow (the feature gates read paper as on file).
      await announceConsent(a.tenantID, out.athleteId, out.kind, out.current);
      return out;
    }),
);

/**
 * A 5-minute link to a paper form's scan: the child's guardians (it is their form), or staff who
 * may put paper forms on file for the child. Anyone else, a legacy record with no scan, or a
 * record of another child answers not_found.
 */
export const paperFormFileUrl = api(
  {
    expose: true,
    auth: true,
    sensitive: true, // a signed link to a scan with a child's name and a guardian's signature
    method: "GET",
    path: "/safety/consents/:athleteId/paper-forms/:paperFormId/file",
  },
  async ({
    athleteId,
    paperFormId,
  }: {
    athleteId: string;
    paperFormId: string;
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", athleteId);
      fromPublicId("consentPaperForm", paperFormId);
      const fileId = await withTenant(await getOrm(), a, async (em) => {
        const x = await athleteOr404(em, athleteId);
        if (!(await mayReadPaper(em, a, x.id, x.scopePath)))
          throw coded.notFound("safety_paper_form_not_found", "Paper form not found.");
        const f = await em.findOne(PaperFormRow, { id: paperFormId, athleteId: x.id });
        if (!f?.fileId)
          throw coded.notFound("safety_paper_form_not_found", "Paper form not found.");
        return f.fileId;
      });
      return files.ownedFileUrl({ fileId, ownerId: paperFormId, purpose: PAPER_FORM_PURPOSE });
    }),
);

async function mayReadPaper(
  em: Em,
  a: Caller,
  athleteId: string,
  scopePath: string,
): Promise<boolean> {
  if (await isGuardianOf(em, a.userID, athleteId)) return true;
  if ((await selfAthleteOf(em, a.userID)) === athleteId) return true;
  return consoleCovers(a, scopePath) && recordsPaper(a, scopePath);
}

// --- legacy import (people's staff-recorded consents, guest visits) --------------------------------

/** One decision people recorded before the ruling, as people exports it (ids and times only). */
export interface LegacyConsentRow {
  /** Unique per migrated decision (people link + kind + time); makes the import idempotent. */
  sourceRef: string;
  athleteId: string;
  /** The Consent Centre kind: photo | emergency_treatment | transport. */
  kind: string;
  granted: boolean;
  at: string;
  /**
   * Who recorded it in people: the guardian themself (`person`) or anyone else (`paper_legacy`);
   * null for a tick with no recorder (always `paper_legacy`: the hand-over is its attester).
   */
  byUserId: string | null;
  byName: string;
  basis: "person" | "paper_legacy";
  /** legacy_people_link | legacy_guest */
  source: string;
}

/**
 * Internal (people's one-off export, as the academy's system caller): bring the consents people
 * kept before the ruling into the Consent Centre WITHOUT inventing a guardian signer. A guardian's
 * own decision comes over as theirs (`person`, its original time). Anything staff recorded comes
 * over as `paper_legacy`: a paper form record with no file and no form (`legacy_people_link` /
 * `legacy_guest`), the recorder as the attester, flagged for the guardian to confirm. CTO ruling
 * (1) (ACA-2584 r8): a row dated on or after the athlete's 18th birthday (a guardian's or staff's)
 * is still imported and kept in the history, but it is never counted: the reader marks it
 * `recordedAfterAdult` from the athlete's date of birth (`consentEntries`). A legacy
 * photo yes is read like an unversioned photo yes (asked again, ACA-1883), never longer.
 * Idempotent (`source_ref`); an athlete safety doesn't know yet is skipped (people retries).
 */
export const importLegacyConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/consents/legacy-import" },
  async (req: {
    rows: LegacyConsentRow[];
  }): Promise<{
    imported: number;
    skipped: number;
    missingAthletes: number;
    /** The current answer per athlete and kind in the request that safety knows (R5). */
    states: (ConsentStateOut & { athleteId: string })[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const rows = (req.rows ?? []).slice(0, 1000);
      for (const r of rows) {
        fromPublicId("athlete", r.athleteId);
        if (r.byUserId !== null) fromPublicId("user", r.byUserId);
      }
      const touched = new Map<string, Set<string>>();
      const resolvedAt = new Date().toISOString();
      // Committed before the write's transaction opens (core.ts `rememberTenant`).
      await rememberTenant(a.tenantID);
      const counts = await withTenant(await getOrm(), a, async (em) => {
        const known = new Set(
          (
            await em.find(AthleteRow, { id: { $in: [...new Set(rows.map((r) => r.athleteId))] } })
          ).map((x) => x.id),
        );
        const done = new Set(
          (await em.find(ConsentRow, { sourceRef: { $in: rows.map((r) => r.sourceRef) } })).flatMap(
            (r) => (r.sourceRef ? [r.sourceRef] : []),
          ),
        );
        let imported = 0;
        let skipped = 0;
        let missingAthletes = 0;
        for (const r of rows) {
          // An unattributed decision is never anyone's own: only ever legacy paper.
          const valid =
            isConsentCenterKind(r.kind) &&
            (r.basis === "person" ? r.byUserId !== null : isPaperFormKind(r.kind)) &&
            !Number.isNaN(Date.parse(r.at)) &&
            (r.source === "legacy_people_link" || r.source === "legacy_guest");
          if (!valid || done.has(r.sourceRef)) {
            skipped++;
            continue;
          }
          if (!known.has(r.athleteId)) {
            missingAthletes++;
            continue;
          }
          // Never later than now: a future-dated legacy row would otherwise outrank every
          // decision made after the hand-over (the latest wins, and it orders announcements).
          const at = new Date(Math.min(Date.parse(r.at), Date.now()));
          const by = r.byUserId ?? a.userID;
          const byName = r.byUserId === null ? UNATTRIBUTED_NAME : r.byName;
          // Defence in depth: a YES comes over as a person's own only when safety itself knows
          // that person as the athlete's guardian; otherwise it is legacy paper (never dropped,
          // never anyone's own). A NO stays protective (D-B): people marks a decision `person`
          // only when the link's own user recorded it, so a no from a guardian safety doesn't know
          // yet (its sync is behind) comes over as that guardian's own no, attributed to the link's
          // user. It is never a grant, it stands over paper (R1), only that guardian lifts it by
          // saying yes themself, and holding it back would stall the academy's whole hand-over.
          const ownBy = r.basis === "person" ? r.byUserId : null;
          const basis =
            ownBy !== null && (!r.granted || (await isGuardianOf(em, ownBy, r.athleteId)))
              ? "person"
              : "paper_legacy";
          if (basis === "paper_legacy" && !isPaperFormKind(r.kind)) {
            skipped++;
            continue;
          }
          const paperFormId = basis === "paper_legacy" ? newPublicId("consentPaperForm") : null;
          if (paperFormId)
            em.create(PaperFormRow, {
              id: paperFormId,
              tenantId: a.tenantID,
              athleteId: r.athleteId,
              kind: r.kind,
              source: r.source,
              fileId: null,
              formTemplateId: null,
              formVersion: null,
              attestedBy: by,
              attestedByName: byName,
              attestedAt: at,
              // R4: a tick nobody's name was recorded with reads "Recorded by the academy, not
              // confirmed" and is never counted.
              attestationVersion: r.byUserId === null ? LEGACY_UNATTRIBUTED_ATTESTATION : "legacy",
              createdAt: new Date(),
            });
          em.create(ConsentRow, {
            id: newPublicId("consentEntry"),
            tenantId: a.tenantID,
            athleteId: r.athleteId,
            kind: r.kind,
            granted: r.granted,
            byUser: by,
            byName,
            at,
            note: null,
            textVersion: null,
            basis,
            paperFormId,
            sourceRef: r.sourceRef,
          });
          done.add(r.sourceRef);
          const kinds = touched.get(r.athleteId) ?? new Set<string>();
          kinds.add(r.kind);
          touched.set(r.athleteId, kinds);
          imported++;
        }
        await em.flush();
        if (imported > 0)
          await recordAudit(a, a.tenantID, {
            action: "consent.legacy_migrated",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "consent", id: a.tenantID, label: "Legacy consents" },
            changes: [
              { field: "imported", after: imported, class: "public" },
              {
                field: "paperLegacy",
                after: rows.filter((r) => r.basis === "paper_legacy").length,
                class: "public",
              },
            ],
          });
        return { imported, skipped, missingAthletes };
      });
      // The answer as safety reads it now (re-ask and grace included, R5) for every athlete and
      // kind in the request, so people's hand-over mirrors THIS, never its own raw rows (D1/D2):
      // re-sent on a re-run, it is the same answer (a lapsed yes stays a no). The consumers are
      // told only about what this call changed.
      const policy = await unversionedPhotoPolicy(a.tenantID);
      const asked = new Map<string, Set<ConsentCenterKind>>();
      for (const r of rows) {
        if (!isConsentCenterKind(r.kind)) continue;
        const kinds = asked.get(r.athleteId) ?? new Set<ConsentCenterKind>();
        kinds.add(r.kind);
        asked.set(r.athleteId, kinds);
      }
      const current = await withTenant(await getOrm(), a, async (em) => {
        const ids = [...asked.keys()];
        const entries = await consentEntries(em, ids);
        const xs = await em.find(AthleteRow, { id: { $in: ids } });
        return xs.map((x) => ({
          id: x.id,
          set: consentSet(entries, x.id, x, policy),
          by: (kind: ConsentCenterKind) => latestConsent(entries, x.id, kind)?.by ?? null,
        }));
      });
      for (const c of current)
        for (const kind of touched.get(c.id) ?? [])
          await announceConsent(a.tenantID, c.id, kind, c.set, resolvedAt);
      const states = current.flatMap((c) =>
        [...(asked.get(c.id) ?? [])].flatMap((kind) => {
          const s = c.set[kind];
          if (s.at === null) return [];
          return [{ athleteId: c.id, ...ownState(kind, s, c.by(kind), resolvedAt) }];
        }),
      );
      return { ...counts, states };
    }),
);

/** One kind's answer as consumers keep it (people's mirror): in force, ordered, attributed. */
export interface ConsentStateOut {
  kind: string;
  granted: boolean;
  at: string | null;
  basis: "person" | "paper" | "paper_legacy";
  inForce: boolean;
  inForceUntil: string | null;
  decisionsThrough: string | null;
  resolvedAt: string;
  /** The person whose own decision stands; null for paper, legacy or a decision with no name. */
  byUser: string | null;
  unattributed: boolean;
  pendingPaper: boolean;
}

function ownState(
  kind: ConsentCenterKind,
  s: ConsentSetWire[ConsentCenterKind],
  byUser: string | null,
  resolvedAt: string,
): ConsentStateOut {
  const window = consentInForceWindow(kind, s);
  const basis = s.basis ?? "person";
  return {
    kind,
    granted: s.granted,
    at: s.at,
    basis,
    inForce: window.inForce,
    inForceUntil: window.inForceUntil,
    decisionsThrough: s.decisionsThrough ?? s.at,
    resolvedAt,
    byUser: basis === "person" ? byUser : null,
    unattributed: s.paperForm?.unattributed === true,
    pendingPaper: !!s.pendingPaper,
  };
}

/** The attester shown for a legacy tick nobody's name was recorded with (never the guardian). */
const UNATTRIBUTED_NAME = "Not recorded (legacy)";

// --- the guardian's own answer through people ---------------------------------------------------

/** The kinds people forwards (its photo, medical = emergency treatment, transport). */
const PEOPLE_KINDS: ReadonlySet<string> = new Set<ConsentCenterKind>([
  "photo",
  "emergency_treatment",
  "transport",
]);

/**
 * Internal (people's `setConsents`, ACA-2584): the guardian's OWN decision on photo, emergency
 * treatment or transport, recorded in the Consent Centre as the CALLER's (`by_user` is always the
 * caller; there is no field to name anyone else). people owns guardian links and has checked the
 * caller is an active guardian of the athlete; staff never reach this (people refuses them). The
 * same answer to the same words is not recorded again, except a yes over a paper form on file,
 * which is the guardian confirming it (`confirmsPaper`). Each change is audited; people announces
 * the answer afterwards (`announceConsents`). safety checks for itself that the caller is the
 * athlete's guardian (its own guardian mirror), and refuses an athlete it doesn't know yet: either
 * answers not_found and nothing is recorded. Each state carries the answer in force and when it
 * stops counting on its own, which is what people's mirror keeps. R6 (CTO ruling, 28 Nov): from 18
 * the athlete decides every kind, so a guardian's decision answers `safety_adult_decides_consent`
 * and nothing is recorded.
 */
export const recordOwnConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/consents/own" },
  async (req: {
    athleteId: string;
    decisions: { kind: string; granted: boolean }[];
  }): Promise<{ states: ConsentStateOut[] }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      const decisions = (req.decisions ?? []).filter((d) => PEOPLE_KINDS.has(d.kind));
      if (
        a.tenantReadOnly === true &&
        decisions.some((d) => d.granted && !READ_ONLY_GRANTABLE_KINDS.has(d.kind))
      )
        throw readOnlyError();
      const policy = await unversionedPhotoPolicy(a.tenantID);
      // Committed before the write's transaction opens (core.ts `rememberTenant`).
      await rememberTenant(a.tenantID);
      const set = await withTenant(await getOrm(), a, async (em) => {
        const x = await em.findOne(AthleteRow, { id: req.athleteId });
        // Never on people's word alone: the caller must be this athlete's guardian here too, and
        // the athlete known. Either way not_found, before anything is recorded.
        if (!x || !(await isGuardianOf(em, a.userID, req.athleteId)))
          throw coded.notFound("safety_athlete_not_found", "athlete not found");
        // R6: from 18 the athlete decides every kind; a guardian's new decision is refused.
        if (decisions.length > 0) refuseGuardianDecisionForAdult(x);
        // Hotfix #6 (ACA-2584), as `requireConsentDecider`: the athlete's own login linked as
        // their own guardian decides nothing as a guardian (from 18 R6 above already refused; the
        // athlete decides in their own Consent Centre). Safety's copy of the login, else people;
        // people not answering refuses. not_found, nothing recorded.
        if (decisions.length > 0 && (await isAthleteOwnLogin(a, x)))
          throw coded.notFound("safety_athlete_not_found", "athlete not found");
        const entries = await consentEntries(em, [req.athleteId]);
        const now = new Date();
        for (const d of decisions) {
          const kind = CONSENT_CENTER_KINDS.find((k) => k === d.kind);
          if (!kind) continue;
          const latest = latestConsent(entries, req.athleteId, kind);
          const textVersion = consentTextVersion(kind);
          // R3: compared with the caller's OWN latest decision, never another guardian's.
          const mine = ownLatestDecision(
            entries.filter((e) => e.athleteId === req.athleteId && e.kind === kind),
            a.userID,
            (e) => e.by,
          );
          const same =
            mine !== null &&
            mine.granted === d.granted &&
            (mine.textVersion ?? null) === textVersion;
          if (same && !confirmsPaper(latest)) continue;
          em.create(ConsentRow, {
            id: newPublicId("consentEntry"),
            tenantId: a.tenantID,
            athleteId: req.athleteId,
            kind,
            granted: d.granted,
            byUser: a.userID,
            byName: await callerName(a),
            at: now,
            note: null,
            textVersion,
            basis: "person",
            paperFormId: null,
            sourceRef: null,
          });
          await recordAudit(a, a.tenantID, {
            action: "consent.changed",
            scopePath: x.scopePath,
            target: { type: "consent", id: req.athleteId, label: kind, athleteId: req.athleteId },
            changes: [
              {
                field: kind,
                before: latest?.granted ?? false,
                after: d.granted,
                class: "internal",
              },
              ...consentChangeDetails(latest, textVersion),
            ],
          });
        }
        await em.flush();
        const all = await consentEntries(em, [req.athleteId]);
        // Whose own decision stands per kind (never the caller's name on another guardian's
        // standing no).
        const standingBy = new Map<string, string | null>();
        for (const d of decisions)
          if (isConsentCenterKind(d.kind))
            standingBy.set(d.kind, latestConsent(all, req.athleteId, d.kind)?.by ?? null);
        return { current: consentSet(all, req.athleteId, x, policy), standingBy };
      });
      const resolvedAt = new Date().toISOString();
      // Announced by people once its mirror holds the answer (`announceConsents`), so people's
      // own subscription finds nothing new and the athlete snapshot is published once.
      return {
        states: decisions.flatMap((d) => {
          const kind = CONSENT_CENTER_KINDS.find((k) => k === d.kind);
          if (!kind) return [];
          return [ownState(kind, set.current[kind], set.standingBy.get(kind) ?? null, resolvedAt)];
        }),
      };
    }),
);

/** Grants a read-only academy still takes: the child-safety kinds (lib/read-only.ts SAFETY_ALWAYS). */
export const READ_ONLY_GRANTABLE_KINDS: ReadonlySet<string> = new Set<ConsentCenterKind>([
  "medical_sharing",
  "emergency_treatment",
]);

/**
 * Internal (people's `setConsents`, ACA-2584): announce the current answer for these kinds
 * (`consent-changed`), once people's mirror holds it. Ids, kinds and the answer only.
 */
export const announceConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/consents/announce" },
  async (req: { athleteId: string; kinds: string[] }): Promise<{ announced: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      const kinds = [...new Set(req.kinds ?? [])].filter((k) => PEOPLE_KINDS.has(k));
      const policy = await unversionedPhotoPolicy(a.tenantID);
      const set = await withTenant(await getOrm(), a, async (em) => {
        const x = await em.findOne(AthleteRow, { id: req.athleteId });
        const entries = await consentEntries(em, [req.athleteId]);
        return consentSet(entries, req.athleteId, x ?? undefined, policy);
      });
      let announced = 0;
      for (const kind of kinds)
        if (await announceConsent(a.tenantID, req.athleteId, kind, set)) announced++;
      return { announced };
    }),
);
