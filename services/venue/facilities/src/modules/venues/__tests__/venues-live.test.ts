import type { FacilityBlock } from "@academorix/domain";
import { downtown, type VenueModel } from "@academorix/venue";
import { beforeAll, describe, expect, it } from "vitest";
import { facilities } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  at,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import {
  allCounted,
  computeVenueLive,
  groupLine,
  type LiveBooking,
  type LiveSession,
} from "../functions/venue-live-state";

/*
 * Venue in 3D, the live page (L1 to L3): the state of each drawn space at a moment, from sessions, hires,
 * holds and blocks; a session on a whole counts on its parts and back; clashes, "next", floodlights after
 * sunset; no person anywhere in the answer (L2: a free-text title, a hirer or an address never reaches the
 * wire; a line is a team name or a fixed word). Written to run under `encore test`.
 */

// --- the pure state, at a fixed moment (Dubai, 16 November 2026) -----------------------------------

const TZ = "Asia/Dubai";
const R = { p1: "res_p1", p1a: "res_p1a", p1b: "res_p1b", p2: "res_p2", pool: "res_pool" };
const RESOURCES = [
  { id: R.p1, parentId: null },
  { id: R.p1a, parentId: R.p1 },
  { id: R.p1b, parentId: R.p1 },
  { id: R.p2, parentId: null },
  { id: R.pool, parentId: null },
] as never;

const model = (): VenueModel => {
  const m = structuredClone(downtown);
  const link: Record<string, string> = {
    "pitch-1": R.p1,
    "pitch-1a": R.p1a,
    "pitch-1b": R.p1b,
    "pitch-2": R.p2,
    pool: R.pool,
  };
  m.spaces = m.spaces.map((s) => (link[s.id] ? { ...s, resourceId: link[s.id]! } : s));
  return m;
};

/** 17:30 in Dubai. */
const T = Date.parse("2026-11-16T13:30:00Z");
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const TEAM_NAMES = { team_u10: "U10 Boys" };
const PERSONAL_TITLE = "Birthday for Jane's son, call 0501234567";
const session = (id: string, resource: string, from: number, to: number): LiveSession => ({
  id,
  // a session's own free-text title: not an input of the live state, so it cannot reach the wire
  ...({ title: PERSONAL_TITLE } as object),
  teamId: "team_u10",
  start: iso(T + from * MIN),
  end: iso(T + to * MIN),
  resourceIds: [resource],
  status: "scheduled",
});
const hire = (
  id: string,
  resource: string,
  from: number,
  to: number,
  kind: "hire" | "hold" = "hire",
  customer: LiveBooking["customer"] = {
    kind: "external",
    name: "Jane Hirer",
    email: "jane@example.com",
    phone: null,
  },
): LiveBooking => ({
  id: id as never,
  resourceId: resource as never,
  kind,
  status: "confirmed",
  title: PERSONAL_TITLE,
  start: iso(T + from * MIN),
  end: iso(T + to * MIN),
  customer,
});
const run = (over: Partial<Parameters<typeof computeVenueLive>[0]> = {}) =>
  computeVenueLive({
    at: T,
    model: model(),
    resources: RESOURCES,
    sessions: [],
    rosterSizes: { team_u10: 14 },
    teamNames: TEAM_NAMES,
    bookings: [],
    blocks: [],
    timeZone: TZ,
    ...over,
  });

