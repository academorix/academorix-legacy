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
const SERVICE = "scheduling";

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
 * Scheduling scenarios: resources, sessions (draft preview, create, move, cancel, series scopes),
 * events + RSVPs, calendar feeds, private-session validation and calendar-sync.
 *
 * Every record is made on a resource this file creates, far from the demo data, so a double
 * booking can only come from the scenario itself. Sessions are cancelled at the end (the domain's
 * delete); the resource has no archive endpoint and stays (gap, see the report).
 */
interface World {
  tenantId: string;
  tz: string;
  teamId: string;
  branchScopeId: string;
  resourceId: string;
  resourceName: string;
  day: string;
  weekday: string;
  guardianAthleteId: string | null;
  coachStaffId: string | null;
}

const made: string[] = [];
let worldP: Promise<World> | undefined;
const RSVP = { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };
const WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function world(owner: ApiClient, guardian: ApiClient): Promise<World> {
  worldP ??= (async () => {
    const me = await send(owner, "owner", "GET", "/identity/me");
    const tenantId = str(me.json, "activeTenantId");
    const now = Date.now();
    const board = await send(owner, "owner", "GET", "/schedule/board", {
      query: { from: new Date(now).toISOString(), to: new Date(now + 14 * DAY_MS).toISOString() },
    });
    ok(board, "owner", "board for setup");
    const b = rec(board.json);
    const tz = str(b, "timeZone") || "UTC";
    const teams = arr(b, "teams");
    const mine = await send(guardian, "guardian", "GET", "/events", {
      query: { from: new Date(now).toISOString(), to: new Date(now + 60 * DAY_MS).toISOString() },
    });
    const fam = arr(mine.json, "items").find((i) => arr(i, "mine").length > 0);
    const famTeam = str(rec(fam?.event), "teamId");
    const team = teams.find((t) => str(t, "id") === famTeam) ?? teams[0];
    if (!team) throw new Error("the seeded Elite world has no team on the schedule board");
    const guardianAthleteId =
      fam && famTeam === str(team, "id") ? str(rec(arr(fam, "mine")[0]), "athleteId") : null;
    const season = rec(b.season);
    const breaks = arr(season, "breaks").filter((x) => x.closed === true);
    let day = "";
    for (let o = 20; o < 200 && !day; o++) {
      const d = localDate(now + o * DAY_MS, tz);
      const inSeason =
        !season.startsOn || (d >= str(season, "startsOn") && d <= str(season, "endsOn"));
      const inBreak = breaks.some((k) => d >= str(k, "startsOn") && d <= str(k, "endsOn"));
      if (inSeason && !inBreak) day = d;
    }
    if (!day) throw new Error("no open day found in the season");
    const resourceName = unique("court");
    const created = ok(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: {
          kind: "court",
          name: resourceName,
          branchScopeId: str(team, "branchScopeId"),
          capacity: 10,
        },
      }),
      "owner",
      "create the scenario resource",
    );
    return {
      tenantId,
      tz,
      teamId: str(team, "id"),
      branchScopeId: str(team, "branchScopeId"),
      resourceId: str(created.json, "id"),
      resourceName,
      day,
      weekday: WD[new Date(`${day}T12:00:00Z`).getUTCDay()] as string,
      guardianAthleteId: guardianAthleteId || null,
      coachStaffId:
        str(rec(arr(team, "coachStaffIds")), "0") ||
        (Array.isArray(team.coachStaffIds)
          ? String((team.coachStaffIds as unknown[])[0] ?? "")
          : "") ||
        null,
    };
  })();
  return worldP;
}

const draft = (w: World, over: Record<string, unknown> = {}) => ({
  teamId: w.teamId,
  kind: "training",
  title: unique("session"),
  startLocal: `${w.day}T06:00`,
  durationMinutes: 60,
  resourceIds: [w.resourceId],
  // A session with athletes needs a coach (scheduling rule): the team's own, when it has one.
  coachStaffIds: w.coachStaffId ? [w.coachStaffId] : ([] as string[]),
  recurrence: null,
  skipBreaks: false,
  rsvp: RSVP,
  ...over,
});
const range = (w: World, extraDays = 1) => ({
  from: `${w.day}T00:00:00.000Z`,
  to: new Date(Date.parse(`${w.day}T00:00:00.000Z`) + extraDays * DAY_MS * 30).toISOString(),
});

test.describe.configure({ mode: "serial" });

test.afterAll(async ({ as }) => {
  const owner = await as("owner");
  for (const id of made) {
    await owner
      .post("/schedule/cancel", { eventId: id, scope: "all", reason: "e2e cleanup" })
      .catch(() => {});
  }
});

