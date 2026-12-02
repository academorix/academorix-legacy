import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  FLAG_CATALOGUE,
  layerFlags,
  type FlagCatalogue,
  type FlagDefinition,
} from "@academorix/api";
import { withGlobal } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { authAs } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { flagEnvForTest, globalOverrides } from "../services/store.service";
import {
  configAcademy,
  idem,
  operatorAuth,
  servicesDir,
  type ConfigAcademy,
} from "../../../__tests__/test-world";

/*
 * The owner's "all on now" (28 Nov 2026, logged on FIG-88) in the store: config migration 3 ran
 * when `encore test` started, and runs against the test database again here, so the test proves
 * what a second run does as well as what the first stored. Per the CTO ruling of 28 Nov 2026
 * (FIG-88) it never overwrites a global override someone already stored (on or off), and writes a
 * history row only for an override it created. With the overrides, the module answer every server
 * gate reads (`config.moduleFlag`: messaging's `messages`, the money gate's `payments` and
 * `expenses`, and the rest of the money modules) is on in production; the seven kept-off keys stay
 * off; the community's global switch-on is still refused.
 */

const SQL = readFileSync(
  join(
    servicesDir(),
    "platform",
    "config",
    "src",
    "database",
    "migrations",
    "3_owner_all_on_2026_11_28.up.sql",
  ),
  "utf8",
);
const NIL_USER = "00000000-0000-0000-0000-000000000000";
const REASON = "owner decision 28 Nov, all on (FIG-88), system actor";
const ALL_ON = [
  "awards",
  "bookings",
  "competition",
  "enrollment",
  "expenses",
  "financeOps",
  "goals",
  "identityDocuments",
  "marketing",
  "messages",
  "pathways",
  "payments",
  "payroll",
  "performance",
  "privateSessions",
  "studio",
  "trials",
];
const IN_LIST = ALL_ON.map(() => "?").join(", ");

interface Snapshot {
  rows: { key: string; value: unknown; updated_by: string; updated_at: string }[];
  history: { key: string; n: number }[];
}

async function runMigration(): Promise<void> {
  await withGlobal(await getOrm(), (em) => em.execute(SQL));
}

async function snapshot(): Promise<Snapshot> {
  return withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<
      { key: string; value: unknown; updated_by: string; updated_at: Date | string }[]
    >(
      `SELECT key, value, updated_by::text AS updated_by, updated_at FROM flag_overrides_global
        WHERE key IN (${IN_LIST}) ORDER BY key`,
      ALL_ON,
    );
    const history = await em.execute<{ key: string; n: number | string }[]>(
      `SELECT key, count(*) AS n FROM override_history
        WHERE layer = 'global' AND reason = ? AND key IN (${IN_LIST}) GROUP BY key ORDER BY key`,
      [REASON, ...ALL_ON],
    );
    return {
      rows: rows.map((r) => ({ ...r, updated_at: new Date(r.updated_at).toISOString() })),
      history: history.map((h) => ({ key: h.key, n: Number(h.n) })),
    };
  });
}

interface HistoryRow {
  layer: string;
  subject: string | null;
  key: string;
  before: unknown;
  after: unknown;
  reason: string;
  actor: string;
  idempotency_key: string | null;
}

/** The history rows migration 3 wrote (its reason), oldest first, by key within one run. */
async function migrationHistory(): Promise<HistoryRow[]> {
  return withGlobal(await getOrm(), (em) =>
    em.execute<HistoryRow[]>(
      `SELECT layer, subject::text AS subject, key, before, after, reason, actor::text AS actor,
              idempotency_key
         FROM override_history WHERE reason = ? AND key IN (${IN_LIST}) ORDER BY at, key`,
      [REASON, ...ALL_ON],
    ),
  );
}

/**
 * Who last wrote each global override of the seventeen, by its newest history row: the system
 * actor for a row migration 3 created and nobody wrote since, else the operator who did.
 */
async function lastWriters(): Promise<Map<string, string>> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ key: string; actor: string }[]>(
      `SELECT DISTINCT ON (key) key, actor::text AS actor FROM override_history
        WHERE layer = 'global' AND key IN (${IN_LIST}) ORDER BY key, at DESC, id DESC`,
      ALL_ON,
    ),
  );
  return new Map(rows.map((r) => [r.key, r.actor]));
}

/** The one history row an override created by migration 3 gets: key, value, reason, system actor. */
const createdRow = (key: string): HistoryRow => ({
  layer: "global",
  subject: null,
  key,
  before: null,
  after: true,
  reason: REASON,
  actor: NIL_USER,
  idempotency_key: null,
});

/** An operator's global override (null removes it), as the operator console writes it. */
async function setGlobal(key: string, value: boolean | null, reason: string): Promise<void> {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason },
    { authData: op },
  );
}

/** The catalogue as it stood under D2: the seventeen modules off by default in production. */
const D2_CATALOGUE: FlagCatalogue = Object.fromEntries(
  Object.entries(FLAG_CATALOGUE).map(([key, def]): [string, FlagDefinition] => [
    key,
    ALL_ON.includes(key) ? { ...def, default: { ...def.default, production: false } } : def,
  ]),
);

const op = operatorAuth();

