import { isApiError } from "@academorix/api";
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

export const RELATIONSHIP_LABELS: Record<PickupRelationship, string> = {
  parent: "Parent",
  grandparent: "Grandparent",
  sibling: "Sibling",
  relative: "Relative",
  nanny: "Nanny",
  driver: "Driver",
  family_friend: "Family friend",
};

export const AUTH_STATE: Record<AuthorisationState, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  expired: { label: "Expired", tone: "warning" },
  revoked: { label: "Revoked", tone: "danger" },
  wrong_day: { label: "Not today", tone: "warning" },
};

export const CODE_STATE: Record<PickupCodeState, { label: string; tone: Tone }> = {
  live: { label: "Live", tone: "success" },
  used: { label: "Used", tone: "neutral" },
  expired: { label: "Expired", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const ALLERGY_SEVERITY: Record<AllergySeverity, { label: string; tone: Tone }> = {
  mild: { label: "Mild", tone: "neutral" },
  moderate: { label: "Moderate", tone: "warning" },
  severe: { label: "Severe", tone: "danger" },
  anaphylaxis: { label: "Anaphylaxis", tone: "danger" },
};
export const ALLERGY_SEVERITIES: readonly AllergySeverity[] = [
  "mild",
  "moderate",
  "severe",
  "anaphylaxis",
];

export const CONCERN_SEVERITY: Record<ConcernSeverity, { label: string; hint: string }> = {
  low: { label: "Low", hint: "Worth noting" },
  medium: { label: "Medium", hint: "Needs a look this week" },
  high: { label: "High", hint: "Needs a look today" },
  immediate_risk: { label: "Immediate risk", hint: "The child may be in danger now" },
};
export const CONCERN_SEVERITIES: readonly ConcernSeverity[] = [
  "low",
  "medium",
  "high",
  "immediate_risk",
];

export const INCIDENT_STATUS: Record<IncidentStatus, { label: string; tone: Tone }> = {
  awaiting_sign_off: { label: "Awaiting your sign-off", tone: "warning" },
  signed_off: { label: "Signed off", tone: "success" },
  disputed: { label: "Queried", tone: "danger" },
};

export const WEEKDAYS: readonly { day: Weekday; short: string; long: string }[] = [
  { day: 1, short: "Mon", long: "Monday" },
  { day: 2, short: "Tue", long: "Tuesday" },
  { day: 3, short: "Wed", long: "Wednesday" },
  { day: 4, short: "Thu", long: "Thursday" },
  { day: 5, short: "Fri", long: "Friday" },
  { day: 6, short: "Sat", long: "Saturday" },
  { day: 0, short: "Sun", long: "Sunday" },
];

/** "Grandpa Yusuf" → first / last for the initials avatar. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.length > 1 ? parts[parts.length - 1]! : "" };
}

/** An ApiError's message for a toast; anything else is generic. */
export function errorText(e: unknown): string {
  if (isApiError(e, "aborted"))
    return "Something changed meanwhile — pull to reload and try again.";
  return isApiError(e) ? e.message : "Something went wrong. Try again.";
}

/** "2h 14m" / "9m" / "45s" until `iso`; null once passed. */
export function countdown(iso: string, now: Date): string | null {
  const s = Math.floor((new Date(iso).getTime() - now.getTime()) / 1000);
  if (s <= 0) return null;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}
