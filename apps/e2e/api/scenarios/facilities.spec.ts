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
const SERVICE = "facilities";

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
 * Facilities scenarios on a hall this file creates (through scheduling's resource endpoint, which
 * is how a space comes to exist): profile (hours, pricing, notes, public rules), subdivision,
 * holds and hires, blocks, the family booking flow, reports, roles and tenant isolation.
 * Bookings are cancelled and blocks removed at the end; the public-booking setting is restored.
 */
interface World {
  tz: string;
  currency: string;
  branchScopeId: string;
  hall: string;
  hallName: string;
  /** Local date 40 days out, where every booking in this file lives. */
  day: string;
  previousPublic: boolean;
}

const bookings: string[] = [];
const blocks: string[] = [];
let worldP: Promise<World> | undefined;
let restore: { enabled: boolean } | undefined;

const HOURS = Array.from({ length: 7 }, () => [{ open: "06:00", close: "22:00" }]);
const PRICE = (currency: string) => ({
  currency,
  hourlyMinor: 10_000,
  peakHourlyMinor: null,
  peak: [] as unknown[],
});
const RULES = {
  enabled: true,
  slotMinutes: 30,
  minMinutes: 60,
  maxMinutes: 120,
  horizonDays: 60,
  cancelHours: 24,
};

/** UTC ISO of local `date` + `hhmm` in `tz` (DST-safe enough for a fixed-offset or mid-year date). */
function at(date: string, hhmm: string, tz: string): string {
  const guess = Date.parse(`${date}T${hhmm}:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(guess))
      .map((x) => [x.type, x.value]),
  );
  const local = Date.parse(
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`,
  );
  return new Date(guess - (local - guess)).toISOString();
}

function world(owner: ApiClient): Promise<World> {
  worldP ??= (async () => {
    const f = ok(await send(owner, "owner", "GET", "/facilities"), "owner", "list facilities");
    const settings = rec(rec(f.json).settings);
    const branch = arr(f.json, "branches")[0];
    const first = rec(rec(arr(f.json, "facilities")[0]).resource);
    const branchScopeId = str(branch, "scopeId") || str(first, "branchScopeId");
    if (!branchScopeId) throw new Error("the seeded Elite world has no branch with a facility");
    const hallName = unique("hall");
    const made = ok(
      await send(owner, "owner", "POST", "/schedule/resources", {
        body: { kind: "hall", name: hallName, branchScopeId, capacity: 20 },
      }),
      "owner",
      "create the hall",
    );
    const tz = str(branch, "timeZone") || "UTC";
    return {
      tz,
      currency: str(settings, "currency") || str(branch, "currency") || "AED",
      branchScopeId,
      hall: str(made.json, "id"),
      hallName,
      day: localDate(Date.now() + 40 * DAY_MS, tz),
      previousPublic: settings.publicBookingEnabled === true,
    };
  })();
  return worldP;
}

const hire = (w: World, over: Record<string, unknown> = {}) => ({
  resourceId: w.hall,
  kind: "hire",
  title: unique("hire"),
  start: at(w.day, "10:00", w.tz),
  end: at(w.day, "11:00", w.tz),
  headcount: 8,
  customer: {
    kind: "external",
    name: "E2E Hirer",
    email: "hirer@example.invalid",
    phone: "+971500000000",
  },
  ...over,
});
const hold = (w: World, over: Record<string, unknown> = {}) => ({
  ...hire(w),
  kind: "hold",
  customer: { kind: "internal", label: "Academy" },
  ...over,
});

async function track(r: ApiResponse) {
  const id = str(r.json, "id");
  if (id) bookings.push(id);
  return id;
}

test.describe.configure({ mode: "serial" });

test.afterAll(async ({ as }) => {
  const owner = await as("owner");
  for (const id of bookings)
    await owner.put(`/facilities/bookings/${id}/cancel`, { reason: "e2e cleanup" }).catch(() => {});
  for (const id of blocks) await owner.put(`/facilities/blocks/${id}/remove`).catch(() => {});
  if (restore)
    await owner
      .put("/facilities/settings", { publicBookingEnabled: restore.enabled })
      .catch(() => {});
  const w = worldP ? await worldP.catch(() => undefined) : undefined;
  if (w) {
    const cur = await owner.get("/facilities", { query: { branchScopeId: w.branchScopeId } });
    const v = Number(
      rec(rec(arr(cur.json, "facilities").find((x) => rec(x.resource).id === w.hall)).profile)
        .version,
    );
    await owner
      .patch(`/facilities/${w.hall}`, { version: v, publicBooking: { ...RULES, enabled: false } })
      .catch(() => {});
  }
});

