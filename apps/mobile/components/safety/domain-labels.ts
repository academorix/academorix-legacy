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

export const CONSENT_KIND_KEYS: Record<
  ConsentCenterKind,
  { labelKey: AcademorixMessageKey; descriptionKey: AcademorixMessageKey }
> = {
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
};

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
