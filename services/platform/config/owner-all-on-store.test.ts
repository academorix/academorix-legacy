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

import { authAs } from "../../lib/testing";
import { getOrm } from "./orm";
import { flagEnvForTest, globalOverrides } from "./store";
import { configAcademy, idem, operatorAuth, servicesDir, type ConfigAcademy } from "./test-world";

/*
 * The owner's "all on now" (28 Nov 2026, logged on FIG-88) in the store: config migration 3 runs
 * against the test database again here (the migration itself ran when `encore test` started), so
 * the test proves what a second run does as well as what the first stored. With the overrides, the
 * module answer every server gate reads (`config.moduleFlag`: messaging's `messages`, the money
 * gate's `payments` and `expenses`, and the rest of the money modules) is on in production; the
 * seven kept-off keys stay off; the community's global switch-on is still refused.
 */

const SQL = readFileSync(
  join(servicesDir(), "platform", "config", "migrations", "3_owner_all_on_2026_11_28.up.sql"),
  "utf8",
);
const NIL_USER = "00000000-0000-0000-0000-000000000000";
const REASON = "owner decision 28 Nov, all on (FIG-88)";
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

  it("stores the seventeen modules on globally, written by the system actor, each with its history", async () => {
    await runMigration();
    const s = await snapshot();
    expect(s.rows.map((r) => r.key)).toEqual(ALL_ON);
    for (const r of s.rows) {
      expect([r.key, r.value]).toEqual([r.key, true]);
      expect([r.key, r.updated_by]).toEqual([r.key, NIL_USER]);
    }
    expect(s.history.map((h) => h.key)).toEqual(ALL_ON);
    for (const h of s.history) expect([h.key, h.n >= 1]).toEqual([h.key, true]);
  });

  it("a second run changes nothing: no row, value, timestamp or history row is added", async () => {
    await runMigration();
    const first = await snapshot();
    await runMigration();
    expect(await snapshot()).toEqual(first);
  });

  it("a module an operator stored as off is set on again, with one history row naming what it was", async () => {
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "awards",
        value: false,
        reason: "all-on migration test: off before the rerun",
      },
      { authData: op },
    );
    const before = (await snapshot()).history.find((h) => h.key === "awards")?.n ?? 0;
    await runMigration();
    const after = await snapshot();
    expect(after.rows.find((r) => r.key === "awards")).toMatchObject({
      value: true,
      updated_by: NIL_USER,
    });
    expect(after.history.find((h) => h.key === "awards")?.n).toBe(before + 1);
    const last = await withGlobal(await getOrm(), (em) =>
      em.execute<{ before: unknown; after: unknown; actor: string }[]>(
        `SELECT before, after, actor::text AS actor FROM override_history
          WHERE key = 'awards' AND reason = ? ORDER BY at DESC, id DESC LIMIT 1`,
        [REASON],
      ),
    );
    expect(last[0]).toEqual({ before: false, after: true, actor: NIL_USER });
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

  it("in production the module answer the server gates read is on for all seventeen", async () => {
    flagEnvForTest("production");
    for (const key of ALL_ON) {
      const r = await config.moduleFlag({ key }, { authData: A.owner });
      expect([key, r]).toEqual([key, { on: true, source: "store" }]);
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