test.describe("facilities: profile", () => {
  test("the new hall is listed; hours, pricing and notes update with optimistic locking", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const list = ok(
      await send(owner, "owner", "GET", "/facilities", {
        query: { branchScopeId: w.branchScopeId },
      }),
      "owner",
      "list",
    );
    const view = arr(list.json, "facilities").find((v) => rec(v.resource).id === w.hall);
    verify(!!view, list, "owner", "wrong-status", "the new hall is listed on its branch");
    expect(rec(view).resource).toMatchObject({ name: w.hallName, kind: "hall", capacity: 20 });
    expect(rec(list.json).can).toMatchObject({ manage: true, book: true });
    const v0 = Number(rec(rec(view).profile).version);

    const upd = ok(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, {
        body: {
          version: v0,
          openingHours: HOURS,
          pricing: PRICE(w.currency),
          notes: "e2e surface",
          capacity: 24,
        },
      }),
      "owner",
      "update profile",
    );
    expect(rec(rec(upd.json).profile).version).toBe(v0 + 1);
    expect(rec(upd.json).pricing).toMatchObject({ hourlyMinor: 10_000, currency: w.currency });
    expect(rec(rec(upd.json).profile).notes).toBe("e2e surface");
    expect(rec(rec(upd.json).resource).capacity).toBe(24);

    rejects(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, {
        body: { version: v0, notes: "stale" },
      }),
      "owner",
      "stale profile version",
      ["aborted"],
    );
    const v1 = v0 + 1;
    const key = unique("fac-idem");
    const b = { version: v1, notes: "idempotent" };
    const r1 = ok(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, {
        body: b,
        idempotencyKey: key,
      }),
      "owner",
      "patch",
    );
    const r2 = ok(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, {
        body: b,
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      rec(rec(r1.json).profile).version === rec(rec(r2.json).profile).version,
      r2,
      "owner",
      "wrong-status",
      "a replayed PATCH key must not bump the profile version again",
    );
  });

  test("validation: hours, pricing, public rules, name, capacity", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const cur = ok(
      await send(owner, "owner", "GET", "/facilities", {
        query: { branchScopeId: w.branchScopeId },
      }),
      "owner",
      "list",
    );
    const v = Number(
      rec(rec(arr(cur.json, "facilities").find((x) => rec(x.resource).id === w.hall)).profile)
        .version,
    );
    const cases: [string, Record<string, unknown>][] = [
      ["six days of hours", { openingHours: HOURS.slice(0, 6) }],
      ["close before open", { openingHours: HOURS.map(() => [{ open: "22:00", close: "06:00" }]) }],
      [
        "overlapping intervals",
        {
          openingHours: HOURS.map(() => [
            { open: "06:00", close: "12:00" },
            { open: "11:00", close: "14:00" },
          ]),
        },
      ],
      ["non-HH:mm time", { openingHours: HOURS.map(() => [{ open: "6am", close: "10pm" }]) }],
      ["wrong currency", { pricing: PRICE("XXX") }],
      ["negative rate", { pricing: { ...PRICE(w.currency), hourlyMinor: -1 } }],
      ["fractional rate", { pricing: { ...PRICE(w.currency), hourlyMinor: 10.5 } }],
      ["peak rate with no window", { pricing: { ...PRICE(w.currency), peakHourlyMinor: 20_000 } }],
      [
        "peak window with no rate",
        {
          pricing: { ...PRICE(w.currency), peak: [{ weekdays: [1], from: "17:00", to: "20:00" }] },
        },
      ],
      ["public rules with a 20-minute slot", { publicBooking: { ...RULES, slotMinutes: 20 } }],
      [
        "public max shorter than min",
        { publicBooking: { ...RULES, minMinutes: 120, maxMinutes: 60 } },
      ],
      ["public horizon of 400 days", { publicBooking: { ...RULES, horizonDays: 400 } }],
      ["blank name", { name: "   " }],
      ["capacity zero", { capacity: 0 }],
      ["capacity fractional", { capacity: 2.5 }],
    ];
    for (const [what, over] of cases)
      rejects(
        await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, {
          body: { version: v, ...over },
        }),
        "owner",
        what,
        ["invalid_argument"],
        { body: over },
      );
    rejects(
      await send(owner, "owner", "PATCH", `/facilities/res_doesnotexist`, { body: { version: 0 } }),
      "owner",
      "unknown facility",
    );
    rejects(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, { body: {} }),
      "owner",
      "missing version",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, { rawBody: "[" }),
      "owner",
      "malformed JSON",
      ["invalid_argument"],
    );
  });

  test("subdivide into parts that inherit hours and price", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const names = [unique("A"), unique("B")];
    const r = ok(
      await send(owner, "owner", "POST", `/facilities/${w.hall}/subdivide`, {
        body: { plan: { kind: "court", names, capacityEach: 5 } },
      }),
      "owner",
      "subdivide",
    );
    const parts = arr(r.json, "facilities");
    expect(parts).toHaveLength(2);
    for (const p of parts) {
      expect(rec(p.resource)).toMatchObject({ parentId: w.hall, kind: "court", capacity: 5 });
      verify(
        rec(p.pricing).hourlyMinor === 10_000 && p.pricingFrom === w.hall,
        r,
        "owner",
        "wrong-status",
        "a part inherits its parent's price (pricingFrom = parent)",
      );
    }
    const list = await send(owner, "owner", "GET", "/facilities", {
      query: { branchScopeId: w.branchScopeId },
    });
    const parent = arr(list.json, "facilities").find((x) => rec(x.resource).id === w.hall);
    expect((rec(parent).childIds as string[]).sort()).toEqual(
      parts.map((p) => str(p.resource, "id")).sort(),
    );
    const bad: [string, Record<string, unknown>][] = [
      ["one part", { kind: "court", names: ["Solo"], capacityEach: null }],
      [
        "13 parts",
        { kind: "court", names: Array.from({ length: 13 }, (_, i) => `P${i}`), capacityEach: null },
      ],
      ["blank part name", { kind: "court", names: ["X", " "], capacityEach: null }],
      ["duplicate names", { kind: "court", names: ["Dup", "dup"], capacityEach: null }],
      ["names that exist", { kind: "court", names, capacityEach: null }],
      ["capacity zero", { kind: "court", names: ["Q1", "Q2"], capacityEach: 0 }],
    ];
    for (const [what, plan] of bad)
      rejects(
        await send(owner, "owner", "POST", `/facilities/${w.hall}/subdivide`, { body: { plan } }),
        "owner",
        what,
        ["invalid_argument", "failed_precondition"],
        { body: { plan } },
      );
    rejects(
      await send(owner, "owner", "POST", `/facilities/res_doesnotexist/subdivide`, {
        body: { plan: bad[0]?.[1] },
      }),
      "owner",
      "subdivide unknown",
    );
  });

  test("only facility managers edit; viewers read", async ({ as }) => {
    const w = await world(await as("owner"));
    for (const p of ["frontDesk", "finance", "coach", "medical", "guardian", "athlete"] as const) {
      refused(
        await send(await as(p), p, "PATCH", `/facilities/${w.hall}`, {
          body: { version: 1, notes: "x" },
        }),
        p,
        "update facility",
      );
      refused(
        await send(await as(p), p, "POST", `/facilities/${w.hall}/subdivide`, {
          body: { plan: { kind: "court", names: ["a", "b"], capacityEach: null } },
        }),
        p,
        "subdivide",
      );
      refused(
        await send(await as(p), p, "POST", "/facilities/blocks", {
          body: {
            resourceId: w.hall,
            kind: "blackout",
            reason: "x",
            start: at(w.day, "01:00", w.tz),
            end: at(w.day, "02:00", w.tz),
          },
        }),
        p,
        "block",
      );
    }
    for (const p of ["admin", "branchManager", "frontDesk", "finance"] as const) {
      const r = await send(await as(p), p, "GET", "/facilities");
      verify(
        [200, 403, 404].includes(r.status),
        r,
        p,
        "wrong-status",
        "facilities.view roles read or are out of scope",
      );
    }
    for (const p of ["coach", "medical", "guardian", "athlete"] as const)
      refused(await send(await as(p), p, "GET", "/facilities"), p, "list facilities");
  });
});

