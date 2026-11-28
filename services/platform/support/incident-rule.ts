import {
  PLATFORM_INCIDENT_AREAS,
  PLATFORM_INCIDENT_BODY_MAX,
  PLATFORM_INCIDENT_SEVERITIES,
  PLATFORM_INCIDENT_STATES,
  PLATFORM_INCIDENT_STATUSES,
  PLATFORM_INCIDENT_TITLE_MAX,
  platformIncidentTextProblem,
  type PlatformIncidentArea,
  type PlatformIncidentSeverity,
  type PlatformIncidentState,
  type PlatformIncidentStatus,
} from "@academorix/api";

/*
 * Platform incidents (R1-108d, ACA-1054; boards OpsIncidents, OpsIncident), the pure part. No
 * Encore. What a declaration and an update may hold, and when an incident takes an update.
 *
 *   - title 1–120 characters, body 1–2000, both trimmed; a severity and a status from the lists;
 *     areas from the list, each once, in the list's order (none is allowed: "not known yet");
 *   - no personal data in the title or the body (`platformIncidentTextProblem`: an email address,
 *     a phone number, a person's id): the words may be read outside Ops one day;
 *   - a resolved incident is closed: it takes no more updates (declare a new one instead);
 *   - an update keeps the severity unless it names a new one.
 */

export type IncidentRefusalCode =
  | "support_incident_invalid"
  | "support_incident_personal_data"
  | "support_incident_resolved";

export type Checked<T> =
  | { ok: true; value: T }
  | { ok: false; code: IncidentRefusalCode; message: string };

export interface DeclareIncident {
  title: string;
  severity: PlatformIncidentSeverity;
  areas: PlatformIncidentArea[];
  body: string;
}

export interface IncidentUpdate {
  status: PlatformIncidentStatus;
  severity: PlatformIncidentSeverity;
  body: string;
}

const refuse = <T>(code: IncidentRefusalCode, message: string): Checked<T> => ({
  ok: false,
  code,
  message,
});

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

const PERSONAL =
  "Leave out email addresses, phone numbers and people's ids: incident words carry no personal data";

/** A trimmed text within `max`, or the refusal naming `what`. */
function text(v: unknown, max: number, what: string): Checked<string> {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length === 0 || s.length > max)
    return refuse("support_incident_invalid", `${what} is 1 to ${max} characters`);
  if (platformIncidentTextProblem(s)) return refuse("support_incident_personal_data", PERSONAL);
  return { ok: true, value: s };
}

/** The areas, each once, in the list's order; null when one is not on the list. */
export function cleanAreas(v: unknown): PlatformIncidentArea[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  if (!v.every((a) => isOneOf(PLATFORM_INCIDENT_AREAS, a))) return null;
  return PLATFORM_INCIDENT_AREAS.filter((a) => v.includes(a));
}

/** A declaration as stored, or why not. */
export function checkDeclare(i: {
  title: unknown;
  severity: unknown;
  areas: unknown;
  body: unknown;
}): Checked<DeclareIncident> {
  const title = text(i.title, PLATFORM_INCIDENT_TITLE_MAX, "The title");
  if (!title.ok) return title;
  if (!isOneOf(PLATFORM_INCIDENT_SEVERITIES, i.severity))
    return refuse("support_incident_invalid", "Choose a severity: minor, major or critical");
  const areas = cleanAreas(i.areas);
  if (!areas) return refuse("support_incident_invalid", "Choose the areas from the list");
  const body = text(i.body, PLATFORM_INCIDENT_BODY_MAX, "The first update");
  if (!body.ok) return body;
  return {
    ok: true,
    value: { title: title.value, severity: i.severity, areas, body: body.value },
  };
}

/** An update to an incident in `current`, as stored, or why not. */
export function checkUpdate(
  current: { status: PlatformIncidentStatus; severity: PlatformIncidentSeverity },
  i: { status: unknown; body: unknown; severity?: unknown },
): Checked<IncidentUpdate> {
  if (current.status === "resolved")
    return refuse(
      "support_incident_resolved",
      "This incident is resolved: declare a new one if it is happening again",
    );
  if (!isOneOf(PLATFORM_INCIDENT_STATUSES, i.status))
    return refuse("support_incident_invalid", "Choose a status from the list");
  if (
    i.severity !== undefined &&
    i.severity !== null &&
    !isOneOf(PLATFORM_INCIDENT_SEVERITIES, i.severity)
  )
    return refuse("support_incident_invalid", "Choose a severity: minor, major or critical");
  const body = text(i.body, PLATFORM_INCIDENT_BODY_MAX, "The update");
  if (!body.ok) return body;
  const severity = isOneOf(PLATFORM_INCIDENT_SEVERITIES, i.severity)
    ? i.severity
    : current.severity;
  return { ok: true, value: { status: i.status, severity, body: body.value } };
}

/** The list's filter: `all` when absent or not on the list. */
export const incidentState = (v: unknown): PlatformIncidentState =>
  isOneOf(PLATFORM_INCIDENT_STATES, v) ? v : "all";

/** What the operator trail says about an update (ids and words already checked; no personal data). */
export function trailAction(status: PlatformIncidentStatus): string {
  return status === "resolved" ? "incident.resolved" : "incident.updated";
}
