import { ATTESTATION_KEYS, ATTESTATIONS } from "@academorix/api";
import { fromPublicId, withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { authAs } from "../../../service-kit/testing";
import { getOrm } from "../database/orm";
import { idem, operatorAuth } from "./test-world";

/*
 * ACA-2587: attestations record who, when and which version. This file walks
 * `video.privacy.assessmentSigned` through its life in order: refused without the version in force,
 * attested, asked again after the version moved on, attested again, withdrawn. Each step reads the
 * flag the way the video bucket does (`platformCapabilityFlag`) and the record the Ops console shows
 * (`listFlagAttestations`).
 *
 * The video-analysis suites switch the same flag on and off through this API, with the version in
 * force, and records are append-only, so nothing here assumes the table starts empty: every count
 * is against the rows there when the step began, and a write's row is found by the id it returned.
 * The legacy state (switched on before versioning, no record at all) can't exist once any suite has
 * written a record, so it is proved where it is decided, without a database: `attestationStatus`
 * and `attestedOverrides` in packages/academorix/api/src/core/__tests__/attestations.test.ts.
 *
 * The second part ("<key> at the database") proves the behaviour in force for every attestation
 * flag, each from its own start: a switch is stored and reads on only with an attestation at the
 * version in force; without it the write is refused before anything reaches the database, and a
 * stored switch whose newest record does not hold reads off. It reads the override row and the
 * records straight from the tables, so it fails if the guard, the record write or the read-side
 * check is dropped.
 */

const KEY = "video.privacy.assessmentSigned";
const NOW = ATTESTATIONS[KEY].version;
const op = operatorAuth();

const setFlag = (
  key: string,
  value: boolean | null,
  attestedVersion?: string,
  reason = "operator confirmed the statement (test)",
) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key,
      value,
      reason,
      ...(attestedVersion === undefined ? {} : { attestedVersion }),
    },
    { authData: op },
  );

const setSwitch = (value: boolean | null, attestedVersion?: string) =>
  setFlag(KEY, value, attestedVersion, "owner signed the video assessment (test)");

/** The flag as the platform reads it (`platformCapabilityFlag`, the video bucket's read). */
const readFlag = (key: string) => config.platformCapabilityFlag({ key });

const flagOn = async () => (await readFlag(KEY)).on;

const stateOf = async (key: string = KEY) => {
  const { attestations } = await config.listFlagAttestations({ authData: op });
  const x = attestations.find((a) => a.key === key);
  if (!x) throw new Error(`${key} missing from listFlagAttestations`);
  return x;
};

/** The error a refused write answers with (null when the write went through). */
const refusalOf = (write: Promise<unknown>) =>
  write.then(
    () => null,
    (x: { code?: string; details?: unknown }) => x,
  );

interface StoredRow {
  id: string;
  key: string;
  state: string;
  version: string;
  history_id: string;
  actor: string;
  at: Date | string;
}

/** Every record of `key`, oldest first: the last one is the newest, the one the read obeys. */
const rowsOf = async (key: string = KEY): Promise<StoredRow[]> =>
  withGlobal(await getOrm(), (em) =>
    em.execute<StoredRow[]>(
      `SELECT id::text AS id, key, state, version, history_id::text AS history_id,
              actor::text AS actor, at
         FROM flag_attestations WHERE key = ? ORDER BY at, id`,
      [key],
    ),
  );

/** The stored global switch of `key` (`flag_overrides_global.value`); null when there is no row. */
const overrideRowOf = async (key: string): Promise<unknown> => {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ value: unknown }[]>(`SELECT value FROM flag_overrides_global WHERE key = ?`, [
      key,
    ]),
  );
  const [row] = rows;
  return row ? row.value : null;
};

