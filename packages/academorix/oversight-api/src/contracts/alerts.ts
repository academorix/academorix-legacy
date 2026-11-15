import type {
  AcademyRef,
  AgeBand,
  AlertLevel,
  Band,
  Count,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  OfficialRef,
  Page,
  PageQuery,
  SportKey,
  TextRef,
} from "./common";
import type { AlertSignal, AlertSummary } from "./overview";
import type { StandardKey } from "./academies";

/*
 * ALERTS domain (board CcAlerts): the signals the nightly run and the live counters raise, as a
 * list an official works through. An alert names an academy, a place or neither, and never a
 * child: a safeguarding alert shows only that it exists, and which academy only to the
 * safeguarding role. The list is cut to the caller's reach before anything is counted.
 *
 * "Inspection priority" is the other tab of the same page; it is the risk list of the
 * INSPECTIONS domain (`getRiskList`), not a second list here.
 */

/** Which list: all open alerts, the ones assigned to the caller, or the ones that were dismissed. */
export type AlertListTab = "open" | "mine" | "dismissed";

export interface AlertsQuery extends PageQuery {
  tab?: AlertListTab;
  level?: AlertLevel;
  signal?: AlertSignal;
  /** An office id or an area id inside the caller's reach, as everywhere. */
  scope?: string;
  /** An official's id, `unassigned`, or absent for anyone. */
  assignee?: string;
  /** Matches the academy's name or the alert's number. */
  search?: string;
}

/** Why an alert was dismissed. A reason is always written too. */
export type AlertDismissReason = "handled_in_case" | "figures_wrong" | "not_a_risk" | "other";

/** What should happen if the signal comes back. */
export type AlertReturnRule = "next_week" | "only_if_worse";

export interface AlertRow extends AlertSummary {
  /** The alert's number as the authority writes it. */
  number: string;
  /** The place: the academy's main area, or the area the alert is about. `null` when restricted. */
  areaId: string | null;
  officeId: string | null;
  assignedTo: OfficialRef | null;
  /** An alert someone has acknowledged stays open until it is dismissed or the signal ends. */
  acknowledged: { by: OfficialRef; at: IsoDateTime } | null;
  dismissed: { by: OfficialRef; at: IsoDateTime; reason: AlertDismissReason } | null;
  /** The official's own flags: what they may do with this row. */
  can: { acknowledge: boolean; assign: boolean; dismiss: boolean };
}

export interface AlertsView extends Page<AlertRow> {
  /** The tabs' numbers and the head's line, for the caller's reach. */
  counts: { open: number; serious: number; mine: number; dismissed: number };
  /** The officials an alert may be assigned to, and the filter's choices. */
  assignees: readonly OfficialRef[];
  /** The signals present in this view, for the filter. */
  signals: readonly AlertSignal[];
  /** The nightly run most figures come from. */
  workedOutAt: IsoDateTime;
}

export interface AcknowledgeAlertInput extends Idempotent {
  alertId: string;
}

export interface AssignAlertInput extends Idempotent {
  alertId: string;
  /** An official the list names, or `null` to unassign. */
  officialId: string | null;
}

export interface DismissAlertInput extends Idempotent {
  alertId: string;
  reason: AlertDismissReason;
  /** At least 20 characters, in the official's own words; kept in the audit log. */
  note: string;
  ifReturns: AlertReturnRule;
}

/** One line of a signal's figures: the key is a catalogue key under `alertFigure`. */
export interface AlertFigure {
  key: string;
  value: number;
  /** The base of `value` ("of 31"), when it has one. */
  of?: number;
  /** A second line: a date range, a percentage. */
  hint?: TextRef;
}

/** What an alert's drawer shows beyond its row (the board's rule, figures, history and story). */
export interface AlertDetail {
  /** The rule behind the signal, as a sentence the app words (`alertRule`). */
  rule: TextRef;
  /** The standard the signal watches, when it watches one. */
  standardKey?: StandardKey;
  /** The pack version the standard is in. */
  packVersion?: string;
  figures: readonly AlertFigure[];
  /** Sessions and adults are counted, never children: the age band is the sessions' own. */
  byAgeBand: readonly { band: AgeBand; below: number; of: number }[];
  /** The signal's weekly value, oldest first. */
  history: readonly { weekOf: IsoDate; value: number }[];
  /** Newest first. */
  story: readonly {
    at: IsoDateTime;
    text: TextRef;
    by?: OfficialRef;
    opens?: { kind: "inspection" | "case"; id: string };
  }[];
  /** How the academy stands, for the head of the drawer. Absent when the alert names none. */
  standing?: {
    band: Band;
    score: number | null;
    licenceStatus: LicenceStatus;
    sports: readonly SportKey[];
    athletes: Count | null;
  };
  academy?: AcademyRef;
}

export interface AlertsApi {
  /** The list, serious first then newest. Needs the alerts section. */
  listAlerts(query?: AlertsQuery): Promise<AlertsView>;
  /** Marks an alert as seen. Needs `can.manageAlerts`. */
  acknowledgeAlert(input: AcknowledgeAlertInput): Promise<AlertRow>;
  /** Hands an alert to an official, or takes it back. Needs `can.manageAlerts`. */
  assignAlert(input: AssignAlertInput): Promise<AlertRow>;
  /**
   * Takes an alert off the open list, with a reason that stays in the audit log. Needs
   * `can.manageAlerts`; `invalid_argument` when the note is under 20 characters. The academy
   * never sees dismissed alerts.
   */
  dismissAlert(input: DismissAlertInput): Promise<AlertRow>;
}
