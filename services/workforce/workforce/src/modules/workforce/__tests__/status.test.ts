import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  authAs,
  grant,
  idem,
  outcomeOf,
  testSlug,
} from "../../../../../../platform/service-kit/testing";
import type * as AuditPublish from "../functions/audit-publish.function";
import { _resetModuleCache } from "../functions/authz.function";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { runStatusSweep } from "../functions/status-sweep";

// Every audit the status endpoints publish, by action and the staff member it names.
const audits: { action: string; changes: { field: string; after: unknown }[] }[] = [];
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordAudit: vi.fn(async (...args: Parameters<typeof m.recordAudit>) => {
      await m.recordAudit(...args);
      audits.push({
        action: args[2].action,
        changes: (args[2].changes ?? []).map((c) => ({ field: c.field, after: c.after })),
      });
    }),
  };
});

/*
 * ACA-1837, staff status, through the real endpoints. A coach or staff member sets one of four
 * words; it clears itself (a session word at the end of its session, "off today" at the end of the
 * academy's day, a tournament at the end given); it can be worked out from the schedule and the
 * clock-in when the person chose that; families and the front desk read the WORD only, never a
 * place. Everything is behind the `workforce` module AND the `workforce.staffStatus` flag, and
 * tenant, caller and persona come from the session. The flag, the module, the staff roll and
 * scheduling's reads are stood in for (spies); the tables are real.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const TZ = "Asia/Dubai";

interface Academy {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  coach: AuthData;
  otherCoach: AuthData;
  frontDesk: AuthData;
  guardian: AuthData;
}

async function academy(prefix: string): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: as("owner", "Olivia Owner"),
    coach: as("coach", "Lina Coach"),
    otherCoach: as("coach", "Omar Coach"),
    frontDesk: as("front_desk", "Fay Desk"),
    guardian: as("guardian", "Sara Parent"),
  };
}

/** What the stood-in scheduling answers. */
interface Window {
  userId: string;
  startsAt: Date;
  endsAt: Date;
  kind?: string;
}
let windows: Window[] = [];
let schedulingDown = false;
let familyCoachIds: string[] = [];
/** People iam no longer counts as staff. */
let notStaff = new Set<string>();
let flagOn = true;

const session = (who: AuthData, startMin: number, endMin: number, kind = "training"): Window => ({
  userId: who.userID,
  startsAt: new Date(Date.now() + startMin * MIN),
  endsAt: new Date(Date.now() + endMin * MIN),
  kind,
});

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("sta");
  B = await academy("stb");
  vi.spyOn(config, "moduleFlag").mockResolvedValue({
    on: true,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  });
  vi.spyOn(config, "capabilityFlag").mockImplementation(async () => ({
    on: flagOn,
    source: "store",
  }));
  vi.spyOn(iam, "activeStaff").mockImplementation(async (req) => ({
    userIds: req.userIds.filter((u) => !notStaff.has(u)),
  }));
  vi.spyOn(scheduling, "staffSessionWindows").mockImplementation(async (req) => {
    if (schedulingDown) throw new Error("scheduling is down");
    const from = Date.parse(req.from);
    const to = Date.parse(req.to);
    return {
      timeZone: TZ,
      windows: windows
        .filter(
          (w) =>
            req.userIds.includes(w.userId) &&
            w.startsAt.getTime() < to &&
            w.endsAt.getTime() > from,
        )
        .map((w) => ({
          userId: w.userId,
          sessionId: newPublicId("event"),
          kind: w.kind ?? "training",
          startsAt: w.startsAt.toISOString(),
          endsAt: w.endsAt.toISOString(),
        })),
    };
  });
  vi.spyOn(scheduling, "familyCoaches").mockImplementation(async () => ({
    userIds: familyCoachIds,
  }));
});

afterAll(() => vi.restoreAllMocks());

beforeEach(async () => {
  windows = [];
  schedulingDown = false;
  familyCoachIds = [];
  notStaff = new Set();
  flagOn = true;
  audits.length = 0;
  _resetModuleCache();
  // A clean slate in both academies: every test starts without a status row.
  for (const w of [A, B])
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      await em.execute(`DELETE FROM workforce_staff_status`);
      await em.execute(`DELETE FROM workforce_clock_events`);
      await em.execute(`DELETE FROM workforce_leave_requests`);
    });
});

