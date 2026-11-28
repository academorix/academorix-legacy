import type {
  AutonomyLevel,
  ConsentCenterKind,
  IncidentKind,
  SessionStage,
} from "@academorix/domain";

import type { AcademorixMessageKey } from "@/lib/message";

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
  labelKey: AcademorixMessageKey;
  descriptionKey: AcademorixMessageKey;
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
  },
  video: {
    labelKey: "mobile.safety.consentKind.video.label",
    descriptionKey: "mobile.safety.consentKind.video.description",
  },
  medical_sharing: {
    labelKey: "mobile.safety.consentKind.medical_sharing.label",
    descriptionKey: "mobile.safety.consentKind.medical_sharing.description",
  },
  emergency_treatment: {
    labelKey: "mobile.safety.consentKind.emergency_treatment.label",
    descriptionKey: "mobile.safety.consentKind.emergency_treatment.description",
  },
  transport: {
    labelKey: "mobile.safety.consentKind.transport.label",
    descriptionKey: "mobile.safety.consentKind.transport.description",
  },
  data_sharing: {
    labelKey: "mobile.safety.consentKind.data_sharing.label",
    descriptionKey: "mobile.safety.consentKind.data_sharing.description",
  },
  marketing: {
    labelKey: "mobile.safety.consentKind.marketing.label",
    descriptionKey: "mobile.safety.consentKind.marketing.description",
  },
  ai: {
    labelKey: "mobile.safety.consentKind.ai.label",
    descriptionKey: "mobile.safety.consentKind.ai.description",
  },
  video_analysis: {
    labelKey: "mobile.safety.consentKind.video_analysis.label",
    descriptionKey: "mobile.safety.consentKind.video_analysis.description",
  },
  leaderboard_name: {
    labelKey: "mobile.safety.consentKind.leaderboard_name.label",
    descriptionKey: "mobile.safety.consentKind.leaderboard_name.description",
  },
  skills_challenges: {
    labelKey: "mobile.safety.consentKind.skills_challenges.label",
    descriptionKey: "mobile.safety.consentKind.skills_challenges.description",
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