describe("config migration 3 in the store (owner decision 28 Nov 2026, FIG-88)", () => {
  let A: ConfigAcademy;

  beforeAll(async () => {
    A = await configAcademy("allon");
  });

  afterAll(() => flagEnvForTest(null));

  it("created the seventeen overrides on, by the system actor, each with exactly one history row", async () => {
    const s = await snapshot();
    expect(s.rows.map((r) => r.key)).toEqual(ALL_ON);
    // The suites share one database and run one file at a time: the `messages` kill switch suites
    // (config moduleFlag, the messaging gate, the inbound dead letter; CTO ruling 30 Nov) store a
    // global OFF and put the ON back as an operator, so that row may name the operator now. Every
    // row names its last writer by history: the system actor for a row nobody wrote since the
    // migration created it (the migration's one history row per key, below, has the system actor).
    const writers = await lastWriters();
    for (const r of s.rows) {
      expect([r.key, r.value]).toEqual([r.key, true]);
      expect([r.key, r.updated_by]).toEqual([r.key, writers.get(r.key)]);
    }
    // Only the module key, the value, the reason and the system actor: no person, no user id.
    expect(await migrationHistory()).toEqual(ALL_ON.map(createdRow));
  });

  it("a second run writes nothing: no row, value, timestamp or history row is added", async () => {
    const first = await snapshot();
    await runMigration();
    expect(await snapshot()).toEqual(first);
    await runMigration();
    expect(await snapshot()).toEqual(first);
  });

  it("a global override stored off is never clobbered: it stays off and gets no history row", async () => {
    // CTO ruling 28 Nov 2026 (FIG-88): this replaces the first draft, which set a stored off back on.
    await setGlobal("awards", false, "all-on migration test: off before the rerun");
    const before = await snapshot();
    const history = await migrationHistory();
    expect(before.rows.find((r) => r.key === "awards")?.value).toBe(false);
    await runMigration();
    expect(await snapshot()).toEqual(before);
    expect(await migrationHistory()).toEqual(history);
  });

  it("a global override an operator stored on is left as it is, who and when included", async () => {
    await setGlobal("awards", true, "all-on migration test: on again by an operator");
    const before = await snapshot();
    const awards = before.rows.find((r) => r.key === "awards");
    expect(awards?.value).toBe(true);
    expect(awards?.updated_by).not.toBe(NIL_USER);
    await runMigration();
    expect(await snapshot()).toEqual(before);
  });

  it("a module with no global override gets one created, with exactly one history row of its own", async () => {
    await setGlobal("trials", null, "all-on migration test: removed before the rerun");
    const before = await snapshot();
    expect(before.rows.map((r) => r.key)).not.toContain("trials");
    const history = await migrationHistory();
    await runMigration();
    const after = await snapshot();
    expect(after.rows.find((r) => r.key === "trials")).toMatchObject({
      value: true,
      updated_by: NIL_USER,
    });
    // Every other override is exactly as it was; the run added one history row, for trials only.
    expect(after.rows.filter((r) => r.key !== "trials")).toEqual(before.rows);
    expect(await migrationHistory()).toEqual([...history, createdRow("trials")]);
  });

  it("the overrides alone open every module of the decision, whatever the build's default; an academy override still wins", async () => {
    const global = await globalOverrides();
    const d2Default = layerFlags(D2_CATALOGUE, "production");
    const withOverrides = layerFlags(D2_CATALOGUE, "production", { global });
    for (const k of ALL_ON) {
      expect([k, d2Default[k]]).toEqual([k, false]);
      expect([k, withOverrides[k]]).toEqual([k, true]);
    }
    const pulled = layerFlags(D2_CATALOGUE, "production", {
      global,
      tenant: { messages: false },
    });
    expect(pulled.messages).toBe(false);
  });

  it("in production an academy's own override still switches a module off for that academy only", async () => {
    flagEnvForTest("production");
    const B = await configAcademy("allonb");
    const tenantOverride = (value: boolean | null) =>
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: A.tenantId,
          key: "messages",
          value,
          reason: "all-on migration test: one academy off",
        },
        { authData: op },
      );
    await tenantOverride(false);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).on).toBe(false);
    expect((await config.moduleFlag({ key: "messages" }, { authData: B.owner })).on).toBe(true);
    await tenantOverride(null);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).on).toBe(true);
  });

  it("in production the module answer the server gates read is on for all seventeen", async () => {
    flagEnvForTest("production");
    for (const key of ALL_ON) {
      const r = await config.moduleFlag({ key }, { authData: A.owner });
      expect([key, r]).toEqual([key, { on: true, source: "store", killSwitch: "clear" }]);
    }
  });

  it("in production community, globalIds, wearables, workforce, video analysis, its runner and the video packs stay off", async () => {
    flagEnvForTest("production");
    for (const key of ["community", "globalIds", "wearables", "workforce"]) {
      const r = await config.moduleFlag({ key }, { authData: A.owner });
      expect([key, r.on]).toEqual([key, false]);
    }
    for (const key of ["video.analysis", "billing.packs.video"]) {
      const r = await config.capabilityFlag({ key }, { authData: A.owner });
      expect([key, r.on]).toEqual([key, false]);
    }
    expect(
      (await config.capabilityText({ key: "video.analysis.runner" }, { authData: A.owner })).value,
    ).toBe("fake");
  });

  it("in production the public help chat is on, capped at 200 credits a day", async () => {
    flagEnvForTest("production");
    const platform = { authData: authAs({ tenantID: null, name: "Academorix public help" }) };
    expect((await config.capabilityFlag({ key: "ai.publicHelp" }, platform)).on).toBe(true);
    expect(
      (await config.capabilityNumber({ key: "ai.publicHelp.dailyCapCredits" }, platform)).value,
    ).toBe(200);
  });

  it("the community's global switch-on is still refused (one academy at a time)", async () => {
    await expect(
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "global",
          key: "community",
          value: true,
          reason: "all-on migration test: community stays off",
        },
        { authData: op },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/one academy at a time/),
    });
  });
});
