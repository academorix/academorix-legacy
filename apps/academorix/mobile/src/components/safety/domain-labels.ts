import type {
  AutonomyLevel,
  ConsentCenterKind,
  IncidentKind,
  SessionStage,
} from "@academorix/domain";

import type { AcademorixMessageKey } from "@/src/types/message.type";
import type { MobileMessageKey } from "@/src/components/i18n/message-key";

/**
 * Catalog keys for the safety domain's English-only label tables
 * (`INCIDENT_KIND_LABELS`, `CONSENT_CENTER_LABELS`, `AUTONOMY_LABELS`,
 * `SESSION_STAGE_LABELS`). Render with `t(KEY[x])`.
 */
export const INCIDENT_KIND_KEYS: Record<IncidentKind, AcademorixMessageKey> = {
  injury: "mobile.safety.incidentKind.injury",
  illness: "mobile.safety.incidentKind.illness",
  behaviour: "mobile.safety.incidentKind.behaviour",
  near_miss: "mobile.safety.incidentKind.near_miss",
  other: "mobile.safety.incidentKind.other",
};

export interface ConsentWords {
  labelKey: MobileMessageKey;
  descriptionKey: MobileMessageKey;
  /**
   * The same consent in the first person, for an adult athlete deciding for themself (R6). Null
   * for a kind whose only signed words are a guardian's ("my child": community video, ACA-3163):
   * the phone never shows it to an adult athlete (`phoneConsentKindsFor`), and the server neither
   * lists it for them nor accepts their answer (`consentKindsShownTo`).
   */
  descriptionSelfKey: MobileMessageKey | null;
}

/**
 * The consent kinds the phone has words for. A kind the domain adds before its wording is final (a
 * draft, for example `ai_portrait`) is NOT in this table, so the phone never lists it or reads its
 * draft sentence to a family: add its entry here and its keys only when the words are approved.
 */
export const CONSENT_KIND_KEYS = {
  photo: {
    labelKey: "mobile.safety.consentKind.photo.label",
    descriptionKey: "mobile.safety.consentKind.photo.description",
    descriptionSelfKey: "mobile.safety.consentKind.photo.descriptionSelf",
  },
  video: {
    labelKey: "mobile.safety.consentKind.video.label",
    descriptionKey: "mobile.safety.consentKind.video.description",
    descriptionSelfKey: "mobile.safety.consentKind.video.descriptionSelf",
  },
  medical_sharing: {
    labelKey: "mobile.safety.consentKind.medical_sharing.label",
    descriptionKey: "mobile.safety.consentKind.medical_sharing.description",
    descriptionSelfKey: "mobile.safety.consentKind.medical_sharing.descriptionSelf",
  },
  emergency_treatment: {
    labelKey: "mobile.safety.consentKind.emergency_treatment.label",
    descriptionKey: "mobile.safety.consentKind.emergency_treatment.description",
    descriptionSelfKey: "mobile.safety.consentKind.emergency_treatment.descriptionSelf",
  },
  transport: {
    labelKey: "mobile.safety.consentKind.transport.label",
    descriptionKey: "mobile.safety.consentKind.transport.description",
    descriptionSelfKey: "mobile.safety.consentKind.transport.descriptionSelf",
  },
  data_sharing: {
    labelKey: "mobile.safety.consentKind.data_sharing.label",
    descriptionKey: "mobile.safety.consentKind.data_sharing.description",
    descriptionSelfKey: "mobile.safety.consentKind.data_sharing.descriptionSelf",
  },
  marketing: {
    labelKey: "mobile.safety.consentKind.marketing.label",
    descriptionKey: "mobile.safety.consentKind.marketing.description",
    descriptionSelfKey: "mobile.safety.consentKind.marketing.descriptionSelf",
  },
  ai: {
    labelKey: "mobile.safety.consentKind.ai.label",
    descriptionKey: "mobile.safety.consentKind.ai.description",
    descriptionSelfKey: "mobile.safety.consentKind.ai.descriptionSelf",
  },
  video_analysis: {
    labelKey: "mobile.safety.consentKind.video_analysis.label",
    descriptionKey: "mobile.safety.consentKind.video_analysis.description",
    descriptionSelfKey: "mobile.safety.consentKind.video_analysis.descriptionSelf",
  },
  leaderboard_name: {
    labelKey: "mobile.safety.consentKind.leaderboard_name.label",
    descriptionKey: "mobile.safety.consentKind.leaderboard_name.description",
    descriptionSelfKey: "mobile.safety.consentKind.leaderboard_name.descriptionSelf",
  },
  skills_challenges: {
    labelKey: "mobile.safety.consentKind.skills_challenges.label",
    descriptionKey: "mobile.safety.consentKind.skills_challenges.description",
    descriptionSelfKey: "mobile.safety.consentKind.skills_challenges.descriptionSelf",
  },
  // ACA-3163 (CTO ruling 2 Dec, FIG-88): community live, clips and replays. Its words live in the
  // phone's `community.phone` locale namespace (en + ar): the owner-signed text of 3 Dec 2026, a
  // guardian's words ("my child"). CTO ruling 3 Dec: no self-voice text is signed yet, so the kind
  // is offered on the guardian path only and never shown to an adult athlete (null below).
  community_video: {
    labelKey: "mobile.community.videoConsent.label",
    descriptionKey: "mobile.community.videoConsent.description",
    descriptionSelfKey: null,
  },
} as const satisfies Partial<Record<ConsentCenterKind, ConsentWords>>;