test.describe("scheduling: resources", () => {
  test("lifecycle: create, list, rename, stale version, validation, idempotency", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const listed = ok(
      await send(owner, "owner", "GET", "/schedule/resources", {
        query: { branchScopeId: w.branchScopeId },
      }),
      "owner",
      "list resources",
    );
    const row =
      arr(listed.json, "items").find((r) => r.id === w.resourceId) ??
      arr(listed.json).find((r) => r.id === w.resourceId);
    verify(!!row, listed, "owner", "wrong-status", "the new resource is listed on its branch");
    expect(row).toMatchObject({ name: w.resourceName, kind: "court", capacity: 10 });

    const renamed = ok(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: {
          id: w.resourceId,
          version: (row as { version?: number }).version,
          kind: "court",
          name: `${w.resourceName}-b`,
          branchScopeId: w.branchScopeId,
        },
      }),
      "owner",
      "rename",
    );
    expect(str(renamed.json, "name")).toBe(`${w.resourceName}-b`);
    // The id is a stable identity; a second save with the old name flips it back.
    ok(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: {
          id: w.resourceId,
          kind: "court",
          name: w.resourceName,
          branchScopeId: w.branchScopeId,
        },
      }),
      "owner",
      "rename back",
    );

    rejects(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: {
          id: w.resourceId,
          version: 9999,
          kind: "court",
          name: "x",
          branchScopeId: w.branchScopeId,
        },
      }),
      "owner",
      "stale resource version",
      ["aborted"],
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: { kind: "spaceship", name: "x", branchScopeId: w.branchScopeId },
      }),
      "owner",
      "unknown kind",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: { kind: "court", name: "   ", branchScopeId: w.branchScopeId },
      }),
      "owner",
      "blank name",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: { kind: "court", name: "x", branchScopeId: "scp_doesnotexist" },
      }),
      "owner",
      "unknown branch",
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: { id: "res_doesnotexist", kind: "court", name: "x", branchScopeId: w.branchScopeId },
      }),
      "owner",
      "update of a missing resource",
    );

    const key = unique("idem");
    const body = { kind: "pitch", name: unique("idem-res"), branchScopeId: w.branchScopeId };
    const a = ok(
      await send(owner, "owner", "POST", "/schedule/resources", { body, idempotencyKey: key }),
      "owner",
      "idempotent create 1",
    );
    const b = ok(
      await send(owner, "owner", "POST", "/schedule/resources", { body, idempotencyKey: key }),
      "owner",
      "idempotent create 2",
    );
    verify(
      str(a.json, "id") === str(b.json, "id"),
      b,
      "owner",
      "wrong-status",
      "the same Idempotency-Key must return the same resource",
    );
    const after = await send(owner, "owner", "GET", "/schedule/resources", {
      query: { branchScopeId: w.branchScopeId },
    });
    const dupes = [...arr(after.json, "items"), ...arr(after.json)].filter(
      (r) => r.name === body.name,
    );
    verify(
      dupes.length === 1,
      after,
      "owner",
      "wrong-status",
      `replaying a key must not duplicate the resource (found ${dupes.length})`,
    );
  });

  test("role matrix: only managers save resources", async ({ as }) => {
    const w = await world(await as("owner"), await as("guardian"));
    for (const p of ["finance", "coach", "frontDesk", "medical", "guardian", "athlete"] as const) {
      const c = await as(p);
      refused(
        await send(c, p, "POST", "/schedule/resources", {
          body: { kind: "court", name: unique("deny"), branchScopeId: w.branchScopeId },
        }),
        p,
        "save resource",
      );
    }
    for (const p of ALL) {
      const r = await send(await as(p), p, "GET", "/schedule/resources");
      if (FAMILY.includes(p)) refused(r, p, "families cannot list resources");
      else ok(r, p, "staff list resources");
    }
  });

  test("tenant B cannot see or update the resource", async ({ as, tenantB }) => {
    const w = await world(await as("owner"), await as("guardian"));
    const list = await send(tenantB, "tenantB", "GET", "/schedule/resources");
    verify(
      ![...arr(list.json, "items"), ...arr(list.json)].some((r) => r.id === w.resourceId),
      list,
      "tenantB",
      "isolation",
      "tenant A's resource is listed to tenant B",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", "/schedule/resources", {
        body: { id: w.resourceId, kind: "court", name: "hijack", branchScopeId: w.branchScopeId },
      }),
      "update A's resource",
    );
    const mine = await send(await as("owner"), "owner", "GET", "/schedule/resources", {
      query: { branchScopeId: w.branchScopeId },
    });
    const row = [...arr(mine.json, "items"), ...arr(mine.json)].find((r) => r.id === w.resourceId);
    expect(str(row, "name")).toBe(w.resourceName);
  });
});

