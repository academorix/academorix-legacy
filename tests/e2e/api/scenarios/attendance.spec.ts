import { test, expect } from "../support/fixtures";
import {
  asRecord,
  type ApiClient,
  type ApiResponse,
  type CallOptions,
  type Method,
} from "../support/api-client";
import { expectAllowed, expectClientError, expectDenied } from "../support/expect";
import { record, type Severity } from "../support/findings";
import { unique } from "../support/create";
import type { PersonaKey } from "../support/personas";

/*
 * Local scenario helpers (the shared ones are owned by another change, so they are repeated per
 * scenario file). `send` records every 5xx as a finding; `verify` records a finding and then
 * asserts, so a wrong answer is both in the report and a red test.
 */
const SERVICE = "attendance";

function flag(
  r: ApiResponse,
  who: string,
  severity: Severity,
  summary: string,
  opts: CallOptions = {},
) {
  record({
    severity,
    check: "scenario",
    service: SERVICE,
    endpoint: r.path,
    method: r.method,
    path: r.path,
    persona: who,
    summary,
    request: { query: opts.query, body: opts.body },
    res: r,
  });
}

async function send(
  c: ApiClient,
  who: string,
  method: Method,
  path: string,
  opts: CallOptions = {},
): Promise<ApiResponse> {
  const r = await c.call(method, path, opts);
  if (r.status >= 500) flag(r, who, "5xx", `server error on ${method} ${path}`, opts);
  return r;
}

function verify(
  cond: boolean,
  r: ApiResponse,
  who: string,
  severity: Severity,
  summary: string,
  opts: CallOptions = {},
): void {
  if (!cond && r.status < 500) flag(r, who, severity, summary, opts);
  expect(
    cond,
    `${summary} (${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.text.slice(0, 240)})`,
  ).toBe(true);
}

/** Expect a 2xx, flagging a wrong status. */
function ok(r: ApiResponse, who: string, what: string, opts: CallOptions = {}): ApiResponse {
  verify(r.status >= 200 && r.status < 300, r, who, "wrong-status", `${what}: expected 2xx`, opts);
  return r;
}

/** Expect a 4xx with one of the Encore codes (any 4xx code when none given). */
function rejects(
  r: ApiResponse,
  who: string,
  what: string,
  codes: string[] = [],
  opts: CallOptions = {},
): ApiResponse {
  verify(
    r.status >= 400 && r.status < 500 && !!r.code && (codes.length === 0 || codes.includes(r.code)),
    r,
    who,
    "wrong-status",
    `${what}: expected a 4xx ${codes.join("|") || "error code"}`,
    opts,
  );
  return r;
}

/** Expect a refusal (403/404 by default), flagging a wrong status. */
function refused(
  r: ApiResponse,
  who: string,
  what: string,
  statuses: number[] = [403, 404],
  opts: CallOptions = {},
): ApiResponse {
  verify(
    statuses.includes(r.status),
    r,
    who,
    "wrong-status",
    `${what}: expected ${statuses.join("/")}`,
    opts,
  );
  return r;
}

/** Cross-tenant: tenant B must see a 404 (never the row, never a permission hint). */
function hidden(r: ApiResponse, what: string): ApiResponse {
  verify(r.status === 404, r, "tenantB", "isolation", `${what}: tenant B must get 404`);
  return r;
}