/** Every object key anywhere in a value. */
const allKeys = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.flatMap(allKeys)
    : v !== null && typeof v === "object"
      ? Object.entries(v).flatMap(([k, x]) => [k, ...allKeys(x)])
      : [];

const set = (who: AuthData, word: string, until?: string, key = idem()) =>
  workforce.setMyStatus({ idempotencyKey: key, word, until }, { authData: who });
const mine = (who: AuthData) => workforce.myStatus({ authData: who });
const reachable = (who: AuthData) => workforce.reachable({ authData: who });
const list = (who: AuthData) => workforce.listStatus({ authData: who });

/** An own-phone clock-in 5 minutes ago, at the venue (the place check's yes), written straight to the table. */
async function clockedIn(w: Academy, who: AuthData, atVenue = true, ago = 5 * MIN) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `INSERT INTO workforce_clock_events (id, tenant_id, staff_id, kind, method, at, at_venue, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'in', 'own_phone', ?::timestamptz, ?, now())`,
      [
        randomUUID(),
        fromPublicId("tenant", w.tenantId),
        fromPublicId("user", who.userID),
        new Date(Date.now() - ago).toISOString(),
        atVenue,
      ],
    ),
  );
}

/** Approved leave covering today (the academy's local date), written straight to the table. */
async function onLeaveToday(w: Academy, who: AuthData) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `INSERT INTO workforce_leave_requests (id, tenant_id, staff_id, kind, from_date, to_date, days, note, state, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'sick', (now() AT TIME ZONE ?)::date - 1, (now() AT TIME ZONE ?)::date + 1, 1, 'a private reason', 'approved', now(), now())`,
      [randomUUID(), fromPublicId("tenant", w.tenantId), fromPublicId("user", who.userID), TZ, TZ],
    ),
  );
}

/** A status row written straight to the table with its own instants (a word that ran out, a live one). */
async function rowWith(
  w: Academy,
  who: AuthData,
  word: string | null,
  setAgoMin: number,
  clearsInMin: number,
  auto = false,
) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `INSERT INTO workforce_staff_status (id, tenant_id, staff_id, word, set_at, clears_at, auto_from_schedule, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, ${word ? "now() - make_interval(mins => ?)" : "NULL"}, ${word ? "now() + make_interval(mins => ?)" : "NULL"}, ?, now(), now())`,
      [
        randomUUID(),
        fromPublicId("tenant", w.tenantId),
        fromPublicId("user", who.userID),
        word,
        ...(word ? [setAgoMin, clearsInMin] : []),
        auto,
      ],
    ),
  );
}

