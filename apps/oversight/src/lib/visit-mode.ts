import type {
  PackTimings,
  PauseReason,
  TimelineEntry,
  TimelineIncident,
  VisitEventKind,
  VisitModeState,
  VisitTimeline,
} from "@academorix/oversight-api";
import { timeOutlierOf, timeRatioOf } from "@academorix/oversight-api/checklist";
import type { VisitTimeOutlier } from "@academorix/oversight-api";

import type { OutboxItem } from "./outbox.ts";

/*
 * Visit mode as pure rules (no React, no storage: the node test runs this file as it is). From Start to Close the
 * app shows only the visit. This file works out three things for the screens:
 *
 *   the mode       on site, paused, away or closed, from what the server last said (`getVisitTime`) with the
 *                  pauses, resumes, starts and closes still waiting on the phone laid over it, so a pause made
 *                  with no signal shows at once and the clock stops at the press, not at the arrival of the call
 *   the clock      the on-site seconds at this moment: the server's count at the time of the read, plus the time
 *                  since while the visit is active, with the device's own times of the waiting items
 *   the events     the app leaving and coming back, as events (a time and a kind, never a position and never a
 *                  trail), and the timeline the office reads (events, pauses, stamps, incidents, amendments)
 *
 * Time is taken by the app, never typed. The inspector sees the clock and what is kept; the analysis is the
 * office's (`can.reviewVisits`).
 */

export const PAUSE_REASONS: readonly PauseReason[] = ["incident", "break", "office_call", "other"];

/** What the chip says: where the visit stands. "Away" is the time the app was out of sight, said by the timeline. */
export type ModeChip = "not_started" | "on_site" | "paused" | "away" | "closed";

export interface ModeBase {
  mode: VisitModeState["mode"];
  /** On-site seconds, not counting a pause, as the server counted them when it was asked. */
  onSiteSeconds: number;
  pauseReason?: PauseReason;
  since?: string;
}

export interface LiveMode {
  mode: VisitModeState["mode"];
  chip: ModeChip;
  onSiteSeconds: number;
  pauseReason?: PauseReason;
  /** A pause or a resume of this phone has not reached the server yet. */
  waiting: boolean;
}

const msOf = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** Mode-changing items that the last read does not show: the visit's unsent ones, and the ones sent after the read. */
function unseen(items: readonly OutboxItem[], inspectionId: string, readAt: number): OutboxItem[] {
  return items
    .filter(
      (i) =>
        i.inspectionId === inspectionId &&
        !i.parentId &&
        (i.kind === "start" || i.kind === "pause" || i.kind === "resume" || i.kind === "close") &&
        (i.state === "queued" ||
          i.state === "sending" ||
          (i.state === "blocked" &&
            (i.blockedBy === "earlier_failed" || i.blockedBy === "photo_failed")) ||
          (i.state === "sent" && (i.sentAt ?? 0) > readAt)),
    )
    .sort((a, b) => a.seq - b.seq);
}

/**
 * The visit's mode and on-site seconds at `now`: the server's answer at `readAt`, then each unseen start, pause,
 * resume and close of this phone in the order they were made, each at the device's own time of the press (never
 * before the read, never after now). A pause counted from the press, not from the arrival of the call.
 */