const arr = (v: unknown, key?: string): Record<string, unknown>[] => {
  const x = key ? asRecord(v)[key] : v;
  return Array.isArray(x) ? (x as Record<string, unknown>[]) : [];
};
const str = (v: unknown, key: string): string => {
  const x = asRecord(v)[key];
  return typeof x === "string" ? x : "";
};
const rec = asRecord;
const DAY_MS = 86_400_000;
const STAFF: PersonaKey[] = [
  "owner",
  "admin",
  "branchManager",
  "finance",
  "coach",
  "frontDesk",
  "medical",
];
const FAMILY: PersonaKey[] = ["guardian", "athlete"];
const ALL: PersonaKey[] = [...STAFF, ...FAMILY];
/** Local YYYY-MM-DD of `ms` in `tz`. */
const localDate = (ms: number, tz: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
// Silence unused-helper lint across files that use only some of them.
void [
  expectAllowed,
  expectClientError,
  expectDenied,
  unique,
  DAY_MS,
  STAFF,
  FAMILY,
  ALL,
  localDate,
  str,
  arr,
  rec,
  ok,
  rejects,
  refused,
  hidden,
];

/*
 * Attendance scenarios: the register for a session that is open now (starts in ~15 minutes, on a
 * resource this file creates), marks, save/submit/lock, the "opens 30 minutes before" and
 * "cancelled" rules, roles and tenant isolation. Sessions are cancelled at the end.
 */
interface World {
  tz: string;
  teamId: string;
  branchScopeId: string;
  resourceId: string;
  /** The near-now session (register open). */
  open: string;
  /** A session weeks away (register not open yet), later cancelled. */
  later: string;
  roster: string[];
  coachOnTeam: boolean;
}

const made: string[] = [];
let worldP: Promise<World> | undefined;
const RSVP = {
  required: false,
  opensDaysBefore: 7,
  closesHoursBefore: 0,
  reminderHoursBefore: null,
};

/** Local "YYYY-MM-DDTHH:mm" of `ms` in `tz`. */
function localDateTime(ms: number, tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

function world(owner: ApiClient, coach: ApiClient): Promise<World> {
  worldP ??= (async () => {
    const now = Date.now();
    const q = {
      from: new Date(now - DAY_MS).toISOString(),
      to: new Date(now + 14 * DAY_MS).toISOString(),
    };
    const ob = ok(
      await send(owner, "owner", "GET", "/schedule/board", { query: q }),
      "owner",
      "board",
    );
    const tz = str(ob.json, "timeZone") || "UTC";
    const cb = await send(coach, "coach", "GET", "/schedule/board", { query: q });
    const withRoster = (j: unknown) => arr(j, "teams").filter((t) => Number(t.rosterSize) > 0);
    const coachTeam = withRoster(cb.json)[0];
    const team = coachTeam ?? withRoster(ob.json)[0];
    if (!team) throw new Error("no team with a roster on the schedule board");
    const branchScopeId = str(team, "branchScopeId");
    const res = ok(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: { kind: "court", name: unique("att-court"), branchScopeId, capacity: 30 },
      }),
      "owner",
      "create resource",
    );
    const resourceId = str(res.json, "id");
    // A session with athletes needs a coach, and the coach must be free: try the team's own
    // coaches first, then the others on the board.
    const coaches = [
      ...new Set([
        ...((team.coachStaffIds as string[] | undefined) ?? []),
        ...arr(ob.json, "coaches").map((c) => str(c, "staffId")),
      ]),
    ].filter(Boolean);
    const mk = async (startLocal: string): Promise<string> => {
      const book = (coachStaffIds: string[]) =>
        send(owner, "owner", "POST", "/schedule/sessions", {
          body: {
            teamId: str(team, "id"),
            kind: "training",
            title: unique("att"),
            startLocal,
            durationMinutes: 60,
            resourceIds: [resourceId],
            coachStaffIds,
            recurrence: null,
            skipBreaks: false,
            rsvp: RSVP,
            acknowledgeWarnings: true,
          },
        });
      let attempt = await book(coaches.slice(0, 1));
      for (const id of coaches.slice(1)) {
        if (attempt.ok || attempt.status !== 412) break;
        attempt = await book([id]);
      }
      const r = ok(attempt, "owner", `create session ${startLocal}`);
      const id = ((rec(r.json).eventIds ?? []) as string[])[0] as string;
      made.push(id);
      return id;
    };
    const open = await mk(localDateTime(now + 15 * 60_000, tz));
    const later = await mk(`${localDate(now + 30 * DAY_MS, tz)}T07:00`);
    const sheet = await send(owner, "owner", "GET", `/attendance/${open}`);
    const roster = arr(sheet.json, "marks").map((m) => str(m, "athleteId"));
    const cs = await send(coach, "coach", "GET", `/attendance/${open}`);
    return {
      tz,
      teamId: str(team, "id"),
      branchScopeId,
      resourceId,
      open,
      later,
      roster,
      coachOnTeam: cs.ok && rec(cs.json).canTake === true,
    };
  })();
  return worldP;
}

const sheetOf = async (c: ApiClient, who: string, id: string) =>
  ok(await send(c, who, "GET", `/attendance/${id}`), who, "read register");

test.describe.configure({ mode: "serial" });

test.afterAll(async ({ as }) => {
  const owner = await as("owner");
  for (const id of made)
    await owner
      .post("/schedule/cancel", { eventId: id, scope: "all", reason: "e2e cleanup" })
      .catch(() => {});
});