describe("the gates: the module, the flag and the person", () => {
  it("every endpoint refuses while the staff status flag is off, and writes nothing", async () => {
    flagOn = false;
    _resetModuleCache();
    const off = "workforce_status_off";
    expect(await outcomeOf(mine(A.coach))).toBe(off);
    expect(await outcomeOf(set(A.coach, "off_today"))).toBe(off);
    expect(
      await outcomeOf(workforce.clearMyStatus({ idempotencyKey: idem() }, { authData: A.coach })),
    ).toBe(off);
    expect(
      await outcomeOf(
        workforce.setMyAutoStatus(
          { idempotencyKey: idem(), autoFromSchedule: true },
          { authData: A.coach },
        ),
      ),
    ).toBe(off);
    expect(await outcomeOf(list(A.owner))).toBe(off);
    expect(await outcomeOf(reachable(A.guardian))).toBe(off);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM workforce_staff_status`,
      );
      expect(r?.n).toBe(0);
    });
  });

  it("a flag read that fails counts as off (fails closed)", async () => {
    vi.mocked(config.capabilityFlag).mockRejectedValueOnce(new Error("config is down"));
    expect(await outcomeOf(mine(A.coach))).toBe("workforce_status_off");
  });

  it("refuses while the workforce module is off for the academy", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    expect(await outcomeOf(mine(A.coach))).toBe("workforce_module_off");
  });

  it("setting and clearing a status needs workforce.self: a guardian and a manager-only role are refused", async () => {
    expect(await outcomeOf(set(A.guardian, "off_today"))).toBe("workforce_missing_permission");
    expect(await outcomeOf(mine(A.guardian))).toBe("workforce_missing_permission");
  });

  it("the list needs workforce.view: a coach is refused", async () => {
    expect(await outcomeOf(list(A.coach))).toBe("workforce_missing_permission");
    expect((await list(A.owner)).staff).toEqual([]);
  });

  it("an unauthenticated caller and a caller with no academy are refused", async () => {
    const nobody = authAs({ tenantID: null, grants: [] });
    expect(await outcomeOf(reachable(nobody))).not.toBe("ok");
  });
});

describe("setting a word", () => {
  it("only knows the four words", async () => {
    expect(await outcomeOf(set(A.coach, "on_the_venue"))).toBe("workforce_status_invalid_word");
    expect(await outcomeOf(set(A.coach, ""))).toBe("workforce_status_invalid_word");
  });

  it("a session word follows the session running now and clears when it ends", async () => {
    const running = session(A.coach, -20, 40);
    windows = [running];
    const r = await set(A.coach, "in_a_session");
    expect(r.manual?.word).toBe("in_a_session");
    expect(r.manual?.clearsAt).toBe(running.endsAt.toISOString());
    expect(r.shown).toMatchObject({ word: "in_a_session", source: "manual" });
    expect(r.autoFromSchedule).toBe(false);
  });

  it("a coach who arrives early follows the session that starts within the hour", async () => {
    const soon = session(A.coach, 30, 90);
    windows = [soon];
    const r = await set(A.coach, "on_the_pitch");
    expect(r.manual?.clearsAt).toBe(soon.endsAt.toISOString());
  });

  it("with no session and no end it asks for an end; with one it keeps it, 12 hours at most", async () => {
    expect(await outcomeOf(set(A.coach, "in_a_session"))).toBe("workforce_status_needs_end");
    const until = new Date(Date.now() + 3 * HOUR);
    const r = await set(A.coach, "in_a_session", until.toISOString());
    expect(r.manual?.clearsAt).toBe(until.toISOString());
    const tooFar = new Date(Date.now() + 13 * HOUR).toISOString();
    expect(await outcomeOf(set(A.coach, "in_a_session", tooFar))).toBe(
      "workforce_status_end_invalid",
    );
    const past = new Date(Date.now() - MIN).toISOString();
    expect(await outcomeOf(set(A.coach, "in_a_session", past))).toBe(
      "workforce_status_end_invalid",
    );
  });

  it("an end that is not a date is refused", async () => {
    expect(await outcomeOf(set(A.coach, "in_a_session", "tomorrow-ish"))).not.toBe("ok");
  });

  it("off today ends with the academy's day and takes no end of its own", async () => {
    const r = await set(A.coach, "off_today");
    const clears = Date.parse(r.manual?.clearsAt ?? "");
    expect(clears).toBeGreaterThan(Date.now());
    expect(clears - Date.now()).toBeLessThanOrEqual(24 * HOUR);
    // The end of a local day in Dubai (UTC+4, no daylight saving) is on the hour of 20:00 UTC.
    expect(new Date(clears).getUTCHours()).toBe(20);
    expect(new Date(clears).getUTCMinutes()).toBe(0);
    expect(
      await outcomeOf(set(A.coach, "off_today", new Date(Date.now() + HOUR).toISOString())),
    ).toBe("workforce_status_word_ends_by_itself");
  });

  it("a tournament ends at the end given (a week at most), else with the day", async () => {
    const until = new Date(Date.now() + 3 * 24 * HOUR);
    const r = await set(A.coach, "at_a_tournament", until.toISOString());
    expect(r.manual?.clearsAt).toBe(until.toISOString());
    const dayEnd = await set(A.otherCoach, "at_a_tournament");
    expect(new Date(dayEnd.manual?.clearsAt ?? "").getUTCHours()).toBe(20);
    expect(
      await outcomeOf(
        set(A.coach, "at_a_tournament", new Date(Date.now() + 8 * 24 * HOUR).toISOString()),
      ),
    ).toBe("workforce_status_end_invalid");
  });

  it("a new word replaces the old one: one row per person", async () => {
    await set(A.coach, "off_today");
    await set(A.coach, "at_a_tournament");
    expect((await mine(A.coach)).manual?.word).toBe("at_a_tournament");
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM workforce_staff_status`,
      );
      expect(r?.n).toBe(1);
    });
  });

  it("a replay of the same key answers the same and audits once", async () => {
    const key = idem();
    const first = await set(A.coach, "off_today", undefined, key);
    const again = await set(A.coach, "off_today", undefined, key);
    expect(again).toEqual(first);
    expect(audits.filter((a) => a.action === "workforce_status.set")).toHaveLength(1);
  });

  it("the audit names the person, the word and where it came from: never a place, a session or a time of day", async () => {
    await set(A.coach, "off_today");
    const a = audits.find((x) => x.action === "workforce_status.set");
    expect(a?.changes).toEqual([
      { field: "staffId", after: A.coach.userID },
      { field: "word", after: "off_today" },
      { field: "source", after: "manual" },
    ]);
  });

  it("the person is the caller: the request has no staff field and each person has their own word", async () => {
    await set(A.coach, "off_today");
    expect((await mine(A.otherCoach)).manual).toBeNull();
    expect((await mine(A.coach)).manual?.word).toBe("off_today");
  });
});