test.describe("scheduling: sessions", () => {
  let one = "";
  let oneVersion = 0;
  let seriesIds: string[] = [];

  test("preview then create a one-off, replay is idempotent, it shows in event, list and board", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const d = draft(w);
    const p = ok(
      await send(owner, "owner", "POST", "/schedule/sessions/preview", { body: d }),
      "owner",
      "preview",
    );
    expect(rec(p.json).invalid ?? null).toBeNull();
    expect(arr(p.json, "occurrences")).toHaveLength(1);

    const key = unique("sess-key");
    const created = ok(
      await send(owner, "owner", "POST", "/schedule/sessions", {
        body: { ...d, acknowledgeWarnings: true },
        idempotencyKey: key,
      }),
      "owner",
      "create",
    );
    const ids = (rec(created.json).eventIds ?? []) as string[];
    made.push(...ids);
    verify(
      ids.length === 1,
      created,
      "owner",
      "wrong-status",
      "a one-off creates exactly one event",
    );
    one = ids[0] ?? "";
    const replay = ok(
      await send(owner, "owner", "POST", "/schedule/sessions", {
        body: { ...d, acknowledgeWarnings: true },
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      JSON.stringify(rec(replay.json).eventIds) === JSON.stringify(ids),
      replay,
      "owner",
      "wrong-status",
      "same Idempotency-Key must return the same events",
    );

    const detail = ok(await send(owner, "owner", "GET", `/events/${one}`), "owner", "event detail");
    const ev = rec(rec(detail.json).event);
    expect(ev).toMatchObject({
      id: one,
      status: "scheduled",
      teamId: w.teamId,
      title: d.title,
      kind: "training",
    });
    expect(rec(detail.json).resourceIds).toContain(w.resourceId);
    oneVersion = Number(rec(detail.json).version);
    expect(rec(detail.json).canManage).toBe(true);

    const r = range(w);
    const list = ok(
      await send(owner, "owner", "GET", "/events", { query: { ...r, teamId: w.teamId } }),
      "owner",
      "list events",
    );
    verify(
      arr(list.json, "items").filter((i) => rec(i.event).id === one).length === 1,
      list,
      "owner",
      "wrong-status",
      "the new event is in the list exactly once (replay did not duplicate it)",
    );
    const byKind = await send(owner, "owner", "GET", "/events", {
      query: { ...r, kind: "match", teamId: w.teamId },
    });
    ok(byKind, "owner", "filter by kind");
    verify(
      !arr(byKind.json, "items").some((i) => rec(i.event).id === one),
      byKind,
      "owner",
      "wrong-status",
      "kind=match filter must exclude a training",
    );
    const board = ok(
      await send(owner, "owner", "GET", "/schedule/board", {
        query: { ...r, resourceId: w.resourceId },
      }),
      "owner",
      "board",
    );
    verify(
      arr(board.json, "sessions").some((s) => s.eventId === one),
      board,
      "owner",
      "wrong-status",
      "the board shows the new session on its resource",
    );
  });

  test("double booking the same venue and time is refused", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const clash = draft(w, { startLocal: `${w.day}T06:30`, title: unique("clash") });
    const pv = ok(
      await send(owner, "owner", "POST", "/schedule/sessions/preview", { body: clash }),
      "owner",
      "preview clash",
    );
    const conflicts = arr(arr(pv.json, "occurrences")[0], "conflicts");
    verify(
      conflicts.length > 0,
      pv,
      "owner",
      "wrong-status",
      "the preview must report the venue clash",
    );
    const r = await send(owner, "owner", "POST", "/schedule/sessions", { body: clash });
    if (r.ok) made.push(...((rec(r.json).eventIds ?? []) as string[]));
    rejects(r, "owner", "overlapping booking without acknowledgement", ["failed_precondition"]);
  });

  test("validation: bad drafts are 4xx with a code", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const cases: [string, Record<string, unknown>, string[]][] = [
      ["blank title", { title: "  " }, ["invalid_argument"]],
      [
        "unknown resource",
        { resourceIds: ["res_doesnotexist"] },
        ["invalid_argument", "not_found"],
      ],
      ["unparseable start", { startLocal: "tomorrow-ish" }, ["invalid_argument"]],
      ["duration too short", { durationMinutes: 2 }, ["invalid_argument"]],
      ["duration over 12h", { durationMinutes: 900 }, ["invalid_argument"]],
      [
        "weekly with no weekdays",
        { recurrence: { frequency: "weekly", interval: 1, weekdays: [], until: null, count: 3 } },
        ["invalid_argument"],
      ],
      ["unknown kind", { kind: "party" }, ["invalid_argument"]],
      ["unknown team", { teamId: "tea_doesnotexist" }, ["not_found", "invalid_argument"]],
    ];
    for (const [what, over, codes] of cases) {
      const body = draft(w, over);
      rejects(
        await send(owner, "owner", "POST", "/schedule/sessions", { body }),
        "owner",
        `create: ${what}`,
        codes,
        { body },
      );
      // The preview is the form's live check: it answers 200 with the reason in `invalid`
      // (or a 4xx for a body it can't read at all), and never books anything.
      const pv = await send(owner, "owner", "POST", "/schedule/sessions/preview", { body });
      if (pv.status === 200)
        verify(
          str(pv.json, "invalid") !== "" && Number(rec(pv.json).scheduled ?? 0) === 0,
          pv,
          "owner",
          "wrong-status",
          `preview: ${what} is reported as invalid`,
        );
      else rejects(pv, "owner", `preview: ${what}`, codes, { body });
    }
    rejects(
      await send(owner, "owner", "POST", "/schedule/sessions", { rawBody: "{not json" }),
      "owner",
      "malformed JSON",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/sessions", { body: {} }),
      "owner",
      "empty body",
      ["invalid_argument"],
    );
  });

  test("move: preview, move with the version, stale version is aborted", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    expect(one).not.toBe("");
    const start = new Date(`${w.day}T00:00:00Z`).getTime();
    // A move to an early hour (00:00-01:00 UTC): the seeded coaches now hold credentials and run
    // the afternoon sessions, so a 14:00 UTC slot hits a hard coach clash. We only assert the shape.
    const to = {
      eventId: one,
      start: new Date(start).toISOString(),
      end: new Date(start + 3_600_000).toISOString(),
    };
    const pv = ok(
      await send(owner, "owner", "POST", "/schedule/move/preview", { body: to }),
      "owner",
      "move preview",
    );
    expect(rec(pv.json)).toMatchObject({ eventId: one });
    rejects(
      await send(owner, "owner", "POST", "/schedule/move", {
        body: { ...to, expectedVersion: oneVersion + 50, acknowledgeWarnings: true },
      }),
      "owner",
      "stale expectedVersion",
      ["aborted"],
    );
    const moved = ok(
      await send(owner, "owner", "POST", "/schedule/move", {
        body: { ...to, expectedVersion: oneVersion, acknowledgeWarnings: true },
      }),
      "owner",
      "move",
    );
    expect(
      arr(moved.json, "changed").length +
        ((rec(moved.json).changed as unknown[] | undefined)?.length ?? 0),
    ).toBeGreaterThan(0);
    const detail = await send(owner, "owner", "GET", `/events/${one}`);
    verify(
      Date.parse(str(rec(rec(detail.json).event), "startsAt")) === Date.parse(to.start),
      detail,
      "owner",
      "wrong-status",
      "the move must be visible on the event",
    );
    oneVersion = Number(rec(detail.json).version);
    rejects(
      await send(owner, "owner", "POST", "/schedule/move", { body: { ...to, scope: "bogus" } }),
      "owner",
      "bad scope",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/move", {
        body: { ...to, eventId: "evt_doesnotexist" },
      }),
      "owner",
      "missing event",
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/move", { body: { ...to, end: to.start } }),
      "owner",
      "end not after start",
    );
  });

  test("recurring series: create, cancel one, cancel the rest by scope", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const d = draft(w, {
      // Early: the seeded world has a match at 11:00–12:30 that the team's coach is on.
      startLocal: `${w.day}T05:30`,
      recurrence: {
        frequency: "weekly",
        interval: 1,
        weekdays: [w.weekday],
        until: null,
        count: 3,
      },
    });
    const created = ok(
      await send(owner, "owner", "POST", "/schedule/sessions", {
        body: { ...d, acknowledgeWarnings: true },
      }),
      "owner",
      "create series",
    );
    seriesIds = (rec(created.json).eventIds ?? []) as string[];
    made.push(...seriesIds);
    expect(seriesIds.length).toBeGreaterThanOrEqual(1);
    verify(
      !!rec(created.json).seriesId,
      created,
      "owner",
      "wrong-status",
      "a recurring create returns a seriesId",
    );
    if (seriesIds.length < 2)
      test.info().annotations.push({
        type: "gap",
        description: "season/breaks left fewer than 2 occurrences, scope=following not exercised",
      });
    const first = seriesIds[0] as string;
    const one1 = ok(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: first, scope: "this", reason: "e2e: one only" },
      }),
      "owner",
      "cancel this",
    );
    expect(
      arr(one1.json, "cancelled").length +
        ((rec(one1.json).cancelled as unknown[] | undefined)?.length ?? 0),
    ).toBeGreaterThan(0);
    const d1 = await send(owner, "owner", "GET", `/events/${first}`);
    expect(str(rec(rec(d1.json).event), "status")).toBe("cancelled");
    expect(str(rec(rec(d1.json).event), "cancelReason")).toBe("e2e: one only");
    if (seriesIds[1]) {
      const rest = ok(
        await send(owner, "owner", "POST", "/schedule/cancel", {
          body: { eventId: seriesIds[1], scope: "following", reason: "e2e: the rest" },
        }),
        "owner",
        "cancel following",
      );
      const n = (rec(rest.json).cancelled as unknown[] | undefined)?.length ?? 0;
      verify(
        n === seriesIds.length - 1,
        rest,
        "owner",
        "wrong-status",
        `cancel following should cancel ${seriesIds.length - 1} sessions, got ${n}`,
      );
      const last = await send(owner, "owner", "GET", `/events/${seriesIds[seriesIds.length - 1]}`);
      expect(str(rec(rec(last.json).event), "status")).toBe("cancelled");
    }
  });

  test("cancel: reason required, double cancel refused, roles", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    rejects(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: one, reason: "  " },
      }),
      "owner",
      "blank reason",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: one, scope: "bogus", reason: "x" },
      }),
      "owner",
      "bad scope",
      ["invalid_argument"],
    );
    for (const p of ["finance", "frontDesk", "medical", "guardian", "athlete"] as const) {
      refused(
        await send(await as(p), p, "POST", "/schedule/cancel", {
          body: { eventId: one, reason: "nope" },
        }),
        p,
        "cancel session",
      );
      refused(
        await send(await as(p), p, "POST", "/schedule/move", {
          body: { eventId: one, start: `${w.day}T10:00:00Z`, end: `${w.day}T11:00:00Z` },
        }),
        p,
        "move session",
      );
    }
    ok(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: one, reason: "e2e: done" },
      }),
      "owner",
      "cancel one-off",
    );
    rejects(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: one, reason: "again" },
      }),
      "owner",
      "cancelling twice",
      ["failed_precondition"],
    );
    const d = await send(owner, "owner", "GET", `/events/${one}`);
    expect(str(rec(rec(d.json).event), "status")).toBe("cancelled");
  });

  test("role matrix: who may preview and create sessions", async ({ as }) => {
    const w = await world(await as("owner"), await as("guardian"));
    const body = draft(w, { startLocal: `${w.day}T16:00` });
    for (const p of ["owner", "admin"] as const)
      ok(await send(await as(p), p, "POST", "/schedule/sessions/preview", { body }), p, "preview");
    // A branch manager is scoped to its own branch: allowed or refused, never a 5xx.
    const bm = await send(
      await as("branchManager"),
      "branchManager",
      "POST",
      "/schedule/sessions/preview",
      { body },
    );
    verify(
      [200, 403, 404].includes(bm.status),
      bm,
      "branchManager",
      "wrong-status",
      "branch manager preview is 200 or 403/404",
    );
    for (const p of ["finance", "coach", "frontDesk", "medical", "guardian", "athlete"] as const)
      refused(
        await send(await as(p), p, "POST", "/schedule/sessions", { body }),
        p,
        "create session",
      );
  });

  test("board and events ranges are bounded, families cannot open the board", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const from = `${w.day}T00:00:00.000Z`;
    const far = (days: number) => new Date(Date.parse(from) + days * DAY_MS).toISOString();
    rejects(
      await send(owner, "owner", "GET", "/schedule/board", { query: { from, to: far(90) } }),
      "owner",
      "board over 62 days",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/events", { query: { from, to: far(200) } }),
      "owner",
      "events over 93 days",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/events", { query: { from: far(2), to: from } }),
      "owner",
      "inverted range",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/events", { query: { from, to: far(1), kind: "party" } }),
      "owner",
      "unknown kind filter",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/events", { query: { from: "soon", to: "later" } }),
      "owner",
      "unparseable range",
      ["invalid_argument"],
    );
    for (const p of FAMILY)
      refused(
        await send(await as(p), p, "GET", "/schedule/board", { query: { from, to: far(7) } }),
        p,
        "board",
      );
    rejects(
      await send(owner, "owner", "GET", `/events/evt_doesnotexist`),
      "owner",
      "unknown event",
      ["not_found", "invalid_argument"],
    );
    const fb = await send(owner, "owner", "GET", "/schedule/free-busy", {
      query: { staffId: w.coachStaffId ?? "stf_none", from, to: far(7) },
    });
    verify(
      fb.status < 500 && (fb.ok || !!fb.code),
      fb,
      "owner",
      "wrong-status",
      "free-busy answers 2xx or a coded 4xx",
    );
    rejects(
      await send(owner, "owner", "GET", "/schedule/free-busy", {
        query: { staffId: w.coachStaffId ?? "stf_none", from, to: far(60) },
      }),
      "owner",
      "free-busy over 31 days",
      ["invalid_argument"],
    );
  });

  test("tenant isolation: tenant B cannot read, move or cancel; client tenant ids are ignored", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    const created = ok(
      await send(owner, "owner", "POST", "/schedule/sessions", {
        // 19:00: the seeded team coach runs a 17:00–18:30 session that day.
        body: { ...draft(w, { startLocal: `${w.day}T19:00` }), acknowledgeWarnings: true },
      }),
      "owner",
      "create for isolation",
    );
    const id = ((rec(created.json).eventIds ?? []) as string[])[0] as string;
    made.push(id);
    hidden(await send(tenantB, "tenantB", "GET", `/events/${id}`), "read A's event");
    hidden(
      await send(tenantB, "tenantB", "POST", "/schedule/cancel", {
        body: { eventId: id, reason: "hostile" },
      }),
      "cancel A's event",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", "/schedule/move", {
        body: { eventId: id, start: `${w.day}T10:00:00Z`, end: `${w.day}T11:00:00Z` },
      }),
      "move A's event",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", `/events/${id}/rsvp`, {
        body: { athleteId: w.guardianAthleteId ?? "ath_x", status: "confirmed" },
      }),
      "RSVP on A's event",
    );
    const r = range(w);
    const spoof = { ...r, tenantId: w.tenantId, branchScopeId: w.branchScopeId, teamId: w.teamId };
    const list = await send(tenantB, "tenantB", "GET", "/events", { query: spoof });
    verify(
      list.status < 500 && !arr(list.json, "items").some((i) => rec(i.event).id === id),
      list,
      "tenantB",
      "isolation",
      "a client-sent tenant/scope id must not expose A's events",
    );
    const board = await send(tenantB, "tenantB", "GET", "/schedule/board", {
      query: { ...r, ...spoof },
    });
    verify(
      board.status < 500 && !arr(board.json, "sessions").some((s) => s.eventId === id),
      board,
      "tenantB",
      "isolation",
      "a client-sent tenant/scope id must not expose A's board",
    );
    const still = await send(owner, "owner", "GET", `/events/${id}`);
    expect(str(rec(rec(still.json).event), "status")).toBe("scheduled");
    ok(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: id, reason: "e2e: isolation done" },
      }),
      "owner",
      "cancel",
    );
  });
});

