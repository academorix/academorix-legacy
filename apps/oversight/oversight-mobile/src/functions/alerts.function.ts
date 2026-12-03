import type { AlertLevel, AlertRow, DayBriefKind, DayBriefLine } from "@academorix/oversight-api";

import type { Tone } from "./map-view.function";

/*
 * The official's alerts and day brief on the phone (M3, ACA-1331), with no React (the node test runs
 * it): an alert's level as a tone, an icon and a word together, the values of its sentence, where it
 * is, what the phone offers on it, and where a line of the brief goes. What the official may do with
 * an alert is the row's own `can`; the server decides the rest.
 */

/**
 * A level's tone. Never colour alone: the screen draws its icon beside the word
 * (`oversight.level.<level>`).
 */
export const LEVEL_TONE: Readonly<Record<AlertLevel, Tone>> = {
  serious: "danger",
  warning: "warning",
  info: "default",
};

/**
 * What the phone offers on an alert (board OversightOfficialHome frame 5, ACA-3950): acknowledging
 * when the row allows it and nobody has yet; dismissing is never done on the phone, so an alert the
 * row lets the official dismiss only says to do it from the console. Both follow the server's `can`.
 */
export interface AlertActions {
  readonly acknowledge: boolean;
  readonly dismissOnConsole: boolean;
}

export function alertActions(alert: Pick<AlertRow, "can" | "acknowledged">): AlertActions {
  return {
    acknowledge: alert.can.acknowledge && !alert.acknowledged,
    dismissOnConsole: alert.can.dismiss,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The values of an alert's sentence: numbers stay numbers (plurals), a date is formatted, the
 * place of an area is not on the phone (the line says the academy instead), and a renewal not
 * named reads as not started (a message that selects on it needs a value).
 */
export function alertValues(
  params: AlertRow["params"],
  date: (iso: string) => string,
): Record<string, string | number> {
  const out: Record<string, string | number> = { renewal: "not_started", place: "" };
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "number") out[key] = value;
    else if (key === "areaId") continue;
    else if (DATE.test(value)) out[key] = date(value);
    else out[key] = value;
  }
  return out;
}

/** The catalogue key of an alert's second line: the restricted words when the official sees only that it exists. */
export function alertDetailKey(alert: Pick<AlertRow, "signal" | "params" | "restricted">): string {
  if (alert.restricted) return "oversight.alerts.restricted";
  const suffix = alert.signal === "corrective_overdue" && alert.params.caseId ? "_case" : "";
  return `oversight.alerts.detail.${alert.signal}${suffix}`;
}

/** Where an alert is, as the screen words it. */
export type AlertWhere =
  | { kind: "restricted" }
  | { kind: "academy"; academy: NonNullable<AlertRow["academy"]> }
  | { kind: "academies"; count: number }
  | { kind: "none" };

export function alertWhere(
  alert: Pick<AlertRow, "restricted" | "academy" | "signal" | "params">,
): AlertWhere {
  if (alert.restricted) return { kind: "restricted" };
  if (alert.academy) return { kind: "academy", academy: alert.academy };
  const count = alert.params.count;
  if (alert.signal === "weather_alert" && typeof count === "number")
    return { kind: "academies", count };
  return { kind: "none" };
}

/** What a line of the brief opens on the phone: its own screen, or nothing (the web's work). */
export type BriefTarget = "/approvals" | "/alerts" | "visits" | null;

export function briefTarget(kind: DayBriefKind): BriefTarget {
  if (kind === "approvals") return "/approvals";
  if (kind === "alerts") return "/alerts";
  if (kind === "visits") return "visits";
  return null;
}

/** Whether any line of the brief is work the phone does not carry (cases, requests, evidence). */
export const hasWebOnlyLines = (lines: readonly DayBriefLine[]): boolean =>
  lines.some((l) => briefTarget(l.kind) === null);
