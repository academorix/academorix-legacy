/*
 * The live state of a venue (L1, L2): what the 3D scene and the plan show on top of the shape, passed in by the
 * page and never stored in the model. Only places, programme colours, the name of what is on (a session or a
 * group) and counts: there is no field for a person, so none can be sent (L2). No three.js, no React.
 */

export type VenueLiveStatus = "free" | "next" | "live" | "hired" | "clash" | "closed";

export interface VenueLiveSpace {
  status: VenueLiveStatus;
  /** The programme's colour as a CSS colour; the product's accent when none. */
  programmeColor?: string;
  /** What is on: a session or group name, never a person. */
  line?: string;
  /** Who has arrived of how many are expected (counts only); null when the room is not counted. */
  count?: { in: number; expected: number } | null;
}

export interface VenueLive {
  /** The moment this state is true for (ISO 8601). */
  at: string;
  /** By the model's space id. A space not listed is free. */
  spaces: Record<string, VenueLiveSpace>;
  /** The spaces whose floodlights are on (model space ids). */
  lightsOn: string[];
}

/** The words a chip can say. The console maps each to its catalogue string; the engine never returns English text. */
export type LiveWord = "live" | "next" | "hired" | "clash" | "free" | "closed";

export interface LiveLabel {
  word: LiveWord;
  /** What is on (a session or group name), trimmed to one short line; null when none. */
  line: string | null;
  /** "13 of 14 in": counts only, set for a space that is on now or next and is counted. */
  count: { in: number; expected: number } | null;
}

const LINE_MAX = 48;

/** One line, no control characters, at most 48 characters. */
const oneLine = (v: string | undefined): string | null => {
  if (!v) return null;
  const t = [...v]
    .map((c) => (c.charCodeAt(0) < 32 ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  return t.length > LINE_MAX ? `${t.slice(0, LINE_MAX - 1)}…` : t;
};

const whole = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/**
 * What a chip over a space says: a key (`word`), the name of what is on, and the counts. `space` is the space's
 * live row, or its model space id to look it up in `live`; a space with no row is free.
 */
export function liveLabel(
  space: VenueLiveSpace | string | null | undefined,
  live?: VenueLive | null,
): LiveLabel {
  const row = typeof space === "string" ? live?.spaces[space] : (space ?? undefined);
  if (!row || row.status === "free") return { word: "free", line: null, count: null };
  const counted = (row.status === "live" || row.status === "next") && row.count;
  return {
    word: row.status,
    // a hire's line could name the hirer (a person): only what is on now or next shows its name
    line: row.status === "live" || row.status === "next" ? oneLine(row.line) : null,
    count: counted ? { in: whole(row.count!.in), expected: whole(row.count!.expected) } : null,
  };
}

/** The ids of the spaces whose floodlights are on in a live state. */
export const lightsOnSet = (live: VenueLive | null | undefined): Set<string> =>
  new Set(live?.lightsOn ?? []);
