import { isApiError, stableErrorCode } from "@academorix/api";
import type {
  AllergySeverity,
  AuthorisationState,
  ConcernSeverity,
  IncidentStatus,
  PickupCodeState,
  PickupRelationship,
  Weekday,
} from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";
import type { AcademorixMessageKey, T } from "@/lib/message";

type Labelled = { labelKey: AcademorixMessageKey; tone: Tone };

export const RELATIONSHIP_LABEL_KEYS: Record<PickupRelationship, AcademorixMessageKey> = {
  parent: "mobile.labels.pickupRelation.parent",
  grandparent: "mobile.labels.relation.grandparent",
  sibling: "mobile.labels.pickupRelation.sibling",
  relative: "mobile.labels.pickupRelation.relative",
  nanny: "mobile.labels.pickupRelation.nanny",
  driver: "mobile.labels.pickupRelation.driver",
  family_friend: "mobile.labels.pickupRelation.familyFriend",
};

export const AUTH_STATE: Record<AuthorisationState, Labelled> = {
  active: { labelKey: "mobile.labels.state.active", tone: "success" },
  scheduled: { labelKey: "mobile.labels.authState.scheduled", tone: "info" },
  expired: { labelKey: "mobile.labels.state.expired", tone: "warning" },
  revoked: { labelKey: "mobile.labels.authState.revoked", tone: "danger" },
  wrong_day: { labelKey: "mobile.labels.authState.wrongDay", tone: "warning" },
};

export const CODE_STATE: Record<PickupCodeState, Labelled> = {
  live: { labelKey: "mobile.labels.codeState.live", tone: "success" },
  used: { labelKey: "mobile.labels.codeState.used", tone: "neutral" },
  expired: { labelKey: "mobile.labels.state.expired", tone: "warning" },
  cancelled: { labelKey: "mobile.labels.state.cancelled", tone: "neutral" },
};

export const ALLERGY_SEVERITY: Record<AllergySeverity, Labelled> = {
  mild: { labelKey: "mobile.labels.allergy.mild", tone: "neutral" },
  moderate: { labelKey: "mobile.labels.allergy.moderate", tone: "warning" },
  severe: { labelKey: "mobile.labels.allergy.severe", tone: "danger" },
  anaphylaxis: { labelKey: "mobile.labels.allergy.anaphylaxis", tone: "danger" },
};
export const ALLERGY_SEVERITIES: readonly AllergySeverity[] = [
  "mild",
  "moderate",
  "severe",
  "anaphylaxis",
];

export const CONCERN_SEVERITY: Record<
  ConcernSeverity,
  { labelKey: AcademorixMessageKey; hintKey: AcademorixMessageKey }
> = {
  low: { labelKey: "mobile.labels.concern.low", hintKey: "mobile.labels.concern.lowHint" },
  medium: {
    labelKey: "mobile.labels.concern.medium",
    hintKey: "mobile.labels.concern.mediumHint",
  },
  high: { labelKey: "mobile.labels.concern.high", hintKey: "mobile.labels.concern.highHint" },
  immediate_risk: {
    labelKey: "mobile.labels.concern.immediateRisk",
    hintKey: "mobile.labels.concern.immediateRiskHint",
  },
};
export const CONCERN_SEVERITIES: readonly ConcernSeverity[] = [
  "low",
  "medium",
  "high",
  "immediate_risk",
];

export const INCIDENT_STATUS: Record<IncidentStatus, Labelled> = {
  awaiting_sign_off: { labelKey: "mobile.labels.incident.awaitingSignOff", tone: "warning" },
  signed_off: { labelKey: "mobile.labels.incident.signedOff", tone: "success" },
  disputed: { labelKey: "mobile.labels.incident.disputed", tone: "danger" },
};

export const WEEKDAYS: readonly {
  day: Weekday;
  shortKey: AcademorixMessageKey;
  longKey: AcademorixMessageKey;
}[] = [
  { day: 1, shortKey: "mobile.labels.weekday.monShort", longKey: "mobile.labels.weekday.mon" },
  { day: 2, shortKey: "mobile.labels.weekday.tueShort", longKey: "mobile.labels.weekday.tue" },
  { day: 3, shortKey: "mobile.labels.weekday.wedShort", longKey: "mobile.labels.weekday.wed" },
  { day: 4, shortKey: "mobile.labels.weekday.thuShort", longKey: "mobile.labels.weekday.thu" },
  { day: 5, shortKey: "mobile.labels.weekday.friShort", longKey: "mobile.labels.weekday.fri" },
  { day: 6, shortKey: "mobile.labels.weekday.satShort", longKey: "mobile.labels.weekday.sat" },
  { day: 0, shortKey: "mobile.labels.weekday.sunShort", longKey: "mobile.labels.weekday.sun" },
];

/** "Grandpa Yusuf" → first / last for the initials avatar. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.length > 1 ? parts[parts.length - 1]! : "" };
}

/**
 * A failed request's sentence for a toast: the catalogue's text for its stable code
 * (`error.code.<code>`, backlog K1) when there is one, else an ApiError's own message, else generic.
 */
export function errorText(t: T, e: unknown): string {
  const code = stableErrorCode(e);
  const coded = code ? t.dynamic(`error.code.${code}`, "") : "";
  if (coded.trim()) return coded;
  if (isApiError(e, "aborted")) return t("mobile.labels.error.aborted");
  return isApiError(e) ? e.message : t("mobile.labels.error.generic");
}

/** "2h 14m" / "9m" / "45s" until `iso`; null once passed. */
export function countdown(t: T, iso: string, now: Date): string | null {
  const s = Math.floor((new Date(iso).getTime() - now.getTime()) / 1000);
  if (s <= 0) return null;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return t("mobile.labels.countdown.hm", { h, m });
  if (m > 0) return t("mobile.labels.countdown.m", { m });
  return t("mobile.labels.countdown.s", { s });
}