test.describe("scheduling: events and RSVPs", () => {
  let ev = "";
  let version = 0;

  test("guardian answers for their child: confirm, stale version, decline, cancel needs a reason", async ({
    as,
  }) => {
    const owner = await as("owner");
    const guardian = await as("guardian");
    const w = await world(owner, guardian);
    test.skip(
      !w.guardianAthleteId,
      "the guardian has no child on a scheduled team in the seed, so RSVPs cannot be exercised",
    );
    const created = ok(
      await send(owner, "owner", "POST", "/schedule/sessions", {
        body: { ...draft(w, { startLocal: `${w.day}T20:00` }), acknowledgeWarnings: true },
      }),
      "owner",
      "create RSVP session",
    );
    ev = ((rec(created.json).eventIds ?? []) as string[])[0] as string;
    made.push(ev);
    const athleteId = w.guardianAthleteId as string;

    const seen = ok(
      await send(guardian, "guardian", "GET", `/events/${ev}`),
      "guardian",
      "guardian reads the event",
    );
    const mine = arr(seen.json, "mine").find((m) => m.athleteId === athleteId);
    verify(!!mine, seen, "guardian", "wrong-status", "the guardian's child has an RSVP row");
    expect(str(mine, "status")).toBe("pending");
    expect(rec(seen.json).canManage).toBe(false);

    const yes = ok(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "confirmed" },
      }),
      "guardian",
      "confirm",
    );
    expect(yes.json).toMatchObject({ eventId: ev, athleteId, status: "confirmed" });
    version = Number(rec(yes.json).version);

    rejects(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "declined", expectedVersion: version + 40 },
      }),
      "guardian",
      "stale RSVP version",
      ["aborted"],
    );
    rejects(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "maybe" },
      }),
      "guardian",
      "unknown status",
      ["invalid_argument"],
    );
    rejects(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "cancelled" },
      }),
      "guardian",
      "cancelling needs a reason",
      ["invalid_argument"],
    );
    const no = ok(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "declined", expectedVersion: version },
      }),
      "guardian",
      "decline",
    );
    expect(str(no.json, "status")).toBe("declined");
    const back = ok(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "confirmed" },
      }),
      "guardian",
      "re-confirm",
    );
    expect(str(back.json, "status")).toBe("confirmed");
    // idempotent replay returns the same RSVP and does not bump the version twice
    const key = unique("rsvp");
    const r1 = ok(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "confirmed" },
        idempotencyKey: key,
      }),
      "guardian",
      "replay 1",
    );
    const r2 = ok(
      await send(guardian, "guardian", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "confirmed" },
        idempotencyKey: key,
      }),
      "guardian",
      "replay 2",
    );
    verify(
      rec(r1.json).version === rec(r2.json).version,
      r2,
      "guardian",
      "wrong-status",
      "a replayed RSVP key must not change the RSVP again",
    );

    const staff = await send(owner, "owner", "GET", `/events/${ev}`);
    const row = arr(staff.json, "rsvps").find((x) => x.athleteId === athleteId);
    expect(str(row, "status")).toBe("confirmed");
    expect(
      Number(rec(rec(staff.json).rsvp).confirmed ?? rec(rec(arr(staff.json, "rsvps")).confirmed)),
    ).toBeGreaterThanOrEqual(0);
  });

  test("others cannot answer for the child; tenant B and anon are refused", async ({
    as,
    tenantB,
    anon,
  }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    test.skip(!ev || !w.guardianAthleteId, "needs the previous RSVP session");
    const athleteId = w.guardianAthleteId as string;
    for (const p of ["coach", "frontDesk", "finance", "medical"] as const)
      refused(
        await send(await as(p), p, "POST", `/events/${ev}/rsvp`, {
          body: { athleteId, status: "declined" },
        }),
        p,
        "staff RSVP for a child",
      );
    // The athlete persona answers only for themselves, not for the guardian's child (different person).
    refused(
      await send(await as("athlete"), "athlete", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "declined" },
      }),
      "athlete",
      "RSVP for someone else",
      [403, 404],
    );
    hidden(
      await send(tenantB, "tenantB", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "declined" },
      }),
      "tenant B RSVP",
    );
    refused(
      await send(anon, "anon", "POST", `/events/${ev}/rsvp`, {
        body: { athleteId, status: "declined" },
      }),
      "anon",
      "anonymous RSVP",
      [401],
    );
    const unknown = await send(await as("guardian"), "guardian", "POST", `/events/${ev}/rsvp`, {
      body: { athleteId: "ath_doesnotexist", status: "confirmed" },
    });
    rejects(unknown, "guardian", "RSVP for an unknown athlete");
  });

  test("chase reminders: coaches only, a second chase within 24h is throttled", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner, await as("guardian"));
    test.skip(!ev, "needs the previous RSVP session");
    for (const p of ["guardian", "athlete", "frontDesk"] as const)
      refused(await send(await as(p), p, "POST", `/events/${ev}/chase`), p, "chase");
    rejects(
      await send(owner, "owner", "POST", `/events/evt_doesnotexist/chase`),
      "owner",
      "chase unknown event",
    );
    const first = await send(owner, "owner", "POST", `/events/${ev}/chase`);
    verify(
      [200, 403, 404].includes(first.status),
      first,
      "owner",
      "wrong-status",
      "owner chase is 2xx or a plain refusal",
    );
    if (first.ok) {
      rejects(
        await send(owner, "owner", "POST", `/events/${ev}/chase`),
        "owner",
        "second chase within 24h",
        ["resource_exhausted"],
      );
    }
    expect(w.teamId).toBeTruthy();
  });

  test("cleanup: cancel the RSVP session and families see it cancelled", async ({ as }) => {
    const owner = await as("owner");
    test.skip(!ev, "needs the previous RSVP session");
    ok(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: ev, reason: "e2e: RSVP done" },
      }),
      "owner",
      "cancel",
    );
    const g = await send(await as("guardian"), "guardian", "GET", `/events/${ev}`);
    verify(
      g.ok && str(rec(rec(g.json).event), "status") === "cancelled",
      g,
      "guardian",
      "wrong-status",
      "the guardian sees the cancellation",
    );
  });
});

