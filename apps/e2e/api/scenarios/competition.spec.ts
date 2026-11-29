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
const SERVICE = "competition";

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
 * Competition scenarios: create (league / cup / tournament, whichever the seeded team's sport
 * plays), read, list filters, schedule sync, reschedule, enter a result (version lock, sport rules,
 * "after kick-off only"), standings, roles and tenant isolation.
 *
 * There is no archive or delete endpoint: competitions made here stay in the local database, named
 * "e2e-…" (gap, see the report). To enter a result the scenario moves the fixture into the past
 * with the manager-only reschedule call, because a result is refused before the fixture starts.
 */
interface World {
  teamId: string;
  teamName: string;
  sportKey: string;
  format: string;
  competitionId: string;
  name: string;
  fixtureId: string;
  version: number;
  startsAt: string;
}

let worldP: Promise<World | null> | undefined;
let resultSport: "score" | "sets" = "score";
const FIRST_AT = () => new Date(Date.now() + 30 * DAY_MS).toISOString();

const draft = (w: Pick<World, "teamId" | "sportKey">, over: Record<string, unknown> = {}) => ({
  name: unique("league"),
  format: "league",
  sportKey: w.sportKey,
  ageGroup: "U10",
  organiser: "E2E Organiser",
  startsOn: "2027-01-01",
  endsOn: "2027-06-30",
  doubleRoundRobin: false,
  entries: [
    { name: "Our Team", teamId: w.teamId },
    { name: unique("Rivals"), teamId: null },
  ],
  firstFixtureAt: FIRST_AT(),
  intervalDays: 7,
  durationMin: 90,
  venue: "E2E Ground",
  ...over,
});

/** Create one competition on the first seeded team whose sport plays a format we can try. */
function world(owner: ApiClient): Promise<World | null> {
  worldP ??= (async () => {
    const now = Date.now();
    const board = ok(
      await send(owner, "owner", "GET", "/schedule/board", {
        query: { from: new Date(now).toISOString(), to: new Date(now + 7 * DAY_MS).toISOString() },
      }),
      "owner",
      "board for teams",
    );
    for (const t of arr(board.json, "teams")) {
      for (const format of ["league", "cup", "tournament"]) {
        const body = draft({ teamId: str(t, "id"), sportKey: str(t, "sportKey") }, { format });
        const r = await owner.post("/competition/competitions", body); // probing: a 4xx here is expected
        if (r.status >= 500)
          flag(r, "owner", "5xx", `server error probing ${format} for ${str(t, "sportKey")}`, {
            body,
          });
        if (!r.ok) continue;
        const detail = rec(r.json);
        const fixtureId = str(
          rec(arr(detail, "rounds")[0] ? arr(rec(arr(detail, "rounds")[0]), "fixtures")[0] : {}),
          "id",
        );
        const list = await owner.get("/competition/fixtures", {
          query: { competitionId: str(rec(detail.competition), "id"), oursOnly: false },
        });
        const fx = arr(list.json, "fixtures")[0];
        return {
          teamId: str(t, "id"),
          teamName: str(t, "name"),
          sportKey: str(t, "sportKey"),
          format,
          competitionId: str(rec(detail.competition), "id"),
          name: body.name,
          fixtureId: str(fx, "id") || fixtureId,
          version: Number(rec(fx).version ?? 1),
          startsAt: str(fx, "startsAt"),
        };
      }
    }
    return null;
  })();
  return worldP;
}

async function need(owner: ApiClient): Promise<World> {
  const w = await world(owner);
  if (!w)
    test.skip(true, "no seeded team plays league, cup or tournament: nothing to create (gap)");
  return w as World;
}

test.describe.configure({ mode: "serial" });