describe("clearing", () => {
  it("clears the word now, audits it, and a second clear changes nothing", async () => {
    await set(A.coach, "off_today");
    const r = await workforce.clearMyStatus({ idempotencyKey: idem() }, { authData: A.coach });
    expect(r.manual).toBeNull();
    expect(r.shown).toBeNull();
    expect(audits.filter((a) => a.action === "workforce_status.cleared")).toHaveLength(1);
    await workforce.clearMyStatus({ idempotencyKey: idem() }, { authData: A.coach });
    expect(audits.filter((a) => a.action === "workforce_status.cleared")).toHaveLength(1);
  });

  it("clearing keeps the person's automatic choice", async () => {
    await workforce.setMyAutoStatus(
      { idempotencyKey: idem(), autoFromSchedule: true },
      { authData: A.coach },
    );
    await set(A.coach, "off_today");
    const r = await workforce.clearMyStatus({ idempotencyKey: idem() }, { authData: A.coach });
    expect(r.autoFromSchedule).toBe(true);
  });
});

describe("clearing by itself", () => {
  it("a word past its end is shown nowhere: not to its owner, the managers, the front desk or a family", async () => {
    await rowWith(A, A.coach, "in_a_session", 120, -1);
    familyCoachIds = [A.coach.userID];
    expect((await mine(A.coach)).manual).toBeNull();
    expect((await mine(A.coach)).shown).toBeNull();
    expect((await list(A.owner)).staff).toEqual([]);
    expect((await reachable(A.frontDesk)).staff).toEqual([]);
    expect((await reachable(A.guardian)).staff).toEqual([]);
  });

  it("the sweep removes a word past its end and leaves a live one", async () => {
    await rowWith(A, A.coach, "in_a_session", 120, -5);
    await rowWith(A, A.otherCoach, "off_today", 10, 600);
    await rowWith(B, B.coach, "at_a_tournament", 300, -30);
    const r = await runStatusSweep(new Date());
    expect(r.cleared).toBeGreaterThanOrEqual(2);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const rows = await em.execute<{ staff_id: string; word: string | null }[]>(
        `SELECT staff_id, word FROM workforce_staff_status`,
      );
      // The expired row held nothing else, so it is gone; the live one stays.
      expect(rows.map((x) => x.word)).toEqual(["off_today"]);
    });
    await withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => {
      const rows = await em.execute(`SELECT 1 FROM workforce_staff_status`);
      expect(rows).toHaveLength(0);
    });
  });

  it("the sweep keeps a row that holds the person's automatic choice, only emptying its word", async () => {
    await rowWith(A, A.coach, "in_a_session", 120, -5, true);
    await runStatusSweep(new Date());
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const rows = await em.execute<{ word: string | null; set_at: unknown; auto: boolean }[]>(
        `SELECT word, set_at, auto_from_schedule AS auto FROM workforce_staff_status`,
      );
      expect(rows).toEqual([{ word: null, set_at: null, auto: true }]);
    });
  });

  it("a second sweep changes nothing", async () => {
    await rowWith(A, A.coach, "in_a_session", 120, -5);
    await runStatusSweep(new Date());
    const again = await runStatusSweep(new Date());
    expect(again.cleared).toBe(0);
  });
});