test.describe("facilities: holds, hires and conflicts", () => {
  let holdId = "";
  let hireId = "";

  test("preview, then hold the hall for the academy", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const pv = ok(
      await send(owner, "owner", "POST", "/facilities/bookings/preview", { body: hold(w) }),
      "owner",
      "preview",
    );
    expect(rec(rec(pv.json).check).blocked).toBe(false);
    const key = unique("hold-key");
    const created = ok(
      await send(owner, "owner", "POST", "/facilities/bookings", {
        body: { ...hold(w), acknowledgeWarnings: true },
        idempotencyKey: key,
      }),
      "owner",
      "hold",
    );
    holdId = await track(created);
    expect(created.json).toMatchObject({
      resourceId: w.hall,
      kind: "hold",
      status: "held", // initialBookingStatus: a hold starts held
      canCancel: true,
      version: 1,
    });
    expect(rec(rec(created.json).customer).kind).toBe("internal");
    const replay = ok(
      await send(owner, "owner", "POST", "/facilities/bookings", {
        body: { ...hold(w), acknowledgeWarnings: true },
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      str(replay.json, "id") === holdId,
      replay,
      "owner",
      "wrong-status",
      "the same Idempotency-Key must return the same booking",
    );
    const range = { from: at(w.day, "00:00", w.tz), to: at(w.day, "23:59", w.tz) };
    const list = ok(
      await send(owner, "owner", "GET", "/facilities/bookings", {
        query: { ...range, resourceId: w.hall },
      }),
      "owner",
      "list bookings",
    );
    verify(
      arr(list.json, "items").filter((b) => b.id === holdId).length === 1,
      list,
      "owner",
      "wrong-status",
      "the hold is listed once (the replay created no duplicate)",
    );
    const holds = await send(owner, "owner", "GET", "/facilities/bookings", {
      query: { ...range, resourceId: w.hall, kind: "hire" },
    });
    verify(
      !arr(holds.json, "items").some((b) => b.id === holdId),
      holds,
      "owner",
      "wrong-status",
      "kind=hire excludes a hold",
    );
    const cancelled = await send(owner, "owner", "GET", "/facilities/bookings", {
      query: { ...range, resourceId: w.hall, status: "cancelled" },
    });
    verify(
      !arr(cancelled.json, "items").some((b) => b.id === holdId),
      cancelled,
      "owner",
      "wrong-status",
      "status=cancelled excludes a live hold",
    );
  });

  test("double booking and a held parent block the hall and its parts", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const clash = await send(owner, "owner", "POST", "/facilities/bookings", {
      body: {
        ...hire(w, { start: at(w.day, "10:30", w.tz), end: at(w.day, "11:30", w.tz) }),
        acknowledgeWarnings: true,
      },
    });
    if (clash.ok) await track(clash);
    rejects(clash, "owner", "overlapping booking on the same hall", ["failed_precondition"]);
    const pv = ok(
      await send(owner, "owner", "POST", "/facilities/bookings/preview", {
        body: hire(w, { start: at(w.day, "10:30", w.tz), end: at(w.day, "11:30", w.tz) }),
      }),
      "owner",
      "preview clash",
    );
    verify(
      arr(rec(pv.json).check, "issues").length > 0 &&
        (rec(rec(pv.json).check).blocked === true ||
          rec(rec(pv.json).check).needsAcknowledgement === true),
      pv,
      "owner",
      "wrong-status",
      "the preview reports the clash",
    );
    // back-to-back is fine
    const adjacent = await send(owner, "owner", "POST", "/facilities/bookings", {
      body: {
        ...hire(w, { start: at(w.day, "11:00", w.tz), end: at(w.day, "12:00", w.tz) }),
        acknowledgeWarnings: true,
      },
    });
    ok(adjacent, "owner", "a booking that starts when the hold ends");
    hireId = await track(adjacent);
    expect(rec(adjacent.json).quote).toMatchObject({ totalMinor: 10_000, minutes: 60 });
    expect(rec(adjacent.json).status).toBe("confirmed");
    expect(rec(rec(adjacent.json).customer)).toMatchObject({ kind: "external", name: "E2E Hirer" });
  });

  test("booking validation", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const free = (over: Record<string, unknown>) => ({
      ...hire(w, { start: at(w.day, "15:00", w.tz), end: at(w.day, "16:00", w.tz) }),
      acknowledgeWarnings: true,
      ...over,
    });
    const cases: [string, Record<string, unknown>, string[]][] = [
      ["blank title", { title: "  " }, ["invalid_argument"]],
      ["title over 120 chars", { title: "t".repeat(121) }, ["invalid_argument"]],
      ["unknown kind", { kind: "party" }, ["invalid_argument"]],
      ["hold for an external customer", { kind: "hold" }, ["invalid_argument"]],
      [
        "hire for the academy",
        { customer: { kind: "internal", label: "Academy" } },
        ["invalid_argument"],
      ],
      [
        "hire with no hirer name",
        { customer: { kind: "external", name: "  " } },
        ["invalid_argument"],
      ],
      ["member hire with no member", { customer: { kind: "member" } }, ["invalid_argument"]],
      ["unknown customer kind", { customer: { kind: "alien" } }, ["invalid_argument"]],
      ["unknown facility", { resourceId: "res_doesnotexist" }, ["not_found", "invalid_argument"]],
      [
        "ends before it starts",
        { start: at(w.day, "16:00", w.tz), end: at(w.day, "15:00", w.tz) },
        ["invalid_argument", "failed_precondition"],
      ],
      [
        "zero length",
        { start: at(w.day, "16:00", w.tz), end: at(w.day, "16:00", w.tz) },
        ["invalid_argument", "failed_precondition"],
      ],
      ["unparseable start", { start: "next tuesday" }, ["invalid_argument", "failed_precondition"]],
      [
        "outside opening hours",
        { start: at(w.day, "02:00", w.tz), end: at(w.day, "03:00", w.tz) },
        ["failed_precondition", "invalid_argument"],
      ],
    ];
    for (const [what, over, codes] of cases) {
      const r = await send(owner, "owner", "POST", "/facilities/bookings", { body: free(over) });
      if (r.ok) await track(r);
      rejects(r, "owner", what, codes, { body: free(over) });
    }
    rejects(
      await send(owner, "owner", "POST", "/facilities/bookings", { body: {} }),
      "owner",
      "empty body",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "POST", "/facilities/bookings", {
        body: { ...free({}), headcount: "many" },
      }),
      "owner",
      "headcount as a string",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/facilities/bookings", { query: { from: "x", to: "y" } }),
      "owner",
      "unparseable range",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/facilities/bookings", {
        query: { from: at(w.day, "12:00", w.tz), to: at(w.day, "11:00", w.tz) },
      }),
      "owner",
      "inverted range",
      ["invalid_argument"],
    );
  });

  test("role matrix for booking", async ({ as }) => {
    const w = await world(await as("owner"));
    const body = {
      ...hire(w, { start: at(w.day, "17:00", w.tz), end: at(w.day, "18:00", w.tz) }),
      acknowledgeWarnings: true,
    };
    for (const p of ["finance", "coach", "medical", "guardian", "athlete"] as const) {
      refused(
        await send(await as(p), p, "POST", "/facilities/bookings", { body }),
        p,
        "create booking",
      );
      refused(
        await send(await as(p), p, "POST", "/facilities/bookings/preview", { body: hire(w) }),
        p,
        "preview booking",
      );
    }
    const fd = await send(await as("frontDesk"), "frontDesk", "POST", "/facilities/bookings", {
      body,
    });
    if (fd.ok) await track(fd);
    verify(
      [200, 403, 404].includes(fd.status),
      fd,
      "frontDesk",
      "wrong-status",
      "front desk books (facilities.book) or is out of the branch scope",
    );
    for (const p of ["finance", "frontDesk"] as const) {
      const r = await send(await as(p), p, "GET", "/facilities/bookings", {
        query: { from: at(w.day, "00:00", w.tz), to: at(w.day, "23:59", w.tz) },
      });
      verify(
        [200, 403, 404].includes(r.status),
        r,
        p,
        "wrong-status",
        "facilities.view roles list bookings",
      );
    }
    for (const p of ["coach", "medical", "guardian", "athlete"] as const)
      refused(
        await send(await as(p), p, "GET", "/facilities/bookings", {
          query: { from: at(w.day, "00:00", w.tz), to: at(w.day, "23:59", w.tz) },
        }),
        p,
        "list bookings",
      );
  });

  test("cancel: reason required, once cancelled it stays cancelled, the slot frees up", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner);
    rejects(
      await send(owner, "owner", "PUT", `/facilities/bookings/${hireId}/cancel`, {
        body: { reason: "  " },
      }),
      "owner",
      "blank reason",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "PUT", `/facilities/bookings/fbk_doesnotexist/cancel`, {
        body: { reason: "x" },
      }),
      "owner",
      "unknown booking",
      ["not_found", "invalid_argument"],
    );
    for (const p of ["finance", "coach", "guardian", "athlete", "medical"] as const)
      refused(
        await send(await as(p), p, "PUT", `/facilities/bookings/${hireId}/cancel`, {
          body: { reason: "nope" },
        }),
        p,
        "cancel booking",
      );
    const c = ok(
      await send(owner, "owner", "PUT", `/facilities/bookings/${hireId}/cancel`, {
        body: { reason: "e2e: changed plans" },
      }),
      "owner",
      "cancel",
    );
    expect(c.json).toMatchObject({
      id: hireId,
      status: "cancelled",
      cancelReason: "e2e: changed plans",
      canCancel: false,
    });
    const again = ok(
      await send(owner, "owner", "PUT", `/facilities/bookings/${hireId}/cancel`, {
        body: { reason: "again" },
      }),
      "owner",
      "cancelling again is a no-op",
    );
    expect(str(again.json, "cancelReason")).toBe("e2e: changed plans");
    const rebook = ok(
      await send(owner, "owner", "POST", "/facilities/bookings", {
        body: {
          ...hire(w, { start: at(w.day, "11:00", w.tz), end: at(w.day, "12:00", w.tz) }),
          acknowledgeWarnings: true,
        },
      }),
      "owner",
      "the freed slot can be booked again",
    );
    hireId = await track(rebook);
  });
});

