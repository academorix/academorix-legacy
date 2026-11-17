// Academorix file contract:
// Purpose: the pure rules of the review timeline screen: reading a typed clock, checking an event draft against the match, and counting events by kind.
// Boundary: no React, no network; mirrors the server's checks (events-api.ts) so a mistake shows before the request, while the server stays the judge.
// Runtime: browser
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { VIDEO_EVENT_KINDS } from "@academorix/domain";
import type { VideoEventsView, VideoEventView } from "@academorix/api";

/** What the coach types for one event. Text fields stay text until they are checked. */
export interface EventDraft {
  kind: string;
  /** "12:34", "1:02:03" or whole seconds. */
  clock: string;
  /** A track id of our side, or "" for a team-level event. */
  trackId: string;
  /** Metres, as typed. */
  xM: string;
  yM: string;
}

export type DraftField = "kind" | "clock" | "xM" | "yM";

/** i18n keys of the reasons a draft is refused (console.video.events.error.*). */
export type DraftError = "kind" | "clock" | "afterEnd" | "number" | "offPitch";

/** "12:34" → 754000; "1:02:03" → 3723000; "90" → 90000; anything else → null. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  if (parts.length > 1 && parts.slice(1).some((p) => p > 59)) return null;
  const seconds = parts.reduce((n, p) => n * 60 + p, 0);
  return Number.isSafeInteger(seconds) ? seconds * 1000 : null;
}

export interface DraftOk {
  ok: true;
  value: {
    kind: VideoEventView["kind"];
    tMs: number;
    trackId: string | null;
    xM: number;
    yM: number;
  };
}
export interface DraftBad {
  ok: false;
  errors: Partial<Record<DraftField, DraftError>>;
}

/** The draft as a request, or the first reason per field. */
export function checkDraft(
  d: EventDraft,
  match: Pick<VideoEventsView, "durationS" | "pitch">,
): DraftOk | DraftBad {
  const errors: DraftBad["errors"] = {};
  if (!(VIDEO_EVENT_KINDS as readonly string[]).includes(d.kind)) errors.kind = "kind";
  const tMs = parseClock(d.clock);
  if (tMs === null) errors.clock = "clock";
  else if (match.durationS != null && tMs > match.durationS * 1000) errors.clock = "afterEnd";
  const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
  const xM = num(d.xM);
  const yM = num(d.yM);
  if (!Number.isFinite(xM)) errors.xM = "number";
  else if (xM < 0 || (match.pitch && xM > match.pitch.lengthM)) errors.xM = "offPitch";
  if (!Number.isFinite(yM)) errors.yM = "number";
  else if (yM < 0 || (match.pitch && yM > match.pitch.widthM)) errors.yM = "offPitch";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      kind: d.kind as VideoEventView["kind"],
      tMs: tMs!,
      trackId: d.trackId === "" ? null : d.trackId,
      xM,
      yM,
    },
  };
}

/** The draft an existing event starts from (the editor opens on it). */
export const draftOf = (e: VideoEventView, clock: (ms: number) => string): EventDraft => ({
  kind: e.kind,
  clock: clock(e.tMs),
  trackId: e.trackId ?? "",
  xM: String(Math.round(e.xM * 10) / 10),
  yM: String(Math.round(e.yM * 10) / 10),
});

/** A fresh draft for "add an event": the first kind, at the given time, at the pitch's centre. */
export const emptyDraft = (
  atMs: number,
  pitch: VideoEventsView["pitch"],
  clock: (ms: number) => string,
): EventDraft => ({
  kind: VIDEO_EVENT_KINDS[0],
  clock: clock(atMs),
  trackId: "",
  xM: pitch ? String(Math.round(pitch.lengthM / 2)) : "",
  yM: pitch ? String(Math.round(pitch.widthM / 2)) : "",
});

/** How many events of each kind (kinds with none are left out). */
export function countByKind(
  events: readonly VideoEventView[],
): { kind: VideoEventView["kind"]; count: number }[] {
  const n = new Map<string, number>();
  for (const e of events) n.set(e.kind, (n.get(e.kind) ?? 0) + 1);
  return VIDEO_EVENT_KINDS.filter((k) => n.has(k)).map((kind) => ({ kind, count: n.get(kind)! }));
}

/** Events a coach changed or added, for the "edited" line. */
export const editedCount = (events: readonly VideoEventView[]): number =>
  events.filter((e) => e.source !== "detected").length;
