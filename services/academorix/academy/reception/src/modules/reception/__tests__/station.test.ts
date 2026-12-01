import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { reception as frontdesk } from "~encore/clients";

import { withTenant } from "@academorix/db";

import { overrideRateLimitClock, type RateLimitKey } from "#lib/rate-limit";
import { authAs, grant, idem } from "#lib/testing";
import {
  dayFromNow,
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { ArrivalRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { stationLookups } from "../services/station-cache.service";

/*
 * The check-in station's own endpoints (review H3 + M2): a counts-only board, a lookup by first
 * name + last initial for today's expected children, and a check-in whose answer is a label.
 * The opsWorld U10 team has Adam Haddad (athletes[0]) and Kid1..Kid5 Family1..Family5; U12 has
 * Girl0..Girl3 Family0..Family3.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const NAMES = ["Adam", "Haddad", "Kid1", "Family1", "Kid2", "Girl0", "Family0"];

let w: OpsWorld;
let session: string;
beforeAll(async () => {
  w = await opsWorld("stn");
  session = await oneOff(w, 0, laterToday());
});

describe("station board (M2)", () => {
  it("answers counts and ids with a state, and names nobody", async () => {
    const b = await frontdesk.stationBoard({ authData: w.frontDesk });
    expect(b.date).toBe(dayFromNow(0));
    const s = b.sessions.find((x) => x.eventId === session)!;
    expect(s.counts.expected).toBe(w.u10.athletes.length);
    expect(s.athletes.map((a) => a.athleteId).sort()).toEqual([...w.u10.athletes].sort());
    expect(s.athletes.every((a) => a.state === "expected")).toBe(true);
    expect(s.canCheckIn).toBe(true);
    expect(b.can.checkIn).toBe(true);
    // Nothing that names a child, shows a face, flags medical need or lists who may collect.
    const text = JSON.stringify(b);
    for (const n of NAMES) expect(text).not.toContain(n);
    for (const k of ["name", "photoUrl", "pickupList", "pickedUpBy", "hasMedicalAlert"])
      expect(text).not.toContain(`"${k}"`);
    expect(Object.keys(s).sort()).toEqual(
      [
        "athletes",
        "canCheckIn",
        "cancelled",
        "counts",
        "endsAt",
        "eventId",
        "phase",
        "startsAt",
        "teamName",
        "title",
      ].sort(),
    );
  });

  it("is for desk roles only", async () => {
    expect(await code(frontdesk.stationBoard({ authData: w.guardian }))).toBe("permission_denied");
    expect(await code(frontdesk.stationBoard({ authData: w.coach }))).toBe("permission_denied");
  });

  it("scope: a desk user of another branch sees no sessions; the active scope narrows further", async () => {
    const outsider = authAs({
      tenantID: w.tenantId,
      grants: [grant("front_desk", `${w.rootPath}.elsewhere`)],
    });
    const mine = await frontdesk.stationBoard({ authData: outsider });
    expect(mine.sessions.map((s) => s.eventId)).not.toContain(session);
    expect(mine.can.checkIn).toBe(false);
    const narrowed = await frontdesk.stationBoard({
      authData: { ...w.frontDesk, activeScopePath: `${w.rootPath}.elsewhere` },
    });
    expect(narrowed.sessions.map((s) => s.eventId)).not.toContain(session);
  });
});

describe("station lookup (H3)", () => {
  it("finds a child expected today by first name + last initial, as a label", async () => {
    const r = await frontdesk.stationLookup({ q: "Adam H" }, { authData: w.frontDesk });
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0]).toEqual({
      athleteId: w.u10.athletes[0],
      label: "Adam H.",
      eventId: session,
      sessionTitle: "Training",
      state: "expected",
      canCheckIn: true,
    });
    const again = await frontdesk.stationLookup({ q: " adam  h. " }, { authData: w.frontDesk });
    expect(again.matches.map((m) => m.athleteId)).toEqual([w.u10.athletes[0]]);
    const text = JSON.stringify(r);
    for (const n of ["Haddad", "payer", "amountDue", "children", "openInvoices", "detail"])
      expect(text).not.toContain(n);
  });

  it("is not a search: a prefix, a bare name or a whole surname finds nobody", async () => {
    for (const q of ["", "A", "Ad", "Adam", "Ada H", "Adam Haddad", "Haddad", "Adam K", "Kid"]) {
      const r = await frontdesk.stationLookup({ q }, { authData: w.frontDesk });
      expect(r.matches, q).toEqual([]);
    }
  });

  it("covers today's sessions only", async () => {
    // An academy whose only session is tomorrow: nobody is expected today.
    const D = await opsWorld("stnd");
    await oneOff(D, 1, "17:00");
    const none = await frontdesk.stationLookup({ q: "Adam H" }, { authData: D.frontDesk });
    expect(none.matches).toEqual([]);
    expect(
      (await frontdesk.stationBoard({ authData: D.frontDesk })).sessions.map((s) => s.eventId),
    ).toEqual([]);
    const today = await oneOff(D, 0, laterToday());
    const some = await frontdesk.stationLookup({ q: "Adam H" }, { authData: D.frontDesk });
    expect(some.matches.map((m) => [m.athleteId, m.eventId])).toEqual([[D.u10.athletes[0], today]]);
  });

  it("is for desk roles only", async () => {
    for (const authData of [w.guardian, w.coach])
      expect(await code(frontdesk.stationLookup({ q: "Adam H" }, { authData }))).toBe(
        "permission_denied",
      );
  });

  it("scope: a desk user of another branch, or another active scope, finds nobody", async () => {
    const outsider = authAs({
      tenantID: w.tenantId,
      grants: [grant("front_desk", `${w.rootPath}.elsewhere`)],
    });
    expect(
      (await frontdesk.stationLookup({ q: "Adam H" }, { authData: outsider })).matches,
    ).toEqual([]);
    expect(
      (
        await frontdesk.stationLookup(
          { q: "Adam H" },
          { authData: { ...w.frontDesk, activeScopePath: `${w.rootPath}.elsewhere` } },
        )
      ).matches,
    ).toEqual([]);
  });

  it("tenant isolation: another academy's same-named child is its own, and never visible here", async () => {
    const B = await opsWorld("stnb");
    const sessionB = await oneOff(B, 0, laterToday());
    const a = await frontdesk.stationLookup({ q: "Adam H" }, { authData: w.frontDesk });
    const b = await frontdesk.stationLookup({ q: "Adam H" }, { authData: B.frontDesk });
    expect(a.matches.map((m) => m.athleteId)).toEqual([w.u10.athletes[0]]);
    expect(b.matches.map((m) => m.athleteId)).toEqual([B.u10.athletes[0]]);
    expect(b.matches[0]!.eventId).toBe(sessionB);
    // B's board lists none of A's sessions or athletes.
    const board = await frontdesk.stationBoard({ authData: B.frontDesk });
    expect(board.sessions.map((s) => s.eventId)).not.toContain(session);
    expect(JSON.stringify(board)).not.toContain(w.u10.athletes[0]!);
  });
});

describe("station check-in", () => {
  it("checks a child in and answers a label and counts, not the roster", async () => {
    const r = await frontdesk.stationCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteId: w.u10.athletes[1]!, method: "code" },
      { authData: w.frontDesk },
    );
    expect(r.label).toBe("Kid1 F.");
    expect(r.eventId).toBe(session);
    expect(r.counts.here).toBe(1);
    expect(r.state).toBe("checked_in");
    expect(Object.keys(r).sort()).toEqual(["counts", "eventId", "label", "state"]);
    const board = await frontdesk.stationBoard({ authData: w.frontDesk });
    const s = board.sessions.find((x) => x.eventId === session)!;
    expect(s.athletes.find((a) => a.athleteId === w.u10.athletes[1])?.state).toBe("checked_in");
  });

  it("keeps the desk's rules: roster only, desk roles only, another academy's session is not_found", async () => {
    expect(
      await code(
        frontdesk.stationCheckIn(
          {
            idempotencyKey: idem(),
            eventId: session,
            athleteId: w.u12.athletes[1]!,
            method: "code",
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        frontdesk.stationCheckIn(
          {
            idempotencyKey: idem(),
            eventId: session,
            athleteId: w.u10.athletes[2]!,
            method: "code",
          },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    const B = await opsWorld("stnc");
    expect(
      await code(
        frontdesk.stationCheckIn(
          {
            idempotencyKey: idem(),
            eventId: session,
            athleteId: w.u10.athletes[2]!,
            method: "code",
          },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("station check-in: how the child was found (N4), which session (N5)", () => {
  const arrivals = async (eventId: string) =>
    withTenant(await getOrm(), w.frontDesk, (em) => em.find(ArrivalRow, { eventId }));

  it("a name search records Arrived, a card or the staff PIN records Checked in", async () => {
    const byName = await frontdesk.stationCheckIn(
      {
        idempotencyKey: idem(),
        eventId: session,
        athleteId: w.u10.athletes[3]!,
        method: "name",
      },
      { authData: w.frontDesk },
    );
    expect(byName.state).toBe("arrived");
    // A staff PIN upgrades the same child to Checked in.
    const byStaff = await frontdesk.stationCheckIn(
      {
        idempotencyKey: idem(),
        eventId: session,
        athleteId: w.u10.athletes[3]!,
        method: "staff",
      },
      { authData: w.frontDesk },
    );
    expect(byStaff.state).toBe("checked_in");
    // An unknown method is treated as the cautious one: a name search.
    const odd = await frontdesk.stationCheckIn(
      {
        idempotencyKey: idem(),
        eventId: session,
        athleteId: w.u10.athletes[4]!,
        method: "whatever",
      },
      { authData: w.frontDesk },
    );
    expect(odd.state).toBe("arrived");
  });

  it("records source 'station'; the desk's own check-in stays 'desk'", async () => {
    await frontdesk.deskCheckIn(
      {
        idempotencyKey: idem(),
        eventId: session,
        athleteIds: [w.u10.athletes[5]!],
        stage: "arrived",
      },
      { authData: w.frontDesk },
    );
    const rows = await arrivals(session);
    const sourceOf = (id: string) => rows.filter((r) => r.athleteId === id).map((r) => r.source);
    expect(sourceOf(w.u10.athletes[1]!)).toEqual(["station"]);
    expect(sourceOf(w.u10.athletes[5]!)).toEqual(["desk"]);
  });

  it("refuses a session that isn't one of today's the station shows", async () => {
    const tomorrow = await oneOff(w, 1, "17:00");
    expect(
      await code(
        frontdesk.stationCheckIn(
          {
            idempotencyKey: idem(),
            eventId: tomorrow,
            athleteId: w.u10.athletes[2]!,
            method: "code",
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("station lookup rate limit (N9)", () => {
  // The limit counts fixed one-minute windows (platform/service-kit/rate-limit.ts `rateLimitKey`:
  // Math.floor(now / windowMs)). Read from the wall clock, 31 searches on a slow runner can land in
  // two windows and the 31st is let through (train 9, then main 95ea8f5ff: "expected
  // resource_exhausted, got ok"); waiting for a window start and mocking `Date` did not hold. The
  // handler counts at `rateLimitNow()`, so the test pins that clock: the window cannot move
  // whatever the runner does (ACA-2172). The limit itself is untouched.
  //
  // The counter is the endpoint's own keyspace (`stationLookups`), held in memory here. Encore's
  // local cache keeps about 100 keys and purges random ones past that ("Caching", local
  // development): on a busy suite this test's counter could vanish between the 30th and the 31st
  // search, and the 31st was let through (batch 21). Production counts in Redis; the rules, the
  // key per session and the window are the handler's own, unchanged.
  const WINDOW_START = Date.UTC(2026, 0, 1, 12, 0, 0); // an exact minute (and hour) boundary
  let now = WINDOW_START;
  const counts = new Map<string, number>();
  const id = (k: RateLimitKey) => `${k.bucket}/${k.key}/${k.window}`;
  const spies: { mockRestore(): void }[] = [];
  let increments: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    now = WINDOW_START;
    overrideRateLimitClock(() => now);
    counts.clear();
    increments = vi
      .spyOn(stationLookups, "increment")
      .mockImplementation(async (k: RateLimitKey, by = 1) => {
        const n = (counts.get(id(k)) ?? 0) + by;
        counts.set(id(k), n);
        return n;
      });
    spies.push(
      increments,
      vi
        .spyOn(stationLookups, "get")
        .mockImplementation(async (k: RateLimitKey) => counts.get(id(k))),
      vi.spyOn(stationLookups, "decrement").mockImplementation(async (k: RateLimitKey, by = 1) => {
        const n = (counts.get(id(k)) ?? 0) - by;
        counts.set(id(k), n);
        return n;
      }),
    );
  });
  afterEach(() => {
    overrideRateLimitClock(null);
    for (const s of spies.splice(0)) s.mockRestore();
  });

  it("a session may search 30 times a minute; the 31st is refused, and another session isn't affected", async () => {
    const busy = authAs({ tenantID: w.tenantId, grants: w.frontDesk.grants });
    for (let i = 0; i < 30; i++) await frontdesk.stationLookup({ q: "Adam H" }, { authData: busy });
    expect(await code(frontdesk.stationLookup({ q: "Adam H" }, { authData: busy }))).toBe(
      "resource_exhausted",
    );
    const other = authAs({ tenantID: w.tenantId, grants: w.frontDesk.grants });
    expect(await code(frontdesk.stationLookup({ q: "Adam H" }, { authData: other }))).toBe("ok");
    // The handler counted in this keyspace: both rules for each admitted search, and the refused
    // 31st stopped at the minute rule.
    expect(increments).toHaveBeenCalledTimes(30 * 2 + 1 + 2);
  }, 120_000);

  it("the count starts again in the next minute (the boundary, on a pinned clock)", async () => {
    const busy = authAs({ tenantID: w.tenantId, grants: w.frontDesk.grants });
    for (let i = 0; i < 30; i++) await frontdesk.stationLookup({ q: "Adam H" }, { authData: busy });
    now = WINDOW_START + 59_999; // still the same window, however long the calls took
    expect(await code(frontdesk.stationLookup({ q: "Adam H" }, { authData: busy }))).toBe(
      "resource_exhausted",
    );
    now = WINDOW_START + 60_000; // the next window
    expect(await code(frontdesk.stationLookup({ q: "Adam H" }, { authData: busy }))).toBe("ok");
  }, 120_000);
});

describe("an arrival typed in at the station is marked on the reception board (P5)", () => {
  it("shows source 'station' until a member of staff records a later stage", async () => {
    const child = w.u10.athletes[0]!;
    const row = async () =>
      (await frontdesk.receptionBoard({}, { authData: w.frontDesk })).sessions
        .find((x) => x.eventId === session)!
        .arrivals.find((x) => x.athleteId === child)!;
    expect((await row()).source).toBe("desk");
    const byName = await frontdesk.stationCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteId: child, method: "name" },
      { authData: w.frontDesk },
    );
    expect(byName.state).toBe("arrived");
    expect(await row()).toMatchObject({ state: "arrived", source: "station" });
    // Staff check the child in at the desk: a later stage, recorded by the desk.
    await frontdesk.deskCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteIds: [child], stage: "checked_in" },
      { authData: w.frontDesk },
    );
    expect(await row()).toMatchObject({ state: "checked_in", source: "desk" });
  });
});
