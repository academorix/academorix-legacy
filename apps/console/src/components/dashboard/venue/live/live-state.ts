import type { VenueLiveShape, VenueLiveSpaceState } from "@academorix/api";
import { utcToLocal, zonedWallToUtc } from "@academorix/domain";
import {
  liveLabel,
  type LiveWord,
  type Space,
  type VenueLive,
  type VenueLiveStatus,
} from "@academorix/venue";

import type { useT } from "@/lib/i18n";

type T = ReturnType<typeof useT>;

/*
 * The live Venue page's pure helpers: the shape of the server's answer into what the engine takes, the groups
 * of the list twin, the words of a chip, and the moments of the day. No React, no three.js. Counts and the
 * name of what is on only: there is no field for a person.
 */

/** The server writes a hire's line as this exact word; the page replaces it with the catalogue's word. */
export const HIRED_LINE = "Hired";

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
  hired: string,
): VenueLive | null {
  if (!data) return null;
  const spaces: VenueLive["spaces"] = {};
  for (const [id, s] of Object.entries(data.spaces)) {
    const name = s.line === HIRED_LINE ? hired : s.line;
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