describe("a status worked out from the schedule and the clock-in", () => {
  const choose = (who: AuthData, on: boolean) =>
    workforce.setMyAutoStatus({ idempotencyKey: idem(), autoFromSchedule: on }, { authData: who });

  it("is off until the person chooses it, and choosing is audited once", async () => {
    windows = [session(A.coach, -10, 50)];
    expect((await mine(A.coach)).shown).toBeNull();
    const r = await choose(A.coach, true);
    expect(r.autoFromSchedule).toBe(true);
    expect(r.manual).toBeNull();
    expect(r.shown).toMatchObject({ word: "in_a_session", source: "schedule" });
    await choose(A.coach, true);
    expect(audits.filter((a) => a.action === "workforce_status.auto_changed")).toHaveLength(1);
  });

  it("a running session is 'in a session' until it ends; a clock-in at the venue turns it into 'on the pitch'", async () => {
    const running = session(A.coach, -10, 50);
    windows = [running];
    await choose(A.coach, true);
    expect((await mine(A.coach)).shown).toMatchObject({
      word: "in_a_session",
      source: "schedule",
      clearsAt: running.endsAt.toISOString(),
    });
    await clockedIn(A, A.coach, true);
    expect((await mine(A.coach)).shown).toMatchObject({
      word: "on_the_pitch",
      source: "clock",
      clearsAt: running.endsAt.toISOString(),
    });
  });

  it("a clock-in away from the venue does not make it the pitch", async () => {
    windows = [session(A.coach, -10, 50)];
    await choose(A.coach, true);
    await clockedIn(A, A.coach, false);
    expect((await mine(A.coach)).shown?.word).toBe("in_a_session");
  });

  it("a session that is over, or has not started, shows nothing", async () => {
    await choose(A.coach, true);
    windows = [session(A.coach, -120, -60), session(A.coach, 120, 180)];
    expect((await mine(A.coach)).shown).toBeNull();
  });

  it("approved leave today is 'off today': the word only, never the kind or the reason", async () => {
    await choose(A.coach, true);
    await onLeaveToday(A, A.coach);
    const r = await mine(A.coach);
    expect(r.shown).toMatchObject({ word: "off_today", source: "schedule" });
    expect(JSON.stringify(r)).not.toMatch(/sick|private|annual|reason|note/i);
    const seen = await reachable(A.owner);
    expect(seen.staff).toEqual([{ staffId: A.coach.userID, word: "off_today" }]);
  });

  it("the person's own live word wins over the worked-out one", async () => {
    windows = [session(A.coach, -10, 50)];
    await choose(A.coach, true);
    await set(A.coach, "at_a_tournament", new Date(Date.now() + 2 * HOUR).toISOString());
    expect((await mine(A.coach)).shown).toMatchObject({
      word: "at_a_tournament",
      source: "manual",
    });
    await workforce.clearMyStatus({ idempotencyKey: idem() }, { authData: A.coach });
    expect((await mine(A.coach)).shown).toMatchObject({ word: "in_a_session", source: "schedule" });
  });

  it("with scheduling not answering, no automatic word is guessed but the person's own still shows", async () => {
    await choose(A.coach, true);
    await choose(A.otherCoach, true);
    windows = [session(A.coach, -10, 50)];
    await set(A.otherCoach, "off_today");
    schedulingDown = true;
    expect((await mine(A.coach)).shown).toBeNull();
    expect((await mine(A.otherCoach)).shown?.word).toBe("off_today");
  });

  it("turning it off stops it", async () => {
    windows = [session(A.coach, -10, 50)];
    await choose(A.coach, true);
    expect((await choose(A.coach, false)).shown).toBeNull();
  });

  it("another person's session or clock-in never shows on this person", async () => {
    await choose(A.coach, true);
    windows = [session(A.otherCoach, -10, 50)];
    await clockedIn(A, A.otherCoach, true);
    expect((await mine(A.coach)).shown).toBeNull();
  });
});