describe("computeVenueLive", () => {
  it("a session on now is live with its team's name and the roster as expected; nothing else is free", () => {
    const r = run({ sessions: [session("a", R.p2, -30, 30)] });
    expect(r.spaces["pitch-2"]).toMatchObject({
      status: "live",
      line: "U10 Boys",
      count: { in: 0, expected: 14 },
    });
    expect(r.spaces["pool"]!.status).toBe("free");
    expect(r.totals).toMatchObject({ sessions: 1, hires: 0, clashes: 0, expected: 14, in: 0 });
  });

  it("a session on a whole counts on its parts, and one on a part counts on the whole", () => {
    const whole = run({ sessions: [session("a", R.p1, -10, 50)] });
    expect(["pitch-1", "pitch-1a", "pitch-1b"].map((k) => whole.spaces[k]!.status)).toEqual([
      "live",
      "live",
      "live",
    ]);
    expect(whole.totals.sessions).toBe(1); // one session on three spaces counts once
    const part = run({ sessions: [session("a", R.p1a, -10, 50)] });
    expect(["pitch-1", "pitch-1a", "pitch-1b"].map((k) => part.spaces[k]!.status)).toEqual([
      "live",
      "live",
      "free",
    ]);
  });

  it("two things at once is a clash, whichever way round they overlap", () => {
    const r = run({
      sessions: [session("a", R.p1, -10, 50), session("b", R.p1a, 0, 30)],
    });
    expect(r.spaces["pitch-1a"]!.status).toBe("clash");
    expect(r.spaces["pitch-1b"]!.status).toBe("live");
    expect(r.totals.clashes).toBeGreaterThan(0);
    const hired = run({
      sessions: [session("a", R.p2, -10, 50)],
      bookings: [hire("bk1", R.p2, 0, 60)],
    });
    expect(hired.spaces["pitch-2"]!.status).toBe("clash");
  });

  it("a hire is 'Hired' and never names the hirer; a staff hold reads 'Held', never its title", () => {
    const r = run({
      bookings: [
        hire("bk1", R.p2, -10, 50),
        hire("bk2", R.pool, -10, 50, "hold", { kind: "internal", label: "Front desk" }),
      ],
    });
    expect(r.spaces["pitch-2"]).toMatchObject({ status: "hired", line: "Hired", count: null });
    expect(r.spaces["pool"]).toMatchObject({ status: "live", line: "Held" });
    expect(JSON.stringify(r)).not.toMatch(/Jane|Hirer|Birthday|jane@example/);
    expect(r.totals.hires).toBe(1);
  });

  it("no title, hirer, address or phone reaches the wire, for sessions, holds and hires, now or upcoming", () => {
    const r = run({
      sessions: [session("a", R.p2, -10, 50), session("b", R.pool, 20, 80)],
      bookings: [
        hire("bk1", R.p1, -10, 50),
        hire("bk2", R.p1a, 30, 90, "hold", { kind: "internal", label: "Front desk" }),
        hire("bk3", R.p1b, 30, 90, "hold"),
        hire("bk4", R.p1b, 100, 120),
      ],
    });
    const wire = JSON.stringify(r);
    expect(wire).not.toMatch(/Jane|Hirer|Birthday|jane@example|example\.com|0501234567/);
    expect(wire).not.toContain(PERSONAL_TITLE);
    // upcoming lines are a team name, a fixed word or null
    const lines = Object.values(r.spaces).flatMap((sp) => [
      sp.line,
      ...sp.upcoming.map((u) => u.line),
    ]);
    for (const l of lines)
      expect([undefined, null, "U10 Boys", "Session", "Held", "Hired"]).toContain(l);
  });

  it("a session whose team name is unknown, or could reach a person, reads 'Session'", () => {
    const unknown = run({ teamNames: {}, sessions: [session("a", R.p2, -30, 30)] });
    expect(unknown.spaces["pitch-2"]!.line).toBe("Session");
    for (const bad of [
      "Jane's mum jane@example.com",
      "Call 0501234567",
      "٠٥٠١٢٣٤٥٦٧ team",
      "०५० १२३ ४५६७",
      "0\u200b5\u200b0 123 4567",
      "050/123/4567",
      "<b>x</b>",
      "x".repeat(80),
      "  ",
    ]) {
      const r = run({ teamNames: { team_u10: bad }, sessions: [session("a", R.p2, -30, 30)] });
      expect(r.spaces["pitch-2"]!.line).toBe("Session");
    }
    // the strict rules of the old guard stay: any "@", and 7 or more digits in total, in any script (V2)
    for (const bad of [
      "@jane_coach",
      "Ring 0501 or 234567",
      "Coach ٠٥٠ or ١٢٣٤",
      "Room 1 2 3 4 5 6 7",
    ])
      expect(groupLine(bad), bad).toBe("Session");
    expect(groupLine("U10 Boys")).toBe("U10 Boys");
    expect(groupLine("Elite Squad 2026")).toBe("Elite Squad 2026");
  });

  it("a hold made for a person reads 'Hired' too", () => {
    const r = run({ bookings: [hire("bk1", R.pool, -10, 50, "hold")] });
    expect(r.spaces["pool"]).toMatchObject({ status: "live", line: "Hired" });
  });

  it("a block closes the space and its parts (and beats a single session)", () => {
    const block: FacilityBlock = {
      id: "blk_1" as never,
      resourceId: R.p1 as never,
      kind: "maintenance",
      reason: "Resurfacing",
      start: iso(T - 60 * MIN),
      end: iso(T + 120 * MIN),
      createdByUserId: "usr_1" as never,
      createdAt: iso(T - 1000 * MIN),
    };
    const r = run({ blocks: [block], sessions: [session("a", R.p1a, -10, 50)] });
    expect(["pitch-1", "pitch-1a", "pitch-1b"].map((k) => r.spaces[k]!.status)).toEqual([
      "closed",
      "closed",
      "closed",
    ]);
    expect(r.spaces["pitch-2"]!.status).toBe("free");
  });

  it("a free space with something within 60 minutes is 'next'; later than that it is free with it listed", () => {
    const r = run({
      sessions: [session("a", R.p2, 45, 105), session("b", R.pool, 90, 150)],
    });
    expect(r.spaces["pitch-2"]).toMatchObject({ status: "next", line: "U10 Boys" });
    expect(r.spaces["pool"]!.status).toBe("free");
    expect(r.spaces["pool"]!.upcoming).toHaveLength(1);
    expect(r.spaces["pool"]!.upcoming[0]).toMatchObject({ kind: "session", line: "U10 Boys" });
  });

  it("cancelled sessions and cancelled bookings count for nothing", () => {
    const r = run({
      sessions: [{ ...session("a", R.p2, -10, 50), status: "cancelled" }],
      bookings: [{ ...hire("bk1", R.pool, -10, 50), status: "cancelled" }],
    });
    expect(r.spaces["pitch-2"]!.status).toBe("free");
    expect(r.spaces["pool"]!.status).toBe("free");
  });

  it("floodlights: lit spaces with something on, after sunset, until 30 minutes after it ends", () => {
    // sunset in Dubai on 16 Nov is about 17:33 local; floodlights go on at dusk (sun under 6 degrees), so 17:30 is lit
    const on = run({ sessions: [session("a", R.p2, -30, 30)] });
    expect(on.lightsOn).toContain("pitch-2");
    expect(on.lightsOn).not.toContain("pool");
    const after = run({ at: T + 50 * MIN, sessions: [session("a", R.p2, -30, 30)] });
    expect(after.lightsOn).toContain("pitch-2"); // ended 20 minutes ago
    const later = run({ at: T + 70 * MIN, sessions: [session("a", R.p2, -30, 30)] });
    expect(later.lightsOn).not.toContain("pitch-2"); // ended 40 minutes ago
    // in the early afternoon the sun is up: no lights even with a session
    const noon = Date.parse("2026-11-16T09:00:00Z");
    const day = computeVenueLive({
      at: noon,
      model: model(),
      resources: RESOURCES,
      sessions: [
        { ...session("a", R.p2, 0, 0), start: iso(noon - 30 * MIN), end: iso(noon + 30 * MIN) },
      ],
      rosterSizes: {},
      teamNames: TEAM_NAMES,
      bookings: [],
      blocks: [],
      timeZone: TZ,
    });
    expect(day.spaces["pitch-2"]!.status).toBe("live");
    expect(day.lightsOn).toEqual([]);
  });

  it("checked-in counts, when given, are capped by the roster", () => {
    const r = run({
      sessions: [session("a", R.p2, -30, 30)],
      checkedIn: { a: 99 },
    });
    expect(r.spaces["pitch-2"]!.count).toEqual({ in: 14, expected: 14 });
    expect(r.totals).toMatchObject({ in: 14, expected: 14 });
  });

  it("a session attendance has no number for is unknown: the page claims no 'in' (V3)", () => {
    expect(allCounted(["a", "b"], { a: 3, b: 0 })).toBe(true); // a true 0 is known
    expect(allCounted(["a", "b"], { a: 3 })).toBe(false); // b is missing: unknown, not 0
    expect(allCounted(["a"], {})).toBe(false);
    expect(allCounted(["a"], null)).toBe(false); // attendance could not answer
    expect(allCounted([], {})).toBe(true); // nothing running, nothing to get wrong
  });

  it("a shape with no schedule link is never listed", () => {
    const m = model();
    m.spaces = m.spaces.map((s) => ({ ...s, resourceId: null }));
    const r = run({ model: m, sessions: [session("a", R.p2, -30, 30)] });
    expect(r.spaces).toEqual({});
  });
});

