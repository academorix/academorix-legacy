import { randomUUID } from "node:crypto";

import type { ApiClient } from "../support/api-client";
import { unique } from "../support/create";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";
import {
  denyMatrix,
  expectThat,
  isPlanCap,
  list,
  minus,
  missingId,
  rec,
  roleMatrix,
  str,
  want,
} from "./_foundation";

/*
 * tenancy + structure (services/platform/tenancy, services/academy/structure): the academy tree (organizations ->
 * regions -> branches -> teams), seasons with their status machine, registration windows, age
 * rules and rollover, sports, the account / business entities, scope settings, theme and plan.
 *
 * Where records are made:
 *   - Seasons and everything that hangs off them are made in tenant B (Ace Tennis Club, the
 *     seeded owner acting there). A season can never be deleted and Elite already has an ACTIVE
 *     season, so only an academy without one can walk upcoming -> active -> closed -> archived and
 *     leave nothing behind. Years are random far-future years so runs never overlap.
 *   - Branches, teams, business entities and scope settings are made in Elite and archived after.
 *
 * Roles (packages/figentra/iam): structure.view = owner, admin, branch manager (+ viewer); structure.edit
 * = owner, admin; settings.tenant.view/edit = owner, admin; settings.billing.manage = owner.
 *
 * Not covered: creating an academy (`POST /signup/academy` needs a verified fresh account),
 * choosing a plan successfully (it would change Elite's plan), scope-level changes that are
 * committed (dry run only), `/internal/*`, `/dev/*`, `/ops/*`.
 */
test.describe.configure({ mode: "serial" });

const svc = "tenancy";
const c = (endpoint: string, persona?: string) => ({
  service: svc,
  endpoint,
  ...(persona ? { persona } : {}),
});
const VIEWERS: PersonaKey[] = ["owner", "admin", "branchManager"];
const EDITORS: PersonaKey[] = ["owner", "admin"];
const NO_VIEW = minus([...VIEWERS, "frontDesk"]);
const BASE_YEAR = 3000 + Math.floor(Math.random() * 5000);
const year = (slot: number) => BASE_YEAR + slot;

const seasonBody = (slot: number, over: Record<string, unknown> = {}) => ({
  name: unique("season"),
  startsOn: `${year(slot)}-01-01`,
  endsOn: `${year(slot)}-12-31`,
  ageCutoff: `${year(slot)}-08-31`,
  ...over,
});

/** Walk a season to archived (the only way to retire one); best effort. */
async function retire(client: ApiClient, id: string): Promise<void> {
  const next: Record<string, string> = { upcoming: "active", active: "closed", closed: "archived" };
  for (let i = 0; i < 4; i++) {
    const d = await client.get(`/tenancy/seasons/${id}`);
    const status = str(rec(rec(d.json).season).status);
    if (!d.ok || !next[status]) return;
    if (!(await client.put(`/tenancy/seasons/${id}/status`, { status: next[status] })).ok) return;
  }
}

async function structureOf(client: ApiClient): Promise<Record<string, unknown>> {
  return rec((await client.get("/tenancy/structure")).json);
}
const orgsOf = (s: Record<string, unknown>) => list(s.organizations).map(rec);
const branchesOf = (s: Record<string, unknown>) =>
  orgsOf(s).flatMap((o) => list(o.branches).map((b) => rec(rec(b).branch)));
const defaultOrg = (s: Record<string, unknown>) =>
  orgsOf(s).find((o) => rec(o.organization).isDefault === true) ?? orgsOf(s)[0];

