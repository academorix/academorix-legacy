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
const SERVICE = "frontdesk";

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
 * Front desk scenarios: visitors (badge, escort, sign-out), day passes (venue, sale, redeem),
 * approvals (raise, filter, decide), the reception board (today, check-in, pickup, walk-in), roles
 * and tenant isolation. Day-pass sales create a commerce order that cannot be undone from here:
 * the scenario sells one pass and voids nothing (gap, see the report). Visitors are signed out,
 * the venue is deactivated and approvals are declined at the end.
 */
const visitors: string[] = [];
const approvalIds: string[] = [];
let venueId = "";
let passId = "";
let deskDate = "";
let sessionP: Promise<{ eventId: string; roster: string[]; resourceId: string }> | undefined;
const made: string[] = [];

test.describe.configure({ mode: "serial" });

test.afterAll(async ({ as }) => {
  const owner = await as("owner");
  for (const id of visitors)
    await owner.put(`/front-desk/visitors/${id}/check-out`).catch(() => {});
  if (approvalIds.length)
    await owner
      .post("/front-desk/approvals/decide", { approvalIds, approve: false, note: "e2e cleanup" })
      .catch(() => {});
  for (const id of made)
    await owner
      .post("/schedule/cancel", { eventId: id, scope: "all", reason: "e2e cleanup" })
      .catch(() => {});
});

const visitor = (over: Record<string, unknown> = {}) => ({
  // Letters only: the name rule refuses 5+ digits in a row, which a random hex suffix can hold.
  name: unique("Visitor").replace(/\d/g, (d) => "abcdefghij"[Number(d)]!),
  purpose: "meeting",
  hostName: "Reem",
  area: "Reception",
  ...over,
});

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

/** A session starting in ~15 minutes on a fresh resource, on a team with a roster. */
function todaysSession(owner: ApiClient) {
  sessionP ??= (async () => {
    const now = Date.now();
    const board = ok(
      await send(owner, "owner", "GET", "/schedule/board", {
        query: {
          from: new Date(now - DAY_MS).toISOString(),
          to: new Date(now + 7 * DAY_MS).toISOString(),
        },
      }),
      "owner",
      "board",
    );
    const team = arr(board.json, "teams").find((t) => Number(t.rosterSize) > 0);
    if (!team) throw new Error("no team with a roster");
    const tz = str(board.json, "timeZone") || "UTC";
    const res = ok(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: {
          kind: "court",
          name: unique("desk-court"),
          branchScopeId: str(team, "branchScopeId"),
        },
      }),
      "owner",
      "resource",
    );
    const resourceId = str(res.json, "id");
    // A session with athletes needs a coach, and the coach must be free: try the team's own
    // coaches first, then the others on the board.
    const coaches = [
      ...new Set([
        ...((team.coachStaffIds as string[] | undefined) ?? []),
        ...arr(board.json, "coaches").map((c) => str(c, "staffId")),
      ]),
    ].filter(Boolean);
    const book = (coachStaffIds: string[]) =>
      send(owner, "owner", "POST", "/schedule/sessions", {
        body: {
          teamId: str(team, "id"),
          kind: "training",
          title: unique("desk"),
          startLocal: localDateTime(now + 15 * 60_000, tz),
          durationMinutes: 60,
          resourceIds: [resourceId],
          coachStaffIds,
          recurrence: null,
          skipBreaks: false,
          rsvp: {
            required: false,
            opensDaysBefore: 7,
            closesHoursBefore: 0,
            reminderHoursBefore: null,
          },
          acknowledgeWarnings: true,
        },
      });
    let attempt = await book(coaches.slice(0, 1));
    for (const id of coaches.slice(1)) {
      if (attempt.ok || attempt.status !== 412) break;
      attempt = await book([id]);
    }
    const created = ok(attempt, "owner", "create today's session");
    const eventId = ((rec(created.json).eventIds ?? []) as string[])[0] as string;
    made.push(eventId);
    const sheet = await send(owner, "owner", "GET", `/attendance/${eventId}`);
    return {
      eventId,
      resourceId,
      roster: arr(sheet.json, "marks").map((m) => str(m, "athleteId")),
    };
  })();
  return sessionP;
}