test.describe("competition: create and read", () => {
  test("a created competition has entries, fixtures and (for a league) standings", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const d = ok(
      await send(owner, "owner", "GET", `/competition/competitions/${w.competitionId}`),
      "owner",
      "competition detail",
    );
    expect(rec(d.json).competition).toMatchObject({
      id: w.competitionId,
      name: w.name,
      format: w.format,
      status: "active",
      canManage: true,
      entries: 2,
    });
    expect(arr(d.json, "entries")).toHaveLength(2);
    expect(arr(d.json, "entries").filter((e) => e.ours === true)).toHaveLength(1);
    expect(arr(d.json, "entries").map((e) => e.seed)).toEqual([1, 2]);
    const fixtures = arr(d.json, "rounds").flatMap((r) => arr(r, "fixtures"));
    verify(
      fixtures.length >= 1,
      d,
      "owner",
      "wrong-status",
      "two entries generate at least one fixture",
    );
    expect(rec(d.json).rules).toBeTruthy();
    if (w.format === "league") expect(Array.isArray(rec(d.json).standings)).toBe(true);

    const list = ok(
      await send(owner, "owner", "GET", "/competition/competitions"),
      "owner",
      "list",
    );
    verify(
      arr(list.json, "competitions").filter((c) => c.id === w.competitionId).length === 1,
      list,
      "owner",
      "wrong-status",
      "the competition is listed once",
    );
    const bySport = await send(owner, "owner", "GET", "/competition/competitions", {
      query: { sportKey: w.sportKey, status: "active" },
    });
    verify(
      arr(bySport.json, "competitions").some((c) => c.id === w.competitionId),
      bySport,
      "owner",
      "wrong-status",
      "sportKey + status filters keep it",
    );
    const other = await send(owner, "owner", "GET", "/competition/competitions", {
      query: { status: "completed" },
    });
    verify(
      !arr(other.json, "competitions").some((c) => c.id === w.competitionId),
      other,
      "owner",
      "wrong-status",
      "status=completed excludes an active competition",
    );
    const none = await send(owner, "owner", "GET", "/competition/competitions", {
      query: { sportKey: "no-such-sport" },
    });
    verify(
      none.status < 500 && arr(none.json, "competitions").length === 0,
      none,
      "owner",
      "wrong-status",
      "an unknown sport filter returns nothing",
    );
    rejects(
      await send(owner, "owner", "GET", "/competition/competitions/cmp_doesnotexist"),
      "owner",
      "unknown competition",
      ["not_found", "invalid_argument"],
    );
  });

  test("create is idempotent", async ({ as }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const key = unique("comp-key");
    const body = draft(w);
    const a = ok(
      await send(owner, "owner", "POST", "/competition/competitions", {
        body,
        idempotencyKey: key,
      }),
      "owner",
      "create",
    );
    const b = ok(
      await send(owner, "owner", "POST", "/competition/competitions", {
        body,
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      str(rec(a.json).competition, "id") === str(rec(b.json).competition, "id"),
      b,
      "owner",
      "wrong-status",
      "the same Idempotency-Key must return the same competition",
    );
    const list = await send(owner, "owner", "GET", "/competition/competitions");
    const n = arr(list.json, "competitions").filter((c) => c.name === body.name).length;
    verify(
      n === 1,
      list,
      "owner",
      "wrong-status",
      `a replayed create must not duplicate the competition (found ${n})`,
    );
  });

  test("create validation", async ({ as }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const cases: [string, Record<string, unknown>, string[]][] = [
      ["blank name", { name: "  " }, ["invalid_argument"]],
      ["one entry", { entries: [{ name: "Solo", teamId: w.teamId }] }, ["invalid_argument"]],
      ["no entries", { entries: [] }, ["invalid_argument"]],
      [
        "duplicate entry names",
        {
          entries: [
            { name: "Same", teamId: w.teamId },
            { name: "same", teamId: null },
          ],
        },
        ["invalid_argument"],
      ],
      [
        "blank entry name",
        {
          entries: [
            { name: "Ours", teamId: w.teamId },
            { name: " ", teamId: null },
          ],
        },
        ["invalid_argument"],
      ],
      [
        "none of our teams",
        {
          entries: [
            { name: "A", teamId: null },
            { name: "B", teamId: null },
          ],
        },
        ["invalid_argument"],
      ],
      [
        "unknown team",
        {
          entries: [
            { name: "A", teamId: "tea_doesnotexist" },
            { name: "B", teamId: null },
          ],
        },
        ["invalid_argument", "not_found"],
      ],
      ["unknown format", { format: "melee" }, ["invalid_argument"]],
      ["gala without events", { format: "gala" }, ["invalid_argument"]],
      [
        "ends before it starts",
        { startsOn: "2027-06-01", endsOn: "2027-01-01" },
        ["invalid_argument"],
      ],
      ["interval of 0 days", { intervalDays: 0 }, ["invalid_argument"]],
      ["interval of 61 days", { intervalDays: 61 }, ["invalid_argument"]],
      ["interval of 1.5 days", { intervalDays: 1.5 }, ["invalid_argument"]],
      ["fixtures of 19 minutes", { durationMin: 19 }, ["invalid_argument"]],
      ["fixtures of 601 minutes", { durationMin: 601 }, ["invalid_argument"]],
      ["unparseable first fixture", { firstFixtureAt: "after lunch" }, ["invalid_argument"]],
      ["unknown sport", { sportKey: "quidditch" }, ["invalid_argument", "not_found"]],
    ];
    for (const [what, over, codes] of cases) {
      const body = draft(w, over);
      const r = await send(owner, "owner", "POST", "/competition/competitions", { body });
      rejects(r, "owner", what, codes, { body });
    }
    rejects(
      await send(owner, "owner", "POST", "/competition/competitions", { body: {} }),
      "owner",
      "empty body",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/competition/competitions", { rawBody: "{nope" }),
      "owner",
      "malformed JSON",
      ["invalid_argument"],
    );
    const ok1 = await send(owner, "owner", "POST", "/competition/competitions", {
      body: draft(w, {
        endsOn: null,
        entries: [
          { name: "Ours", teamId: w.teamId },
          { name: unique("B"), teamId: null },
          { name: unique("C"), teamId: null },
        ],
      }),
    });
    ok(ok1, "owner", "an open-ended competition with three entries is accepted");
    expect(arr(ok1.json, "entries")).toHaveLength(3);
  });

  test("role matrix: who creates and who reads", async ({ as }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const body = draft(w);
    for (const p of ["finance", "coach", "frontDesk", "medical", "guardian", "athlete"] as const)
      refused(
        await send(await as(p), p, "POST", "/competition/competitions", { body }),
        p,
        "create competition",
      );
    for (const p of ["admin", "branchManager"] as const) {
      const r = await send(await as(p), p, "POST", "/competition/competitions", { body: draft(w) });
      verify(
        [200, 403].includes(r.status),
        r,
        p,
        "wrong-status",
        "managers create a competition (or are scoped out), never a 5xx",
      );
    }
    for (const p of ALL) {
      const r = await send(await as(p), p, "GET", "/competition/competitions");
      ok(r, p, "list competitions (filtered to what the caller sees)");
    }
    for (const p of FAMILY) {
      const l = await send(await as(p), p, "GET", "/competition/competitions");
      const seen = arr(l.json, "competitions").some((c) => c.id === w.competitionId);
      if (seen) {
        const d = await send(await as(p), p, "GET", `/competition/competitions/${w.competitionId}`);
        verify(
          rec(rec(d.json).competition).canManage === false,
          d,
          p,
          "wrong-status",
          "a family member never gets canManage",
        );
      }
    }
  });
});

test.describe("competition: fixtures and schedule sync", () => {
  test("fixtures list, filters and detail", async ({ as }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const all = ok(
      await send(owner, "owner", "GET", "/competition/fixtures", {
        query: { competitionId: w.competitionId, oursOnly: false },
      }),
      "owner",
      "fixtures",
    );
    const row = arr(all.json, "fixtures").find((f) => f.id === w.fixtureId);
    verify(!!row, all, "owner", "wrong-status", "the fixture is listed under its competition");
    expect(row).toMatchObject({
      competitionId: w.competitionId,
      status: "scheduled",
      competitionName: w.name,
    });
    const up = await send(owner, "owner", "GET", "/competition/fixtures", {
      query: { competitionId: w.competitionId, when: "upcoming", oursOnly: false },
    });
    verify(
      arr(up.json, "fixtures").some((f) => f.id === w.fixtureId),
      up,
      "owner",
      "wrong-status",
      "when=upcoming includes a scheduled fixture",
    );
    const res = await send(owner, "owner", "GET", "/competition/fixtures", {
      query: { competitionId: w.competitionId, when: "results", oursOnly: false },
    });
    verify(
      !arr(res.json, "fixtures").some((f) => f.id === w.fixtureId),
      res,
      "owner",
      "wrong-status",
      "when=results excludes an unplayed fixture",
    );
    const otherTeam = await send(owner, "owner", "GET", "/competition/fixtures", {
      query: { competitionId: w.competitionId, teamId: "tea_doesnotexist" },
    });
    verify(
      otherTeam.status < 500 && arr(otherTeam.json, "fixtures").length === 0,
      otherTeam,
      "owner",
      "wrong-status",
      "a team filter that matches nothing returns nothing",
    );
    const mine = await send(owner, "owner", "GET", "/competition/fixtures", {
      query: { competitionId: w.competitionId, teamId: w.teamId },
    });
    verify(
      arr(mine.json, "fixtures").some((f) => f.id === w.fixtureId),
      mine,
      "owner",
      "wrong-status",
      "the team filter keeps our fixture",
    );

    const d = ok(
      await send(owner, "owner", "GET", `/competition/fixtures/${w.fixtureId}`),
      "owner",
      "fixture detail",
    );
    expect(d.json).toMatchObject({ id: w.fixtureId, version: w.version });
    expect(Array.isArray(rec(d.json).roster)).toBe(true);
    rejects(
      await send(owner, "owner", "GET", "/competition/fixtures/fix_doesnotexist"),
      "owner",
      "unknown fixture",
      ["not_found", "invalid_argument"],
    );
  });

  test("our fixture reaches the schedule as a match, and moving it moves the match", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await need(owner);
    await expect
      .poll(
        async () => str((await owner.get(`/competition/fixtures/${w.fixtureId}`)).json, "eventId"),
        {
          timeout: 30_000,
          message: "fixture.eventId is linked once scheduling has made the match",
        },
      )
      .not.toBe("");
    const fx = await owner.get(`/competition/fixtures/${w.fixtureId}`);
    const eventId = str(fx.json, "eventId");
    const ev = ok(
      await send(owner, "owner", "GET", `/events/${eventId}`),
      "owner",
      "the linked event",
    );
    expect(rec(rec(ev.json).event)).toMatchObject({ kind: "match", teamId: w.teamId });
    verify(
      Date.parse(str(rec(ev.json).event, "startsAt")) === Date.parse(w.startsAt),
      ev,
      "owner",
      "wrong-status",
      "the match starts when the fixture does",
    );
  });

  test("reschedule: validation, roles, version bump", async ({ as }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const next = new Date(Date.now() + 45 * DAY_MS).toISOString();
    rejects(
      await send(owner, "owner", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: { startsAt: "whenever" },
      }),
      "owner",
      "unparseable date",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: {},
      }),
      "owner",
      "missing date",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "PUT", `/competition/fixtures/fix_doesnotexist/schedule`, {
        body: { startsAt: next },
      }),
      "owner",
      "unknown fixture",
      ["not_found", "invalid_argument"],
    );
    for (const p of ["coach", "guardian", "athlete", "medical", "finance", "frontDesk"] as const)
      refused(
        await send(await as(p), p, "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
          body: { startsAt: next },
        }),
        p,
        "move a fixture",
      );
    const key = unique("move-key");
    const moved = ok(
      await send(owner, "owner", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: { startsAt: next, venue: "E2E Arena" },
        idempotencyKey: key,
      }),
      "owner",
      "reschedule",
    );
    expect(moved.json).toMatchObject({ id: w.fixtureId, venue: "E2E Arena" });
    expect(Date.parse(str(moved.json, "startsAt"))).toBe(Date.parse(next));
    expect(Number(rec(moved.json).version)).toBe(w.version + 1);
    const replay = ok(
      await send(owner, "owner", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: { startsAt: next, venue: "E2E Arena" },
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      rec(replay.json).version === rec(moved.json).version,
      replay,
      "owner",
      "wrong-status",
      "a replayed move must not bump the version again",
    );
    w.version += 1;
    w.startsAt = next;
  });
});