/** A kind the phone has words for. */
export type PhoneConsentKind = keyof typeof CONSENT_KIND_KEYS;

/** The words for a kind, or null when the phone has none yet (never guess a label for a draft kind). */
export function consentWords(kind: ConsentCenterKind): ConsentWords | null {
  return (CONSENT_KIND_KEYS as Partial<Record<ConsentCenterKind, ConsentWords>>)[kind] ?? null;
}

/** The domain's kinds, narrowed to the ones with phone words, in the domain's order. */
export function phoneConsentKinds(all: readonly ConsentCenterKind[]): readonly PhoneConsentKind[] {
  return all.filter((k): k is PhoneConsentKind => k in CONSENT_KIND_KEYS);
}

/**
 * The kinds to list for this reader of a Consent Centre: the phone's kinds (`phoneConsentKinds`)
 * and, for an adult athlete reading their own (`asSelf`), only those with signed first-person
 * words. ACA-3163: a guardian's "my child" text is never shown to an adult athlete as their own;
 * the server already leaves such a kind out of their `visibleKinds`, this keeps the phone from
 * ever reading it to them as their own if it arrived.
 */
export function phoneConsentKindsFor(
  all: readonly ConsentCenterKind[],
  asSelf: boolean,
): readonly PhoneConsentKind[] {
  const kinds = phoneConsentKinds(all);
  return asSelf ? kinds.filter((k) => CONSENT_KIND_KEYS[k].descriptionSelfKey !== null) : kinds;
}

export const AUTONOMY_KEYS: Record<
  AutonomyLevel,
  { labelKey: AcademorixMessageKey; descriptionKey: AcademorixMessageKey }
> = {
  guardian_managed: {
    labelKey: "mobile.safety.autonomy.guardian_managed.label",
    descriptionKey: "mobile.safety.autonomy.guardian_managed.description",
  },
  sees_progress: {
    labelKey: "mobile.safety.autonomy.sees_progress.label",
    descriptionKey: "mobile.safety.autonomy.sees_progress.description",
  },
  self_rsvp: {
    labelKey: "mobile.safety.autonomy.self_rsvp.label",
    descriptionKey: "mobile.safety.autonomy.self_rsvp.description",
  },
};

export const SESSION_STAGE_KEYS: Record<SessionStage, AcademorixMessageKey> = {
  arrived: "mobile.safety.stage.arrived",
  checked_in: "mobile.safety.stage.checked_in",
  running: "mobile.safety.stage.running",
  ended: "mobile.safety.stage.ended",
  picked_up: "mobile.safety.stage.picked_up",
};
