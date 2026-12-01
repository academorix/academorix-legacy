import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademorixClient } from "@academorix/api";
import { createFixtureClient, type FixtureCall } from "@academorix/api/fixture-client";

import { REFINE_MAP } from "../generated/data-map.ts";
import { DATA_RESOURCES, HANDLERS } from "../resource-handlers.ts";

/*
 * ACA-184: the data provider dispatches over these handlers, mostly the generated Refine map.
 * Every resource runs through them against the fixture client, and each answer must equal what
 * the hand-written handler returned before (`BEFORE` repeats those handlers for the generated
 * resources), with the same client input. The provider around them (scope filter, filter / sort /
 * page, archive) did not change. Fake data only.
 */

const KEY = "key-1";
const athleteRows = [
  { athlete: { id: "ath_1", name: "A" }, membership: "active" },
  { athlete: { id: "ath_2", name: "B" }, membership: "paused" },
];
const seasonsRead = {
  seasons: [{ season: { id: "sea_1", name: "2026" } }, { season: { id: "sea_2", name: "2027" } }],
  organizations: [{ id: "org_1" }],
  canManage: true,
};

// Fake answers for every client method the provider calls.
const handlers: Record<string, (...args: never[]) => unknown> = {
  adminAthletes: () => Promise.resolve(athleteRows),
  athlete: (id: string) => Promise.resolve({ id, name: "A" }),
  adminStaff: () => Promise.resolve([{ staff: { id: "stf_1" } }, { staff: { id: "stf_2" } }]),
  adminInvoices: () =>
    Promise.resolve([
      { id: "inv_1", status: "open" },
      { id: "inv_2", status: "paid" },
    ]),
  invoice: (id: string) => Promise.resolve({ id, status: "open" }),
  adminSeasons: () => Promise.resolve(seasonsRead),
  adminSeason: (id: string) =>
    Promise.resolve({ season: { id, name: "2026" }, windows: [{ id: "win_1" }], ageRules: [] }),
  createSeason: (i: object) => Promise.resolve({ id: "sea_3", ...i }),
  updateSeasonStatus: (i: object) => Promise.resolve({ id: "sea_1", ...i }),
  adminSports: () =>
    Promise.resolve({
      sports: [{ sportKey: "football" }, { sportKey: "swimming" }],
      canManage: false,
    }),
  announcements: () => Promise.resolve([{ id: "ann_1" }]),
  accountAcademies: () => Promise.resolve([{ id: "ten_1" }]),
  businessEntities: () => Promise.resolve([{ id: "ent_1" }]),
  createBusinessEntity: (i: object) => Promise.resolve({ id: "ent_2", ...i }),
  updateBusinessEntity: (i: object) => Promise.resolve({ id: "ent_1", ...i }),
  adminTeams: () => Promise.resolve([{ team: { id: "tea_1" } }]),
  team: (id: string) => Promise.resolve({ id }),
  adminStructure: () =>
    Promise.resolve({
      organizations: [
        { organization: { name: "Org" }, branches: [{ branch: { scopeId: "sco_1" }, teams: [] }] },
      ],
    }),
  account: () => Promise.resolve({ id: "acc_1", name: "Account" }),
  scopeSettings: (key: string) => Promise.resolve({ key }),
};

function client() {
  const calls: FixtureCall[] = [];
  const api = createFixtureClient(handlers as never, { onCall: (c) => calls.push(c) });
  return { api, calls };
}

const withId = <T extends object>(row: T, id: string) => ({ ...row, id });

// What the hand-written handlers answered before ACA-184, for the generated resources.
const BEFORE: Record<
  string,
  {
    list?: (api: AcademorixClient) => Promise<unknown>;
    one?: (api: AcademorixClient, id: string) => Promise<unknown>;
  }
> = {
  athletes: {
    list: async (api) =>
      (await api.adminAthletes({ q: undefined, teamId: undefined, membership: undefined })).map(
        (r) => withId(r, r.athlete.id),
      ),
    one: (api, id) => api.athlete(id as never),
  },
  staff: { list: async (api) => (await api.adminStaff()).map((r) => withId(r, r.staff.id)) },
  invoices: {
    list: (api) => api.adminInvoices(undefined),
    one: (api, id) => api.invoice(id as never),
  },
  seasons: {
    list: async (api) => (await api.adminSeasons()).seasons.map((r) => withId(r, r.season.id)),
    one: async (api, id) => withId(await api.adminSeason(id as never), id),
  },
  sports: {
    list: async (api) => (await api.adminSports()).sports.map((r) => withId(r, r.sportKey)),
  },
  announcements: { list: (api) => api.announcements() },
  academies: { list: (api) => api.accountAcademies() },
  "business-entities": { list: (api) => api.businessEntities() },
};