export function liveModeOf(
  base: ModeBase | undefined,
  items: readonly OutboxItem[],
  inspectionId: string,
  readAt: number,
  now: number,
): LiveMode {
  let mode: VisitModeState["mode"] = base?.mode ?? "not_started";
  let reason = base?.pauseReason;
  let seconds = base?.onSiteSeconds ?? 0;
  let cursor = Math.min(readAt, now);
  let waiting = false;
  for (const item of unseen(items, inspectionId, readAt)) {
    const at = Math.min(now, msOf(item.capturedAt));
    if (item.kind === "start") {
      if (mode === "not_started") {
        mode = "active";
        cursor = at;
      }
      continue;
    }
    const t = Math.max(cursor, at);
    if (mode === "active") seconds += (t - cursor) / 1000;
    cursor = t;
    if (item.kind === "pause" && mode === "active") {
      mode = "paused";
      reason = item.payload.kind === "pause" ? item.payload.reason : undefined;
      waiting ||= item.state !== "sent";
    } else if (item.kind === "resume" && mode === "paused") {
      mode = "active";
      reason = undefined;
      waiting ||= item.state !== "sent";
    } else if (item.kind === "close") {
      mode = "closed";
    }
  }
  if (mode === "active") seconds += Math.max(0, now - cursor) / 1000;
  const chip: ModeChip =
    mode === "active"
      ? "on_site"
      : mode === "paused"
        ? "paused"
        : mode === "closed"
          ? "closed"
          : "not_started";
  return {
    mode,
    chip,
    onSiteSeconds: Math.max(0, Math.floor(seconds)),
    ...(mode === "paused" && reason ? { pauseReason: reason } : {}),
    waiting,
  };
}

/** Whole hours and minutes of a number of seconds (the screen says them with the catalogue's words and Latin digits). */
export function durationParts(seconds: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.floor(seconds));
  return { hours: Math.floor(total / 3600), minutes: Math.floor((total % 3600) / 60) };
}

/** Minutes, rounded to the nearest, for a figure of the office's table. */
export const minutesOf = (seconds: number): number => Math.round(Math.max(0, seconds) / 60);

/* ------------------------------------------------------------------------------------ the pack's time */

export type PackTimeState = "not_yet" | "under" | "over";

export interface PackTimeView {
  usualMinutes: number;
  minutes: number;
  ratio: number | null;
  /** The bar's fill, 0 to 100 (the usual time is the whole bar). */
  fill: number;
  state: PackTimeState;
}

/** The usual minutes of the visit's pack, or the default for a pack with no timing yet. */
export function usualMinutesOf(
  timings: PackTimings | undefined,
  packId: string | undefined,
): number {
  if (!timings) return 0;
  const found = packId ? timings.timings.find((t) => t.packId === packId) : undefined;
  return found && found.usualMinutes > 0 ? found.usualMinutes : timings.defaultMinutes;
}

/**
 * The time on site against the usual time of the visit's pack, for the inspector: neutral words, no verdict and no
 * flag (the office reads outliers; the inspector is never hurried).
 */
export function packTimeOf(usualMinutes: number, onSiteSeconds: number): PackTimeView {
  const ratio = timeRatioOf(onSiteSeconds, usualMinutes);
  const fill = ratio === null ? 0 : Math.min(100, Math.round(ratio * 100));
  return {
    usualMinutes,
    minutes: Math.floor(Math.max(0, onSiteSeconds) / 60),
    ratio,
    fill,
    state: ratio === null ? "not_yet" : ratio > 1 ? "over" : "under",
  };
}

/** An outlier of a closed visit, for the office (never for the inspector, never a verdict). */
export const outlierOf = (
  onSiteSeconds: number,
  usualMinutes: number,
): VisitTimeOutlier | undefined => timeOutlierOf(timeRatioOf(onSiteSeconds, usualMinutes));

/* ------------------------------------------------------------------------------------ the app's events */

export interface AwayState {
  /** The device's time (ms) when the app went out of sight; `null` while it is in sight. */
  leftAt: number | null;
}

export interface AwayStep {
  state: AwayState;
  /** The event to write, if the change is one: a time and a kind, never a place. */
  event?: { kind: Extract<VisitEventKind, "app_left" | "app_returned">; at: number };
  /** On return: how long the app was out of sight, in whole seconds. */
  awaySeconds?: number;
}

/**
 * The app leaving and coming back as events. Only a change is an event; a second "hidden" without a "visible"
 * between is the same absence. Nothing is kept of where the phone was.
 */
export function awayStep(state: AwayState, visible: boolean, now: number): AwayStep {
  if (!visible) {
    if (state.leftAt !== null) return { state };
    return { state: { leftAt: now }, event: { kind: "app_left", at: now } };
  }
  if (state.leftAt === null) return { state };
  return {
    state: { leftAt: null },
    event: { kind: "app_returned", at: now },
    awaySeconds: Math.max(0, Math.round((now - state.leftAt) / 1000)),
  };
}