test.describe("scheduling: calendar feeds", () => {
  test("guardian subscribes, the .ics works, revoke is idempotent and kills the link", async ({
    as,
    anon,
  }) => {
    const g = await as("guardian");
    const list = ok(
      await send(g, "guardian", "GET", "/calendar/feeds"),
      "guardian",
      "feeds + options",
    );
    const opts = arr(list.json, "options");
    test.skip(opts.length === 0, "the guardian has no calendar options in the seed");
    const owner = rec(opts[0]).owner;
    const created = ok(
      await send(g, "guardian", "POST", "/calendar/feeds", { body: { owner } }),
      "guardian",
      "create feed",
    );
    const feed = rec(rec(created.json).feed);
    const url = str(created.json, "url");
    expect(feed).toMatchObject({ active: true });
    expect(url).toContain(str(feed, "id"));
    expect(str(created.json, "webcalUrl")).toMatch(/^webcal:/);
    const after = await send(g, "guardian", "GET", "/calendar/feeds");
    verify(
      arr(after.json, "feeds").some((f) => f.id === feed.id && f.active === true),
      after,
      "guardian",
      "wrong-status",
      "the new feed is listed and active",
    );

    const path = new URL(url).pathname;
    const ics = await send(anon, "anon", "GET", path);
    verify(
      ics.status === 200 && ics.text.includes("BEGIN:VCALENDAR"),
      ics,
      "anon",
      "wrong-status",
      "the secret .ics URL serves a calendar without sign-in",
    );
    const bad = await send(anon, "anon", "GET", path.replace(/[^/]+$/, "nottherighttoken.ics"));
    verify(
      [401, 403, 404].includes(bad.status),
      bad,
      "anon",
      "wrong-status",
      "a wrong token must not serve a calendar",
    );

    for (const p of ["admin", "coach"] as const)
      refused(
        await send(await as(p), p, "PUT", `/calendar/feeds/${str(feed, "id")}/revoke`),
        p,
        "revoke someone else's feed",
        [404],
      );
    const rev = ok(
      await send(g, "guardian", "PUT", `/calendar/feeds/${str(feed, "id")}/revoke`),
      "guardian",
      "revoke",
    );
    verify(
      !!rec(rev.json).revokedAt && rec(rev.json).active === false,
      rev,
      "guardian",
      "wrong-status",
      "a revoked feed reports revokedAt and inactive",
    );
    ok(
      await send(g, "guardian", "PUT", `/calendar/feeds/${str(feed, "id")}/revoke`),
      "guardian",
      "second revoke is a no-op",
    );
    const dead = await send(anon, "anon", "GET", path);
    verify(
      [401, 403, 404, 410].includes(dead.status),
      dead,
      "anon",
      "wrong-status",
      "a revoked link must stop serving",
    );
  });

  test("validation and isolation", async ({ as, tenantB }) => {
    const g = await as("guardian");
    rejects(
      await send(g, "guardian", "POST", "/calendar/feeds", { body: { owner: { kind: "robot" } } }),
      "guardian",
      "unknown owner kind",
      ["invalid_argument"],
    );
    rejects(
      await send(g, "guardian", "POST", "/calendar/feeds", { body: { owner: { kind: "team" } } }),
      "guardian",
      "owner without id",
      ["invalid_argument"],
    );
    rejects(
      await send(g, "guardian", "POST", "/calendar/feeds", {
        body: { owner: { kind: "team", teamId: "tea_notmine" } },
      }),
      "guardian",
      "someone else's team",
      ["permission_denied", "not_found", "invalid_argument"],
    );
    hidden(
      await send(
        tenantB,
        "tenantB",
        "PUT",
        "/calendar/feeds/cal_00000000000000000000000000/revoke",
      ),
      "revoke in tenant B",
    );
    const mineB = await send(tenantB, "tenantB", "GET", "/calendar/feeds");
    ok(mineB, "tenantB", "own feeds");
  });
});