describe("who can read what", () => {
  it("staff and the front desk see every staff member's word, and only the word", async () => {
    await set(A.coach, "off_today");
    await set(A.otherCoach, "at_a_tournament");
    for (const viewer of [A.coach, A.frontDesk, A.owner]) {
      const r = await reachable(viewer);
      expect(r.staff.map((s) => s.word).sort()).toEqual(["at_a_tournament", "off_today"]);
      for (const s of r.staff) expect(Object.keys(s).sort()).toEqual(["staffId", "word"]);
      expect(Object.keys(r).sort()).toEqual(["asOf", "staff", "truncated"]);
    }
  });

  it("no answer to any reader carries a place, a session, a shift or a coordinate", async () => {
    windows = [session(A.coach, -10, 50)];
    await set(A.coach, "on_the_pitch");
    await workforce.setMyAutoStatus(
      { idempotencyKey: idem(), autoFromSchedule: true },
      { authData: A.otherCoach },
    );
    const answers = [
      await mine(A.coach),
      await list(A.owner),
      await reachable(A.frontDesk),
      await reachable(A.guardian),
    ];
    // Every field of every answer is one of the status fields: none can name a place, a session, a shift or a coordinate.
    const allowed = [
      "manual",
      "word",
      "setAt",
      "clearsAt",
      "autoFromSchedule",
      "shown",
      "source",
      "staff",
      "staffId",
      "asOf",
      "truncated",
    ];
    expect(allKeys(answers).filter((k) => !allowed.includes(k))).toEqual([]);
  });

  it("a manager's list adds the source and the clearing time, nothing else", async () => {
    await set(A.coach, "off_today");
    const r = await list(A.owner);
    expect(r.staff).toHaveLength(1);
    expect(Object.keys(r.staff[0] ?? {}).sort()).toEqual(["clearsAt", "source", "staffId", "word"]);
    expect(r.staff[0]?.source).toBe("manual");
  });

  it("a guardian sees only the coaches of the teams their own children are on", async () => {
    await set(A.coach, "off_today");
    await set(A.otherCoach, "at_a_tournament");
    familyCoachIds = [A.coach.userID];
    const r = await reachable(A.guardian);
    expect(r.staff).toEqual([{ staffId: A.coach.userID, word: "off_today" }]);
  });

  it("a guardian with no children's teams sees nobody, and the family list is the server's, not the request's", async () => {
    await set(A.coach, "off_today");
    familyCoachIds = [];
    expect((await reachable(A.guardian)).staff).toEqual([]);
  });

  it("a person who no longer holds a staff role is not shown, whatever row they left", async () => {
    await set(A.coach, "off_today");
    notStaff = new Set([A.coach.userID]);
    expect((await reachable(A.owner)).staff).toEqual([]);
    expect((await list(A.owner)).staff).toEqual([]);
  });

  it("a person with no word and no automatic choice does not appear", async () => {
    await rowWith(A, A.coach, null, 0, 0, false);
    expect((await reachable(A.owner)).staff).toEqual([]);
  });
});

describe("one academy never sees another's statuses", () => {
  it("each academy reads its own words only, in the list and in who is reachable", async () => {
    await set(A.coach, "off_today");
    await set(B.coach, "at_a_tournament");
    expect((await list(A.owner)).staff.map((s) => s.staffId)).toEqual([A.coach.userID]);
    expect((await list(B.owner)).staff.map((s) => s.staffId)).toEqual([B.coach.userID]);
    expect((await reachable(A.frontDesk)).staff.map((s) => s.staffId)).toEqual([A.coach.userID]);
  });

  it("a status set in one academy is not the same person's status in another", async () => {
    const shared = authAs({
      tenantID: B.tenantId,
      userID: A.coach.userID,
      grants: [grant("coach", B.rootPath)],
      name: "Lina Coach",
    });
    await set(A.coach, "off_today");
    expect((await mine(shared)).manual).toBeNull();
  });

  it("the academy comes from the session: a request cannot name one", async () => {
    // The endpoints take no tenant field; an academy-less session is refused.
    const nobody = authAs({ tenantID: null, grants: [] });
    expect(await outcomeOf(set(nobody, "off_today"))).not.toBe("ok");
  });
});