test.describe("facilities: blocks", () => {
  test("dry run, refuse over a booking, block with cancel, booking blocked, remove", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const win = {
      resourceId: w.hall,
      start: at(w.day, "10:00", w.tz),
      end: at(w.day, "12:00", w.tz),
    };
    const dry = ok(
      await send(owner, "owner", "POST", "/facilities/blocks", {
        body: { ...win, kind: "maintenance", reason: "e2e resurfacing", dryRun: true },
      }),
      "owner",
      "dry run",
    );
    expect(rec(dry.json).block).toBeNull();
    verify(
      arr(dry.json, "clashingBookings").length >= 1,
      dry,
      "owner",
      "wrong-status",
      "the dry run lists the clashing bookings",
    );
    const live = await send(owner, "owner", "GET", `/facilities/bookings`, {
      query: {
        from: at(w.day, "00:00", w.tz),
        to: at(w.day, "23:59", w.tz),
        resourceId: w.hall,
        status: "confirmed",
      },
    });
    verify(
      arr(live.json, "items").length >= 1,
      live,
      "owner",
      "wrong-status",
      "a dry run changes nothing",
    );

    rejects(
      await send(owner, "owner", "POST", "/facilities/blocks", {
        body: { ...win, kind: "maintenance", reason: "e2e resurfacing" },
      }),
      "owner",
      "block over bookings without cancelClashingBookings",
      ["failed_precondition"],
    );
    const key = unique("block-key");
    const made = ok(
      await send(owner, "owner", "POST", "/facilities/blocks", {
        body: {
          ...win,
          kind: "maintenance",
          reason: "e2e resurfacing",
          cancelClashingBookings: true,
        },
        idempotencyKey: key,
      }),
      "owner",
      "block with cancel",
    );
    const blockId = str(rec(made.json).block, "id");
    blocks.push(blockId);
    expect(rec(made.json).block).toMatchObject({
      kind: "maintenance",
      reason: "e2e resurfacing",
      resourceId: w.hall,
    });
    const replay = ok(
      await send(owner, "owner", "POST", "/facilities/blocks", {
        body: {
          ...win,
          kind: "maintenance",
          reason: "e2e resurfacing",
          cancelClashingBookings: true,
        },
        idempotencyKey: key,
      }),
      "owner",
      "replay",
    );
    verify(
      str(rec(replay.json).block, "id") === blockId,
      replay,
      "owner",
      "wrong-status",
      "a replayed block key must return the same block",
    );
    // Only the block's window: earlier serial tests leave other bookings on the hall that day.
    const after = await send(owner, "owner", "GET", "/facilities/bookings", {
      query: { from: win.start, to: win.end, resourceId: w.hall, status: "confirmed" },
    });
    verify(
      arr(after.json, "items").length === 0,
      after,
      "owner",
      "wrong-status",
      "clashing bookings are cancelled with the block",
    );
    const view = (
      await send(owner, "owner", "GET", "/facilities", {
        query: { branchScopeId: w.branchScopeId },
      })
    ).json;
    expect(
      arr(
        arr(view, "facilities").find((x) => rec(x.resource).id === w.hall),
        "blocks",
      ).some((b) => b.id === blockId),
    ).toBe(true);

    rejects(
      await send(owner, "owner", "POST", "/facilities/bookings", {
        body: {
          ...hire(w, { start: at(w.day, "10:00", w.tz), end: at(w.day, "11:00", w.tz) }),
          acknowledgeWarnings: true,
        },
      }),
      "owner",
      "booking inside a block",
      ["failed_precondition"],
    );
    refused(
      await send(await as("frontDesk"), "frontDesk", "PUT", `/facilities/blocks/${blockId}/remove`),
      "frontDesk",
      "remove block",
    );
    const rm = ok(
      await send(owner, "owner", "PUT", `/facilities/blocks/${blockId}/remove`),
      "owner",
      "remove block",
    );
    expect(rec(rm.json).removed).toBe(blockId);
    rejects(
      await send(owner, "owner", "PUT", `/facilities/blocks/${blockId}/remove`),
      "owner",
      "removing twice",
      ["not_found"],
    );
    ok(
      await send(owner, "owner", "POST", "/facilities/bookings", {
        body: {
          ...hire(w, { start: at(w.day, "10:00", w.tz), end: at(w.day, "11:00", w.tz) }),
          acknowledgeWarnings: true,
        },
      }).then(async (r) => (await track(r), r)),
      "owner",
      "the slot is bookable after the block is removed",
    );
  });

  test("block validation", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const base = {
      resourceId: w.hall,
      kind: "blackout",
      reason: "e2e",
      start: at(w.day, "20:00", w.tz),
      end: at(w.day, "21:00", w.tz),
    };
    const cases: [string, Record<string, unknown>][] = [
      ["unknown kind", { kind: "party" }],
      ["blank reason", { reason: " " }],
      ["ends before it starts", { start: base.end, end: base.start }],
      ["zero length", { end: base.start }],
    ];
    for (const [what, over] of cases)
      rejects(
        await send(owner, "owner", "POST", "/facilities/blocks", { body: { ...base, ...over } }),
        "owner",
        what,
        ["invalid_argument"],
      );
    rejects(
      await send(owner, "owner", "POST", "/facilities/blocks", {
        body: { ...base, resourceId: "res_doesnotexist" },
      }),
      "owner",
      "unknown facility",
    );
    rejects(
      await send(owner, "owner", "PUT", "/facilities/blocks/fbl_doesnotexist/remove"),
      "owner",
      "remove unknown block",
      ["not_found", "invalid_argument"],
    );
  });
});

