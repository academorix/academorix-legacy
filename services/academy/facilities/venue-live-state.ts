import {
  blocksAffecting,
  resourcesOverlap,
  utcToLocal,
  type FacilityBlock,
  type FacilityBooking,
  type SchedulingResource,
} from "@academorix/domain";
import {
  dayOfYear,
  DEFAULT_PIN,
  flag,
  specOf,
  sunPosition,
  type VenueLiveStatus,
  type VenueModel,
} from "@academorix/venue";

/*
 * Venue in 3D, the live page (L1 to L3): what is on each drawn space of a venue at one moment. Pure: the
 * caller passes the moment and the data, nothing here reads a clock or a database. Places and counts only: a
 * hire shows as "Hired" whoever the hirer is (a person is never a line), and no field carries a name.
 */

const MINUTE = 60_000;
/** Something starting within this long makes a free space "next". */
export const NEXT_WITHIN_MS = 60 * MINUTE;
/** Floodlights stay on this long after the last thing on a lit space ends. */
export const LIGHTS_AFTER_MS = 30 * MINUTE;
/** Upcoming things listed per space (the Details tab). */
export const UPCOMING_MAX = 4;
/** True sunset: the sun's centre 0.833 degrees under the horizon. */
/** Floodlights go on at dusk, before true sunset: once the sun is under 6 degrees (the engine fades its lamps in from 9). */
const LIGHTS_SUN_DEG = 6;

export interface LiveSession {
  id: string;
  title: string;
  teamId: string;
  start: string;
  end: string;
  resourceIds: readonly string[];
  status?: string;
}

export type LiveBooking = Pick<
  FacilityBooking,
  "id" | "resourceId" | "kind" | "status" | "title" | "start" | "end" | "customer"
>;

export interface LiveInput {
  /** The moment, epoch milliseconds. */
  at: number;
  model: VenueModel;
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[];
  sessions: readonly LiveSession[];
  /** Roster size per team id (counts only). */
  rosterSizes: Readonly<Record<string, number>>;
  bookings: readonly LiveBooking[];
  blocks: readonly FacilityBlock[];
  /** The branch's IANA zone, for the local sunset. */
  timeZone: string;
  /** Checked-in athletes per session id, when an attendance read exists; absent counts as none. */
  checkedIn?: Readonly<Record<string, number>>;
}

export type UpcomingKind = "session" | "hire" | "hold" | "closed";

export interface UpcomingWire {
  kind: UpcomingKind;
  /** The session title, a staff hold's title, or null (a hire and a closure carry no name). */
  line: string | null;
  startsAt: string;
  endsAt: string;
}

export interface VenueLiveSpaceWire {
  status: VenueLiveStatus;
  /** The session title, or "Hired"; never a hirer's name. */
  line?: string;
  /** Arrived of expected (counts only); null when the space is not counted. */
  count: { in: number; expected: number } | null;
  /** When the thing on now (or next) starts and ends; null when free. */
  startsAt: string | null;
  endsAt: string | null;
  /** What is coming on this space after the moment, soonest first. */
  upcoming: UpcomingWire[];
}

export interface VenueLiveTotals {
  /** Sessions running now (a session on several spaces counts once). */
  sessions: number;
  hires: number;
  /** Spaces with two things at once. */
  clashes: number;
  /** Athletes expected on the sessions running now, and how many have arrived. */
  expected: number;
  in: number;
}

export interface VenueLiveState {
  spaces: Record<string, VenueLiveSpaceWire>;
  lightsOn: string[];
  totals: VenueLiveTotals;
}

interface Item {
  key: string;
  kind: "session" | "hire" | "hold";
  line: string | null;
  start: number;
  end: number;
  teamId: string | null;
}

const HIRED = "Hired";

/** A hire never names anyone; a staff hold shows its own title; a hold made for a person reads "Hired". */
function lineOf(b: LiveBooking): string | null {
  if (b.kind === "hire") return HIRED;
  return b.customer.kind === "internal" ? b.title : HIRED;
}

/** Dusk or later at the venue's pin, on the branch's clock: the sun under LIGHTS_SUN_DEG. */
export function isDark(at: number, model: VenueModel, timeZone: string): boolean {
  const pin = model.plot.pin ?? DEFAULT_PIN;
  const local = utcToLocal(new Date(at), timeZone);
  const hour = Number(local.slice(11, 13)) + Number(local.slice(14, 16)) / 60;
  const minute = Math.floor(at / MINUTE) * MINUTE;
  const utcOffset = (Date.parse(`${local}:00Z`) - minute) / 3_600_000;
  const sun = sunPosition({
    lat: pin.lat,
    lng: pin.lng,
    day: dayOfYear(local.slice(0, 10)),
    hour,
    utcOffset,
  });
  return sun.elDeg < LIGHTS_SUN_DEG;
}