// --- the endpoint -----------------------------------------------------------------------------

function linkedSample(w: OpsWorld): VenueModel {
  const m = structuredClone(downtown);
  const link: Record<string, string> = {
    "pitch-1": w.resources.pitch1,
    "pitch-2": w.resources.pitch2,
    pool: w.resources.pool,
  };
  m.spaces = m.spaces.map((s) => (link[s.id] ? { ...s, resourceId: link[s.id]! } : s));
  return m;
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("GET /facilities/venues/:venueId/live", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("vlive");
  });

  it("a venue with no published shape answers an empty live state, not an error", async () => {
    const r = await facilities.venueLive({ venueId: w.resources.venue }, { authData: w.owner });
    expect(r.spaces).toEqual({});
    expect(r.lightsOn).toEqual([]);
    expect(r.totals).toMatchObject({ sessions: 0, hires: 0, clashes: 0 });
  });

  it("shows a session live and next, a hire as Hired, a block as closed, never a person", async () => {
    const saved = await facilities.saveVenueDraft(
      {
        idempotencyKey: idem(),
        venueId: w.resources.venue,
        draftVersion: 0,
        model: linkedSample(w),
      },
      { authData: w.owner },
    );
    await facilities.publishVenue(
      { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: saved.draftVersion },
      { authData: w.owner },
    );
    await oneOff(w, 3, "17:00"); // Pitch 1, 17:00 to 18:00
    await facilities.createFacilityBooking(
      {
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
        resourceId: w.resources.pitch2,
        kind: "hire",
        title: "Birthday kickabout",
        start: at(3, "18:00").toISOString(),
        end: at(3, "19:00").toISOString(),
        headcount: 12,
        customer: { kind: "external", name: "Gulf Corporate League", email: "b@gcl.example" },
      },
      { authData: w.frontDesk },
    );
    await facilities.addFacilityBlock(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pool,
        kind: "maintenance",
        reason: "Filter change",
        start: at(3, "12:00").toISOString(),
        end: at(3, "14:00").toISOString(),
      },
      { authData: w.owner },
    );
    const q = (hhmm: string) =>
      facilities.venueLive(
        { venueId: w.resources.venue, at: at(3, hhmm).toISOString() },
        { authData: w.owner },
      );

    const during = await q("17:30");
    expect(during.spaces["pitch-1"]).toMatchObject({ status: "live", line: "U10 Boys" });
    expect(during.spaces["pitch-1"]!.count!.expected).toBeGreaterThan(0);
    expect(during.spaces["pitch-1"]!.count!.in).toBe(0);
    // attendance has no observed mark for the session yet: unknown, so the page says "expected", never "0 in" (V3)
    expect(during.checkInsCounted).toBe(false);
    expect(during.totals.sessions).toBe(1);
    // the hire is within 60 minutes: next, and "Hired" without the hirer
    expect(during.spaces["pitch-2"]).toMatchObject({ status: "next", line: "Hired" });

    const before = await q("16:30");
    expect(before.spaces["pitch-1"]!.status).toBe("next");

    const hired = await q("18:30");
    expect(hired.spaces["pitch-2"]).toMatchObject({ status: "hired", line: "Hired" });
    expect(hired.totals.hires).toBe(1);

    const closed = await q("13:00");
    expect(closed.spaces["pool"]!.status).toBe("closed");

    // the session's own title ("Training") and the hire's ("Birthday kickabout") never reach the wire
    expect(during.spaces["pitch-1"]!.line).not.toBe("Training");
    expect(JSON.stringify([during, hired, closed])).not.toMatch(
      /Gulf|Corporate|gcl\.example|Birthday|Training/,
    );
  });

  it("refuses a time that is not ISO, and a person who cannot see facilities", async () => {
    expect(
      await code(
        facilities.venueLive(
          { venueId: w.resources.venue, at: "next tuesday" },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(facilities.venueLive({ venueId: w.resources.venue }, { authData: w.coach })),
    ).toBe("not_found");
  });
});