/** A newest record for a version that is not in force: what every record becomes when it moves. */
const recordForAnotherVersion = async (key: string) =>
  withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO flag_attestations (id, key, state, version, history_id, actor, at)
       VALUES (gen_random_uuid(), ?, 'attested', '2000-01-01', gen_random_uuid(), ?, now())`,
      [key, fromPublicId("user", op.userID)],
      "run",
    ),
  );

/** The override as a write from before this API would leave it: the row only, no record. */
const overridePastTheApi = async () =>
  withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
       VALUES (?, 'true'::jsonb, ?, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [KEY, fromPublicId("user", op.userID)],
      "run",
    ),
  );

describe("attestation flags record who, when and which version (ACA-2587)", () => {
  it("switching it on without the version confirmed is refused, and nothing is recorded", async () => {
    const before = (await rowsOf()).length;
    const e = await setSwitch(true).then(
      () => null,
      (x: { code?: string; details?: unknown }) => x,
    );
    expect(e).toMatchObject({ code: "invalid_argument" });
    expect(errorCodeOf(e?.details)).toBe("config_attestation_version_required");
    expect(await rowsOf()).toHaveLength(before);
  });

  it("a version that is no longer in force is refused (the console reloads the statement)", async () => {
    const before = (await rowsOf()).length;
    const e = await setSwitch(true, "1999-01-01").then(
      () => null,
      (x: { code?: string; details?: unknown }) => x,
    );
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(errorCodeOf(e?.details)).toBe("config_attestation_version_stale");
    expect(await rowsOf()).toHaveLength(before);
  });

  it("switching it on with the version in force records the operator, the time and the version", async () => {
    const before = (await rowsOf()).length;
    const r = await setSwitch(true, NOW);
    expect(r.attestation).toMatchObject({ state: "attested", version: NOW });
    const rows = await rowsOf();
    expect(rows).toHaveLength(before + 1);
    const row = rows.find((x) => x.id === r.attestation?.id);
    expect(row).toMatchObject({
      key: KEY,
      state: "attested",
      version: NOW,
      actor: fromPublicId("user", op.userID),
    });
    expect(Date.now() - new Date(row?.at ?? 0).getTime()).toBeLessThan(60_000);
    // The row points at the override history row of the same write, which keeps the reason.
    const history = await withGlobal(await getOrm(), (em) =>
      em.execute<{ reason: string; after: unknown }[]>(
        `SELECT reason, after FROM override_history WHERE id = ?::uuid`,
        [row?.history_id],
      ),
    );
    expect(history).toEqual([{ reason: "owner signed the video assessment (test)", after: true }]);
    const s = await stateOf();
    expect(s.status).toBe("current");
    expect(s.record).toMatchObject({
      id: r.attestation?.id,
      state: "attested",
      version: NOW,
      actorUserId: op.userID,
    });
    expect(await flagOn()).toBe(true);
  });

  it("the record keeps ids and the version only: no reason, name or statement column", async () => {
    const cols = await withGlobal(await getOrm(), (em) =>
      em.execute<{ column_name: string }[]>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'flag_attestations' ORDER BY column_name`,
      ),
    );
    expect(cols.map((c) => c.column_name)).toEqual([
      "actor",
      "at",
      "history_id",
      "id",
      "key",
      "state",
      "version",
    ]);
  });

  it("once the version moves on, the switch reads off and is asked again", async () => {
    // The newest record is for another version: what every record looks like the moment the code's
    // version for this statement changes.
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `INSERT INTO flag_attestations (id, key, state, version, history_id, actor, at)
         VALUES (gen_random_uuid(), ?, 'attested', '2000-01-01', gen_random_uuid(), ?, now())`,
        [KEY, fromPublicId("user", op.userID)],
        "run",
      ),
    );
    expect((await stateOf()).status).toBe("stale");
    expect(await flagOn()).toBe(false);
  });

  it("confirming the version in force again switches it back on, as a new record", async () => {
    const before = (await rowsOf()).length;
    const r = await setSwitch(true, NOW);
    expect(r.attestation?.state).toBe("attested");
    expect(await rowsOf()).toHaveLength(before + 1);
    expect((await stateOf()).status).toBe("current");
    expect(await flagOn()).toBe(true);
  });

  it("switching it off records a withdrawal by the operator; it then reads off", async () => {
    const r = await setSwitch(false);
    expect(r.attestation).toMatchObject({ state: "withdrawn", version: NOW });
    const s = await stateOf();
    expect(s.status).toBe("off");
    expect(s.record).toMatchObject({ state: "withdrawn", actorUserId: op.userID });
    expect(await flagOn()).toBe(false);
  });

  it("an off switch going back to the default records nothing new", async () => {
    const before = (await rowsOf()).length;
    const r = await setSwitch(null);
    expect(r.attestation).toBeNull();
    expect(await rowsOf()).toHaveLength(before);
  });

  it("an override written past the API with no current record never reads on", async () => {
    await overridePastTheApi();
    // The newest record is the withdrawal: a switch flipped on behind it is not an attestation.
    expect((await stateOf()).status).toBe("stale");
    expect(await flagOn()).toBe(false);
    await setSwitch(null);
  });

  it("the records are append-only", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await expect(conn.execute(`DELETE FROM flag_attestations`)).rejects.toThrow(/append-only/);
    await expect(conn.execute(`UPDATE flag_attestations SET version = 'x'`)).rejects.toThrow(
      /append-only/,
    );
  });

  it("only platform operators read the records", async () => {
    const member = authAs({ tenantID: null, name: "Not an operator" });
    await expect(config.listFlagAttestations({ authData: member })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("every other flag writes no attestation", async () => {
    const r = await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "video.storage.provider",
        value: "fake",
        reason: "test",
      },
      { authData: op },
    );
    expect(r.attestation).toBeNull();
    // At the database: the switch is stored without any version, and no record exists for it.
    expect(await overrideRowOf("video.storage.provider")).toBe("fake");
    expect(await rowsOf("video.storage.provider")).toEqual([]);
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "video.storage.provider",
        value: null,
        reason: "test",
      },
      { authData: op },
    );
  });
});

