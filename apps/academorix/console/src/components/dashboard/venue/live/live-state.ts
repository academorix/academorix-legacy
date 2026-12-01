import type { VenueLiveShape, VenueLiveSpaceState } from "@academorix/api";
import { utcToLocal, zonedWallToUtc } from "@academorix/domain";
import {
  liveLabel,
  type LiveWord,
  type Space,
  type VenueLive,
  type VenueLiveStatus,
} from "@academorix/venue-geometry";

import type { useT } from "@/components/i18n/i18n";

type T = ReturnType<typeof useT>;

/*
 * The live Venue page's pure helpers: the shape of the server's answer into what the engine takes, the groups
 * of the list twin, the words of a chip, and the moments of the day. No React, no three.js. Counts and the
 * name of what is on only: there is no field for a person.
 */

/** The server writes a hire's line as this exact word; the page replaces it with the catalogue's word. */
export const HIRED_LINE = "Hired";

/** The catalogue's words for the fixed lines the server writes instead of a title (L2): a hire, a staff hold, a session with no group name. */
export interface LineWords {
  hired: string;
  held: string;
  session: string;
}

/** A fixed server line becomes the catalogue's word; a team's name stays as it is. */
export function lineText(line: string | null | undefined, w: LineWords): string | undefined {
  switch (line) {
    case "Hired":
      return w.hired;
    case "Held":
      return w.held;
    case "Session":
      return w.session;
    default:
      return line ?? undefined;
  }
}

/** The list twin's groups, most urgent first. */
export const GROUPS: readonly VenueLiveStatus[] = [
  "clash",
  "live",
  "next",
  "hired",
  "closed",
  "free",
];

/** The statuses that show a chip over the space. */
export const hasChip = (status: VenueLiveStatus | undefined) =>
  Boolean(status) && status !== "free";

export type Words = Record<LiveWord, string>;

export interface SpaceGroup {
  status: VenueLiveStatus;
  spaces: Space[];
}

/** Spaces grouped by what is on them (empty groups left out), each group by name. */
export function groupSpaces(spaces: readonly Space[], live: VenueLiveShape | null): SpaceGroup[] {
  const by = new Map<VenueLiveStatus, Space[]>();
  for (const s of spaces) {
    const status = live?.spaces[s.id]?.status ?? "free";
    by.set(status, [...(by.get(status) ?? []), s]);
  }
  return GROUPS.filter((g) => by.has(g)).map((status) => ({
    status,
    spaces: by.get(status)!.sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

/**
 * The server's answer as the engine's `VenueLive`. A coming thing carries its time in front of the name
 * ("18:00 Under-10 training"); a hire's line is the catalogue's word, never the server's English.
 */
export function toEngineLive(
  data: VenueLiveShape | undefined,
  clock: (iso: string) => string,
  lineWords: LineWords,
): VenueLive | null {
  if (!data) return null;
  const spaces: VenueLive["spaces"] = {};
  for (const [id, s] of Object.entries(data.spaces)) {
    const name = lineText(s.line, lineWords);
    spaces[id] = {
      status: s.status,
      line: s.status === "next" && s.startsAt ? `${clock(s.startsAt)} ${name ?? ""}`.trim() : name,
      count: s.count,
    };
  }
  return { at: data.at, spaces, lightsOn: data.lightsOn };
}

/** "13 of 14 in", or "14 expected" while check-ins are not counted. */
export function countText(
  count: { in: number; expected: number } | null | undefined,
  counted: boolean,
  t: T,
): string | null {
  if (!count) return null;
  return counted
    ? t("console.venue.count.in", { arrived: count.in, expected: count.expected })
    : t("console.venue.count.expected", { expected: count.expected });
}

/** What a chip says after the name: the word, what is on, the counts. Null for a free space. */
export function chipDetail(
  id: string,
  live: VenueLive | null,
  words: Words,
  counted: boolean,
  t: T,
): string | null {
  if (!live) return null;
  const l = liveLabel(id, live);
  if (l.word === "free") return null;
  return [words[l.word], l.line, countText(l.count, counted, t)].filter(Boolean).join(" · ");
}

/** The wall-clock hour (decimal) of an instant in a zone, for the 3D sun and the slider. */
export function hourIn(iso: string | number, timeZone: string): number {
  const local = utcToLocal(new Date(iso), timeZone);
  return Number(local.slice(11, 13)) + Number(local.slice(14, 16)) / 60;
}

/** The instant of a local hour (decimal) today in a zone, as ISO. */
export function momentToday(hour: number, timeZone: string, now = Date.now()): string {
  const day = utcToLocal(new Date(now), timeZone).slice(0, 10);
  const total = Math.round(hour * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return zonedWallToUtc(`${day}T${hh}:${mm}`, timeZone).toISOString();
}

/**
 * The calendar date and the UTC offset (hours, quarter hours kept) of an instant in a zone: what the 3D sun
 * needs to place itself over the venue's real spot. Taken from the data's own instant, never the clock.
 */
export function placeAt(
  instant: string | number,
  timeZone: string,
): { date: string; utcOffset: number } {
  const at = new Date(instant);
  const local = utcToLocal(at, timeZone);
  const wall = Date.parse(`${local.slice(0, 16)}:00Z`);
  const minute = Math.floor(at.getTime() / 60_000) * 60_000;
  return { date: local.slice(0, 10), utcOffset: Math.round(((wall - minute) / 3_600_000) * 4) / 4 };
}

/** A decimal hour as "17:30" (24 h; the slider's own text). */
export const hhmm = (h: number) =>
  `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

export const SLIDER_MIN = 6;
export const SLIDER_MAX = 23;
export const SLIDER_STEP = 0.25;

/** The current time snapped to the slider's quarter hours and its range. */
export const sliderNow = (timeZone: string, now = Date.now()): number =>
  Math.min(
    SLIDER_MAX,
    Math.max(SLIDER_MIN, Math.round(hourIn(now, timeZone) / SLIDER_STEP) * SLIDER_STEP),
  );

export type { VenueLiveSpaceState };

/**
 * The floor to show after a space is chosen. A floor shown alone follows the choice. The Plan draws one floor even on
 * "All floors" (the ground), so there a space on another floor brings its floor up; the 3D shows every floor and keeps
 * "All floors". `level` is the floor shown alone (null = every floor); the answer is the new `level` (unchanged when
 * nothing should move).
 */
export function floorAfterChoice(
  level: number | null,
  spaceLevel: number | null | undefined,
  planShown: boolean,
  hasLevels: boolean,
): number | null {
  if (spaceLevel == null || !hasLevels || level === spaceLevel) return level;
  if (level !== null || (planShown && spaceLevel !== 0)) return spaceLevel;
  return level;
}

/**
 * Whether the page says "last updated at hh:mm": there is an answer to keep showing and the latest refresh failed, is
 * paused, or the browser is offline. Without an answer there is nothing stale to show.
 */
export function isStale(input: {
  isError: boolean;
  online: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  hasData: boolean;
}): boolean {
  const offline = !input.online || input.fetchStatus === "paused";
  return (input.isError || offline) && input.hasData;
}
