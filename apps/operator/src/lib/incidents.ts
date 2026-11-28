import type {
  PlatformIncident,
  PlatformIncidentArea,
  PlatformIncidentSeverity,
  PlatformIncidentStatus,
} from "@academorix/api";

/*
 * Ops > Incidents (R1-108d, ACA-1054; boards OpsIncidents, OpsIncident), pure: how a platform
 * incident reads in the list and on its page, and what the declare and update forms send.
 *
 * Every operator reads; the roster's `support` declares and posts updates (the screens hide the
 * controls without it, the support service answers `not_found` anyway). The words are checked for
 * personal data by the server (`platformIncidentTextProblem`, the same rule the form runs first).
 * The public status page stays on Better Stack: nothing here publishes to it.
 */

/** The roster capability that declares an incident and posts its updates. */
export const INCIDENT_CAPABILITY = "support";

/** The statuses in the order an incident usually moves through them; `resolved` closes it. */
export const INCIDENT_STATUS_ORDER: readonly PlatformIncidentStatus[] = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
];

export type IncidentTone = "danger" | "warning" | "accent" | "success" | "default";

/** A severity's tone; the chip still says the word (colour is never the only signal). */
export const severityTone = (s: PlatformIncidentSeverity): IncidentTone =>
  s === "critical" ? "danger" : s === "major" ? "warning" : "default";

/** A status's tone: unresolved work stands out, a resolved incident reads as done. */
export const statusTone = (s: PlatformIncidentStatus): IncidentTone =>
  s === "investigating" ? "warning" : s === "resolved" ? "success" : "accent";

/** The status the update form starts on: the next one after the current (resolved stays). */
export function suggestedStatus(current: PlatformIncidentStatus): PlatformIncidentStatus {
  const i = INCIDENT_STATUS_ORDER.indexOf(current);
  return INCIDENT_STATUS_ORDER[Math.min(i + 1, INCIDENT_STATUS_ORDER.length - 1)] ?? current;
}

/** Whether the incident still takes updates. */
export const isOpen = (i: Pick<PlatformIncident, "status">): boolean => i.status !== "resolved";

/** How long it lasted (resolved) or has lasted so far, in whole minutes, never negative. */
export function minutesOf(
  i: Pick<PlatformIncident, "declaredAt" | "resolvedAt">,
  now: number = Date.now(),
): number {
  const end = i.resolvedAt ? Date.parse(i.resolvedAt) : now;
  const start = Date.parse(i.declaredAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.floor((end - start) / 60_000));
}

/** Minutes as hours and minutes, for the `{hours} h {minutes} min` words. */
export function hoursAndMinutes(total: number): { hours: number; minutes: number } {
  const t = Math.max(0, Math.floor(total));
  return { hours: Math.floor(t / 60), minutes: t % 60 };
}

/** The counts above the list: open now, open and critical, resolved in the last 30 days. */
export function incidentCounts(
  items: readonly Pick<PlatformIncident, "status" | "severity" | "resolvedAt">[],
  now: number = Date.now(),
): { open: number; critical: number; resolved30d: number } {
  const since = now - 30 * 86_400_000;
  let open = 0;
  let critical = 0;
  let resolved30d = 0;
  for (const i of items) {
    if (i.status !== "resolved") {
      open += 1;
      if (i.severity === "critical") critical += 1;
    } else if (i.resolvedAt && Date.parse(i.resolvedAt) >= since) resolved30d += 1;
  }
  return { open, critical, resolved30d };
}

export interface DeclareDraft {
  title: string;
  severity: PlatformIncidentSeverity;
  areas: PlatformIncidentArea[];
  body: string;
}

export const EMPTY_DECLARE: DeclareDraft = { title: "", severity: "major", areas: [], body: "" };

/** Whether the declare form may be sent (the words' personal-data check is the caller's). */
export function declareReady(
  d: DeclareDraft,
  limits: { titleMax: number; bodyMax: number },
): boolean {
  const title = d.title.trim();
  const body = d.body.trim();
  return (
    title.length > 0 &&
    title.length <= limits.titleMax &&
    body.length > 0 &&
    body.length <= limits.bodyMax
  );
}

/** The update's severity to send: only when it changes (absent keeps the incident's). */
export function severityChange(
  current: PlatformIncidentSeverity,
  chosen: PlatformIncidentSeverity,
): PlatformIncidentSeverity | undefined {
  return chosen === current ? undefined : chosen;
}