// ---------------------------------------------------------------------------------------------
test.describe("reads and the role matrix", () => {
  for (const [path, endpoint] of [
    ["/tenancy/structure", "adminStructure"],
    ["/tenancy/seasons", "adminSeasons"],
    ["/tenancy/teams", "adminTeams"],
    ["/tenancy/sports", "adminSports"],
    ["/tenancy/regions", "adminRegions"],
    ["/tenancy/staff", "adminStaff"],
  ] as const) {
    test(`GET ${path}: owner, admin, branch manager read; finance, coach, medical, guardian, athlete are refused`, async ({
      as,
    }) => {
      for (const p of minus(["frontDesk"])) {
        const res = await (await as(p)).get(path);
        if (VIEWERS.includes(p)) want(res, "2xx", c(endpoint, p), `GET ${path}: ${p} is allowed`);
        else want(res, [403, 404], c(endpoint, p), `GET ${path}: ${p} is refused`);
      }
    });
  }

  test("front desk is refused structure and seasons (roles.ts: front_desk holds no structure.view)", async ({
    as,
  }) => {
    const hessa = await as("frontDesk");
    for (const [path, endpoint] of [
      ["/tenancy/structure", "adminStructure"],
      ["/tenancy/seasons", "adminSeasons"],
    ] as const)
      want(await hessa.get(path), [403, 404], c(endpoint, "frontDesk"), `front desk GET ${path}`);
  });

  test("owner reads: structure tree shape and counts", async ({ as }) => {
    const owner = await as("owner");
    const r = want(
      await owner.get("/tenancy/structure"),
      "2xx",
      c("adminStructure", "owner"),
      "structure",
    );
    const s = rec(r.json);
    expectThat(
      r,
      str(rec(s.tenant).id).startsWith("ten_"),
      c("adminStructure", "owner"),
      "tenant.id is public",
    );
    expectThat(r, s.canManage === true, c("adminStructure", "owner"), "canManage for the owner");
    expect(orgsOf(s).length, "at least one organization").toBeGreaterThan(0);
    const branches = branchesOf(s);
    expect(branches.length, "the seeded academy has branches").toBeGreaterThan(0);
    for (const b of branches) {
      expect(str(b.scopeId)).toMatch(/^scp_/);
      expect(Array.isArray(b.sports) && Array.isArray(b.facilities)).toBe(true);
    }
    const seasons = want(
      await owner.get("/tenancy/seasons"),
      "2xx",
      c("adminSeasons", "owner"),
      "seasons",
    );
    const rows = list(rec(seasons.json).seasons).map(rec);
    expect(
      rows.some((x) => rec(x.season).status === "active"),
      "Elite has an active season",
    ).toBe(true);
    for (const row of rows)
      expect(["upcoming", "active", "closed", "archived"]).toContain(str(rec(row.season).status));
    expect(rec(seasons.json).canManage).toBe(true);
  });

  test("any member reads context, tenant-context, theme and plan; anonymous is 401", async ({
    as,
    anon,
  }) => {
    for (const [path, endpoint] of [
      ["/tenancy/context", "context"],
      ["/tenancy/tenant-context", "tenantContext"],
      ["/tenancy/theme", "tenantTheme"],
      ["/tenancy/plan", "academyPlan"],
    ] as const) {
      for (const p of ["owner", "coach", "guardian", "athlete"] as const)
        want(await (await as(p)).get(path), "2xx", c(endpoint, p), `GET ${path}`);
      want(await anon.get(path), 401, c(endpoint, "anon"), `anonymous GET ${path}`);
    }
    const plan = rec((await (await as("owner")).get("/tenancy/plan")).json);
    expect(plan.plan === null || typeof plan.plan === "string").toBe(true);
    expect(rec(plan.usage)).toHaveProperty("branches");
  });

  test("anonymous is 401 on every protected tenancy route", async ({ anon }) => {
    for (const [m, path] of [
      ["GET", "/tenancy/seasons"],
      ["POST", "/tenancy/seasons"],
      ["PUT", "/tenancy/seasons/sea_x/status"],
      ["POST", "/tenancy/seasons/sea_x/windows"],
      ["POST", "/tenancy/seasons/sea_x/age-rules"],
      ["POST", "/tenancy/rollover"],
      ["POST", "/tenancy/teams"],
      ["POST", "/tenancy/branches"],
      ["POST", "/tenancy/scopes"],
      ["POST", "/tenancy/scope-levels"],
      ["PUT", "/tenancy/regions/move"],
      ["PUT", "/tenancy/sports/football/enabled"],
      ["POST", "/tenancy/archive/teams"],
      ["GET", "/account"],
      ["PATCH", "/account"],
      ["POST", "/account/entities"],
      ["GET", "/settings/tenant:x"],
      ["PATCH", "/tenancy/theme"],
      ["POST", "/tenancy/plan/choose"],
      ["GET", "/tenancy/my-teams"],
    ] as const)
      want(
        await anon.call(m, path, m === "GET" ? {} : { body: {} }),
        401,
        c("-", "anon"),
        `${m} ${path}`,
      );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("seasons: lifecycle in an academy with no active season (tenant B)", () => {
  test("create -> list -> detail -> idempotent replay", async ({ tenantB, cleanup }) => {
    const ctx = c("createSeason", "tenantB");
    const body = seasonBody(0);
    const key = randomUUID();
    const r = want(
      await tenantB.post("/tenancy/seasons", body, { idempotencyKey: key }),
      "2xx",
      ctx,
      "create",
    );
    const s = rec(r.json);
    const id = str(s.id);
    cleanup.add("retire season", () => retire(tenantB, id));
    expectThat(r, id.startsWith("sea_"), ctx, "season id is public");
    expectThat(r, s.status === "upcoming", ctx, "a new season is upcoming");
    expectThat(
      r,
      s.name === body.name && s.startsOn === body.startsOn && s.endsOn === body.endsOn,
      ctx,
      "fields echo",
    );
    expectThat(r, s.ageCutoff === body.ageCutoff, ctx, "ageCutoff echoes");
    expectThat(
      r,
      str(s.organizationScopeId).startsWith("scp_"),
      ctx,
      "defaults to the default organization",
    );

    const replay = want(
      await tenantB.post("/tenancy/seasons", body, { idempotencyKey: key }),
      "2xx",
      ctx,
      "replay",
    );
    expect(rec(replay.json).id, "same key, same season").toBe(id);

    const rows = list(rec((await tenantB.get("/tenancy/seasons")).json).seasons).map(rec);
    expect(
      rows.filter((x) => rec(x.season).name === body.name),
      "exactly one season of that name",
    ).toHaveLength(1);

    const d = want(
      await tenantB.get(`/tenancy/seasons/${id}`),
      "2xx",
      c("adminSeason", "tenantB"),
      "detail",
    );
    const dj = rec(d.json);
    expect(rec(dj.season).id).toBe(id);
    expect(list(dj.windows)).toHaveLength(0);
    expect(list(dj.ageRules)).toHaveLength(0);
    expect(list(dj.teams)).toHaveLength(0);
    expect(dj.canManage).toBe(true);
    expect(
      list(dj.transitions).map((t) => str(rec(t).to)),
      "from upcoming only active is next",
    ).toEqual(["active"]);
    expect(dj.athleteCount).toBe(0);
  });

  test("validation: overlap, duplicate name, dates, names, ids, body", async ({
    tenantB,
    cleanup,
  }) => {
    const ctx = c("createSeason", "tenantB");
    const first = seasonBody(1);
    const made = want(await tenantB.post("/tenancy/seasons", first), "2xx", ctx, "base season");
    cleanup.add("retire", () => retire(tenantB, str(rec(made.json).id)));
    const cases: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["overlapping dates", seasonBody(1, { name: unique("overlap") }), 400],
      [
        "overlap by one day",
        seasonBody(0, {
          name: unique("edge"),
          startsOn: `${year(1) - 1}-06-01`,
          endsOn: `${year(1)}-01-01`,
        }),
        400,
      ],
      ["same name in another year", seasonBody(2, { name: String(first.name).toUpperCase() }), 400],
      [
        "ends before it starts",
        seasonBody(3, { startsOn: `${year(3)}-06-01`, endsOn: `${year(3)}-05-01` }),
        400,
      ],
      [
        "ends the day it starts",
        seasonBody(3, { startsOn: `${year(3)}-06-01`, endsOn: `${year(3)}-06-01` }),
        400,
      ],
      ["not a date", seasonBody(3, { startsOn: "01/06/2031" }), 400],
      ["impossible date", seasonBody(3, { endsOn: `${year(3)}-13-45` }), 400],
      ["bad cut-off", seasonBody(3, { ageCutoff: "soon" }), 400],
      ["empty name", seasonBody(3, { name: "   " }), 400],
      ["41-char name", seasonBody(3, { name: "n".repeat(41) }), 400],
      [
        "unknown organization",
        seasonBody(3, { organizationScopeId: missingId(str(rec(made.json).organizationScopeId)) }),
        [400, 404],
      ],
      [
        "organization id of the wrong kind",
        seasonBody(3, { organizationScopeId: "ath_00000000000000000000000000" }),
        [400, 404],
      ],
      [
        "missing name",
        { startsOn: `${year(3)}-01-01`, endsOn: `${year(3)}-12-31`, ageCutoff: `${year(3)}-08-31` },
        400,
      ],
      ["numeric name", seasonBody(3, { name: 2031 }), 400],
    ];
    for (const [what, body, status] of cases) {
      const r = await tenantB.post("/tenancy/seasons", body);
      if (r.ok) cleanup.add("retire stray", () => retire(tenantB, str(rec(r.json).id)));
      want(r, status, { ...ctx, request: { body } }, what);
      if (!r.ok) expect(r.code, `${what}: error code`).toBeTruthy();
    }
    want(
      await tenantB.post("/tenancy/seasons", seasonBody(3), { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    want(
      await tenantB.post("/tenancy/seasons", seasonBody(3), { idempotencyKey: "short" }),
      400,
      ctx,
      "short Idempotency-Key",
    );
    want(
      await tenantB.call("POST", "/tenancy/seasons", { rawBody: "{" }),
      "4xx",
      ctx,
      "malformed JSON",
    );
    want(await tenantB.post("/tenancy/seasons", {}), "4xx", ctx, "empty body");
  });

  test("status machine: upcoming -> active -> closed -> archived, one active per organization", async ({
    tenantB,
    cleanup,
  }) => {
    const ctx = c("updateSeasonStatus", "tenantB");
    const a = rec((await tenantB.post("/tenancy/seasons", seasonBody(4))).json);
    const b = rec((await tenantB.post("/tenancy/seasons", seasonBody(5))).json);
    const A = str(a.id);
    const B = str(b.id);
    expect(A).toMatch(/^sea_/);
    cleanup.add("retire a", () => retire(tenantB, A));
    cleanup.add("retire b", () => retire(tenantB, B));
    const put = (id: string, status: unknown) =>
      tenantB.put(`/tenancy/seasons/${id}/status`, { status });

    for (const to of ["closed", "archived", "upcoming", "frozen", ""])
      want(
        await put(A, to),
        [400, 412],
        { ...ctx, request: { body: { status: to } } },
        `upcoming -> '${to}'`,
      );
    expect(
      rec(rec((await tenantB.get(`/tenancy/seasons/${A}`)).json).season).status,
      "unchanged after refusals",
    ).toBe("upcoming");

    const act = want(await put(A, "active"), "2xx", ctx, "A -> active");
    expect(rec(act.json).status).toBe("active");
    const blocked = want(await put(B, "active"), 412, ctx, "B -> active while A is active");
    expect(blocked.code).toBe("failed_precondition");
    expect(blocked.message ?? "", "names the season in the way").toContain(str(a.name));
    want(await put(A, "active"), 412, ctx, "active -> active");
    want(await put(A, "upcoming"), 412, ctx, "no way back");
    want(await put(A, "archived"), 412, ctx, "active -> archived skips a step");

    expect(rec(await put(A, "closed").then((x) => x.json)).status).toBe("closed");
    expect(rec(await put(B, "active").then((x) => x.json)).status, "now B may activate").toBe(
      "active",
    );
    want(await put(A, "active"), 412, ctx, "a closed season cannot reopen");
    expect(rec(await put(A, "archived").then((x) => x.json)).status).toBe("archived");
    want(await put(A, "closed"), 412, ctx, "archived is final");
    const rows = list(rec((await tenantB.get("/tenancy/seasons")).json).seasons).map(rec);
    expect(rec(rows.find((r) => rec(r.season).id === A)?.season).status).toBe("archived");
    expect(await put(B, "closed").then((x) => x.ok)).toBe(true);
    expect(await put(B, "archived").then((x) => x.ok)).toBe(true);

    want(await put(missingId(A), "active"), 404, ctx, "unknown season");
    want(await put("tea_00000000000000000000000000", "active"), 400, ctx, "id of the wrong kind");
    want(await tenantB.put(`/tenancy/seasons/${A}/status`, {}), "4xx", ctx, "missing status");
    want(
      await tenantB.put(
        `/tenancy/seasons/${A}/status`,
        { status: "closed" },
        { idempotencyKey: false },
      ),
      400,
      ctx,
      "no Idempotency-Key",
    );
  });

  test("registration windows: create, edit, list, validate", async ({ tenantB, cleanup }) => {
    const ctx = c("upsertRegistrationWindow", "tenantB");
    const y = year(6);
    const s = rec((await tenantB.post("/tenancy/seasons", seasonBody(6))).json);
    const sid = str(s.id);
    cleanup.add("retire", () => retire(tenantB, sid));
    const path = `/tenancy/seasons/${sid}/windows`;
    const win = (over: Record<string, unknown> = {}) => ({
      name: unique("window"),
      opensAt: `${y}-03-01T00:00:00.000Z`,
      closesAt: `${y}-06-30T00:00:00.000Z`,
      capacity: 10,
      scope: { kind: "season" },
      ...over,
    });

    const created = want(
      await tenantB.post(path, win({ name: "Early bird" })),
      "2xx",
      ctx,
      "create window",
    );
    const w = rec(created.json);
    expectThat(created, typeof w.id === "string" && w.id !== "", ctx, "window has an id");
    expectThat(
      created,
      w.state === "scheduled",
      ctx,
      `a window opening in ${y} is scheduled (got ${String(w.state)})`,
    );
    expectThat(created, w.capacity === 10 && w.registered === 0, ctx, "capacity and registered");
    expectThat(created, typeof w.scopeLabel === "string", ctx, "scopeLabel is present");

    const edited = want(
      await tenantB.post(path, {
        ...win({ name: "Early bird" }),
        windowId: str(w.id),
        capacity: 25,
      }),
      "2xx",
      ctx,
      "edit window",
    );
    expect(rec(edited.json).id, "edit keeps the id").toBe(w.id);
    expect(rec(edited.json).capacity).toBe(25);
    const uncapped = want(
      await tenantB.post(path, { ...win(), windowId: str(w.id), capacity: null }),
      "2xx",
      ctx,
      "uncapped",
    );
    expect(rec(uncapped.json).capacity).toBeNull();

    const d = rec((await tenantB.get(`/tenancy/seasons/${sid}`)).json);
    expect(list(d.windows).map((x) => str(rec(x).id))).toEqual([str(w.id)]);
    expect(rec(d.season).id).toBe(sid);
    expect(d.windowCount).toBe(1);

    const bad: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["closes before it opens", win({ closesAt: `${y}-02-01T00:00:00.000Z` }), 400],
      ["closes when it opens", win({ closesAt: `${y}-03-01T00:00:00.000Z` }), 400],
      ["closes after the season ends", win({ closesAt: `${y + 1}-02-01T00:00:00.000Z` }), 400],
      ["capacity 0", win({ capacity: 0 }), 400],
      ["capacity negative", win({ capacity: -3 }), 400],
      ["capacity fractional", win({ capacity: 1.5 }), 400],
      ["empty name", win({ name: " " }), 400],
      ["unparseable opensAt", win({ opensAt: "next week" }), 400],
      ["team scope with a malformed team", win({ scope: { kind: "team", teamId: "nope" } }), 400],
      [
        "team scope with an unknown team",
        win({ scope: { kind: "team", teamId: "tea_00000000000000000000000000" } }),
        400,
      ],
      [
        "programme scope with an unknown sport",
        win({ scope: { kind: "programme", sportKey: "quidditch" } }),
        400,
      ],
      ["unknown scope kind", win({ scope: { kind: "galaxy" } }), 400],
      ["unknown window id", win({ windowId: "win_00000000000000000000000000" }), 404],
    ];
    for (const [what, body, status] of bad)
      want(await tenantB.post(path, body), status, { ...ctx, request: { body } }, what);
    want(
      await tenantB.post(`/tenancy/seasons/${missingId(sid)}/windows`, win()),
      404,
      ctx,
      "unknown season",
    );
    want(
      await tenantB.post(path, win(), { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    expect(
      list(rec((await tenantB.get(`/tenancy/seasons/${sid}`)).json).windows),
      "rejected calls added nothing",
    ).toHaveLength(1);
  });

  test("a closed season's registration cannot be changed (failed_precondition)", async ({
    tenantB,
    cleanup,
  }) => {
    const y = year(7);
    const sid = str(rec((await tenantB.post("/tenancy/seasons", seasonBody(7))).json).id);
    cleanup.add("retire", () => retire(tenantB, sid));
    await tenantB.put(`/tenancy/seasons/${sid}/status`, { status: "active" });
    await tenantB.put(`/tenancy/seasons/${sid}/status`, { status: "closed" });
    want(
      await tenantB.post(`/tenancy/seasons/${sid}/windows`, {
        name: "late",
        opensAt: `${y}-03-01T00:00:00.000Z`,
        closesAt: `${y}-04-01T00:00:00.000Z`,
        capacity: null,
        scope: { kind: "season" },
      }),
      412,
      c("upsertRegistrationWindow", "tenantB"),
      "window on a closed season",
    );
    want(
      await tenantB.post(`/tenancy/seasons/${sid}/age-rules`, {
        ageGroup: "U10",
        minAge: 8,
        maxAge: 9,
      }),
      412,
      c("upsertAgeRule", "tenantB"),
      "age rule on a closed season",
    );
  });

  test("age rules: create, edit, list, validate", async ({ tenantB, cleanup }) => {
    const ctx = c("upsertAgeRule", "tenantB");
    const sid = str(rec((await tenantB.post("/tenancy/seasons", seasonBody(8))).json).id);
    cleanup.add("retire", () => retire(tenantB, sid));
    const path = `/tenancy/seasons/${sid}/age-rules`;

    const made = want(
      await tenantB.post(path, { ageGroup: "u10", minAge: 8, maxAge: 9 }),
      "2xx",
      ctx,
      "create U10",
    );
    const rule = rec(made.json);
    expectThat(made, rule.ageGroup === "U10", ctx, "age group is stored upper case");
    expectThat(made, rule.minAge === 8 && rule.maxAge === 9, ctx, "ages echo");
    expectThat(made, rule.cutoff === `${year(8)}-08-31`, ctx, "cutoff defaults to the season's");
    const id = str(rule.id);

    const edited = want(
      await tenantB.post(path, { ruleId: id, ageGroup: "U10", minAge: 7, maxAge: 9 }),
      "2xx",
      ctx,
      "edit keeps its own group without clashing with itself",
    );
    expect(rec(edited.json).id).toBe(id);
    expect(rec(edited.json).minAge).toBe(7);
    const open = want(
      await tenantB.post(path, {
        ageGroup: "U12",
        minAge: null,
        maxAge: 11,
        cutoff: `${year(8)}-09-01`,
      }),
      "2xx",
      ctx,
      "no minimum age + own cutoff",
    );
    expect(rec(open.json).minAge).toBeNull();
    expect(rec(open.json).cutoff).toBe(`${year(8)}-09-01`);

    const d = rec((await tenantB.get(`/tenancy/seasons/${sid}`)).json);
    const groups = list(d.ageRules)
      .map((r) => str(rec(r).ageGroup))
      .sort();
    expect(groups).toEqual(["U10", "U12"]);
    for (const r of list(d.ageRules).map(rec)) {
      expect(typeof r.athletes).toBe("number");
      expect(r.eligible).toBe(r.athletes);
    }

    const bad: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["a second U10", { ageGroup: "U10", minAge: 8, maxAge: 9 }, 400],
      ["same group in lower case", { ageGroup: "u10", minAge: 6, maxAge: 9 }, 400],
      ["U10 allowing age 10", { ageGroup: "U14", minAge: 8, maxAge: 14 }, 400],
      ["minimum above maximum", { ageGroup: "U16", minAge: 15, maxAge: 12 }, 400],
      ["maximum below 3", { ageGroup: "U16", minAge: null, maxAge: 2 }, 400],
      ["maximum above 60", { ageGroup: "Open", minAge: null, maxAge: 61 }, 400],
      ["fractional maximum", { ageGroup: "U16", minAge: null, maxAge: 10.5 }, 400],
      ["empty age group", { ageGroup: " ", minAge: null, maxAge: 10 }, 400],
      ["bad cutoff", { ageGroup: "U16", minAge: null, maxAge: 10, cutoff: "later" }, 400],
      [
        "unknown rule id",
        { ruleId: "agr_00000000000000000000000000", ageGroup: "U16", minAge: null, maxAge: 10 },
        [400, 404],
      ],
      ["maximum as string", { ageGroup: "U16", minAge: null, maxAge: "ten" }, 400],
    ];
    for (const [what, body, status] of bad)
      want(await tenantB.post(path, body), status, { ...ctx, request: { body } }, what);
    want(
      await tenantB.post(`/tenancy/seasons/${missingId(sid)}/age-rules`, {
        ageGroup: "U9",
        minAge: null,
        maxAge: 8,
      }),
      404,
      ctx,
      "unknown season",
    );
    expect(
      list(rec((await tenantB.get(`/tenancy/seasons/${sid}`)).json).ageRules),
      "rejected calls added nothing",
    ).toHaveLength(2);
  });

  test("a client-sent tenant or organization id is ignored when creating a season", async ({
    tenantB,
    as,
    cleanup,
  }) => {
    const ctx = { ...c("createSeason", "tenantB"), severity: "isolation" as const };
    const owner = await as("owner");
    const eliteTenant = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    const eliteOrg = str(rec(defaultOrg(await structureOf(owner))?.organization).scopeId);
    const body = seasonBody(9);
    const r = await tenantB.post(
      "/tenancy/seasons",
      { ...body, tenantId: eliteTenant },
      { headers: { "X-Tenant-Id": eliteTenant } },
    );
    if (r.ok) cleanup.add("retire", () => retire(tenantB, str(rec(r.json).id)));
    want(r, "2xx", ctx, "extra tenantId in the body is ignored");
    const elite = list(rec((await owner.get("/tenancy/seasons")).json).seasons).map((x) =>
      str(rec(rec(x).season).name),
    );
    expect(elite, "the season did not land in Elite").not.toContain(body.name);
    const x = await tenantB.post(
      "/tenancy/seasons",
      seasonBody(9, { name: unique("x"), organizationScopeId: eliteOrg }),
    );
    if (x.ok) cleanup.add("retire", () => retire(tenantB, str(rec(x.json).id)));
    want(x, [400, 404], ctx, "B naming A's organization");
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("rollover (tenant B)", () => {
  test("preview, roll teams into the next season, repeat creates nothing", async ({
    tenantB,
    cleanup,
  }) => {
    const ctx = c("rolloverSeason", "tenantB");
    const s = await structureOf(tenantB);
    const org = defaultOrg(s);
    let branch = branchesOf(s)[0];
    if (!branch) {
      const region = str(rec(list(s.regions)[0]).id);
      const made = await tenantB.post("/tenancy/branches", {
        organizationScopeId: str(rec(org?.organization).scopeId),
        regionId: region,
        name: unique("branch"),
        address: "1 Test Street",
        city: "Dubai",
        sports: ["football"],
        capacity: null,
        facilities: [],
      });
      test.skip(
        !made.ok,
        `tenant B has no branch and one cannot be made (${made.status} ${made.message ?? ""})`,
      );
      branch = rec(made.json);
      cleanup.add("archive branch", () =>
        tenantB.post("/tenancy/archive/branches", { ids: [str(branch!.scopeId)] }),
      );
    }
    const sportKey = str(list(branch.sports)[0]) || "football";
    const A = str(rec((await tenantB.post("/tenancy/seasons", seasonBody(10))).json).id);
    const B = str(rec((await tenantB.post("/tenancy/seasons", seasonBody(11))).json).id);
    cleanup.add("retire A", () => retire(tenantB, A));
    cleanup.add("retire B", () => retire(tenantB, B));
    const tag = unique("roll");
    const team = await tenantB.post("/tenancy/teams", {
      branchScopeId: str(branch.scopeId),
      seasonId: A,
      name: `U10 Boys ${tag}`,
      sportKey,
      ageGroup: "U10",
      level: "development",
      capacity: 16,
      coaches: [],
    });
    want(team, "2xx", c("upsertTeam", "tenantB"), "team in season A");
    const teamId = str(rec(team.json).id);
    cleanup.add("archive source team", () =>
      tenantB.post("/tenancy/archive/teams", { ids: [teamId] }),
    );

    const pv = want(
      await tenantB.get("/tenancy/rollover/preview", { query: { fromSeasonId: A, toSeasonId: B } }),
      "2xx",
      c("adminRolloverPreview", "tenantB"),
      "preview",
    );
    const item = list(rec(pv.json).items)
      .map(rec)
      .find((i) => i.sourceTeamId === teamId);
    expectThat(
      pv,
      item?.action === "create",
      c("adminRolloverPreview", "tenantB"),
      "the team is planned for creation",
    );
    expectThat(
      pv,
      item?.ageGroup === "U11",
      c("adminRolloverPreview", "tenantB"),
      `a year on U10 becomes U11 (got ${String(item?.ageGroup)})`,
    );
    expectThat(
      pv,
      str(item?.name).startsWith("U11 Boys"),
      c("adminRolloverPreview", "tenantB"),
      "team name shifts its U-number",
    );

    const key = randomUUID();
    const done = want(
      await tenantB.post(
        "/tenancy/rollover",
        { fromSeasonId: A, toSeasonId: B, teamIds: [teamId] },
        { idempotencyKey: key },
      ),
      "2xx",
      ctx,
      "rollover",
    );
    const created = list(rec(done.json).created).map(rec);
    expect(created, "one team created").toHaveLength(1);
    expect(created[0]?.seasonId).toBe(B);
    expect(created[0]?.ageGroup).toBe("U11");
    for (const t of created)
      cleanup.add("archive rolled team", () =>
        tenantB.post("/tenancy/archive/teams", { ids: [str(t.id)] }),
      );

    const replay = want(
      await tenantB.post(
        "/tenancy/rollover",
        { fromSeasonId: A, toSeasonId: B, teamIds: [teamId] },
        { idempotencyKey: key },
      ),
      "2xx",
      ctx,
      "same key",
    );
    expect(replay.json, "replay returns the same answer").toEqual(done.json);

    const again = want(
      await tenantB.post("/tenancy/rollover", {
        fromSeasonId: A,
        toSeasonId: B,
        teamIds: [teamId],
      }),
      "2xx",
      ctx,
      "second rollover, new key",
    );
    expectThat(
      again,
      list(rec(again.json).created).length === 0,
      ctx,
      "a team the target already has is skipped, so a repeat creates nothing",
      "wrong-status",
    );
    const inB = list(rec((await tenantB.get(`/tenancy/seasons/${B}`)).json).teams).map(
      (t) => rec(rec(t).team).name,
    );
    expect(
      inB.filter((n) => n === created[0]?.name),
      "no duplicate team in B",
    ).toHaveLength(1);
  });

  test("refusals: same season, backwards, unknown, team outside the plan", async ({
    tenantB,
    cleanup,
  }) => {
    const ctx = c("rolloverSeason", "tenantB");
    const A = str(rec((await tenantB.post("/tenancy/seasons", seasonBody(12))).json).id);
    const B = str(rec((await tenantB.post("/tenancy/seasons", seasonBody(13))).json).id);
    cleanup.add("retire A", () => retire(tenantB, A));
    cleanup.add("retire B", () => retire(tenantB, B));
    const roll = (from: string, to: string, extra: Record<string, unknown> = {}) =>
      tenantB.post("/tenancy/rollover", { fromSeasonId: from, toSeasonId: to, ...extra });
    want(await roll(A, A), 412, ctx, "season into itself");
    want(await roll(B, A), 412, ctx, "into an earlier year");
    want(await roll(A, missingId(B)), 404, ctx, "unknown target");
    want(await roll("nope", B), 400, ctx, "malformed id");
    want(
      await roll(A, B, { teamIds: ["tea_00000000000000000000000000"] }),
      400,
      ctx,
      "team not in the plan",
    );
    want(await roll(A, B, { teamIds: ["nope"] }), 400, ctx, "malformed team id");
    await tenantB.put(`/tenancy/seasons/${B}/status`, { status: "active" });
    want(await roll(A, B), 412, ctx, "target must be upcoming");
    want(
      await tenantB.get("/tenancy/rollover/preview", { query: { fromSeasonId: A, toSeasonId: A } }),
      412,
      c("adminRolloverPreview", "tenantB"),
      "preview into itself",
    );
    want(
      await tenantB.get("/tenancy/rollover/preview"),
      400,
      c("adminRolloverPreview", "tenantB"),
      "preview with no ids",
    );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("write permissions (nothing is created)", () => {
  test("only owner and admin may create seasons, windows, age rules, rollover, status", async ({
    as,
  }) => {
    const refused = minus(EDITORS);
    const sid = "sea_00000000000000000000000000";
    await denyMatrix(
      as,
      refused,
      (cl) => cl.post("/tenancy/seasons", seasonBody(0)),
      c("createSeason"),
      "create season",
    );
    await denyMatrix(
      as,
      refused,
      (cl) => cl.put(`/tenancy/seasons/${sid}/status`, { status: "active" }),
      c("updateSeasonStatus"),
      "season status",
    );
    await denyMatrix(
      as,
      refused,
      (cl) =>
        cl.post(`/tenancy/seasons/${sid}/windows`, {
          name: "w",
          opensAt: "2031-01-01T00:00:00Z",
          closesAt: "2031-02-01T00:00:00Z",
          capacity: null,
          scope: { kind: "season" },
        }),
      c("upsertRegistrationWindow"),
      "window",
    );
    await denyMatrix(
      as,
      refused,
      (cl) =>
        cl.post(`/tenancy/seasons/${sid}/age-rules`, { ageGroup: "U10", minAge: 8, maxAge: 9 }),
      c("upsertAgeRule"),
      "age rule",
    );
    await denyMatrix(
      as,
      refused,
      (cl) => cl.post("/tenancy/rollover", { fromSeasonId: sid, toSeasonId: sid }),
      c("rolloverSeason"),
      "rollover",
    );
    await denyMatrix(
      as,
      refused,
      (cl) => cl.put("/tenancy/sports/football/enabled", { enabled: true }),
      c("setSportEnabled"),
      "sport enable",
    );
    await denyMatrix(
      as,
      refused,
      (cl) => cl.put("/tenancy/sports/football/terminology", { terminology: {} }),
      c("setSportTerminology"),
      "sport terminology",
    );
    await denyMatrix(
      as,
      refused,
      (cl) => cl.post("/tenancy/scope-levels", { config: { enabled: [] }, dryRun: true }),
      c("setScopeLevels"),
      "scope levels",
    );
    await denyMatrix(
      as,
      refused,
      (cl) =>
        cl.put("/tenancy/regions/move", {
          branchId: "scp_00000000000000000000000000",
          regionId: null,
        }),
      c("moveBranchToRegion"),
      "region move",
    );
    await denyMatrix(
      as,
      refused,
      (cl) => cl.post("/tenancy/scopes", { type: "branch", parentId: null, name: "x" }),
      c("saveScopeNode"),
      "scope node",
    );
    await denyMatrix(
      as,
      refused,
      (cl) =>
        cl.post("/tenancy/branches", {
          organizationScopeId: "scp_00000000000000000000000000",
          regionId: "x",
          name: "x",
          address: "x",
          city: "x",
          sports: ["football"],
          capacity: null,
          facilities: [],
        }),
      c("upsertBranch"),
      "branch",
    );
  });

  test("only owner and admin archive teams and branches", async ({ as }) => {
    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.post("/tenancy/archive/teams", { ids: ["tea_00000000000000000000000000"] }),
      c("archiveStructure"),
      "archive",
    );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("sports", () => {
  test("list shape; toggling to the current value is a no-op; unknown sport is 400", async ({
    as,
  }) => {
    const owner = await as("owner");
    const ctx = c("setSportEnabled", "owner");
    const l = want(await owner.get("/tenancy/sports"), "2xx", c("adminSports", "owner"), "list");
    const sports = list(rec(l.json).sports).map(rec);
    expect(sports.length).toBeGreaterThan(3);
    for (const sp of sports) {
      expect(typeof sp.sportKey).toBe("string");
      expect(Array.isArray(sp.capabilities)).toBe(true);
      expect(typeof sp.enabled).toBe("boolean");
      expect(typeof rec(sp.terminology).training).toBe("string");
    }
    const enabled = sports.find((sp) => sp.enabled === true);
    expect(enabled, "Elite has an enabled sport").toBeTruthy();
    const same = want(
      await owner.put(`/tenancy/sports/${str(enabled?.sportKey)}/enabled`, { enabled: true }),
      "2xx",
      ctx,
      "enable an enabled sport",
    );
    expect(rec(same.json).enabled).toBe(true);

    want(
      await owner.put("/tenancy/sports/quidditch/enabled", { enabled: true }),
      400,
      ctx,
      "unknown sport",
    );
    want(
      await owner.put("/tenancy/sports/football/enabled", { enabled: "yes" }),
      400,
      ctx,
      "enabled as string",
    );
    want(await owner.put("/tenancy/sports/football/enabled", {}), 400, ctx, "missing enabled");
    want(
      await owner.put(
        "/tenancy/sports/football/enabled",
        { enabled: true },
        { idempotencyKey: false },
      ),
      400,
      ctx,
      "no Idempotency-Key",
    );
    want(
      await owner.put("/tenancy/sports/football/terminology", { terminology: { bogus: "x" } }),
      400,
      c("setSportTerminology", "owner"),
      "unknown term",
    );
    want(
      await owner.put("/tenancy/sports/football/terminology", { terminology: { training: " " } }),
      400,
      c("setSportTerminology", "owner"),
      "blank term",
    );
    want(
      await owner.put("/tenancy/sports/football/terminology", {
        terminology: { training: "x".repeat(200) },
      }),
      400,
      c("setSportTerminology", "owner"),
      "over-long term",
    );
    want(
      await owner.put("/tenancy/sports/quidditch/terminology", { terminology: {} }),
      400,
      c("setSportTerminology", "owner"),
      "terminology for an unknown sport",
    );
  });

  test("a sport with active enrolments cannot be disabled and stays enabled", async ({ as }) => {
    const owner = await as("owner");
    const sports = list(rec((await owner.get("/tenancy/sports")).json).sports).map(rec);
    const busy = sports.find((sp) => sp.enabled === true && Number(sp.activeEnrollments) > 0);
    test.skip(!busy, "no enabled sport with active enrolments in the seed");
    expect(typeof busy?.disableBlockedReason, "the list explains why").toBe("string");
    const r = want(
      await owner.put(`/tenancy/sports/${str(busy?.sportKey)}/enabled`, { enabled: false }),
      412,
      c("setSportEnabled", "owner"),
      "disable a busy sport",
    );
    expect(r.code).toBe("failed_precondition");
    const after = list(rec((await owner.get("/tenancy/sports")).json).sports)
      .map(rec)
      .find((sp) => sp.sportKey === busy?.sportKey);
    expect(after?.enabled, "still enabled").toBe(true);
  });

  test("enable a free sport and disable it again; terminology override is saved and cleared", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const sports = list(rec((await owner.get("/tenancy/sports")).json).sports).map(rec);
    const free = sports.find((sp) => sp.enabled === false);
    test.skip(!free, "every registry sport is already enabled");
    const key = str(free?.sportKey);
    cleanup.add("disable again", () =>
      owner.put(`/tenancy/sports/${key}/enabled`, { enabled: false }),
    );
    cleanup.add("clear terminology", () =>
      owner.put(`/tenancy/sports/${key}/terminology`, { terminology: {} }),
    );
    const on = want(
      await owner.put(`/tenancy/sports/${key}/enabled`, { enabled: true }),
      "2xx",
      c("setSportEnabled", "owner"),
      "enable",
    );
    expect(rec(on.json).enabled).toBe(true);
    const label = unique("drill");
    const t = want(
      await owner.put(`/tenancy/sports/${key}/terminology`, { terminology: { training: label } }),
      "2xx",
      c("setSportTerminology", "owner"),
      "override",
    );
    expect(rec(rec(t.json).terminology).training).toBe(label);
    let after = list(rec((await owner.get("/tenancy/sports")).json).sports)
      .map(rec)
      .find((sp) => sp.sportKey === key);
    expect(rec(after?.terminology).training, "the list shows the override").toBe(label);
    expect(rec(after?.overrides).training).toBe(label);
    expect(after?.enabled).toBe(true);
    await owner.put(`/tenancy/sports/${key}/terminology`, { terminology: {} });
    after = list(rec((await owner.get("/tenancy/sports")).json).sports)
      .map(rec)
      .find((sp) => sp.sportKey === key);
    expect(rec(after?.terminology).training, "{} restores the registry wording").toBe(
      rec(after?.defaults).training,
    );
    await owner.put(`/tenancy/sports/${key}/enabled`, { enabled: false });
    const off = list(rec((await owner.get("/tenancy/sports")).json).sports)
      .map(rec)
      .find((sp) => sp.sportKey === key);
    expect(off?.enabled).toBe(false);
  });

  test("tenant B's sports are its own", async ({ as, tenantB, cleanup }) => {
    const owner = await as("owner");
    const aSports = list(rec((await owner.get("/tenancy/sports")).json).sports).map(rec);
    const bBefore = list(rec((await tenantB.get("/tenancy/sports")).json).sports).map(rec);
    const free = bBefore.find(
      (sp) =>
        sp.enabled === false && aSports.find((a) => a.sportKey === sp.sportKey)?.enabled === false,
    );
    test.skip(!free, "no sport that is disabled in both academies");
    const key = str(free?.sportKey);
    cleanup.add("disable in B", () =>
      tenantB.put(`/tenancy/sports/${key}/enabled`, { enabled: false }),
    );
    want(
      await tenantB.put(`/tenancy/sports/${key}/enabled`, { enabled: true }),
      "2xx",
      c("setSportEnabled", "tenantB"),
      "enable in B",
    );
    const aAfter = list(rec((await owner.get("/tenancy/sports")).json).sports)
      .map(rec)
      .find((sp) => sp.sportKey === key);
    expectThat(
      await owner.get("/tenancy/sports"),
      aAfter?.enabled === false,
      { ...c("adminSports", "owner"), severity: "isolation" },
      "enabling a sport in B changed A",
      "isolation",
    );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("branches and teams (Elite, archived after)", () => {
  async function seedBranchInputs(owner: ApiClient) {
    const s = await structureOf(owner);
    const org = rec(defaultOrg(s)?.organization);
    const model = branchesOf(s)[0];
    return {
      org: str(org.scopeId),
      regionId: str(model?.regionId),
      sports: list(model?.sports).map(str),
    };
  }

  test("branch: create -> read in structure -> edit -> validation -> archive", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("upsertBranch", "owner");
    const owner = await as("owner");
    const base = await seedBranchInputs(owner);
    const body = (over: Record<string, unknown> = {}) => ({
      organizationScopeId: base.org,
      regionId: base.regionId,
      name: unique("branch"),
      address: "1 Test Street",
      city: "Dubai",
      sports: base.sports.slice(0, 1),
      capacity: 120,
      facilities: ["Pitch"],
      ...over,
    });
    const b0 = body();
    const created = await owner.post("/tenancy/branches", b0);
    test.skip(isPlanCap(created), `plan limit reached: ${created.message}`);
    want(created, "2xx", ctx, "create branch");
    const b = rec(created.json);
    const id = str(b.scopeId);
    cleanup.add("archive branch", () => owner.post("/tenancy/archive/branches", { ids: [id] }));
    expectThat(
      created,
      id.startsWith("scp_") && b.name === b0.name && b.city === "Dubai",
      ctx,
      "branch echoes",
    );
    expectThat(
      created,
      b.capacity === 120 && list(b.facilities).length === 1,
      ctx,
      "capacity and facilities",
    );

    expect(
      branchesOf(await structureOf(owner)).map((x) => str(x.scopeId)),
      "visible in the tree",
    ).toContain(id);
    const edit = want(
      await owner.post("/tenancy/branches", {
        ...b0,
        scopeId: id,
        city: "Sharjah",
        capacity: null,
      }),
      "2xx",
      ctx,
      "edit",
    );
    expect(rec(edit.json).scopeId, "same branch").toBe(id);
    expect(rec(edit.json).city).toBe("Sharjah");
    expect(rec(edit.json).capacity).toBeNull();
    expect(branchesOf(await structureOf(owner)).filter((x) => x.scopeId === id)).toHaveLength(1);

    const bad: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["empty name", body({ name: " " }), 400],
      ["61-char name", body({ name: "n".repeat(61) }), 400],
      ["duplicate name in the organization", body({ name: b0.name.toUpperCase() }), 400],
      ["no city", body({ city: "" }), 400],
      ["no sports", body({ sports: [] }), 400],
      ["unknown sport", body({ sports: ["quidditch"] }), 400],
      ["the same sport twice", body({ sports: [base.sports[0], base.sports[0]] }), 400],
      ["capacity 0", body({ capacity: 0 }), 400],
      ["capacity -5", body({ capacity: -5 }), 400],
      // A blank facility is trimmed away, not refused (services/platform/tenancy/console-rules.test.ts).
      ["unknown region", body({ regionId: "reg_nope" }), 400],
      ["unknown organization", body({ organizationScopeId: missingId(base.org) }), 400],
      ["edit of an unknown branch", body({ scopeId: missingId(id) }), 404],
      ["edit with a malformed id", body({ scopeId: "nope" }), 400],
    ];
    for (const [what, payload, status] of bad) {
      const r = await owner.post("/tenancy/branches", payload);
      if (r.ok)
        cleanup.add("archive stray branch", () =>
          owner.post("/tenancy/archive/branches", { ids: [str(rec(r.json).scopeId)] }),
        );
      want(r, status, { ...ctx, request: { body: payload } }, what);
    }
    want(
      await owner.post("/tenancy/branches", body(), { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );

    const arch = want(
      await owner.post("/tenancy/archive/branches", { ids: [id] }),
      "2xx",
      c("archiveStructure", "owner"),
      "archive",
    );
    expect(list(rec(arch.json).archived)).toEqual([id]);
    expect(list(rec(arch.json).failed)).toHaveLength(0);
    const twice = want(
      await owner.post("/tenancy/archive/branches", { ids: [id] }),
      "2xx",
      c("archiveStructure", "owner"),
      "archive again",
    );
    expect(list(rec(twice.json).archived), "archiving an archived branch succeeds").toEqual([id]);
  });

  test("team: create -> detail -> list -> rename/edit -> coaches -> archive; branch with a live team refuses to archive", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("upsertTeam", "owner");
    const owner = await as("owner");
    const base = await seedBranchInputs(owner);
    const bres = await owner.post("/tenancy/branches", {
      organizationScopeId: base.org,
      regionId: base.regionId,
      name: unique("branch"),
      address: "2 Test Street",
      city: "Dubai",
      sports: base.sports.slice(0, 1),
      capacity: null,
      facilities: [],
    });
    test.skip(isPlanCap(bres), `plan limit reached: ${bres.message}`);
    want(bres, "2xx", c("upsertBranch", "owner"), "branch for the team");
    const branchId = str(rec(bres.json).scopeId);
    cleanup.add("archive branch", () =>
      owner.post("/tenancy/archive/branches", { ids: [branchId] }),
    );
    const sportKey = base.sports[0] ?? "football";

    const body = (over: Record<string, unknown> = {}) => ({
      branchScopeId: branchId,
      seasonId: null,
      name: unique("team"),
      sportKey,
      ageGroup: "U12",
      level: "development",
      capacity: 18,
      coaches: [],
      ...over,
    });
    const t0 = body();
    const key = randomUUID();
    const created = want(
      await owner.post("/tenancy/teams", t0, { idempotencyKey: key }),
      "2xx",
      ctx,
      "create team",
    );
    const t = rec(created.json);
    const teamId = str(t.id);
    cleanup.add("archive team", () => owner.post("/tenancy/archive/teams", { ids: [teamId] }));
    expectThat(created, teamId.startsWith("tea_"), ctx, "team id is public");
    expectThat(
      created,
      str(t.scopeId).startsWith("scp_") && str(t.scopePath).length > 0,
      ctx,
      "a team is a scope node",
    );
    expectThat(
      created,
      t.status === "active" && t.capacity === 18 && t.ageGroup === "U12",
      ctx,
      "fields echo",
    );
    expectThat(created, t.branchScopeId === branchId, ctx, "belongs to the branch");

    const replay = want(
      await owner.post("/tenancy/teams", t0, { idempotencyKey: key }),
      "2xx",
      ctx,
      "replay",
    );
    expect(rec(replay.json).id, "same key, same team").toBe(teamId);
    const rows = () => owner.get("/tenancy/teams").then((r) => list(rec(r.json).teams).map(rec));
    expect(
      (await rows()).filter((x) => rec(x.team).name === t0.name),
      "one team of that name",
    ).toHaveLength(1);

    const detail = want(
      await owner.get(`/tenancy/teams/${teamId}`),
      "2xx",
      c("teamDetail", "owner"),
      "detail",
    );
    expect(rec(rec(detail.json).team).id).toBe(teamId);
    expect(rec(detail.json).canManage).toBe(true);
    expect(list(rec(detail.json).coaches)).toHaveLength(0);

    const edit = want(
      await owner.post("/tenancy/teams", {
        ...t0,
        teamId,
        name: `${t0.name}-b`,
        capacity: 22,
        level: "advanced",
      }),
      "2xx",
      ctx,
      "rename + capacity + level",
    );
    expect(rec(edit.json).id, "edit keeps the id").toBe(teamId);
    expect(rec(edit.json).name).toBe(`${t0.name}-b`);
    expect(rec(edit.json).capacity).toBe(22);
    expect(rec(edit.json).level).toBe("advanced");
    expect((await rows()).filter((x) => rec(x.team).id === teamId)).toHaveLength(1);

    const staff = list(rec((await owner.get("/tenancy/staff")).json).staff).map((s) =>
      rec(rec(s).staff),
    );
    if (staff.length >= 2) {
      const withCoaches = want(
        await owner.post("/tenancy/teams", {
          ...t0,
          teamId,
          name: `${t0.name}-b`,
          coaches: [
            { staffId: str(staff[0]?.id), role: "head_coach" },
            { staffId: str(staff[1]?.id), role: "assistant" },
          ],
        }),
        "2xx",
        ctx,
        "assign head coach + assistant",
      );
      expect(withCoaches.ok).toBe(true);
      const cd = list(rec((await owner.get(`/tenancy/teams/${teamId}`)).json).coaches).map(rec);
      expect(cd.map((x) => x.role).sort(), "both coaches visible").toEqual([
        "assistant",
        "head_coach",
      ]);
      want(
        await owner.post("/tenancy/teams", {
          ...t0,
          teamId,
          coaches: [
            { staffId: str(staff[0]?.id), role: "head_coach" },
            { staffId: str(staff[1]?.id), role: "head_coach" },
          ],
        }),
        400,
        ctx,
        "two head coaches",
      );
    }

    const bad: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["unknown sport", body({ sportKey: "quidditch" }), 400],
      ["unknown level", body({ level: "legendary" }), 400],
      ["empty age group", body({ ageGroup: "  " }), 400],
      [
        "coach not on the staff list",
        body({ coaches: [{ staffId: "stf_00000000000000000000000000", role: "head_coach" }] }),
        400,
      ],
      ["unknown branch", body({ branchScopeId: missingId(branchId) }), 404],
      ["malformed branch id", body({ branchScopeId: "nope" }), 400],
      ["unknown season", body({ seasonId: "sea_00000000000000000000000000" }), 404],
      ["unknown team id", body({ teamId: "tea_00000000000000000000000000" }), 404],
      ["negative capacity", body({ capacity: -4 }), 400],
      ["fractional capacity", body({ capacity: 10.5 }), 400],
      ["capacity as string", body({ capacity: "many" }), 400],
      ["empty name", body({ name: " " }), 400],
    ];
    for (const [what, payload, status] of bad) {
      const r = await owner.post("/tenancy/teams", payload);
      if (r.ok)
        cleanup.add("archive stray team", () =>
          owner.post("/tenancy/archive/teams", { ids: [str(rec(r.json).id)] }),
        );
      want(r, status, { ...ctx, request: { body: payload } }, what);
    }
    want(
      await owner.post("/tenancy/teams", body(), { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );

    const br = want(
      await owner.post("/tenancy/archive/branches", { ids: [branchId] }),
      "2xx",
      c("archiveStructure", "owner"),
      "archive branch with a live team",
    );
    const failed = list(rec(br.json).failed).map(rec);
    expectThat(
      br,
      failed.length === 1 && failed[0]?.id === branchId && str(failed[0]?.reason).length > 0,
      c("archiveStructure", "owner"),
      "a branch with an active team is refused with a reason",
      "wrong-status",
    );
    expect(list(rec(br.json).archived)).toHaveLength(0);

    const at = want(
      await owner.post("/tenancy/archive/teams", { ids: [teamId, teamId] }),
      "2xx",
      c("archiveStructure", "owner"),
      "archive team (duplicate id in the call)",
    );
    expect(list(rec(at.json).archived)).toEqual([teamId]);
    const again = want(
      await owner.post("/tenancy/archive/teams", { ids: [teamId] }),
      "2xx",
      c("archiveStructure", "owner"),
      "archive team again",
    );
    expect(list(rec(again.json).archived)).toEqual([teamId]);
    expect(
      (await rows()).find((x) => rec(x.team).id === teamId)?.team,
      "archived team stays listed as archived",
    ).toMatchObject({ status: "archived" });
    const ba = want(
      await owner.post("/tenancy/archive/branches", { ids: [branchId] }),
      "2xx",
      c("archiveStructure", "owner"),
      "archive branch once the team is archived",
    );
    expect(list(rec(ba.json).archived)).toEqual([branchId]);
  });

  test("archive validation: resource, empty, oversize, unknown ids", async ({ as }) => {
    const ctx = c("archiveStructure", "owner");
    const owner = await as("owner");
    want(
      await owner.post("/tenancy/archive/athletes", { ids: ["x"] }),
      400,
      ctx,
      "resource not archivable here",
    );
    want(await owner.post("/tenancy/archive/teams", { ids: [] }), 400, ctx, "no ids");
    want(
      await owner.post("/tenancy/archive/teams", {
        ids: Array.from({ length: 201 }, (_, i) => `tea_${i}`),
      }),
      400,
      ctx,
      "201 ids",
    );
    want(await owner.post("/tenancy/archive/teams", {}), "4xx", ctx, "no ids field");
    want(
      await owner.post("/tenancy/archive/teams", { ids: ["x"] }, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    const r = want(
      await owner.post("/tenancy/archive/teams", {
        ids: ["tea_00000000000000000000000000", "nope"],
      }),
      "2xx",
      ctx,
      "unknown ids are reported per id",
    );
    expect(list(rec(r.json).archived)).toHaveLength(0);
    expect(list(rec(r.json).failed)).toHaveLength(2);
  });

  test("team role matrix: owner and admin create; finance, coach, front desk, medical, guardian, athlete are refused", async ({
    as,
  }) => {
    const owner = await as("owner");
    const base = await seedBranchInputs(owner);
    const branch = str(branchesOf(await structureOf(owner))[0]?.scopeId);
    await denyMatrix(
      as,
      minus([...EDITORS, "branchManager"]),
      (cl) =>
        cl.post("/tenancy/teams", {
          branchScopeId: branch,
          seasonId: null,
          name: unique("denied"),
          sportKey: base.sports[0] ?? "football",
          ageGroup: "U12",
          level: "development",
          capacity: 10,
          coaches: [],
        }),
      c("upsertTeam"),
      "create team",
    );
    const teams = list(rec((await owner.get("/tenancy/teams")).json).teams).map((x) =>
      str(rec(rec(x).team).name),
    );
    expect(
      teams.filter((n) => n.startsWith("e2e-denied")),
      "no team was created by a refused call",
    ).toHaveLength(0);
  });

  test("a coach reads his own team, not another coach's; guardians see neither", async ({ as }) => {
    const coach = await as("coach");
    const mine = want(
      await coach.get("/tenancy/my-teams"),
      "2xx",
      c("myTeams", "coach"),
      "my teams",
    );
    const myIds = list(rec(mine.json).teams).map((x) => str(rec(rec(x).team).id));
    expect(myIds.length, "the demo coach coaches teams").toBeGreaterThan(0);
    want(
      await coach.get(`/tenancy/teams/${myIds[0]}`),
      "2xx",
      c("teamDetail", "coach"),
      "own team",
    );

    const owner = await as("owner");
    const all = list(rec((await owner.get("/tenancy/teams")).json).teams).map((x) =>
      str(rec(rec(x).team).id),
    );
    const other = all.find((id) => !myIds.includes(id));
    test.skip(!other, "every team is this coach's");
    want(
      await coach.get(`/tenancy/teams/${other}`),
      404,
      { ...c("teamDetail", "coach"), severity: "isolation" },
      "a team outside the coach's reach",
    );
    want(
      await (await as("guardian")).get(`/tenancy/teams/${myIds[0]}`),
      [403, 404],
      c("teamDetail", "guardian"),
      "guardian reads a team",
    );
    want(await coach.get("/tenancy/teams/nope"), 400, c("teamDetail", "coach"), "malformed id");
    want(
      await coach.get(`/tenancy/teams/${missingId(myIds[0] ?? "")}`),
      404,
      c("teamDetail", "coach"),
      "unknown team",
    );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("scope tree and regions", () => {
  test("scope-levels dry run previews without changing anything; invalid config is 4xx", async ({
    as,
  }) => {
    const ctx = c("setScopeLevels", "owner");
    const owner = await as("owner");
    const snap = rec((await owner.get("/tenancy/context")).json);
    const config = rec(snap.scopeConfig);
    const before = JSON.stringify(snap.scopes);
    const r = want(
      await owner.post("/tenancy/scope-levels", {
        config: { enabled: list(config.enabled) },
        dryRun: true,
      }),
      "2xx",
      ctx,
      "dry run with the current levels",
    );
    expect(rec(r.json).applied, "a dry run applies nothing").toBe(false);
    expect(rec(r.json)).toHaveProperty("preview");
    expect(
      JSON.stringify(rec((await owner.get("/tenancy/context")).json).scopes),
      "tree unchanged",
    ).toBe(before);
    for (const body of [
      { config: { enabled: ["galaxy"] }, dryRun: true },
      { config: { enabled: "region" }, dryRun: true },
      { config: {}, dryRun: true },
      { dryRun: true },
      { config: { enabled: [] } },
    ])
      want(
        await owner.post("/tenancy/scope-levels", body),
        "4xx",
        { ...ctx, request: { body } },
        `bad config ${JSON.stringify(body).slice(0, 50)}`,
      );
  });

  test("scope node validation: name, type, parent, id", async ({ as }) => {
    const ctx = c("saveScopeNode", "owner");
    const owner = await as("owner");
    const root = list(rec((await owner.get("/tenancy/context")).json).scopes)
      .map(rec)
      .find((n) => n.parentId === null || n.parentId === undefined);
    const rootId = str(root?.id);
    for (const [what, body, status] of [
      ["empty name", { type: "branch", parentId: rootId, name: " " }, 400],
      ["81-char name", { type: "branch", parentId: rootId, name: "n".repeat(81) }, 400],
      ["unknown parent", { type: "branch", parentId: missingId(rootId), name: unique("n") }, 404],
      ["malformed parent", { type: "branch", parentId: "nope", name: unique("n") }, 400],
      [
        "unknown id",
        { id: missingId(rootId), type: "branch", parentId: null, name: unique("n") },
        404,
      ],
      [
        "type that is not a level",
        { type: "galaxy", parentId: rootId, name: unique("n") },
        [400, 412],
      ],
      [
        "changing a node's type",
        { id: rootId, type: "team", parentId: null, name: "x" },
        [400, 412],
      ],
      ["missing type", { parentId: rootId, name: unique("n") }, 400],
    ] as const) {
      const r = await owner.post("/tenancy/scopes", body);
      want(r, status, { ...ctx, request: { body } }, what);
    }
    const ctxNodes = list(rec((await owner.get("/tenancy/context")).json).scopes).map((n) =>
      str(rec(n).name),
    );
    expect(
      ctxNodes.filter((n) => n.startsWith("e2e-")),
      "no scope node was made by rejected calls",
    ).toHaveLength(0);
  });

  test("regions board: shape; moving a branch needs a real region; archive refuses a region with branches", async ({
    as,
  }) => {
    const owner = await as("owner");
    const board = rec((await owner.get("/tenancy/regions")).json);
    expect(typeof board.levelEnabled).toBe("boolean");
    expect(Array.isArray(board.regions) && Array.isArray(board.unassigned)).toBe(true);
    const branch = branchesOf(await structureOf(owner))[0];
    want(
      await owner.put("/tenancy/regions/move", {
        branchId: str(branch?.scopeId),
        regionId: "scp_00000000000000000000000000",
      }),
      404,
      c("moveBranchToRegion", "owner"),
      "move under an unknown region",
    );
    want(
      await owner.put("/tenancy/regions/move", {
        branchId: "scp_00000000000000000000000000",
        regionId: null,
      }),
      404,
      c("moveBranchToRegion", "owner"),
      "move an unknown branch",
    );
    want(
      await owner.put("/tenancy/regions/move", { branchId: "nope", regionId: null }),
      400,
      c("moveBranchToRegion", "owner"),
      "malformed branch id",
    );
    want(
      await owner.put("/tenancy/regions/scp_00000000000000000000000000/archive"),
      404,
      c("archiveRegion", "owner"),
      "archive unknown region",
    );
    want(
      await owner.put("/tenancy/regions/nope/archive"),
      400,
      c("archiveRegion", "owner"),
      "archive malformed id",
    );
    const populated = list(board.regions)
      .map(rec)
      .find((r) => Number(r.branchCount) > 0 && rec(r.node).status !== "archived");
    if (populated) {
      const r = want(
        await owner.put(`/tenancy/regions/${str(rec(populated.node).id)}/archive`),
        412,
        c("archiveRegion", "owner"),
        "archive a region that still has branches",
      );
      expect(r.code).toBe("failed_precondition");
    }
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("account and business entities", () => {
  test("role matrix: owner and admin read; the rest are refused", async ({ as }) => {
    for (const [path, endpoint] of [
      ["/account", "account"],
      ["/account/academies", "accountAcademies"],
      ["/account/entities", "businessEntities"],
    ] as const)
      await roleMatrix(as, EDITORS, (cl) => cl.get(path), c(endpoint), `GET ${path}`);
  });

  test("account: shape, rename, restore; invalid names", async ({ as, cleanup }) => {
    const ctx = c("renameAccount", "owner");
    const owner = await as("owner");
    const a = want(await owner.get("/account"), "2xx", c("account", "owner"), "account");
    const acc = rec(a.json);
    expect(str(acc.id)).toBeTruthy();
    const tenantId = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    expect(list(acc.tenantIds), "the account includes the active academy").toContain(tenantId);
    const academies = list(rec((await owner.get("/account/academies")).json).academies).map(rec);
    expect(academies.length).toBeGreaterThan(0);

    const original = str(acc.name);
    cleanup.add("restore account name", () => owner.patch("/account", { name: original }));
    const name = unique("account");
    const renamed = want(await owner.patch("/account", { name }), "2xx", ctx, "rename");
    expect(rec(renamed.json).name).toBe(name);
    expect(rec((await owner.get("/account")).json).name, "visible on read").toBe(name);
    const key = randomUUID();
    const one = await owner.patch("/account", { name: `${name}-2` }, { idempotencyKey: key });
    const two = await owner.patch("/account", { name: `${name}-3` }, { idempotencyKey: key });
    expect(two.json, "same key replays").toEqual(one.json);
    for (const body of [{ name: "" }, { name: "   " }, { name: "n".repeat(121) }, {}, { name: 7 }])
      want(await owner.patch("/account", body), 400, { ...ctx, request: { body } }, "invalid name");
    want(
      await owner.patch("/account", { name: "x" }, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.patch("/account", { name: "hijack" }),
      ctx,
      "rename",
    );
    expect(rec((await owner.get("/account")).json).name).not.toBe("hijack");
  });

  test("business entity: create -> list -> edit -> archive/restore; validation; role matrix", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("createBusinessEntity", "owner");
    const owner = await as("owner");
    const body = (over: Record<string, unknown> = {}) => ({
      legalName: unique("entity"),
      country: "AE",
      type: "company",
      vatNumber: "100123456700003",
      crNumber: null,
      address: "1 Test Street, Dubai",
      ...over,
    });
    const e0 = body();
    const key = randomUUID();
    const created = want(
      await owner.post("/account/entities", e0, { idempotencyKey: key }),
      "2xx",
      ctx,
      "create",
    );
    const e = rec(created.json);
    const id = str(e.id);
    cleanup.add("archive entity", () =>
      owner.put(`/account/entities/${id}/status`, { status: "archived" }),
    );
    expectThat(
      created,
      id !== "" && e.legalName === e0.legalName && e.status === "active",
      ctx,
      "entity echoes, starts active",
    );
    expectThat(
      created,
      e.country === "AE" && e.type === "company" && e.crNumber === null,
      ctx,
      "country / type / crNumber",
    );

    const replay = await owner.post("/account/entities", e0, { idempotencyKey: key });
    expect(rec(replay.json).id, "same key, same entity").toBe(id);
    const listed = () =>
      owner.get("/account/entities").then((r) => list(rec(r.json).entities).map(rec));
    expect(
      (await listed()).filter((x) => x.legalName === e0.legalName),
      "one entity",
    ).toHaveLength(1);

    const upd = want(
      await owner.patch(`/account/entities/${id}`, {
        patch: { legalName: `${e0.legalName}-b`, address: "2 Test Street" },
      }),
      "2xx",
      c("updateBusinessEntity", "owner"),
      "edit",
    );
    expect(rec(upd.json).legalName).toBe(`${e0.legalName}-b`);
    expect(rec(upd.json).vatNumber, "untouched fields stay").toBe(e0.vatNumber);

    const arch = want(
      await owner.put(`/account/entities/${id}/status`, { status: "archived" }),
      "2xx",
      c("setBusinessEntityStatus", "owner"),
      "archive",
    );
    expect(rec(arch.json).status).toBe("archived");
    const arch2 = want(
      await owner.put(`/account/entities/${id}/status`, { status: "archived" }),
      "2xx",
      c("setBusinessEntityStatus", "owner"),
      "archive twice is a no-op",
    );
    expect(arch2.json).toEqual(arch.json);
    expect(
      (await listed()).find((x) => x.id === id)?.status,
      "archived entities stay in the list",
    ).toBe("archived");
    const back = want(
      await owner.put(`/account/entities/${id}/status`, { status: "active" }),
      "2xx",
      c("setBusinessEntityStatus", "owner"),
      "restore",
    );
    expect(rec(back.json).status).toBe("active");

    const bad: [string, Record<string, unknown>][] = [
      ["empty legal name", body({ legalName: " " })],
      ["country in lower case", body({ country: "ae" })],
      ["country with 3 letters", body({ country: "ARE" })],
      ["country that is not a country", body({ country: "ZZ1" })],
      ["unknown type", body({ type: "llc" })],
      ["address as number", body({ address: 12 })],
      ["missing address", { ...body(), address: undefined }],
    ];
    for (const [what, payload] of bad) {
      const r = await owner.post("/account/entities", payload);
      if (r.ok)
        cleanup.add("archive stray entity", () =>
          owner.put(`/account/entities/${str(rec(r.json).id)}/status`, { status: "archived" }),
        );
      want(r, 400, { ...ctx, request: { body: payload } }, what);
    }
    const pbad: [string, Record<string, unknown>][] = [
      ["country 'xx'", { country: "xx" }],
      ["unknown type", { type: "llc" }],
      ["unknown status", { status: "deleted" }],
      ["empty legal name", { legalName: "" }],
    ];
    for (const [what, patch] of pbad)
      want(
        await owner.patch(`/account/entities/${id}`, { patch }),
        400,
        { ...c("updateBusinessEntity", "owner"), request: { body: { patch } } },
        `patch: ${what}`,
      );
    expect(
      rec((await listed()).find((x) => x.id === id)).legalName,
      "rejected patches changed nothing",
    ).toBe(`${e0.legalName}-b`);
    want(
      await owner.patch(`/account/entities/${missingId(id)}`, { patch: { address: "x" } }),
      404,
      c("updateBusinessEntity", "owner"),
      "unknown entity",
    );
    want(
      await owner.put(`/account/entities/${missingId(id)}/status`, { status: "archived" }),
      404,
      c("setBusinessEntityStatus", "owner"),
      "unknown entity status",
    );
    want(
      await owner.put(`/account/entities/${id}/status`, { status: "gone" }),
      400,
      c("setBusinessEntityStatus", "owner"),
      "unknown status",
    );

    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.post("/account/entities", body()),
      ctx,
      "create entity",
    );
    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.patch(`/account/entities/${id}`, { patch: { address: "hijack" } }),
      c("updateBusinessEntity"),
      "edit entity",
    );
    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.put(`/account/entities/${id}/status`, { status: "archived" }),
      c("setBusinessEntityStatus"),
      "archive entity",
    );
    expect(
      rec((await listed()).find((x) => x.id === id)).status,
      "refused calls changed nothing",
    ).toBe("active");
  });

  test("tenant B cannot read or change A's account, entities or settings", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const ctx = { ...c("businessEntities", "tenantB"), severity: "isolation" as const };
    const owner = await as("owner");
    const e = await owner.post("/account/entities", {
      legalName: unique("iso"),
      country: "AE",
      type: "company",
      vatNumber: "100123456700003",
      crNumber: null,
      address: "x",
    });
    const id = str(rec(e.json).id);
    cleanup.add("archive", () =>
      owner.put(`/account/entities/${id}/status`, { status: "archived" }),
    );
    const bList = list(rec((await tenantB.get("/account/entities")).json).entities).map((x) =>
      str(rec(x).id),
    );
    expect(bList, "B's entity list has none of A's").not.toContain(id);
    want(
      await tenantB.patch(`/account/entities/${id}`, { patch: { address: "B was here" } }),
      404,
      ctx,
      "B edits A's entity",
    );
    want(
      await tenantB.put(`/account/entities/${id}/status`, { status: "archived" }),
      404,
      ctx,
      "B archives A's entity",
    );
    expect(
      list(rec((await owner.get("/account/entities")).json).entities)
        .map(rec)
        .find((x) => x.id === id),
    ).toMatchObject({ status: "active", address: "x" });
    const a = rec((await owner.get("/account")).json);
    const b = rec((await tenantB.get("/account")).json);
    expectThat(
      await tenantB.get("/account"),
      list(b.tenantIds).every((t) => !list(a.tenantIds).includes(t)) || b.id === a.id,
      ctx,
      "B's account lists A's academy under a different account",
      "isolation",
    );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("scope settings (/settings/:key)", () => {
  test("write merges, read returns, replay is stable, B sees none of it", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const ctx = c("saveScopeSettings", "owner");
    const owner = await as("owner");
    const key = `tenant:e2e-${randomUUID().slice(0, 8)}`;
    cleanup.add("clear values", () =>
      owner.patch(`/settings/${key}`, {
        values: { name: null, tags: null, open: null, limit: null },
      }),
    );
    expect(rec((await owner.get(`/settings/${key}`)).json).values, "unsaved page is {}").toEqual(
      {},
    );

    const one = want(
      await owner.patch(`/settings/${key}`, { values: { name: "Elite", open: true } }),
      "2xx",
      ctx,
      "first save",
    );
    expect(rec(one.json).values).toEqual({ name: "Elite", open: true });
    const idem = randomUUID();
    const two = want(
      await owner.patch(
        `/settings/${key}`,
        { values: { tags: ["a", "b"], limit: 5 } },
        { idempotencyKey: idem },
      ),
      "2xx",
      ctx,
      "second save merges",
    );
    expect(rec(two.json).values).toEqual({ name: "Elite", open: true, tags: ["a", "b"], limit: 5 });
    const replay = await owner.patch(
      `/settings/${key}`,
      { values: { limit: 99 } },
      { idempotencyKey: idem },
    );
    expect(replay.json, "same key replays the earlier answer").toEqual(two.json);
    expect(
      rec(rec((await owner.get(`/settings/${key}`)).json).values).limit,
      "the replay did not write",
    ).toBe(5);

    const asB = await tenantB.get(`/settings/${key}`);
    expectThat(
      asB,
      JSON.stringify(rec(asB.json).values) === "{}",
      { ...c("scopeSettings", "tenantB"), severity: "isolation" },
      "tenant B reads A's settings page",
      "isolation",
    );
    await tenantB.patch(`/settings/${key}`, { values: { name: "B" } });
    expect(
      rec(rec((await owner.get(`/settings/${key}`)).json).values).name,
      "B's write did not touch A",
    ).toBe("Elite");
    cleanup.add("clear B", () => tenantB.patch(`/settings/${key}`, { values: { name: null } }));
  });

  test("validation: key shape, value types, size; role matrix", async ({ as }) => {
    const ctx = c("saveScopeSettings", "owner");
    const owner = await as("owner");
    for (const k of [
      "nocolon",
      "a:b:c",
      "has space:page",
      ":page",
      "tenant:",
      `tenant:${"x".repeat(65)}`,
    ])
      want(
        await owner.patch(`/settings/${encodeURIComponent(k)}`, { values: { a: 1 } }),
        400,
        { ...ctx, request: { body: { key: k } } },
        `key '${k.slice(0, 20)}'`,
      );
    want(
      await owner.get(`/settings/${encodeURIComponent("nocolon")}`),
      400,
      c("scopeSettings", "owner"),
      "read bad key",
    );
    const key = `tenant:e2e-${randomUUID().slice(0, 8)}`;
    for (const values of [
      { a: { nested: 1 } },
      { a: [1, 2] },
      // Was `{ b: new Date() }`: JSON sends a Date as an ISO string, a valid value (200).
      { a: ["ok", 2] },
      "text",
      [1],
      null,
    ])
      want(
        await owner.patch(`/settings/${key}`, { values }),
        "4xx",
        { ...ctx, request: { body: { values } } },
        `values ${JSON.stringify(values)?.slice(0, 30)}`,
      );
    const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`k${i}`, i]));
    want(await owner.patch(`/settings/${key}`, { values: many }), 400, ctx, "201 values");
    want(
      await owner.patch(`/settings/${key}`, { values: {} }, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    expect(rec((await owner.get(`/settings/${key}`)).json).values, "nothing stored").toEqual({});
    await roleMatrix(
      as,
      EDITORS,
      (cl) => cl.get(`/settings/${key}`),
      c("scopeSettings"),
      "read page",
    );
    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.patch(`/settings/${key}`, { values: { a: 1 } }),
      ctx,
      "write page",
    );
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("theme", () => {
  const theme = (over: Record<string, unknown> = {}) => ({
    logo: { light: null, dark: null },
    primary: "#1d4ed8",
    accent: null,
    radius: "md",
    fontId: null,
    defaultMode: "light",
    allowUserMode: true,
    ...over,
  });

  test("save, read back (colours stored as oklch), reset; canEdit follows the role", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const ctx = c("saveTenantTheme", "owner");
    const owner = await as("owner");
    const before = rec((await owner.get("/tenancy/theme")).json);
    const bBefore = (await tenantB.get("/tenancy/theme")).json;
    cleanup.add("restore theme", () =>
      owner.patch("/tenancy/theme", { theme: before.theme ?? null }),
    );
    expect(before.canEdit).toBe(true);
    expect(rec((await (await as("coach")).get("/tenancy/theme")).json).canEdit).toBe(false);
    expect(rec((await (await as("admin")).get("/tenancy/theme")).json).canEdit).toBe(true);

    const saved = want(await owner.patch("/tenancy/theme", { theme: theme() }), "2xx", ctx, "save");
    const t = rec(rec(saved.json).theme);
    expectThat(
      saved,
      str(t.primary).startsWith("oklch("),
      ctx,
      `primary is stored as oklch (got ${str(t.primary)})`,
    );
    expectThat(saved, t.radius === "md" && t.defaultMode === "light", ctx, "radius and mode echo");
    expect(rec(rec((await owner.get("/tenancy/theme")).json).theme).radius).toBe("md");
    const key = randomUUID();
    const a = await owner.patch(
      "/tenancy/theme",
      { theme: theme({ radius: "lg" }) },
      { idempotencyKey: key },
    );
    const b = await owner.patch(
      "/tenancy/theme",
      { theme: theme({ radius: "sm" }) },
      { idempotencyKey: key },
    );
    expect(b.json, "replay").toEqual(a.json);
    const reset = want(
      await owner.patch("/tenancy/theme", { theme: null }),
      "2xx",
      ctx,
      "reset to the defaults",
    );
    expect(rec(reset.json).theme).toBeNull();
    expect((await tenantB.get("/tenancy/theme")).json, "tenant B's theme never moved").toEqual(
      bBefore,
    );
  });

  test("validation: radius, mode, shape; refused for non-editors", async ({ as }) => {
    const ctx = c("saveTenantTheme", "owner");
    const owner = await as("owner");
    const before = (await owner.get("/tenancy/theme")).json;
    for (const [what, body] of [
      ["radius huge", { theme: theme({ radius: "huge" }) }],
      ["mode sepia", { theme: theme({ defaultMode: "sepia" }) }],
      ["theme as string", { theme: "dark" }],
      ["allowUserMode as string", { theme: theme({ allowUserMode: "yes" }) }],
      ["colour that is not a colour", { theme: theme({ primary: "not-a-colour" }) }],
      ["unknown font", { theme: theme({ fontId: "Comic-Sans-9000" }) }],
    ] as const)
      want(await owner.patch("/tenancy/theme", body), 400, { ...ctx, request: { body } }, what);
    want(
      await owner.patch("/tenancy/theme", { theme: theme() }, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    expect((await owner.get("/tenancy/theme")).json, "rejected saves changed nothing").toEqual(
      before,
    );
    await denyMatrix(
      as,
      minus(EDITORS),
      (cl) => cl.patch("/tenancy/theme", { theme: theme() }),
      ctx,
      "save theme",
    );
    expect((await owner.get("/tenancy/theme")).json).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("plan", () => {
  test("choosing a plan: only the owner; unknown plan 400; Enterprise needs sales", async ({
    as,
  }) => {
    const ctx = c("choosePlan", "owner");
    const owner = await as("owner");
    const before = (await owner.get("/tenancy/plan")).json;
    want(await owner.post("/tenancy/plan/choose", { plan: "platinum" }), 400, ctx, "unknown plan");
    want(await owner.post("/tenancy/plan/choose", {}), "4xx", ctx, "no plan");
    want(
      await owner.post("/tenancy/plan/choose", { plan: "enterprise" }),
      412,
      ctx,
      "enterprise is arranged with sales",
    );
    want(
      await owner.post("/tenancy/plan/choose", { plan: "pro" }, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    await denyMatrix(
      as,
      minus(["owner"]),
      (cl) => cl.post("/tenancy/plan/choose", { plan: "pro" }),
      ctx,
      "choose plan",
    );
    expect((await owner.get("/tenancy/plan")).json, "the plan did not change").toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("public: workspace address check", () => {
  test("taken, reserved/invalid and free addresses", async ({ anon, as }) => {
    const ctx = c("workspaceSlugAvailability", "anon");
    const me = rec((await (await as("owner")).get("/identity/me")).json);
    const elite = rec(
      list(me.memberships)
        .map((m) => rec(rec(m).tenant))
        .find((t) => t.name === "Elite Sports Academy"),
    );
    const taken = want(
      await anon.get("/signup/slug-availability", { query: { slug: str(elite.slug) } }),
      "2xx",
      ctx,
      "Elite's own slug",
    );
    expect(rec(taken.json).available).toBe(false);
    expect(rec(taken.json).reason).toBe("taken");
    const free = want(
      await anon.get("/signup/slug-availability", {
        query: { slug: `e2e-${randomUUID().slice(0, 10)}` },
      }),
      "2xx",
      ctx,
      "a fresh slug",
    );
    expect(rec(free.json).available).toBe(true);
    const bad = want(
      await anon.get("/signup/slug-availability", { query: { slug: "!!not valid!!" } }),
      "2xx",
      ctx,
      "invalid slug",
    );
    expect(rec(bad.json).available).toBe(false);
    expect(["invalid", "reserved"]).toContain(str(rec(bad.json).reason));
    want(await anon.get("/signup/slug-availability"), 400, ctx, "no slug");
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("structure service /admin/* (the second implementation of seasons and windows)", () => {
  test("read access matches /tenancy/*: members without structure.view are refused", async ({
    as,
  }) => {
    for (const [path, endpoint] of [
      ["/admin/structure", "adminStructure"],
      ["/admin/seasons", "adminSeasons"],
    ] as const)
      await denyMatrix(
        as,
        NO_VIEW,
        (cl) => cl.get(path),
        { service: "structure", endpoint, severity: "isolation" },
        `GET ${path} (GET /tenancy${path.slice(6)} requires structure.view)`,
      );
  });

  test("create season: the Idempotency-Key header is honoured; overlap and bad dates are 400", async ({
    tenantB,
    cleanup,
  }) => {
    const ctx = { service: "structure", endpoint: "createSeason", persona: "tenantB" };
    const org = str(rec(defaultOrg(await structureOf(tenantB))?.organization).scopeId);
    const body = { ...seasonBody(14), organizationScopeId: org };
    const retireAdmin = async (id: string) => {
      for (const st of ["active", "closed", "archived"])
        await tenantB.post(`/admin/seasons/${id}/status`, { status: st });
    };
    const viaHeader = await tenantB.post("/admin/seasons", body);
    if (viaHeader.ok) cleanup.add("retire (admin)", () => retireAdmin(str(rec(viaHeader.json).id)));
    want(
      viaHeader,
      "2xx",
      ctx,
      "POST /admin/seasons with the Idempotency-Key header only (other write endpoints take the header)",
    );

    const key = randomUUID();
    const withBody = await tenantB.post("/admin/seasons", {
      ...seasonBody(15),
      organizationScopeId: org,
      idempotencyKey: key,
    });
    if (withBody.ok) cleanup.add("retire (admin)", () => retireAdmin(str(rec(withBody.json).id)));
    want(withBody, "2xx", ctx, "create with the key in the body");
    const id = str(rec(withBody.json).id);
    const replay = await tenantB.post("/admin/seasons", {
      ...seasonBody(15),
      organizationScopeId: org,
      idempotencyKey: key,
    });
    expect(rec(replay.json).id, "same key, same season").toBe(id);

    const dup = await tenantB.post("/admin/seasons", {
      ...seasonBody(15, { name: unique("overlap") }),
      organizationScopeId: org,
      idempotencyKey: randomUUID(),
    });
    if (dup.ok) cleanup.add("retire (admin)", () => retireAdmin(str(rec(dup.json).id)));
    want(dup, 400, ctx, "overlapping season");
    want(
      await tenantB.post("/admin/seasons", {
        ...seasonBody(16, { startsOn: "2031-1-1" }),
        organizationScopeId: org,
        idempotencyKey: randomUUID(),
      }),
      400,
      ctx,
      "bad date",
    );
    want(
      await tenantB.post("/admin/seasons", {
        ...seasonBody(16),
        organizationScopeId: "nope",
        idempotencyKey: randomUUID(),
      }),
      400,
      ctx,
      "malformed organization id",
    );

    if (withBody.ok) {
      const seen = list(rec((await tenantB.get("/tenancy/seasons")).json).seasons).map((r) =>
        str(rec(rec(r).season).id),
      );
      expectThat(
        withBody,
        seen.includes(id),
        { ...ctx, endpoint: "adminSeasons" },
        "a season created through /admin/seasons is not listed by /tenancy/seasons (two stores for one thing)",
        "wrong-status",
      );
    }
    const status = await tenantB.post(`/admin/seasons/${id}/status`, { status: "closed" });
    want(status, 412, { ...ctx, endpoint: "updateSeasonStatus" }, "upcoming -> closed");
  });

  test("tenant B cannot change A's seasons through /admin/*", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const row = list(rec((await owner.get("/tenancy/seasons")).json).seasons).map((r) =>
      rec(rec(r).season),
    )[0];
    const id = str(row?.id);
    const ctx = {
      service: "structure",
      endpoint: "updateSeasonStatus",
      persona: "tenantB",
      severity: "isolation" as const,
    };
    want(
      await tenantB.post(`/admin/seasons/${id}/status`, { status: "active" }),
      404,
      ctx,
      "B changes A's season status",
    );
    want(
      await tenantB.post("/admin/windows", {
        seasonId: id,
        name: "x",
        opensAt: "2031-01-01T00:00:00Z",
        closesAt: "2031-02-01T00:00:00Z",
        idempotencyKey: randomUUID(),
      }),
      404,
      { ...ctx, endpoint: "upsertRegistrationWindow" },
      "B adds a window to A's season",
    );
    want(
      await tenantB.post("/admin/age-rules", {
        seasonId: id,
        ageGroup: "U9",
        cutoff: "2031-08-31",
        maxAge: 8,
        idempotencyKey: randomUUID(),
      }),
      404,
      { ...ctx, endpoint: "upsertAgeRule" },
      "B adds an age rule to A's season",
    );
    const bSeasons = list(rec((await tenantB.get("/admin/seasons")).json).seasons).map((s) =>
      str(rec(s).id),
    );
    expect(bSeasons, "B's /admin/seasons has none of A's").not.toContain(id);
  });
});