for (const key of ATTESTATION_KEYS) {
  const inForce = ATTESTATIONS[key].version;

  describe(`${key} at the database: on only with an attestation at the version in force (ACA-2587)`, () => {
    // Each key starts from its default and ends there, whatever other suites left behind.
    beforeAll(async () => {
      await setFlag(key, null);
    });
    afterAll(async () => {
      await setFlag(key, null);
    });

    it("starts from the default: no stored switch, and it reads off", async () => {
      expect(await overrideRowOf(key)).toBeNull();
      expect(await readFlag(key)).toEqual({ on: false, source: "store" });
      expect((await stateOf(key)).status).toBe("off");
    });

    it("switching it on without the version is refused before the database: no switch, no record", async () => {
      const before = (await rowsOf(key)).length;
      const e = await refusalOf(setFlag(key, true));
      expect(e).toMatchObject({ code: "invalid_argument" });
      expect(errorCodeOf(e?.details)).toBe("config_attestation_version_required");
      expect(await overrideRowOf(key)).toBeNull();
      expect(await rowsOf(key)).toHaveLength(before);
      expect((await readFlag(key)).on).toBe(false);
    });

    it("switching it on at a version not in force is refused the same way", async () => {
      const before = (await rowsOf(key)).length;
      const e = await refusalOf(setFlag(key, true, "1999-01-01"));
      expect(e).toMatchObject({ code: "failed_precondition" });
      expect(errorCodeOf(e?.details)).toBe("config_attestation_version_stale");
      expect(await overrideRowOf(key)).toBeNull();
      expect(await rowsOf(key)).toHaveLength(before);
      expect((await readFlag(key)).on).toBe(false);
    });

    it("switching it on at the version in force stores the switch and the record that holds it; it reads on", async () => {
      const before = (await rowsOf(key)).length;
      const r = await setFlag(key, true, inForce);
      expect(r.attestation).toMatchObject({ state: "attested", version: inForce });
      expect(await overrideRowOf(key)).toBe(true);
      const rows = await rowsOf(key);
      expect(rows).toHaveLength(before + 1);
      // The write's record is the newest one: the one the read obeys.
      expect(rows.at(-1)).toMatchObject({
        id: r.attestation?.id,
        key,
        state: "attested",
        version: inForce,
        actor: fromPublicId("user", op.userID),
      });
      expect(await readFlag(key)).toEqual({ on: true, source: "store" });
      expect((await stateOf(key)).status).toBe("current");
    });

    it("the stored switch alone is not enough: with the newest record at another version it reads off", async () => {
      await recordForAnotherVersion(key);
      // The switch is still stored on; only the record changed.
      expect(await overrideRowOf(key)).toBe(true);
      expect(await readFlag(key)).toEqual({ on: false, source: "store" });
      expect((await stateOf(key)).status).toBe("stale");
    });

    it("confirming the version in force again reads on; switching it off withdraws it and it reads off", async () => {
      const again = await setFlag(key, true, inForce);
      expect(again.attestation?.state).toBe("attested");
      expect(await readFlag(key)).toEqual({ on: true, source: "store" });
      const off = await setFlag(key, false);
      expect(off.attestation).toMatchObject({ state: "withdrawn", version: inForce });
      expect(await overrideRowOf(key)).toBe(false);
      expect((await rowsOf(key)).at(-1)).toMatchObject({
        id: off.attestation?.id,
        state: "withdrawn",
      });
      expect(await readFlag(key)).toEqual({ on: false, source: "store" });
      expect((await stateOf(key)).status).toBe("off");
    });
  });
}