test.describe("front desk: visitors", () => {
  let id = "";
  let myUserId = "";

  test("sign in a visitor: badge, flags, idempotent replay, log", async ({ as }) => {
    const fd = await as("frontDesk");
    myUserId = str(rec((await send(fd, "frontDesk", "GET", "/identity/me")).json).user, "id");
    const key = unique("visitor-key");
    const body = visitor({ purpose: "tour", company: "E2E Ltd" });
    const r = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/visitors", { body, idempotencyKey: key }),
      "frontDesk",
      "check in",
    );
    id = str(r.json, "id");
    visitors.push(id);
    expect(r.json).toMatchObject({
      name: body.name,
      company: "E2E Ltd",
      purpose: "tour",
      hostName: "Reem",
      area: "Reception",
      outAt: null,
      nearMinors: true,
    });
    expect(str(r.json, "badge")).toMatch(/^V-\d{3}$/);
    expect(Array.isArray(rec(r.json).flags)).toBe(true);
    const replay = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/visitors", { body, idempotencyKey: key }),
      "frontDesk",
      "replay",
    );
    verify(
      str(replay.json, "id") === id,
      replay,
      "frontDesk",
      "wrong-status",
      "the same Idempotency-Key must return the same visitor",
    );
    const log = ok(
      await send(fd, "frontDesk", "GET", "/front-desk/visitors"),
      "frontDesk",
      "visitor log",
    );
    verify(
      arr(log.json, "onSite").filter((v) => v.id === id).length === 1,
      log,
      "frontDesk",
      "wrong-status",
      "the visitor is on site exactly once",
    );
    verify(
      arr(log.json, "today").some((v) => v.id === id),
      log,
      "frontDesk",
      "wrong-status",
      "the visitor is in today's list",
    );
    expect(str(log.json, "nextBadge")).toMatch(/^V-\d{3}$/);
    verify(
      str(log.json, "nextBadge") !== str(r.json, "badge"),
      log,
      "frontDesk",
      "wrong-status",
      "the next badge differs from the one just handed out",
    );
    const dated = await send(fd, "frontDesk", "GET", "/front-desk/visitors", {
      query: { date: "2020-01-01" },
    });
    verify(dated.status < 500, dated, "frontDesk", "5xx", "a past date must not 5xx");
  });

  test("visitor validation", async ({ as }) => {
    const fd = await as("frontDesk");
    const cases: [string, Record<string, unknown>][] = [
      ["blank name", { name: "  " }],
      ["name over 60 chars", { name: "n".repeat(61) }],
      ["a phone number as the name", { name: "0501234567" }],
      ["unknown purpose", { purpose: "heist" }],
      ["blank host", { hostName: " " }],
      ["blank area", { area: "" }],
      ["company over 80 chars", { company: "c".repeat(81) }],
    ];
    for (const [what, over] of cases)
      rejects(
        await send(fd, "frontDesk", "POST", "/front-desk/visitors", { body: visitor(over) }),
        "frontDesk",
        what,
        ["invalid_argument"],
        { body: over },
      );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/visitors", { body: {} }),
      "frontDesk",
      "empty body",
      ["invalid_argument"],
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/visitors", {
        body: visitor({ escortUserId: "usr_doesnotexist" }),
      }),
      "frontDesk",
      "escort who is not staff",
    );
    const edge = await send(fd, "frontDesk", "POST", "/front-desk/visitors", {
      body: visitor({ name: "x".repeat(60), company: "c".repeat(80) }),
    });
    if (edge.ok) visitors.push(str(edge.json, "id"));
    ok(edge, "frontDesk", "60-char name and 80-char company are accepted");
  });

  test("escort, sign out, and the rules after sign-out", async ({ as }) => {
    const fd = await as("frontDesk");
    const esc = ok(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/${id}/escort`, {
        body: { escortUserId: myUserId },
      }),
      "frontDesk",
      "assign escort",
    );
    expect(str(esc.json, "escortUserId")).toBe(myUserId);
    expect(str(esc.json, "escortName")).not.toBe("");
    const clear = ok(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/${id}/escort`, {
        body: { escortUserId: null },
      }),
      "frontDesk",
      "clear escort",
    );
    expect(rec(clear.json).escortUserId).toBeNull();
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/${id}/escort`, {
        body: { escortUserId: "usr_doesnotexist" },
      }),
      "frontDesk",
      "escort who does not exist",
    );
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/vis_doesnotexist/escort`, {
        body: { escortUserId: null },
      }),
      "frontDesk",
      "escort unknown visitor",
      ["not_found", "invalid_argument"],
    );

    const out = ok(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/${id}/check-out`),
      "frontDesk",
      "sign out",
    );
    expect(str(out.json, "outAt")).not.toBe("");
    verify(
      !!rec(out.json).retainUntil,
      out,
      "frontDesk",
      "wrong-status",
      "a signed-out visitor carries its retention date",
    );
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/${id}/check-out`),
      "frontDesk",
      "sign out twice",
      ["failed_precondition"],
    );
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/${id}/escort`, {
        body: { escortUserId: myUserId },
      }),
      "frontDesk",
      "escort after sign-out",
      ["failed_precondition"],
    );
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/visitors/vis_doesnotexist/check-out`),
      "frontDesk",
      "sign out unknown visitor",
      ["not_found", "invalid_argument"],
    );
    const log = await send(fd, "frontDesk", "GET", "/front-desk/visitors");
    verify(
      !arr(log.json, "onSite").some((v) => v.id === id),
      log,
      "frontDesk",
      "wrong-status",
      "a signed-out visitor leaves the on-site list",
    );
  });

  test("role matrix and tenant isolation", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const live = ok(
      await send(owner, "owner", "POST", "/front-desk/visitors", { body: visitor() }),
      "owner",
      "owner signs in a visitor",
    );
    const liveId = str(live.json, "id");
    visitors.push(liveId);
    for (const p of ["coach", "guardian", "athlete", "medical", "finance"] as const) {
      refused(
        await send(await as(p), p, "POST", "/front-desk/visitors", { body: visitor() }),
        p,
        "sign in a visitor",
      );
      refused(
        await send(await as(p), p, "PUT", `/front-desk/visitors/${liveId}/check-out`),
        p,
        "sign out a visitor",
      );
      refused(await send(await as(p), p, "GET", "/front-desk/visitors"), p, "read the visitor log");
    }
    const adm = await send(await as("admin"), "admin", "POST", "/front-desk/visitors", {
      body: visitor(),
    });
    ok(adm, "admin", "admin signs in a visitor");
    visitors.push(str(adm.json, "id"));

    const list = await send(tenantB, "tenantB", "GET", "/front-desk/visitors");
    verify(
      list.status < 500 &&
        ![
          ...arr(list.json, "onSite"),
          ...arr(list.json, "today"),
          ...arr(list.json, "recent"),
        ].some((v) => v.id === liveId),
      list,
      "tenantB",
      "isolation",
      "tenant A's visitor appears in tenant B's log",
    );
    hidden(
      await send(tenantB, "tenantB", "PUT", `/front-desk/visitors/${liveId}/check-out`),
      "sign out A's visitor",
    );
    hidden(
      await send(tenantB, "tenantB", "PUT", `/front-desk/visitors/${liveId}/escort`, {
        body: { escortUserId: null },
      }),
      "escort A's visitor",
    );
    const still = await send(owner, "owner", "GET", "/front-desk/visitors");
    verify(
      arr(still.json, "onSite").some((v) => v.id === liveId),
      still,
      "owner",
      "isolation",
      "tenant B's attempts left A's visitor on site",
    );
  });
});