test.describe("facilities: family booking", () => {
  test("settings gate it, then a guardian finds, books, lists and cancels a slot", async ({
    as,
  }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const guardian = await as("guardian");
    restore = { enabled: w.previousPublic };
    rejects(
      await send(owner, "owner", "PUT", "/facilities/settings", {
        body: { publicBookingEnabled: true, currency: "dirhams" },
      }),
      "owner",
      "bad currency",
      ["invalid_argument"],
    );
    for (const p of ["frontDesk", "finance", "coach", "guardian"] as const)
      refused(
        await send(await as(p), p, "PUT", "/facilities/settings", {
          body: { publicBookingEnabled: true },
        }),
        p,
        "change settings",
      );

    ok(
      await send(owner, "owner", "PUT", "/facilities/settings", {
        body: { publicBookingEnabled: false },
      }),
      "owner",
      "turn public booking off",
    );
    const slotsDay = localDate(Date.now() + 20 * DAY_MS, w.tz);
    rejects(
      await send(guardian, "guardian", "POST", "/facilities/book", {
        body: {
          resourceId: w.hall,
          start: at(slotsDay, "09:00", w.tz),
          end: at(slotsDay, "10:00", w.tz),
          headcount: 4,
        },
      }),
      "guardian",
      "book while the academy has it off",
      ["failed_precondition"],
    );
    const off = ok(
      await send(guardian, "guardian", "GET", "/facilities/bookable"),
      "guardian",
      "bookable while off",
    );
    expect(rec(off.json).enabled).toBe(false);

    ok(
      await send(owner, "owner", "PUT", "/facilities/settings", {
        body: { publicBookingEnabled: true },
      }),
      "owner",
      "turn public booking on",
    );
    const cur = await send(owner, "owner", "GET", "/facilities", {
      query: { branchScopeId: w.branchScopeId },
    });
    const v = Number(
      rec(rec(arr(cur.json, "facilities").find((x) => rec(x.resource).id === w.hall)).profile)
        .version,
    );
    ok(
      await send(owner, "owner", "PATCH", `/facilities/${w.hall}`, {
        body: { version: v, publicBooking: RULES },
      }),
      "owner",
      "open the hall to families",
    );

    const bookable = ok(
      await send(guardian, "guardian", "GET", "/facilities/bookable"),
      "guardian",
      "bookable",
    );
    expect(rec(bookable.json).enabled).toBe(true);
    verify(
      arr(bookable.json, "facilities").some((f) => f.resourceId === w.hall),
      bookable,
      "guardian",
      "wrong-status",
      "the opened hall is bookable",
    );

    const av = ok(
      await send(guardian, "guardian", "GET", "/facilities/availability", {
        query: { resourceId: w.hall, date: slotsDay, minutes: 60 },
      }),
      "guardian",
      "availability",
    );
    const slots = arr(av.json, "slots");
    expect(slots.length).toBeGreaterThan(0);
    const slot = slots[0] as Record<string, unknown>;
    expect(rec(slot.quote).totalMinor).toBe(10_000);

    const key = unique("fam-key");
    const body = {
      resourceId: w.hall,
      start: slot.start,
      end: slot.end,
      headcount: 6,
      title: "E2E family hire",
    };
    const booked = ok(
      await send(guardian, "guardian", "POST", "/facilities/book", { body, idempotencyKey: key }),
      "guardian",
      "book",
    );
    const id = await track(booked);
    expect(booked.json).toMatchObject({ kind: "hire", source: "family", resourceId: w.hall });
    expect(["pending_payment", "confirmed"]).toContain(str(booked.json, "status"));
    const replay = ok(
      await send(guardian, "guardian", "POST", "/facilities/book", { body, idempotencyKey: key }),
      "guardian",
      "replay",
    );
    verify(
      str(replay.json, "id") === id,
      replay,
      "guardian",
      "wrong-status",
      "the same key must return the same family booking",
    );
    rejects(
      await send(guardian, "guardian", "POST", "/facilities/book", { body: { ...body } }),
      "guardian",
      "booking the same slot again",
      ["failed_precondition"],
    );

    const mine = ok(
      await send(guardian, "guardian", "GET", "/facilities/my-bookings"),
      "guardian",
      "my bookings",
    );
    verify(
      arr(mine.json, "items").filter((b) => b.id === id).length === 1,
      mine,
      "guardian",
      "wrong-status",
      "the family booking is listed once",
    );
    const others = await send(await as("athlete"), "athlete", "GET", "/facilities/my-bookings");
    verify(
      !arr(others.json, "items").some((b) => b.id === id),
      others,
      "athlete",
      "isolation",
      "another user's my-bookings must not include the guardian's booking",
    );
    refused(
      await send(await as("athlete"), "athlete", "PUT", `/facilities/my-bookings/${id}/cancel`),
      "athlete",
      "cancelling someone else's booking",
      [404],
    );

    const c = ok(
      await send(guardian, "guardian", "PUT", `/facilities/my-bookings/${id}/cancel`),
      "guardian",
      "cancel mine",
    );
    expect(c.json).toMatchObject({ id, status: "cancelled" });
  });

  test("members only; validation; staff are not 'families'", async ({ as }) => {
    const w = await world(await as("owner"));
    const day = localDate(Date.now() + 20 * DAY_MS, w.tz);
    for (const p of ["coach", "finance", "medical"] as const) {
      refused(await send(await as(p), p, "GET", "/facilities/bookable"), p, "bookable");
      refused(
        await send(await as(p), p, "POST", "/facilities/book", {
          body: {
            resourceId: w.hall,
            start: at(day, "12:00", w.tz),
            end: at(day, "13:00", w.tz),
            headcount: 2,
          },
        }),
        p,
        "book",
      );
    }
    const g = await as("guardian");
    rejects(
      await send(g, "guardian", "GET", "/facilities/availability", {
        query: { resourceId: w.hall, date: "20/10/2026", minutes: 60 },
      }),
      "guardian",
      "bad date",
      ["invalid_argument"],
    );
    rejects(
      await send(g, "guardian", "GET", "/facilities/availability", {
        query: { resourceId: "res_doesnotexist", date: day, minutes: 60 },
      }),
      "guardian",
      "unknown facility",
    );
    rejects(
      await send(g, "guardian", "GET", "/facilities/availability", {
        query: { resourceId: w.hall, date: day, minutes: "lots" as unknown as number },
      }),
      "guardian",
      "minutes not a number",
      ["invalid_argument"],
    );
    const bad = [
      ["slot not on the grid", { start: at(day, "12:10", w.tz), end: at(day, "13:10", w.tz) }],
      ["shorter than the minimum", { start: at(day, "12:00", w.tz), end: at(day, "12:30", w.tz) }],
      ["longer than the maximum", { start: at(day, "12:00", w.tz), end: at(day, "15:00", w.tz) }],
      [
        "beyond the horizon",
        {
          start: at(localDate(Date.now() + 200 * DAY_MS, w.tz), "12:00", w.tz),
          end: at(localDate(Date.now() + 200 * DAY_MS, w.tz), "13:00", w.tz),
        },
      ],
      [
        "in the past",
        {
          start: new Date(Date.now() - DAY_MS).toISOString(),
          end: new Date(Date.now() - DAY_MS + 3_600_000).toISOString(),
        },
      ],
    ] as const;
    for (const [what, over] of bad) {
      const r = await send(g, "guardian", "POST", "/facilities/book", {
        body: { resourceId: w.hall, headcount: 2, ...over },
      });
      if (r.ok) await track(r);
      rejects(r, "guardian", `family booking: ${what}`, [
        "failed_precondition",
        "invalid_argument",
      ]);
    }
    rejects(
      await send(g, "guardian", "PUT", `/facilities/my-bookings/fbk_doesnotexist/cancel`),
      "guardian",
      "cancel unknown",
      ["not_found", "invalid_argument"],
    );
  });
});