test.describe("attendance: register lifecycle", () => {
  let version = 0;

  test("draft register is pre-filled from the roster, with the caller's capabilities", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    expect(w.roster.length).toBeGreaterThan(0);
    const s = await sheetOf(owner, "owner", w.open);
    expect(s.json).toMatchObject({ eventId: w.open, state: "draft", locked: false, canTake: true });
    expect(typeof rec(s.json).version).toBe("number");
    for (const m of arr(s.json, "marks")) {
      expect(["present", "late", "absent", "excused"]).toContain(str(m, "status"));
      expect(str(m, "firstName")).not.toBe("");
    }
    version = Number(rec(s.json).version);
  });

  test("mark one athlete: late with minutes, then present; idempotent replay", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const a = w.roster[0] as string;
    const late = ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body: { athleteId: a, status: "late", minutesLate: 12, method: "manual", note: "traffic" },
      }),
      "owner",
      "mark late",
    );
    const m = arr(late.json, "marks").find((x) => x.athleteId === a);
    expect(m).toMatchObject({ status: "late", minutesLate: 12, note: "traffic" });
    const key = unique("mark-key");
    const body = { athleteId: a, status: "present" };
    const r1 = ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body,
        idempotencyKey: key,
      }),
      "owner",
      "mark present",
    );
    const r2 = ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body,
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      rec(r1.json).version === rec(r2.json).version,
      r2,
      "owner",
      "wrong-status",
      "a replayed mark key must return the first result (same version)",
    );
    const now = await sheetOf(owner, "owner", w.open);
    expect(arr(now.json, "marks").find((x) => x.athleteId === a)).toMatchObject({
      status: "present",
      minutesLate: null,
    });
    version = Number(rec(now.json).version);
    const sum = ok(
      await send(owner, "owner", "GET", "/attendance/registers", {
        query: { eventIds: [w.open, w.later] },
      }),
      "owner",
      "register summaries",
    );
    const row = arr(sum.json, "registers").find((r) => r.eventId === w.open);
    verify(
      !!row && row.state === "draft" && Number(row.marked) >= 1,
      sum,
      "owner",
      "wrong-status",
      "the summary shows the draft register with its marked count",
    );
    verify(
      !arr(sum.json, "registers").some((r) => r.eventId === w.later),
      sum,
      "owner",
      "wrong-status",
      "a session with no register is absent from the summaries",
    );
  });

  test("mark validation: roster, status, method, minutes late, note, ids, keys", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const a = w.roster[0] as string;
    const bad: [string, Record<string, unknown>][] = [
      ["athlete not on the roster", { athleteId: "ath_notonroster", status: "present" }],
      ["unknown status", { athleteId: a, status: "napping" }],
      ["unknown method", { athleteId: a, status: "present", method: "telepathy" }],
      ["minutes late on a present mark", { athleteId: a, status: "present", minutesLate: 5 }],
      ["minutes late zero", { athleteId: a, status: "late", minutesLate: 0 }],
      ["minutes late over 600", { athleteId: a, status: "late", minutesLate: 601 }],
      ["minutes late fractional", { athleteId: a, status: "late", minutesLate: 2.5 }],
      ["note over 280 chars", { athleteId: a, status: "absent", note: "x".repeat(281) }],
      ["missing status", { athleteId: a }],
    ];
    for (const [what, body] of bad)
      rejects(
        await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, { body }),
        "owner",
        what,
        ["invalid_argument"],
        { body },
      );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body: { athleteId: a, status: "present" },
        idempotencyKey: false,
      }),
      "owner",
      "missing Idempotency-Key",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body: { athleteId: a, status: "present" },
        idempotencyKey: "short",
      }),
      "owner",
      "malformed Idempotency-Key",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, { rawBody: "{oops" }),
      "owner",
      "malformed JSON",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", `/attendance/evt_doesnotexist`),
      "owner",
      "unknown session",
      ["not_found", "invalid_argument"],
    );
    // Boundary values are accepted.
    ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body: { athleteId: a, status: "late", minutesLate: 600, note: "y".repeat(280) },
      }),
      "owner",
      "600 minutes and a 280-char note",
    );
  });

  test("save with a stale version is aborted, a current one succeeds and bumps the version", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const cur = Number(
      (await sheetOf(owner, "owner", w.open)).json &&
        rec((await sheetOf(owner, "owner", w.open)).json).version,
    );
    const marks = w.roster.map((athleteId, i) => ({
      athleteId,
      status: i % 2 === 0 ? "present" : "absent",
    }));
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: { marks, version: cur + 7, submit: false },
      }),
      "owner",
      "stale register version",
      ["aborted"],
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: {
          marks: [{ athleteId: "ath_nope", status: "present" }],
          version: cur,
          submit: false,
        },
      }),
      "owner",
      "save with an off-roster athlete",
      ["invalid_argument"],
    );
    const key = unique("save-key");
    const saved = ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: { marks, version: cur, submit: false },
        idempotencyKey: key,
      }),
      "owner",
      "save",
    );
    expect(Number(rec(saved.json).version)).toBeGreaterThan(cur);
    expect(rec(saved.json).state).toBe("draft");
    const replay = ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: { marks, version: cur, submit: false },
        idempotencyKey: key,
      }),
      "owner",
      "replay with the same key",
    );
    verify(
      rec(replay.json).version === rec(saved.json).version,
      replay,
      "owner",
      "wrong-status",
      "a replayed save returns the first result even though the version moved on",
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: { marks, version: cur, submit: false },
      }),
      "owner",
      "second save with the old version and a new key",
      ["aborted"],
    );
    version = Number(rec(saved.json).version);
  });

  test("role matrix on the open register", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const a = w.roster[0] as string;
    const mark = { athleteId: a, status: "present" };
    // No attendance access at all: the session looks like it does not exist.
    for (const p of ["finance", "medical", "guardian", "athlete"] as const) {
      refused(
        await send(await as(p), p, "GET", `/attendance/${w.open}`),
        p,
        "read register",
        [403, 404],
      );
      refused(
        await send(await as(p), p, "POST", `/attendance/${w.open}/marks`, { body: mark }),
        p,
        "mark",
        [403, 404],
      );
    }
    // View but not take: front desk and branch manager read, cannot write.
    for (const p of ["frontDesk", "branchManager"] as const) {
      const r = await send(await as(p), p, "GET", `/attendance/${w.open}`);
      verify(
        [200, 403, 404].includes(r.status),
        r,
        p,
        "wrong-status",
        "view-only roles read the register or are out of scope",
      );
      if (r.ok) {
        expect(rec(r.json).canTake).toBe(false);
        refused(
          await send(await as(p), p, "POST", `/attendance/${w.open}/marks`, { body: mark }),
          p,
          "write without attendance.take",
          [403],
        );
      }
    }
    const admin = await send(await as("admin"), "admin", "POST", `/attendance/${w.open}/marks`, {
      body: mark,
    });
    ok(admin, "admin", "admin takes attendance");
    const coach = await as("coach");
    const cr = await send(coach, "coach", "POST", `/attendance/${w.open}/marks`, { body: mark });
    if (w.coachOnTeam) ok(cr, "coach", "coach takes attendance on own team");
    else refused(cr, "coach", "coach on another team", [403, 404]);
  });

  test("submit, then the register is confirmed and read-only; lock is a no-op", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const cur = Number(rec((await sheetOf(owner, "owner", w.open)).json).version);
    const marks = w.roster.map((athleteId) => ({ athleteId, status: "present" }));
    rejects(
      await send(owner, "owner", "PUT", `/attendance/${w.later}/lock`),
      "owner",
      "lock a register nobody submitted",
      ["failed_precondition"],
    );
    const sub = ok(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: { marks, version: cur, submit: true },
      }),
      "owner",
      "submit",
    );
    // The owner manages events, so the submit confirms.
    expect(rec(sub.json).state).toBe("confirmed");
    expect(rec(sub.json).locked).toBe(true);
    expect(rec(sub.json).submittedBy).toBeTruthy();
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}/marks`, {
        body: { athleteId: w.roster[0], status: "absent" },
      }),
      "owner",
      "mark after confirm",
      ["failed_precondition"],
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.open}`, {
        body: { marks, version: Number(rec(sub.json).version), submit: false },
      }),
      "owner",
      "save after confirm",
      ["failed_precondition"],
    );
    const l1 = ok(await send(owner, "owner", "PUT", `/attendance/${w.open}/lock`), "owner", "lock");
    const l2 = ok(
      await send(owner, "owner", "PUT", `/attendance/${w.open}/lock`),
      "owner",
      "lock again",
    );
    verify(
      rec(l1.json).version === rec(l2.json).version,
      l2,
      "owner",
      "wrong-status",
      "locking a confirmed register twice must not bump the version",
    );
    for (const p of ["coach", "frontDesk", "guardian", "athlete", "finance"] as const)
      refused(
        await send(await as(p), p, "PUT", `/attendance/${w.open}/lock`),
        p,
        "lock",
        [403, 404],
      );
    const reg = await send(owner, "owner", "GET", "/attendance/registers", {
      query: { eventIds: [w.open] },
    });
    expect(arr(reg.json, "registers").find((r) => r.eventId === w.open)).toMatchObject({
      state: "confirmed",
    });
  });

  test("attendance rate counts confirmed registers", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const r = ok(
      await send(owner, "owner", "GET", `/attendance/athletes/${w.roster[0]}`),
      "owner",
      "athlete rate",
    );
    expect(r.json).toMatchObject({ athleteId: w.roster[0] });
    const rate = rec(r.json).rate;
    verify(
      rate === null || (typeof rate === "number" && rate >= 0 && rate <= 100),
      r,
      "owner",
      "wrong-status",
      "rate is null or a whole percent 0-100",
    );
    expect(Object.keys(rec(rec(r.json).counts)).sort()).toEqual([
      "absent",
      "excused",
      "late",
      "present",
    ]);
    verify(
      Number(rec(rec(r.json).counts).present) + Number(rec(rec(r.json).counts).late) >= 1,
      r,
      "owner",
      "wrong-status",
      "the confirmed register above counts at least one attendance",
    );
    const future = await send(owner, "owner", "GET", `/attendance/athletes/${w.roster[0]}`, {
      query: { from: new Date(Date.now() + DAY_MS * 400).toISOString() },
    });
    ok(future, "owner", "rate from a future date");
    expect(rec(future.json).rate).toBeNull();
    for (const p of FAMILY) {
      const f = await send(await as(p), p, "GET", `/attendance/athletes/${w.roster[0]}`);
      // Families hold no attendance.view: either a refusal or an empty answer, never the staff view.
      verify(
        f.status < 500 && (!f.ok || rec(f.json).rate === null),
        f,
        p,
        "isolation",
        "families must not read an athlete's attendance rate",
      );
    }
  });
});