test.describe("scheduling: season calendar and private sessions", () => {
  test("calendar settings validate before writing", async ({ as }) => {
    const owner = await as("owner");
    ok(await send(owner, "owner", "GET", "/schedule/calendar"), "owner", "read calendar");
    // `season.seasonId` is required (null for none): without it the body never decodes and every
    // check below would pass on a decode error instead of the rule it names.
    const bad = {
      timeZone: "Mars/Olympus",
      season: { seasonId: null, name: "x", startsOn: "2027-01-01", endsOn: "2027-06-01" },
      breaks: [],
    };
    rejects(
      await send(owner, "owner", "PUT", "/schedule/calendar", { body: bad }),
      "owner",
      "unknown time zone",
      ["invalid_argument"],
    );
    const inverted = {
      timeZone: "UTC",
      season: { seasonId: null, name: "x", startsOn: "2027-06-01", endsOn: "2027-01-01" },
      breaks: [],
    };
    rejects(
      await send(owner, "owner", "PUT", "/schedule/calendar", { body: inverted }),
      "owner",
      "season ending before it starts",
      ["invalid_argument"],
    );
    for (const p of ["finance", "coach", "frontDesk", "guardian"] as const)
      refused(
        await send(await as(p), p, "PUT", "/schedule/calendar", { body: inverted }),
        p,
        "write calendar",
      );
  });

  test("private sessions: staff only, bookings validate", async ({ as }) => {
    const owner = await as("owner");
    ok(await send(owner, "owner", "GET", "/private-sessions"), "owner", "list private sessions");
    // A guardian reads the board since row 4.36 (the coaches on offer and their own children's
    // bookings, keyed by athlete); never the payment side. The seeded athlete login has no
    // linked athlete record there, so it is still refused.
    const fam = ok(
      await send(await as("guardian"), "guardian", "GET", "/private-sessions"),
      "guardian",
      "family board",
    );
    expect(rec(rec(fam.json).can).seePayments, "guardian sees no payments").toBe(false);
    refused(
      await send(await as("athlete"), "athlete", "GET", "/private-sessions"),
      "athlete",
      "private sessions without a linked athlete",
    );
    const future = new Date(Date.now() + 40 * DAY_MS).toISOString();
    const base = {
      staffId: "stf_doesnotexist",
      athleteIds: ["ath_doesnotexist"],
      startsAt: future,
      durationMinutes: 60,
    };
    rejects(
      await send(owner, "owner", "POST", "/private-sessions/bookings", {
        body: { ...base, athleteIds: [] },
      }),
      "owner",
      "no athletes",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/private-sessions/bookings", {
        body: { ...base, durationMinutes: 50 },
      }),
      "owner",
      "odd duration",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/private-sessions/bookings", {
        body: { ...base, startsAt: new Date(Date.now() - DAY_MS).toISOString() },
      }),
      "owner",
      "start in the past",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/private-sessions/bookings", { body: base }),
      "owner",
      "unknown coach and athlete",
    );
    rejects(
      await send(owner, "owner", "PUT", "/private-sessions/bookings/psb_doesnotexist/cancel", {
        body: { reason: "  " },
      }),
      "owner",
      "blank cancel reason",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "PUT", "/private-sessions/bookings/psb_doesnotexist/cancel", {
        body: { reason: "x" },
      }),
      "owner",
      "cancel unknown booking",
      ["not_found", "invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "PUT", "/private-sessions/coaches/stf_doesnotexist", {
        body: { availability: [], hourlyRate: { amountMinor: -5, currency: "XX" } },
      }),
      "owner",
      "bad coach rate",
    );
    for (const p of FAMILY)
      refused(
        await send(await as(p), p, "POST", "/private-sessions/bookings", { body: base }),
        p,
        "families cannot book private sessions",
      );
  });
});