test.describe("facilities: day view, utilisation and isolation", () => {
  test("day and utilisation answer and validate", async ({ as }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const d = ok(
      await send(owner, "owner", "GET", "/facilities/day", {
        query: { date: w.day, branchScopeId: w.branchScopeId },
      }),
      "owner",
      "day",
    );
    const row = arr(d.json, "rows").find((r) => rec(rec(r).facility).resourceId === w.hall);
    verify(
      !!row && arr(row, "open").length > 0,
      d,
      "owner",
      "wrong-status",
      "the day view has a row for the hall with its opening spans",
    );
    rejects(
      await send(owner, "owner", "GET", "/facilities/day", { query: { date: "tomorrow" } }),
      "owner",
      "bad date",
      ["invalid_argument"],
    );
    const u = ok(
      await send(owner, "owner", "GET", "/facilities/utilisation", {
        query: { from: w.day, to: w.day, branchScopeId: w.branchScopeId },
      }),
      "owner",
      "utilisation",
    );
    expect(Array.isArray(rec(u.json).rows)).toBe(true);
    rejects(
      await send(owner, "owner", "GET", "/facilities/utilisation", {
        query: { from: "2027-03-01", to: "2027-01-01" },
      }),
      "owner",
      "inverted range",
      ["invalid_argument"],
    );
    rejects(
      await send(owner, "owner", "GET", "/facilities/utilisation", {
        query: { from: "2027-01-01", to: "2027-09-01" },
      }),
      "owner",
      "range over 3 months",
      ["invalid_argument"],
    );
    for (const p of ["coach", "medical", "guardian", "athlete"] as const)
      refused(
        await send(await as(p), p, "GET", "/facilities/day", { query: { date: w.day } }),
        p,
        "day view",
      );
  });

  test("tenant B cannot see, edit, book, block or cancel tenant A's facilities", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const w = await world(owner);
    const list = await send(tenantB, "tenantB", "GET", "/facilities", {
      query: { branchScopeId: w.branchScopeId },
    });
    verify(
      list.status < 500 && !arr(list.json, "facilities").some((v) => rec(v.resource).id === w.hall),
      list,
      "tenantB",
      "isolation",
      "tenant A's hall is listed to tenant B",
    );
    hidden(
      await send(tenantB, "tenantB", "PATCH", `/facilities/${w.hall}`, {
        body: { version: 1, notes: "hijack" },
      }),
      "update A's hall",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", `/facilities/${w.hall}/subdivide`, {
        body: { plan: { kind: "court", names: ["x", "y"], capacityEach: null } },
      }),
      "subdivide A's hall",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", "/facilities/blocks", {
        body: {
          resourceId: w.hall,
          kind: "blackout",
          reason: "hostile",
          start: at(w.day, "20:00", w.tz),
          end: at(w.day, "21:00", w.tz),
        },
      }),
      "block A's hall",
    );
    const hostile = await send(tenantB, "tenantB", "POST", "/facilities/bookings", {
      body: {
        ...hold(w, { start: at(w.day, "19:00", w.tz), end: at(w.day, "20:00", w.tz) }),
        acknowledgeWarnings: true,
      },
    });
    if (hostile.ok) await track(hostile);
    verify(
      hostile.status === 404,
      hostile,
      "tenantB",
      "isolation",
      "booking A's hall from tenant B must be 404",
    );
    hidden(
      await send(tenantB, "tenantB", "POST", "/facilities/bookings/preview", { body: hold(w) }),
      "preview on A's hall",
    );
    const id = bookings[0] ?? "fbk_none";
    hidden(
      await send(tenantB, "tenantB", "PUT", `/facilities/bookings/${id}/cancel`, {
        body: { reason: "hostile" },
      }),
      "cancel A's booking",
    );
    const mine = await send(tenantB, "tenantB", "GET", "/facilities/bookings", {
      query: {
        from: at(w.day, "00:00", w.tz),
        to: at(w.day, "23:59", w.tz),
        resourceId: w.hall,
        branchScopeId: w.branchScopeId,
      },
    });
    verify(
      mine.status < 500 && arr(mine.json, "items").length === 0,
      mine,
      "tenantB",
      "isolation",
      "tenant B's booking list must not include tenant A's bookings, even with A's resource and branch ids",
    );
    const still = await send(owner, "owner", "GET", "/facilities/bookings", {
      query: {
        from: at(w.day, "00:00", w.tz),
        to: at(w.day, "23:59", w.tz),
        resourceId: w.hall,
        status: "confirmed",
      },
    });
    expect(arr(still.json, "items").length).toBeGreaterThan(0);
  });
});