export function computeVenueLive(input: LiveInput): VenueLiveState {
  const { at, model, resources, timeZone } = input;
  const iso = (ms: number) => new Date(ms).toISOString();
  const atIso = iso(at);

  const sessions = input.sessions.filter((s) => s.status !== "cancelled" && s.status !== "skipped");
  const dark = isDark(at, model, timeZone);

  const spaces: Record<string, VenueLiveSpaceWire> = {};
  const lightsOn: string[] = [];
  const runningSessions = new Map<string, number>();
  const runningHires = new Set<string>();
  let clashes = 0;
  let inNow = 0;

  for (const sp of model.spaces) {
    const rid = sp.resourceId;
    if (!rid) continue;
    const items: Item[] = [
      ...sessions
        .filter((s) =>
          s.resourceIds.some((x) => resourcesOverlap(x as never, rid as never, resources)),
        )
        .map<Item>((s) => ({
          key: `s:${s.id}`,
          kind: "session",
          line: s.title,
          start: Date.parse(s.start),
          end: Date.parse(s.end),
          teamId: s.teamId,
        })),
      ...input.bookings
        .filter(
          (b) =>
            b.status !== "cancelled" && resourcesOverlap(b.resourceId, rid as never, resources),
        )
        .map<Item>((b) => ({
          key: `b:${b.id}`,
          kind: b.kind === "hold" ? "hold" : "hire",
          line: lineOf(b),
          start: Date.parse(b.start),
          end: Date.parse(b.end),
          teamId: null,
        })),
    ].sort((x, y) => x.start - y.start);

    const now = items.filter((i) => i.start <= at && at < i.end);
    const later = items.filter((i) => i.start > at);
    const blocksNow = blocksAffecting(rid as never, atIso, iso(at + 1), input.blocks, resources);
    const laterBlocks = input.blocks
      .filter(
        (b) => Date.parse(b.start) > at && resourcesOverlap(b.resourceId, rid as never, resources),
      )
      .sort((x, y) => x.start.localeCompare(y.start));

    const upcoming: UpcomingWire[] = [
      ...later.map<UpcomingWire>((i) => ({
        kind: i.kind,
        line: i.kind === "hire" ? null : i.line,
        startsAt: iso(i.start),
        endsAt: iso(i.end),
      })),
      ...laterBlocks.map<UpcomingWire>((b) => ({
        kind: "closed",
        line: null,
        startsAt: b.start,
        endsAt: b.end,
      })),
    ]
      .sort((x, y) => x.startsAt.localeCompare(y.startsAt))
      .slice(0, UPCOMING_MAX);

    const expectedOf = (i: Item) => (i.teamId ? (input.rosterSizes[i.teamId] ?? 0) : 0);
    const countOf = (i: Item) => {
      const expected = expectedOf(i);
      if (i.kind !== "session" || expected <= 0) return null;
      return { in: Math.min(expected, input.checkedIn?.[i.key.slice(2)] ?? 0), expected };
    };

    let status: VenueLiveStatus = "free";
    let line: string | undefined;
    let count: VenueLiveSpaceWire["count"] = null;
    let startsAt: string | null = null;
    let endsAt: string | null = null;
    if (blocksNow.length) {
      const b = blocksNow[0]!;
      status = "closed";
      startsAt = b.start;
      endsAt = b.end;
    } else if (now.length >= 2) {
      status = "clash";
      startsAt = iso(Math.max(...now.map((i) => i.start)));
      endsAt = iso(Math.min(...now.map((i) => i.end)));
    } else if (now.length === 1) {
      const i = now[0]!;
      status = i.kind === "hire" ? "hired" : "live";
      line = i.line ?? undefined;
      count = countOf(i);
      startsAt = iso(i.start);
      endsAt = iso(i.end);
    } else {
      const n = later[0];
      if (n && n.start - at <= NEXT_WITHIN_MS) {
        status = "next";
        line = n.line ?? undefined;
        count = countOf(n);
        startsAt = iso(n.start);
        endsAt = iso(n.end);
      }
    }

    // totals: each running thing once, however many spaces it covers
    if (status === "live" || status === "hired" || status === "clash") {
      for (const i of now) {
        if (i.kind === "session") runningSessions.set(i.key, expectedOf(i));
        else if (i.kind === "hire") runningHires.add(i.key);
      }
      if (status === "clash") clashes += 1;
    }

    // floodlights: a lit space with something on now, or that ended within 30 minutes, after sunset
    if (
      dark &&
      flag(specOf(sp), "lit") &&
      items.some((i) => i.start <= at && at < i.end + LIGHTS_AFTER_MS)
    )
      lightsOn.push(sp.id);

    spaces[sp.id] = { status, ...(line ? { line } : {}), count, startsAt, endsAt, upcoming };
  }

  for (const key of runningSessions.keys()) inNow += input.checkedIn?.[key.slice(2)] ?? 0;
  let expected = 0;
  for (const n of runningSessions.values()) expected += n;
  return {
    spaces,
    lightsOn,
    totals: {
      sessions: runningSessions.size,
      hires: runningHires.size,
      clashes,
      expected,
      in: Math.min(inNow, expected),
    },
  };
}