test.describe("competition: results and standings", () => {
  test("a result is refused before kick-off; the manager moves the fixture into the past", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const score = { kind: "score", home: 2, away: 1 };
    rejects(
      await send(owner, "owner", "POST", `/competition/fixtures/${w.fixtureId}/result`, {
        body: { version: w.version, result: score },
      }),
      "owner",
      "result before the fixture starts",
      ["failed_precondition"],
    );
    const past = new Date(Date.now() - 2 * DAY_MS).toISOString();
    const moved = ok(
      await send(owner, "owner", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: { startsAt: past },
      }),
      "owner",
      "move into the past",
    );
    w.version = Number(rec(moved.json).version);
  });

  test("result validation", async ({ as }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const path = `/competition/fixtures/${w.fixtureId}/result`;
    rejects(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version + 40, result: { kind: "score", home: 1, away: 0 } },
      }),
      "owner",
      "stale version",
      ["aborted"],
    );
    rejects(
      await send(owner, "owner", "POST", path, { body: { version: w.version } }),
      "owner",
      "no result",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version, result: { kind: "vibes" } },
      }),
      "owner",
      "unknown result kind",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version, result: { kind: "score", home: 1 } },
      }),
      "owner",
      "score without away",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version, result: { kind: "score", home: -1, away: 0 } },
      }),
      "owner",
      "negative score",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version, result: { kind: "score", home: 1.5, away: 0 } },
      }),
      "owner",
      "fractional score",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version, result: { kind: "sets", sets: [] } },
      }),
      "owner",
      "sets without sets",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: {
          version: w.version,
          result: { kind: "score", home: 3, away: 1 },
          scorers: [{ athleteId: "ath_notinsquad", count: 3 }],
        },
      }),
      "owner",
      "scorer outside the squad",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", path, {
        body: {
          version: w.version,
          result: { kind: "score", home: 1, away: 0 },
          swims: [
            { eventKey: "50free", entryId: "x", athleteId: null, swimmerName: "x", timeS: 30 },
          ],
        },
      }),
      "owner",
      "swims on a non-gala",
      ["invalid_argument"],
    );
    rejects(await send(owner, "owner", "POST", path, { rawBody: "[" }), "owner", "malformed JSON", [
      "invalid_argument",
    ]);
    for (const p of ["guardian", "athlete", "medical", "finance"] as const)
      refused(
        await send(await as(p), p, "POST", path, {
          body: { version: w.version, result: { kind: "score", home: 1, away: 0 } },
        }),
        p,
        "enter result",
      );
  });

  test("enter a result: it is saved, versioned, idempotent, and moves the table", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const path = `/competition/fixtures/${w.fixtureId}/result`;
    const key = unique("result-key");
    let result: Record<string, unknown> = { kind: "score", home: 2, away: 1 };
    let r = await send(owner, "owner", "POST", path, {
      body: { version: w.version, result },
      idempotencyKey: key,
    });
    if (!r.ok && /doesn't match the sport/i.test(r.message ?? "")) {
      resultSport = "sets";
      result = {
        kind: "sets",
        sets: [
          { home: 6, away: 3 },
          { home: 6, away: 4 },
        ],
      };
      r = await send(owner, "owner", "POST", path, {
        body: { version: w.version, result },
        idempotencyKey: key,
      });
    }
    ok(r, "owner", "enter result");
    const f = rec(rec(r.json).fixture);
    expect(f).toMatchObject({ id: w.fixtureId, status: "completed" });
    expect(f.result).toMatchObject({ kind: result.kind });
    expect(Number(f.version)).toBe(w.version + 1);
    expect(str(f, "resultEnteredBy")).not.toBe("");
    expect(Array.isArray(rec(r.json).personalBests)).toBe(true);

    const replay = ok(
      await send(owner, "owner", "POST", path, {
        body: { version: w.version, result },
        idempotencyKey: key,
      }),
      "owner",
      "replay with the same key",
    );
    verify(
      rec(rec(replay.json).fixture).version === f.version,
      replay,
      "owner",
      "wrong-status",
      "a replayed result must return the first outcome",
    );
    rejects(
      await send(owner, "owner", "POST", path, { body: { version: w.version, result } }),
      "owner",
      "second result on the old version",
      ["aborted"],
    );

    const d = await send(owner, "owner", "GET", `/competition/fixtures/${w.fixtureId}`);
    expect(rec(d.json).status).toBe("completed");
    expect(rec(rec(d.json).result).kind).toBe(result.kind);
    const done = await send(owner, "owner", "GET", "/competition/fixtures", {
      query: { competitionId: w.competitionId, when: "results", oursOnly: false },
    });
    verify(
      arr(done.json, "fixtures").some((x) => x.id === w.fixtureId),
      done,
      "owner",
      "wrong-status",
      "when=results lists the played fixture",
    );
    const comp = await send(owner, "owner", "GET", `/competition/competitions/${w.competitionId}`);
    verify(
      rec(rec(comp.json).competition).played === 1,
      comp,
      "owner",
      "wrong-status",
      `the competition counts one played fixture, got ${String(rec(rec(comp.json).competition).played)}`,
    );
    if (w.format === "league") {
      const table = arr(comp.json, "standings");
      verify(
        table.length === 2,
        comp,
        "owner",
        "wrong-status",
        "a two-entry league table has two rows",
      );
    }
    rejects(
      await send(owner, "owner", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: { startsAt: new Date().toISOString() },
      }),
      "owner",
      "move a played fixture",
      ["failed_precondition"],
    );
    expect(resultSport === "score" || resultSport === "sets").toBe(true);
  });
});

