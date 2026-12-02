import {
  trialVideoConsentState,
  trialVideoConsentValid,
  trialVideoPaperPending,
  type TrialVideoConsentState,
} from "@academorix/domain";

import { can } from "#lib/authz";
import type { Caller } from "../../athletes/services/access.service";
import type { TeamRef, TrialCandidateEntity } from "../../../database/entities/entities";
import type { TrialVideoConsentWire } from "../../people/functions/wire.function";
import { trialistConsentAgeOn } from "./trialist-age.function";

/*
 * Trial-day video consent on the trial registration (video.trialDay; DPIA video §15). Pure helpers
 * the board view and the endpoints share: no I/O here.
 *
 * Who puts a paper form on file (or records a refusal): `leads.manage` (the front desk running the
 * board) or `registrations.review` at the trial's team. A coach does not. ACA-2584: staff never
 * record the family's consent as theirs. Valid: granted by the guardian for a child (the trialist
 * themself from 18) against the current consent text, or a paper form on file with its scan and
 * form version — anything else is no (fail closed).
 */

export function recordsVideoConsent(a: Caller, t: Pick<TeamRef, "scopePath">): boolean {
  return can(a, "leads.manage", t.scopePath) || can(a, "registrations.review", t.scopePath);
}

/**
 * Whether this trialist's footage may be used today (their age on `now`). An unreadable birth date
 * fits neither giver (R6, `trialistConsentAgeOn`): not valid (fails closed).
 */
export function trialistConsentValid(c: TrialCandidateEntity, now: Date): boolean {
  return trialVideoConsentValid(
    c.videoConsent ?? null,
    trialistConsentAgeOn(c.child.dateOfBirth, now),
  );
}

/**
 * Where this trialist's consent stands today (ACA-2125): valid, ask again (an older consent text
 * or a giver who no longer fits: blur, keep), refused (an explicit no or a withdrawal: the only
 * state that deletes) or missing.
 */
export function trialistConsentState(c: TrialCandidateEntity, now: Date): TrialVideoConsentState {
  return trialVideoConsentState(
    c.videoConsent ?? null,
    trialistConsentAgeOn(c.child.dateOfBirth, now),
  );
}

export function trialVideoConsentWire(
  c: TrialCandidateEntity,
  now: Date,
): TrialVideoConsentWire | null {
  const v = c.videoConsent;
  if (!v) return null;
  const paper = v.givenBy === "paper_form" ? (v.paperForm ?? null) : null;
  return {
    granted: v.granted,
    givenBy: v.givenBy,
    recordedAt: v.recordedAt,
    valid: trialistConsentValid(c, now),
    // R2: a paper form received after the guardian's own no, waiting for the guardian.
    pending: trialVideoPaperPending(v),
    paperForm: paper
      ? {
          hasFile: !!paper.fileId,
          formTemplateId: paper.formTemplateId,
          formVersion: paper.formVersion,
          attestedAt: paper.attestedAt,
          legacy: paper.legacy === true,
        }
      : null,
  };
}