test.describe("calendar-sync", () => {
  test("connection list, preferences and validation per persona", async ({ as, anon }) => {
    for (const p of ALL) {
      const c = await as(p);
      const r = await send(c, p, "GET", "/calendar-sync/connections");
      ok(r, p, "my calendars");
      expect(Array.isArray(rec(r.json).connections)).toBe(true);
    }
    refused(
      await send(anon, "anon", "GET", "/calendar-sync/connections"),
      "anon",
      "anonymous",
      [401],
    );
    const coach = await as("coach");
    ok(await send(coach, "coach", "GET", "/calendar-sync"), "coach", "calendar sync summary");
    const prefs = await send(coach, "coach", "PUT", "/calendar-sync/preferences", {
      body: { overlayEnabled: true },
    });
    verify(prefs.status < 500, prefs, "coach", "5xx", "preferences must not 5xx");
    rejects(
      await send(coach, "coach", "POST", "/calendar-sync/connect", { body: { provider: "yahoo" } }),
      "coach",
      "unknown provider",
      ["invalid_argument"],
    );
    rejects(
      await send(coach, "coach", "POST", "/calendar-sync/connect", { body: {} }),
      "coach",
      "no provider",
      ["invalid_argument"],
    );
    const conn = await send(coach, "coach", "POST", "/calendar-sync/connect", {
      body: { provider: "google" },
    });
    verify(
      conn.ok
        ? typeof rec(conn.json).authorizeUrl === "string"
        : conn.status === 412 || conn.status === 400,
      conn,
      "coach",
      "wrong-status",
      "connect returns an authorize URL, or failed_precondition when the provider is not configured",
    );
    // Not connected: every follow-up is a clean 404.
    rejects(
      await send(coach, "coach", "POST", "/calendar-sync/sync", {
        body: { provider: "microsoft" },
      }),
      "coach",
      "sync when not connected",
      ["not_found"],
    );
    rejects(
      await send(coach, "coach", "POST", "/calendar-sync/settings", {
        body: { provider: "microsoft", pushEnabled: true },
      }),
      "coach",
      "settings when not connected",
      ["not_found"],
    );
    const dis = await send(coach, "coach", "POST", "/calendar-sync/disconnect", {
      body: { provider: "microsoft" },
    });
    verify(
      dis.status < 500,
      dis,
      "coach",
      "5xx",
      "disconnect of an unconnected provider must not 5xx",
    );
  });

  test("a connection is private to its user and tenant", async ({ as, tenantB }) => {
    const g = await as("guardian");
    const mineA = await send(g, "guardian", "GET", "/calendar-sync/connections");
    const b = await send(tenantB, "tenantB", "GET", "/calendar-sync/connections");
    ok(b, "tenantB", "tenant B own calendars");
    const idsA = new Set(arr(mineA.json, "connections").map((c) => String(c.id)));
    verify(
      !arr(b.json, "connections").some((c) => idsA.has(String(c.id))),
      b,
      "tenantB",
      "isolation",
      "tenant B listed another tenant's calendar connection",
    );
  });
});