test.describe("competition: tenant isolation", () => {
  test("tenant B cannot list, read, move or score tenant A's competition", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const w = await need(owner);
    const list = await send(tenantB, "tenantB", "GET", "/competition/competitions");
    verify(
      list.status < 500 && !arr(list.json, "competitions").some((c) => c.id === w.competitionId),
      list,
      "tenantB",
      "isolation",
      "tenant A's competition is listed to tenant B",
    );
    hidden(
      await send(tenantB, "tenantB", "GET", `/competition/competitions/${w.competitionId}`),
      "read A's competition",
    );
    hidden(
      await send(tenantB, "tenantB", "GET", `/competition/fixtures/${w.fixtureId}`),
      "read A's fixture",
    );
    const fx = await send(tenantB, "tenantB", "GET", "/competition/fixtures", {
      query: {
        competitionId: w.competitionId,
        teamId: w.teamId,
        oursOnly: false,
        tenantId: "ten_spoof",
      },
    });
    verify(
      fx.status < 500 && arr(fx.json, "fixtures").length === 0,
      fx,
      "tenantB",
      "isolation",
      "tenant B's fixture list must stay empty with A's competition and team ids",
    );
    hidden(
      await send(tenantB, "tenantB", "PUT", `/competition/fixtures/${w.fixtureId}/schedule`, {
        body: { startsAt: new Date().toISOString() },
      }),
      "move A's fixture",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", `/competition/fixtures/${w.fixtureId}/result`, {
        body: { version: 1, result: { kind: "score", home: 9, away: 0 } },
      }),
      "score A's fixture",
    );
    const hostile = await send(tenantB, "tenantB", "POST", "/competition/competitions", {
      body: draft(w),
    });
    if (hostile.ok)
      flag(hostile, "tenantB", "isolation", "tenant B created a competition on tenant A's team id");
    verify(
      !hostile.ok && hostile.status < 500,
      hostile,
      "tenantB",
      "isolation",
      "creating a competition with another tenant's team id must be refused",
    );
    const still = await send(owner, "owner", "GET", `/competition/fixtures/${w.fixtureId}`);
    expect(rec(still.json).status).toBe("completed");
  });
});