/** A return shorter than this is not said to the inspector (a switch to the camera or the dialler). */
export const AWAY_NOTICE_SECONDS = 60;

/* ------------------------------------------------------------------------------------ the timeline */

export type TimelineKind =
  | "event"
  | "pause"
  | "resume"
  | "left"
  | "returned"
  | "stamp"
  | "incident"
  | "amendment";

export interface TimelineRow {
  id: string;
  at: string;
  kind: TimelineKind;
  /** An event's kind, a pause's reason, a stamp's kind, an incident's kind. */
  word?: string;
  /** A section or item key of an event (never a person). */
  ref?: string;
  /** Seconds of an absence, on its return. */
  seconds?: number;
  incident?: TimelineIncident;
  amendmentIndex?: number;
}

/** App-left and app-returned are rows of their own from `outOfApp`; the plain entries are the rest. */
const AWAY_EVENTS: readonly VisitEventKind[] = ["app_left", "app_returned", "pause", "resume"];

/**
 * One list, oldest first, of what the timeline holds: events, pauses and resumes, absences, stamps, incidents and
 * amendments. An entry the pauses or absences already say is not listed twice. The device's own time orders it.
 */
export function timelineRows(timeline: VisitTimeline): TimelineRow[] {
  const rows: TimelineRow[] = [];
  timeline.entries.forEach((e: TimelineEntry) => {
    if (AWAY_EVENTS.includes(e.kind)) return;
    rows.push({
      id: `e${e.seq}`,
      at: e.at,
      kind: "event",
      word: e.kind,
      ...(e.ref ? { ref: e.ref } : {}),
    });
  });
  timeline.pauses.forEach((p, i) => {
    rows.push({ id: `p${i}`, at: p.from, kind: "pause", word: p.reason });
    if (p.to) rows.push({ id: `r${i}`, at: p.to, kind: "resume", word: p.reason });
  });
  timeline.outOfApp.forEach((o, i) => {
    rows.push({ id: `l${i}`, at: o.from, kind: "left" });
    if (o.to) rows.push({ id: `b${i}`, at: o.to, kind: "returned", seconds: o.seconds });
  });
  timeline.stamps.forEach((s) => {
    rows.push({ id: `s${s.stampId}`, at: s.deviceTime, kind: "stamp", word: s.kind });
  });
  timeline.incidents.forEach((x) => {
    rows.push({ id: `i${x.incidentId}`, at: x.at, kind: "incident", word: x.kind, incident: x });
  });
  timeline.amendments.forEach((a, i) => {
    rows.push({ id: `a${a.id}`, at: a.at, kind: "amendment", ref: a.itemKey, amendmentIndex: i });
  });
  return rows.sort((a, b) => msOf(a.at) - msOf(b.at) || a.id.localeCompare(b.id));
}

/** How many of each kind of row, for the line above the list. */
export function timelineCounts(rows: readonly TimelineRow[]): Record<TimelineKind, number> {
  const out: Record<TimelineKind, number> = {
    event: 0,
    pause: 0,
    resume: 0,
    left: 0,
    returned: 0,
    stamp: 0,
    incident: 0,
    amendment: 0,
  };
  for (const r of rows) out[r.kind] += 1;
  return out;
}

/** The absence still open on the timeline: the app was out of sight and has not come back (the chip says "away"). */
export function awayNow(timeline: Pick<VisitTimeline, "outOfApp">): boolean {
  return timeline.outOfApp.some((o) => o.to === undefined);
}

/** The chip the office sees for a visit: the timeline's own state wins over "on site" while the app is away. */
export function chipOfTimeline(
  mode: VisitModeState["mode"] | undefined,
  timeline: Pick<VisitTimeline, "outOfApp">,
): ModeChip {
  if (mode === "closed") return "closed";
  if (mode === "paused") return "paused";
  if (mode === "not_started" || mode === undefined) return "not_started";
  return awayNow(timeline) ? "away" : "on_site";
}
