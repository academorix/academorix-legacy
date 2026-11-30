// Academorix file contract:
// Purpose: the pure rules of the review timeline screen: reading a typed clock, checking an event draft against the match, and counting events by kind.
// Boundary: no React, no network; mirrors the server's checks (events-api.ts) so a mistake shows before the request, while the server stays the judge.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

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
export type DraftError = "kind" | "clock" | "afterEnd" | "number" | "offPitch" | "spotBoth";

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
    /** Both null: the event has no spot on the pitch. */
    xM: number | null;
    yM: number | null;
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
  // The spot is optional: both blank is an event with no spot; one blank is a mistake.
  const blank = (v: string) => v.trim() === "";
  let xM: number | null = null;
  let yM: number | null = null;
  if (blank(d.xM) !== blank(d.yM)) errors[blank(d.xM) ? "xM" : "yM"] = "spotBoth";
  else if (!blank(d.xM)) {
    xM = Number(d.xM);
    yM = Number(d.yM);
    if (!Number.isFinite(xM)) errors.xM = "number";
    else if (xM < 0 || (match.pitch && xM > match.pitch.lengthM)) errors.xM = "offPitch";
    if (!Number.isFinite(yM)) errors.yM = "number";
    else if (yM < 0 || (match.pitch && yM > match.pitch.widthM)) errors.yM = "offPitch";
  }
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
  xM: e.xM == null ? "" : String(Math.round(e.xM * 10) / 10),
  yM: e.yM == null ? "" : String(Math.round(e.yM * 10) / 10),
});

/** A fresh draft for "add an event": the first kind, at the given time, with no spot until the plan is clicked. */
export const emptyDraft = (atMs: number, clock: (ms: number) => string): EventDraft => ({
  kind: VIDEO_EVENT_KINDS[0],
  clock: clock(atMs),
  trackId: "",
  xM: "",
  yM: "",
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

/**
 * A click on the pitch plan as metres: `x`, `y` are the click's offset inside the plan and `width`,
 * `height` the plan's size on screen (the plan shows the pitch end to end, length along x). Clamped
 * to the pitch and rounded to a tenth of a metre.
 */
export function spotFromClick(
  click: { x: number; y: number; width: number; height: number },
  pitch: { lengthM: number; widthM: number },
): { xM: number; yM: number } {
  const share = (v: number, size: number) => (size > 0 ? Math.min(1, Math.max(0, v / size)) : 0);
  const round = (m: number) => Math.round(m * 10) / 10;
  return {
    xM: round(share(click.x, click.width) * pitch.lengthM),
    yM: round(share(click.y, click.height) * pitch.widthM),
  };
}

/** A row's words about who it is for: the player's name, else the shirt number, else the team. */
export function playerWords(
  trackId: string | null,
  tracks: readonly { trackId: string; shirtNumber: number | null; name: string | null }[],
): { shirt: number | null; name: string | null; linked: boolean } {
  const t = trackId ? tracks.find((x) => x.trackId === trackId) : undefined;
  return { shirt: t?.shirtNumber ?? null, name: t?.name ?? null, linked: !!t };
}
