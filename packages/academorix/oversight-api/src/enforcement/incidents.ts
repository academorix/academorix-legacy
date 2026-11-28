import type { IncidentKind, ReportIncidentInput } from "../contracts/visit-mode";
import type { VisitExceptionKind } from "../contracts/presence";

/*
 * Where an incident on a visit goes (IN-8: "routing a child-safety worry", "duty officer alerted"). One table says,
 * per kind, which record waits for the duty officer in the supervisors' exceptions inbox, which alert of the alerts
 * domain it raises and to which desk, and whether it may carry any text. The demo adapter routes with it and so does
 * `services/oversight`.
 *
 * A worry about a child's safety is routed to the safeguarding desk as an alert that holds the academy and a count
 * and nothing else; the record keeps only that the report the law asks for was made, by whom and when. It takes no
 * text, no person, no action, no place: nothing the academy or anyone else could read a child out of.
 */

export interface IncidentRoute {
  /** The exceptions row that waits for the duty officer, if any. */
  dutyOfficerException: Extract<VisitExceptionKind, "incident_measure" | "help_requested"> | null;
  /** The alert of the alerts domain this kind raises, if any. */
  alert: "immediate_danger" | "safeguarding_alert" | null;
  /** The desk the alert is assigned to. */
  desk: "licensing" | "safeguarding" | null;
  /** The alert follows the authority's alert rule (an official may switch it off); a safeguarding alert never does. */
  alertFollowsRule: boolean;
  /** The report takes structured fields and a short note; `false` means only the statutory-report fact. */
  acceptsDetail: boolean;
  /** The record keeps whether the report the law asks for was made. */
  statutoryRecord: boolean;
}

export const INCIDENT_ROUTES: Readonly<Record<IncidentKind, IncidentRoute>> = {
  immediate_danger: {
    dutyOfficerException: "incident_measure",
    alert: "immediate_danger",
    desk: "licensing",
    alertFollowsRule: true,
    acceptsDetail: true,
    statutoryRecord: false,
  },
  threat_to_inspector: {
    dutyOfficerException: "help_requested",
    alert: null,
    desk: null,
    alertFollowsRule: false,
    acceptsDetail: true,
    statutoryRecord: false,
  },
  child_safety_worry: {
    dutyOfficerException: null,
    alert: "safeguarding_alert",
    desk: "safeguarding",
    alertFollowsRule: false,
    acceptsDetail: false,
    statutoryRecord: true,
  },
  injury: {
    dutyOfficerException: null,
    alert: null,
    desk: null,
    alertFollowsRule: false,
    acceptsDetail: true,
    statutoryRecord: false,
  },
  fight: {
    dutyOfficerException: null,
    alert: null,
    desk: null,
    alertFollowsRule: false,
    acceptsDetail: true,
    statutoryRecord: false,
  },
};

/** The route of a kind; `undefined` for a word that is not a kind (the caller answers `invalid_argument`). */
export const incidentRouteOf = (kind: string): IncidentRoute | undefined =>
  Object.hasOwn(INCIDENT_ROUTES, kind) ? INCIDENT_ROUTES[kind as IncidentKind] : undefined;

/** The fields a report without detail (a worry about a child) must leave out, the free text first. */
const DETAIL_FIELDS = ["note", "actionTaken", "involved", "ageBand", "groupKey", "where"] as const;

type DetailField = (typeof DETAIL_FIELDS)[number];

export interface IncidentFieldRefusal {
  field: DetailField | "statutoryReportMade";
  /** `text_not_accepted` for the note of a worry, `detail_not_accepted` for any other detail of it. */
  reason: "text_not_accepted" | "detail_not_accepted" | "not_this_kind";
}

/**
 * The first field a report sent that its kind does not take, or `null`. For a worry about a child, the note
 * (`text_not_accepted`) and then any other detail field (`detail_not_accepted`); an empty list counts as not sent,
 * as a form that clears its chips sends one. For every other kind, the statutory-report flag (`not_this_kind`).
 */
export function incidentFieldNotAccepted(
  input: Pick<ReportIncidentInput, "kind" | DetailField | "statutoryReportMade">,
): IncidentFieldRefusal | null {
  const route = incidentRouteOf(input.kind);
  if (!route) return null;
  if (!route.acceptsDetail) {
    for (const field of DETAIL_FIELDS) {
      const v: unknown = input[field];
      if (v !== undefined && !(Array.isArray(v) && v.length === 0))
        return { field, reason: field === "note" ? "text_not_accepted" : "detail_not_accepted" };
    }
    return null;
  }
  return input.statutoryReportMade !== undefined && !route.statutoryRecord
    ? { field: "statutoryReportMade", reason: "not_this_kind" }
    : null;
}

/**
 * What the reporter is told about the duty officer. "Alerted" is said only when a record really waits for the duty
 * officer (the exceptions row was written) or the alert reached the duty officer on the rota; never for a kind
 * that does not alert them, and never because the request asked.
 */
export function dutyOfficerAlertedOf(
  kind: IncidentKind,
  written: { exceptionId?: string; alertDeliveredToDutyOfficer?: boolean },
): boolean {
  const route = incidentRouteOf(kind);
  if (!route || route.dutyOfficerException === null) return false;
  return Boolean(written.exceptionId) || written.alertDeliveredToDutyOfficer === true;
}

/**
 * The content of the alert an incident raises: the academy and a count, nothing else. No kind of detail, no note, no
 * role, no time a reader could match to a child; the alerts list shows the signal and the academy.
 */
export interface IncidentAlert {
  signal: "immediate_danger" | "safeguarding_alert";
  desk: "licensing" | "safeguarding";
  academy: string;
  count: 1;
  safeguarding: boolean;
}

export function incidentAlertOf(
  kind: IncidentKind,
  academy: string,
  rulesAllow: boolean,
): IncidentAlert | null {
  const route = INCIDENT_ROUTES[kind];
  if (!route.alert || !route.desk) return null;
  if (route.alertFollowsRule && !rulesAllow) return null;
  return {
    signal: route.alert,
    desk: route.desk,
    academy,
    count: 1,
    safeguarding: route.alert === "safeguarding_alert",
  };
}