const h = (resource: string) => {
  const handler = HANDLERS[resource];
  assert.ok(handler, `${resource}: no handler`);
  return handler;
};

test("every generated resource is a resource the provider serves", () => {
  for (const r of Object.keys(REFINE_MAP)) assert.ok(DATA_RESOURCES.includes(r), r);
});

test("every list answers as the hand-written handler did", async () => {
  for (const resource of DATA_RESOURCES) {
    const ops = REFINE_MAP[resource as keyof typeof REFINE_MAP] as
      | { getList?: unknown }
      | undefined;
    if (!ops?.getList) continue;
    const before = BEFORE[resource]?.list;
    assert.ok(before, `${resource}: no BEFORE list`);
    const got = await h(resource).list!(client().api, []);
    assert.deepEqual(got.rows, await before(client().api), resource);
  }
});

test("list extras ride beside the rows (seasons, sports)", async () => {
  const seasons = await h("seasons").list!(client().api, []);
  assert.deepEqual(seasons.extra, {
    organizations: seasonsRead.organizations,
    canManage: true,
  });
  const sports = await h("sports").list!(client().api, []);
  assert.deepEqual(sports.extra, { canManage: false });
});

test("list filters the endpoint takes go to it and count as applied", async () => {
  const { api, calls } = client();
  const got = await h("invoices").list!(api, [{ field: "status", operator: "eq", value: "open" }]);
  assert.deepEqual(calls.find((c) => c.method === "adminInvoices")?.args, [
    { status: "open", payerUserId: undefined },
  ]);
  assert.deepEqual(got.consumed, ["status", "payerUserId"]);
  const athletes = await h("athletes").list!(api, [{ field: "q", operator: "eq", value: "A" }]);
  assert.deepEqual(athletes.consumed, ["q", "teamId", "membership"]);
  assert.deepEqual(calls.find((c) => c.method === "adminAthletes")?.args, [
    { q: "A", teamId: undefined, membership: undefined },
  ]);
});

test("show answers as before", async () => {
  for (const [resource, id] of [
    ["athletes", "ath_1"],
    ["invoices", "inv_1"],
    ["seasons", "sea_1"],
  ] as const) {
    const got = await h(resource).one!(client().api, id);
    assert.deepEqual(got, await BEFORE[resource]!.one!(client().api, id), resource);
  }
});

test("create and edit send the same input as before", async () => {
  const run = async (fn: (api: AcademorixClient) => Promise<unknown>) => {
    const c = client();
    const data = await fn(c.api);
    return { data, calls: c.calls.map((x) => [x.method, x.args]) };
  };
  const season = { name: "2028", organizationScopeId: "sco_1", startsOn: "2028-01-01" };
  assert.deepEqual(
    await run((api) => h("seasons").create!(api, season as never, KEY)),
    await run((api) => api.createSeason({ idempotencyKey: KEY, ...season } as never)),
  );
  assert.deepEqual(
    await run((api) => h("seasons").update!(api, "sea_1", { status: "active" } as never, KEY)),
    await run((api) =>
      api.updateSeasonStatus({ idempotencyKey: KEY, seasonId: "sea_1", status: "active" } as never),
    ),
  );
  const entity = { legalName: "Fake Co", type: "llc", country: "AE" };
  assert.deepEqual(
    await run((api) => h("business-entities").create!(api, entity as never, KEY)),
    await run((api) => api.createBusinessEntity({ idempotencyKey: KEY, ...entity } as never)),
  );
  // special: the edit's patch stays nested under the entity id
  assert.deepEqual(
    await run((api) =>
      h("business-entities").update!(api, "ent_1", { legalName: "X" } as never, KEY),
    ),
    await run((api) =>
      api.updateBusinessEntity({
        idempotencyKey: KEY,
        id: "ent_1",
        patch: { legalName: "X" },
      } as never),
    ),
  );
});

test("the special cases still answer (teams, branches, account, scope settings)", async () => {
  const { api } = client();
  assert.deepEqual((await h("teams").list!(api, [])).rows, [
    { team: { id: "tea_1" }, id: "tea_1" },
  ]);
  assert.equal((await h("branches").list!(api, [])).rows[0]?.id, "sco_1");
  assert.deepEqual(await h("account").one!(api, "me"), { id: "acc_1", name: "Account" });
  assert.deepEqual(await h("scope-settings").one!(api, "booking"), {
    id: "booking",
    values: { key: "booking" },
  });
  // a season's windows are listed for one season only
  assert.deepEqual((await h("registration-windows").list!(api, [])).rows, []);
});