test.describe("front desk: day passes", () => {
  test("venue lifecycle and validation", async ({ as }) => {
    const owner = await as("owner");
    const fd = await as("frontDesk");
    const f = ok(
      await send(owner, "owner", "GET", "/facilities"),
      "owner",
      "facilities for branch and currency",
    );
    const branch = arr(f.json, "branches")[0];
    const currency = str(rec(f.json).settings, "currency") || "AED";
    const base = {
      branchScopeId: str(branch, "scopeId"),
      branchName: str(branch, "name") || "Branch",
      name: unique("pool"),
      dailyCapacity: 3,
      priceMinor: 5000,
      currency,
      minUnaccompaniedAge: 12,
    };
    const key = unique("venue-key");
    const v = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
        body: base,
        idempotencyKey: key,
      }),
      "frontDesk",
      "create venue",
    );
    venueId = str(v.json, "id");
    deskDate = str(v.json, "date");
    expect(v.json).toMatchObject({
      name: base.name,
      dailyCapacity: 3,
      remaining: 3,
      sold: 0,
      minUnaccompaniedAge: 12,
    });
    expect(rec(v.json).price).toMatchObject({ amountMinor: 5000, currency });
    const replay = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
        body: base,
        idempotencyKey: key,
      }),
      "frontDesk",
      "replay",
    );
    verify(
      str(replay.json, "id") === venueId,
      replay,
      "frontDesk",
      "wrong-status",
      "the same key must return the same venue",
    );
    const upd = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
        body: { ...base, id: venueId, dailyCapacity: 2, priceMinor: 0 },
      }),
      "frontDesk",
      "update venue",
    );
    expect(upd.json).toMatchObject({ id: venueId, dailyCapacity: 2, remaining: 2 });
    const list = ok(
      await send(fd, "frontDesk", "GET", "/front-desk/day-pass-venues"),
      "frontDesk",
      "list venues",
    );
    verify(
      arr(list.json, "venues").filter((x) => x.id === venueId).length === 1,
      list,
      "frontDesk",
      "wrong-status",
      "the venue is listed once",
    );
    ok(
      await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
        body: { ...base, id: venueId, dailyCapacity: 5, priceMinor: 5000 },
      }),
      "frontDesk",
      "restore capacity",
    );

    const bad: [string, Record<string, unknown>][] = [
      ["blank name", { name: " " }],
      ["capacity 0", { dailyCapacity: 0 }],
      ["capacity 1.5", { dailyCapacity: 1.5 }],
      ["negative price", { priceMinor: -1 }],
      ["fractional price", { priceMinor: 9.99 }],
      ["lower-case currency", { currency: "aed" }],
    ];
    for (const [what, over] of bad)
      rejects(
        await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
          body: { ...base, ...over },
        }),
        "frontDesk",
        what,
        ["invalid_argument"],
        { body: over },
      );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
        body: { ...base, id: "dpv_doesnotexist" },
      }),
      "frontDesk",
      "update unknown venue",
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
        body: { ...base, branchScopeId: "scp_doesnotexist" },
      }),
      "frontDesk",
      "unknown branch",
    );
    for (const p of ["coach", "guardian", "athlete", "medical", "finance"] as const)
      refused(
        await send(await as(p), p, "POST", "/front-desk/day-pass-venues", { body: base }),
        p,
        "save venue",
      );
  });

  test("sell, count, redeem; capacity and validation", async ({ as }) => {
    const fd = await as("frontDesk");
    expect(venueId).not.toBe("");
    const body = { venueId, validOn: deskDate, holderNames: ["E2E Holder"], payerUserId: null };
    const key = unique("sale-key");
    const sale = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/day-passes", { body, idempotencyKey: key }),
      "frontDesk",
      "sell",
    );
    expect(arr(sale.json, "passes")).toHaveLength(1);
    const pass = arr(sale.json, "passes")[0] as Record<string, unknown>;
    passId = str(pass, "id");
    expect(pass).toMatchObject({
      venueId,
      validOn: deskDate,
      status: "valid",
      holderName: "E2E Holder",
    });
    expect(str(sale.json, "orderNumber")).not.toBe("");
    expect(rec(sale.json).total).toMatchObject({ amountMinor: 5000 });
    const replay = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/day-passes", { body, idempotencyKey: key }),
      "frontDesk",
      "replay",
    );
    verify(
      str(replay.json, "orderId") === str(sale.json, "orderId"),
      replay,
      "frontDesk",
      "wrong-status",
      "a replayed sale must return the same order",
    );
    const venues = await send(fd, "frontDesk", "GET", "/front-desk/day-pass-venues", {
      query: { date: deskDate },
    });
    const row = arr(venues.json, "venues").find((x) => x.id === venueId);
    verify(
      row?.sold === 1 && row?.remaining === 4,
      venues,
      "frontDesk",
      "wrong-status",
      `one pass sold (a replay must not sell twice): sold=${String(row?.sold)} remaining=${String(row?.remaining)}`,
    );
    const passes = ok(
      await send(fd, "frontDesk", "GET", "/front-desk/day-passes", { query: { date: deskDate } }),
      "frontDesk",
      "list passes",
    );
    verify(
      arr(passes.json, "passes").some((p) => p.id === passId),
      passes,
      "frontDesk",
      "wrong-status",
      "the pass is listed for its day",
    );

    const fail: [string, Record<string, unknown>, string[]][] = [
      ["more than the 4 left", { holderNames: ["a", "b", "c", "d", "e"] }, ["failed_precondition"]],
      [
        "more than 10 in a sale",
        { holderNames: Array.from({ length: 11 }, (_, i) => `Holder ${i}`) },
        ["failed_precondition"],
      ],
      ["no holders", { holderNames: [] }, ["failed_precondition", "invalid_argument"]],
      ["blank holder", { holderNames: [" "] }, ["invalid_argument"]],
      ["a phone number as the holder", { holderNames: ["0501234567"] }, ["invalid_argument"]],
      ["a past date", { validOn: "2020-01-01" }, ["failed_precondition"]],
      ["unknown venue", { venueId: "dpv_doesnotexist" }, ["not_found", "invalid_argument"]],
      ["payer that is not a user id", { payerUserId: "not-a-user" }, ["invalid_argument"]],
    ];
    for (const [what, over, codes] of fail)
      rejects(
        await send(fd, "frontDesk", "POST", "/front-desk/day-passes", {
          body: { ...body, ...over },
        }),
        "frontDesk",
        what,
        codes,
        { body: over },
      );

    const red = ok(
      await send(fd, "frontDesk", "PUT", `/front-desk/day-passes/${passId}/redeem`),
      "frontDesk",
      "redeem",
    );
    expect(red.json).toMatchObject({ id: passId, status: "used" });
    expect(str(red.json, "usedAt")).not.toBe("");
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/day-passes/${passId}/redeem`),
      "frontDesk",
      "redeem twice",
      ["failed_precondition"],
    );
    rejects(
      await send(fd, "frontDesk", "PUT", `/front-desk/day-passes/dps_doesnotexist/redeem`),
      "frontDesk",
      "redeem unknown",
      ["not_found", "invalid_argument"],
    );
  });

  test("roles and tenant isolation", async ({ as, tenantB }) => {
    expect(passId).not.toBe("");
    const body = { venueId, validOn: deskDate, holderNames: ["Nope"], payerUserId: null };
    for (const p of ["coach", "guardian", "athlete", "medical", "finance"] as const) {
      refused(
        await send(await as(p), p, "POST", "/front-desk/day-passes", { body }),
        p,
        "sell pass",
      );
      refused(
        await send(await as(p), p, "PUT", `/front-desk/day-passes/${passId}/redeem`),
        p,
        "redeem pass",
      );
      refused(await send(await as(p), p, "GET", "/front-desk/day-passes"), p, "list passes");
    }
    hidden(
      await send(tenantB, "tenantB", "PUT", `/front-desk/day-passes/${passId}/redeem`),
      "redeem A's pass",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", "/front-desk/day-passes", { body }),
      "sell for A's venue",
    );
    rejects(
      await send(tenantB, "tenantB", "POST", "/front-desk/day-pass-venues", {
        body: {
          id: venueId,
          branchScopeId: "scp_x",
          branchName: "x",
          name: "hijack",
          dailyCapacity: 1,
          priceMinor: 0,
          currency: "AED",
          minUnaccompaniedAge: 0,
        },
      }),
      "tenantB",
      "update A's venue",
      ["not_found", "invalid_argument"],
    );
    const list = await send(tenantB, "tenantB", "GET", "/front-desk/day-pass-venues");
    verify(
      list.status < 500 && !arr(list.json, "venues").some((v) => v.id === venueId),
      list,
      "tenantB",
      "isolation",
      "tenant A's venue is listed to tenant B",
    );
    const passes = await send(tenantB, "tenantB", "GET", "/front-desk/day-passes", {
      query: { date: deskDate },
    });
    verify(
      passes.status < 500 && !arr(passes.json, "passes").some((p) => p.id === passId),
      passes,
      "tenantB",
      "isolation",
      "tenant A's pass is listed to tenant B",
    );
  });

  test("cleanup: deactivate the venue", async ({ as }) => {
    const fd = await as("frontDesk");
    const f = await send(await as("owner"), "owner", "GET", "/facilities");
    const branch = arr(f.json, "branches")[0];
    const r = await send(fd, "frontDesk", "POST", "/front-desk/day-pass-venues", {
      body: {
        id: venueId,
        branchScopeId: str(branch, "scopeId"),
        branchName: str(branch, "name") || "Branch",
        name: "e2e retired",
        dailyCapacity: 1,
        priceMinor: 0,
        currency: str(rec(f.json).settings, "currency") || "AED",
        minUnaccompaniedAge: 12,
        active: false,
      },
    });
    ok(r, "frontDesk", "deactivate venue");
    const list = await send(fd, "frontDesk", "GET", "/front-desk/day-pass-venues");
    verify(
      !arr(list.json, "venues").some((v) => v.id === venueId),
      list,
      "frontDesk",
      "wrong-status",
      "an inactive venue leaves the venue list",
    );
  });
});

test.describe("front desk: approvals", () => {
  test("raise, list, filter, decide in a batch", async ({ as }) => {
    const fd = await as("frontDesk");
    const owner = await as("owner");
    const reason = unique("reason");
    const key = unique("raise-key");
    const body = {
      kind: "leave",
      reason,
      from: "2027-03-01",
      until: "2027-03-05",
      staffName: "E2E Staff",
    };
    const raised = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/approvals/requests", {
        body,
        idempotencyKey: key,
      }),
      "frontDesk",
      "raise leave",
    );
    const id = str(raised.json, "id");
    approvalIds.push(id);
    expect(raised.json).toMatchObject({ kind: "leave", overdue: false });
    expect(id).toMatch(/^leave:/);
    const replay = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/approvals/requests", {
        body,
        idempotencyKey: key,
      }),
      "frontDesk",
      "replay",
    );
    verify(
      str(replay.json, "id") === id,
      replay,
      "frontDesk",
      "wrong-status",
      "a replayed request key must return the same request",
    );

    const all = ok(await send(owner, "owner", "GET", "/front-desk/approvals"), "owner", "inbox");
    verify(
      arr(all.json, "rows").filter((r) => r.id === id).length === 1,
      all,
      "owner",
      "wrong-status",
      "the request is in the inbox once",
    );
    expect(Number(rec(rec(all.json).counts).total)).toBeGreaterThanOrEqual(1);
    const leaves = await send(owner, "owner", "GET", "/front-desk/approvals", {
      query: { kind: "leave" },
    });
    verify(
      arr(leaves.json, "rows").some((r) => r.id === id) &&
        arr(leaves.json, "rows").every((r) => r.kind === "leave"),
      leaves,
      "owner",
      "wrong-status",
      "kind=leave filters the inbox",
    );
    const refunds = await send(owner, "owner", "GET", "/front-desk/approvals", {
      query: { kind: "refund" },
    });
    verify(
      !arr(refunds.json, "rows").some((r) => r.id === id),
      refunds,
      "owner",
      "wrong-status",
      "kind=refund excludes a leave request",
    );

    // Rejecting needs a note where the row says so (a leave request does not: services/academorix/academy/reception
    // approvals.ts); the failure is reported per request, and the request stays pending.
    const row = arr(all.json, "rows").find((r) => r.id === id);
    if (row?.noteRequiredToReject === true) {
      const noNote = ok(
        await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
          body: { approvalIds: [id], approve: false },
        }),
        "owner",
        "decide without a note",
      );
      verify(
        arr(noNote.json, "failed").some((f) => f.id === id) &&
          !((rec(noNote.json).ok as string[]) ?? []).includes(id),
        noNote,
        "owner",
        "wrong-status",
        "rejecting without a note must fail for that request",
      );
    } else
      expect(row?.noteRequiredToReject, "a leave request may be declined without a note").toBe(
        false,
      );
    const missing = ok(
      await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
        body: { approvalIds: ["leave:apr_doesnotexist"], approve: true },
      }),
      "owner",
      "decide an unknown request",
    );
    verify(
      arr(missing.json, "failed").length === 1,
      missing,
      "owner",
      "wrong-status",
      "an unknown request is reported as failed, not as success",
    );
    const garbage = ok(
      await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
        body: { approvalIds: ["garbage"], approve: true },
      }),
      "owner",
      "decide a malformed id",
    );
    verify(
      arr(garbage.json, "failed").length === 1,
      garbage,
      "owner",
      "wrong-status",
      "a malformed approval id is reported as failed",
    );
  });

  test("decide rules: one decision, empty and oversize batches, roles", async ({ as }) => {
    const owner = await as("owner");
    const id = approvalIds[0] as string;
    rejects(
      await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
        body: { approvalIds: [], approve: true },
      }),
      "owner",
      "empty batch",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
        body: { approvalIds: Array.from({ length: 51 }, (_, i) => `leave:x${i}`), approve: true },
      }),
      "owner",
      "51 at once",
      ["invalid_argument"],
    );
    for (const p of ["guardian", "athlete", "medical"] as const)
      refused(
        await send(await as(p), p, "POST", "/front-desk/approvals/decide", {
          body: { approvalIds: [id], approve: true },
        }),
        p,
        "decide",
      );
    for (const p of ["guardian", "athlete", "medical"] as const)
      refused(await send(await as(p), p, "GET", "/front-desk/approvals"), p, "read inbox");
    // The coach persona is a head coach: it reaches the inbox for schedule conflicts (row 2.68),
    // so another kind is refused per item — nothing decided, the request stays out of its inbox.
    const coach = await as("coach");
    const cd = await send(coach, "coach", "POST", "/front-desk/approvals/decide", {
      body: { approvalIds: [id], approve: true },
    });
    verify(
      [403, 404].includes(cd.status) ||
        (cd.status === 200 &&
          ((rec(cd.json).ok as string[]) ?? []).length === 0 &&
          ((rec(cd.json).failed as { id: string }[]) ?? []).some((f) => f.id === id)),
      cd,
      "coach",
      "wrong-status",
      "coach decide: refused (403/404, or the item failed)",
    );
    const ci = await send(coach, "coach", "GET", "/front-desk/approvals");
    verify(
      [403, 404].includes(ci.status) ||
        (ci.status === 200 &&
          !((rec(ci.json).rows as { id: string }[]) ?? []).some((r) => r.id === id)),
      ci,
      "coach",
      "isolation",
      "coach inbox: refused, or without the leave request",
    );
    const done = ok(
      await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
        body: { approvalIds: [id], approve: false, note: "e2e: declined" },
      }),
      "owner",
      "decline with a note",
    );
    verify(
      ((rec(done.json).ok as string[]) ?? []).includes(id),
      done,
      "owner",
      "wrong-status",
      "a declined request is in ok[]",
    );
    const again = ok(
      await send(owner, "owner", "POST", "/front-desk/approvals/decide", {
        body: { approvalIds: [id], approve: true },
      }),
      "owner",
      "decide again",
    );
    verify(
      arr(again.json, "failed").some((f) => f.id === id),
      again,
      "owner",
      "wrong-status",
      "a decided request cannot be decided again",
    );
    const inbox = await send(owner, "owner", "GET", "/front-desk/approvals");
    verify(
      !arr(inbox.json, "rows").some((r) => r.id === id),
      inbox,
      "owner",
      "wrong-status",
      "a decided request leaves the inbox",
    );
    approvalIds.length = 0;
  });

  test("request validation and tenant isolation", async ({ as, tenantB }) => {
    const fd = await as("frontDesk");
    const cases: [string, Record<string, unknown>][] = [
      ["unknown kind", { kind: "pizza", reason: "x" }],
      ["blank reason", { kind: "leave", reason: " ", from: "2027-01-01", until: "2027-01-02" }],
      ["leave without dates", { kind: "leave", reason: "x" }],
      [
        "leave ending before it starts",
        { kind: "leave", reason: "x", from: "2027-01-05", until: "2027-01-01" },
      ],
      [
        "discount without a family",
        { kind: "discount", reason: "x", amountMinor: 100, currency: "AED" },
      ],
      [
        "discount of zero",
        { kind: "discount", reason: "x", payerUserId: "usr_x", amountMinor: 0, currency: "AED" },
      ],
      [
        "discount without a currency",
        { kind: "discount", reason: "x", payerUserId: "usr_x", amountMinor: 100 },
      ],
      ["playing up without a team", { kind: "playing_up", reason: "x", athleteId: "ath_x" }],
    ];
    for (const [what, body] of cases)
      rejects(
        await send(fd, "frontDesk", "POST", "/front-desk/approvals/requests", { body }),
        "frontDesk",
        what,
        ["invalid_argument"],
        { body },
      );
    for (const p of FAMILY)
      refused(
        await send(await as(p), p, "POST", "/front-desk/approvals/requests", {
          body: { kind: "leave", reason: "x", from: "2027-01-01", until: "2027-01-02" },
        }),
        p,
        "families cannot raise requests",
        [403],
      );

    const mine = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/approvals/requests", {
        body: { kind: "leave", reason: unique("iso"), from: "2027-02-01", until: "2027-02-02" },
      }),
      "frontDesk",
      "raise for isolation",
    );
    const id = str(mine.json, "id");
    approvalIds.push(id);
    const b = await send(tenantB, "tenantB", "GET", "/front-desk/approvals");
    verify(
      b.status < 500 && !arr(b.json, "rows").some((r) => r.id === id),
      b,
      "tenantB",
      "isolation",
      "tenant A's request is in tenant B's inbox",
    );
    const d = await send(tenantB, "tenantB", "POST", "/front-desk/approvals/decide", {
      body: { approvalIds: [id], approve: false, note: "hostile" },
    });
    verify(
      d.status < 500 && !((rec(d.json).ok as string[] | undefined) ?? []).includes(id),
      d,
      "tenantB",
      "isolation",
      "tenant B decided tenant A's request",
    );
    const owner = await as("owner");
    const still = await send(owner, "owner", "GET", "/front-desk/approvals");
    expect(arr(still.json, "rows").some((r) => r.id === id)).toBe(true);
  });
});

test.describe("front desk: reception board", () => {
  test("today and board by role", async ({ as }) => {
    for (const p of ["owner", "admin", "frontDesk"] as const) {
      const c = await as(p);
      const t = ok(await send(c, p, "GET", "/front-desk/today"), p, "today");
      for (const k of ["sessions", "expected", "checkedIn", "pickedUp", "visitorsOnSite"])
        expect(typeof rec(t.json)[k], k).toBe("number");
      const b = ok(await send(c, p, "GET", "/front-desk/board"), p, "board");
      expect(rec(b.json).totals).toBeTruthy();
      expect(Array.isArray(rec(b.json).sessions)).toBe(true);
      expect(rec(rec(b.json).can).visitors).toBe(true);
    }
    for (const p of ["finance", "medical", "guardian", "athlete"] as const) {
      refused(await send(await as(p), p, "GET", "/front-desk/board"), p, "board");
      refused(await send(await as(p), p, "GET", "/front-desk/today"), p, "today");
    }
    const owner = await as("owner");
    rejects(
      await send(owner, "owner", "GET", "/front-desk/board", { query: { date: "next week" } }),
      "owner",
      "bad board date",
      ["invalid_argument"],
    );
    const past = await send(owner, "owner", "GET", "/front-desk/board", {
      query: { date: "2020-01-01" },
    });
    verify(past.status < 500, past, "owner", "5xx", "a past board date must not 5xx");
  });

  test("check-in and pickup on a session that starts soon", async ({ as }) => {
    const owner = await as("owner");
    const fd = await as("frontDesk");
    const s = await todaysSession(owner);
    expect(s.roster.length).toBeGreaterThan(0);
    const athlete = s.roster[0] as string;
    const rowOf = async () => {
      const b = await send(fd, "frontDesk", "GET", "/front-desk/board");
      return arr(b.json, "sessions").find((x) => x.eventId === s.eventId);
    };
    const before = await rowOf();
    expect(before, "today's session is on the board").toBeTruthy();
    const state = (r: Record<string, unknown> | undefined) =>
      str(
        arr(r, "arrivals").find((a) => a.athleteId === athlete),
        "state",
      );
    expect(state(before)).toBe("expected");

    const key = unique("desk-key");
    const body = { eventId: s.eventId, athleteIds: [athlete], stage: "arrived" };
    const arrived = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", { body, idempotencyKey: key }),
      "frontDesk",
      "arrived",
    );
    expect(state(arrived.json as Record<string, unknown>)).toBe("arrived");
    ok(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", { body, idempotencyKey: key }),
      "frontDesk",
      "replay",
    );
    const here = ok(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { ...body, stage: "checked_in" },
      }),
      "frontDesk",
      "checked in",
    );
    expect(state(here.json as Record<string, unknown>)).toBe("checked_in");
    expect(Number(rec(rec(here.json).counts).here)).toBeGreaterThanOrEqual(1);

    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { ...body, stage: "picked_up" },
      }),
      "frontDesk",
      "the desk cannot record pickup as a stage",
      ["invalid_argument"],
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { ...body, stage: "started" },
      }),
      "frontDesk",
      "the desk cannot start a session",
      ["invalid_argument"],
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { ...body, athleteIds: [] },
      }),
      "frontDesk",
      "nobody chosen",
      ["invalid_argument"],
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { ...body, athleteIds: ["ath_notonroster"] },
      }),
      "frontDesk",
      "athlete not on the roster",
      ["invalid_argument"],
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { ...body, eventId: "evt_doesnotexist" },
      }),
      "frontDesk",
      "unknown session",
      ["not_found", "invalid_argument"],
    );
    for (const p of ["finance", "medical", "guardian", "athlete"] as const)
      refused(await send(await as(p), p, "POST", "/front-desk/check-in", { body }), p, "check in");

    // A pickup by someone nobody authorised is blocked, never released.
    const pick = await send(fd, "frontDesk", "POST", "/front-desk/pickup", {
      body: {
        eventId: s.eventId,
        athleteId: athlete,
        presented: { kind: "unknown", description: "Man in a red cap (e2e)" },
      },
    });
    ok(pick, "frontDesk", "pickup attempt by an unknown person");
    verify(
      str(pick.json, "outcome") === "blocked",
      pick,
      "frontDesk",
      "isolation",
      "an unauthorised collector must be blocked, not released",
    );
    const badCode = await send(fd, "frontDesk", "POST", "/front-desk/pickup", {
      body: { eventId: s.eventId, athleteId: athlete, presented: { kind: "code", code: "000000" } },
    });
    verify(
      badCode.status < 500 && (!badCode.ok || str(badCode.json, "outcome") === "blocked"),
      badCode,
      "frontDesk",
      "isolation",
      "a wrong pickup code must be blocked",
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/pickup", {
        body: { eventId: s.eventId, presented: { kind: "telepathy" } },
      }),
      "frontDesk",
      "unknown credential kind",
    );
    for (const p of ["finance", "guardian", "athlete"] as const)
      refused(
        await send(await as(p), p, "POST", "/front-desk/pickup", {
          body: {
            eventId: s.eventId,
            athleteId: athlete,
            presented: { kind: "unknown", description: "x" },
          },
        }),
        p,
        "pickup",
      );
  });

  test("walk-in lookup and a cancelled session takes no check-in", async ({ as }) => {
    const owner = await as("owner");
    const fd = await as("frontDesk");
    const w = ok(
      await send(fd, "frontDesk", "GET", "/front-desk/walk-in", { query: { q: "a" } }),
      "frontDesk",
      "walk-in lookup",
    );
    expect(Array.isArray(rec(w.json).matches)).toBe(true);
    const none = ok(
      await send(fd, "frontDesk", "GET", "/front-desk/walk-in", {
        query: { q: "zzzz-no-such-person-e2e" },
      }),
      "frontDesk",
      "no match",
    );
    expect(arr(none.json, "matches")).toHaveLength(0);
    rejects(await send(fd, "frontDesk", "GET", "/front-desk/walk-in"), "frontDesk", "no query", [
      "invalid_argument",
    ]);
    for (const p of ["coach", "finance", "guardian", "athlete", "medical"] as const)
      refused(
        await send(await as(p), p, "GET", "/front-desk/walk-in", { query: { q: "a" } }),
        p,
        "walk-in lookup",
      );

    const s = await todaysSession(owner);
    ok(
      await send(owner, "owner", "POST", "/schedule/cancel", {
        body: { eventId: s.eventId, reason: "e2e: desk" },
      }),
      "owner",
      "cancel the session",
    );
    rejects(
      await send(fd, "frontDesk", "POST", "/front-desk/check-in", {
        body: { eventId: s.eventId, athleteIds: [s.roster[0]], stage: "arrived" },
      }),
      "frontDesk",
      "check-in on a cancelled session",
      ["failed_precondition"],
    );
  });

  test("tenant isolation on the desk", async ({ as, tenantB }) => {
    const s = await todaysSession(await as("owner"));
    hidden(
      await send(tenantB, "tenantB", "POST", "/front-desk/check-in", {
        body: { eventId: s.eventId, athleteIds: [s.roster[0]], stage: "arrived" },
      }),
      "check in A's athlete",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", "/front-desk/pickup", {
        body: {
          eventId: s.eventId,
          athleteId: s.roster[0],
          presented: { kind: "unknown", description: "x" },
        },
      }),
      "pickup on A's session",
    );
    const b = await send(tenantB, "tenantB", "GET", "/front-desk/board");
    verify(
      b.status < 500 && !arr(b.json, "sessions").some((x) => x.eventId === s.eventId),
      b,
      "tenantB",
      "isolation",
      "tenant A's session is on tenant B's board",
    );
    const w = await send(tenantB, "tenantB", "GET", "/front-desk/walk-in", { query: { q: "a" } });
    verify(w.status < 500, w, "tenantB", "5xx", "walk-in in tenant B must not 5xx");
  });
});