test.describe("attendance: session rules", () => {
  test("a register is closed until 30 minutes before the start", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    ok(
      await send(owner, "owner", "GET", `/attendance/${w.later}`),
      "owner",
      "reading a future register is fine",
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.later}/marks`, {
        body: { athleteId: w.roster[0], status: "present" },
      }),
      "owner",
      "mark before it opens",
      ["failed_precondition"],
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.later}`, {
        body: { marks: [], version: 0, submit: false },
      }),
      "owner",
      "save before it opens",
      ["failed_precondition"],
    );
  });

  test("a cancelled session takes no attendance", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    ok(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: w.later, reason: "e2e: attendance" },
      }),
      "owner",
      "cancel",
    );
    rejects(
      await send(owner, "owner", "POST", `/attendance/${w.later}/marks`, {
        body: { athleteId: w.roster[0], status: "present" },
      }),
      "owner",
      "mark on a cancelled session",
      ["failed_precondition"],
    );
  });
});

test.describe("attendance: tenant isolation", () => {
  test("tenant B cannot read, write, lock or measure tenant A's attendance", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("coach"));
    const a = w.roster[0] as string;
    hidden(await send(tenantB, "tenantB", "GET", `/attendance/${w.open}`), "read register");
    hidden(
      await send(tenantB, "tenantB", "POST", `/attendance/${w.open}/marks`, {
        body: { athleteId: a, status: "absent" },
      }),
      "mark",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", `/attendance/${w.open}`, {
        body: { marks: [], version: 0, submit: true },
      }),
      "save",
    );
    hidden(await send(tenantB, "tenantB", "PUT", `/attendance/${w.open}/lock`), "lock");
    const rate = await send(tenantB, "tenantB", "GET", `/attendance/athletes/${a}`);
    verify(
      rate.status < 500 && (!rate.ok || rec(rate.json).rate === null),
      rate,
      "tenantB",
      "isolation",
      "tenant B must see no attendance for tenant A's athlete",
    );
    const sum = await send(tenantB, "tenantB", "GET", "/attendance/registers", {
      query: { eventIds: [w.open], tenantId: "ten_spoof" },
    });
    verify(
      sum.status < 500 && !arr(sum.json, "registers").some((r) => r.eventId === w.open),
      sum,
      "tenantB",
      "isolation",
      "tenant B's summaries must not include tenant A's register, even with a spoofed tenantId",
    );
    const still = await sheetOf(owner, "owner", w.open);
    expect(rec(still.json).state).toBe("confirmed");
  });
});
