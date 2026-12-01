import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";

/*
 * Settings migration 5 (ACA-2884): the owner declined Intercom on 23 Nov 2026, so a stored
 * "intercom" provider and the five settings only its chat read (the academy and mobile switches,
 * the guardian's consent, the workspace app id and region) fall back to the Registry default, on
 * the platform, member and academy layers; every other value is untouched. The file runs exactly as
 * the migrator runs it, on seeded rows, inside one transaction that is rolled back, so the shared
 * test database keeps nothing.
 */

const PROVIDER = "support.chat.provider";
const ENABLED = "support.chat.enabled";
const MOBILE = "support.chat.mobile";
const CONSENT = "support.chat.consent";
const APP_ID = "support.intercom.appId";
const REGION = "support.intercom.region";
const RETIRED_KEYS = [ENABLED, MOBILE, CONSENT, APP_ID, REGION];
const ACTOR = "system:retire-intercom";

const migration5 = () =>
  readFileSync(
    join(__dirname, "..", "..", "..", "database", "migrations", "5_retire_intercom.up.sql"),
    "utf8",
  );

const ROLLBACK = new Error("rollback");

/** Run `fn` in a transaction that is always rolled back. */
const inRollback = async (fn: (em: EntityManager) => Promise<void>) =>
  withGlobal(await getOrm(), async (em) => {
    await fn(em);
    throw ROLLBACK;
  }).catch((e: unknown) => {
    if (e !== ROLLBACK) throw e;
  });

interface ValueRow {
  key: string;
  value: unknown;
  cleared: boolean;
  enforced: boolean;
  version: number;
  updated_by: string;
}

interface UserRow {
  key: string;
  value: unknown;
  cleared: boolean;
  version: number;
}

interface HistoryRow {
  key: string;
  before: unknown;
  after: unknown;
  version: number;
  actor: string;
  reason?: string | null;
}

/** A live (not cleared) platform value at version 3, written by a test operator. */
const seedPlatform = (em: EntityManager, key: string, value: unknown, enforced = false) =>
  em.execute(
    `INSERT INTO platform_values (key, value, cleared, enforced, version, seq, updated_by, updated_at)
     VALUES (?, ?::jsonb, false, ?, 3, nextval('settings_seq'), 'usr_test', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, cleared = false,
       enforced = EXCLUDED.enforced, version = 3, seq = EXCLUDED.seq,
       updated_by = 'usr_test', updated_at = now()`,
    [key, JSON.stringify(value), enforced],
  );

/** A live member value at version 2 for the member `user`. */
const seedUser = (em: EntityManager, user: string, key: string, value: unknown) =>
  em.execute(
    `INSERT INTO user_values (user_id, key, value, cleared, version, seq, updated_at)
     VALUES (?::uuid, ?, ?::jsonb, false, 2, nextval('settings_seq'), now())`,
    [user, key, JSON.stringify(value)],
  );

/** `?, ?, …` for a list of bound values. */
const marks = (values: readonly unknown[]) => values.map(() => "?").join(", ");

const platformRows = (em: EntityManager, keys: string[]) =>
  em.execute<ValueRow[]>(
    `SELECT key, value, cleared, enforced, version, updated_by FROM platform_values
      WHERE key IN (${marks(keys)}) ORDER BY key COLLATE "C"`,
    keys,
  );

const platformHistory = (em: EntityManager) =>
  em.execute<HistoryRow[]>(
    `SELECT key, before, after, version, actor, reason FROM global_history
      WHERE layer = 'platform' AND actor = ? ORDER BY key COLLATE "C"`,
    [ACTOR],
  );

const userRows = (em: EntityManager, user: string) =>
  em.execute<UserRow[]>(
    `SELECT key, value, cleared, version FROM user_values
      WHERE user_id = ?::uuid ORDER BY key COLLATE "C"`,
    [user],
  );

const userHistory = (em: EntityManager, user: string) =>
  em.execute<HistoryRow[]>(
    `SELECT key, before, after, version, actor, reason FROM global_history
      WHERE layer = 'user' AND ref = ? ORDER BY key COLLATE "C", version`,
    [user],
  );

/** Enter one academy for the rest of the transaction (scope_values and value_history are RLS). */
const enter = (em: EntityManager, tenant: string) =>
  em.execute(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);

describe("settings migration 5: the declined Intercom chat's values fall back to the default", () => {
  it("resets a stored intercom provider and every retired key on the platform layer, once", async () => {
    const all = [PROVIDER, ENABLED, MOBILE, APP_ID, REGION];
    let rows: ValueRow[] = [];
    let history: HistoryRow[] = [];
    let again: ValueRow[] = [];
    let historyAgain: HistoryRow[] = [];
    await inRollback(async (em) => {
      await seedPlatform(em, PROVIDER, "intercom", true);
      await seedPlatform(em, ENABLED, true);
      await seedPlatform(em, MOBILE, true);
      await seedPlatform(em, APP_ID, "abc123xyz");
      await seedPlatform(em, REGION, "us");
      await em.execute(migration5());
      rows = await platformRows(em, all);
      history = await platformHistory(em);
      await em.execute(migration5()); // a second run writes nothing
      again = await platformRows(em, all);
      historyAgain = await platformHistory(em);
    });
    expect(rows).toEqual(
      [...all].sort().map((key) => ({
        key,
        value: null,
        cleared: true,
        enforced: false,
        version: 4,
        updated_by: ACTOR,
      })),
    );
    expect(history.map((h) => [h.key, h.before, h.after, h.version])).toEqual([
      [ENABLED, true, null, 4],
      [MOBILE, true, null, 4],
      [PROVIDER, "intercom", null, 4],
      [APP_ID, "abc123xyz", null, 4],
      [REGION, "us", null, 4],
    ]);
    for (const h of history) expect(h.reason).toMatch(/ACA-2884/);
    expect(again).toEqual(rows);
    expect(historyAgain).toEqual(history);
  });

  it("leaves the provider value none and every other key exactly as it was", async () => {
    let before: ValueRow[] = [];
    let after: ValueRow[] = [];
    let history: HistoryRow[] = [];
    await inRollback(async (em) => {
      await seedPlatform(em, PROVIDER, "none");
      await seedPlatform(em, "support.mailbox", "help@example.test");
      await seedPlatform(em, "support.helpCentre.url", "https://help.example.test");
      before = await platformRows(em, [PROVIDER, "support.mailbox", "support.helpCentre.url"]);
      await em.execute(migration5());
      after = await platformRows(em, [PROVIDER, "support.mailbox", "support.helpCentre.url"]);
      history = await platformHistory(em);
    });
    expect(before).toHaveLength(3);
    expect(after).toEqual(before);
    expect(history).toEqual([]);
  });

  it("is safe where nothing was ever stored", async () => {
    const all = [PROVIDER, ...RETIRED_KEYS];
    let rows: ValueRow[] | undefined;
    let history: HistoryRow[] | undefined;
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM platform_values WHERE key IN (${marks(all)})`, all);
      await em.execute(migration5());
      rows = await platformRows(em, all);
      history = await platformHistory(em);
    });
    expect(rows).toEqual([]);
    expect(history).toEqual([]);
  });

  it("a member's stored chat consent becomes a tombstone; their earlier history and other values stay", async () => {
    const user = randomUUID();
    let rows: UserRow[] = [];
    let history: HistoryRow[] = [];
    let again: UserRow[] = [];
    await inRollback(async (em) => {
      await seedUser(em, user, CONSENT, true);
      await seedUser(em, user, "privacy.analytics", "granted");
      // The consent's own record: the member agreed at version 2.
      await em.execute(
        `INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, at)
         VALUES (gen_random_uuid(), 'user', ?, ?, NULL, 'true'::jsonb, 2, 'usr_member', now())`,
        [user, CONSENT],
      );
      await em.execute(migration5());
      rows = await userRows(em, user);
      history = await userHistory(em, user);
      await em.execute(migration5()); // a second run writes nothing
      again = await userRows(em, user);
    });
    expect(rows).toEqual([
      { key: "privacy.analytics", value: "granted", cleared: false, version: 2 },
      { key: CONSENT, value: null, cleared: true, version: 3 },
    ]);
    expect(history).toEqual([
      { key: CONSENT, before: null, after: true, version: 2, actor: "usr_member", reason: null },
      { key: CONSENT, before: true, after: null, version: 3, actor: ACTOR, reason: null },
    ]);
    expect(again).toEqual(rows);
  });

  it("an academy-layer chat switch falls back too, with its history row in that academy only", async () => {
    const tenant = randomUUID();
    let rows: (ValueRow & { scope_kind: string })[] = [];
    const seeds: [string, unknown][] = [
      [ENABLED, true],
      [PROVIDER, "intercom"],
      ["support.mailbox", "academy@example.test"],
    ];
    let history: HistoryRow[] = [];
    await inRollback(async (em) => {
      await enter(em, tenant);
      for (const [key, value] of seeds)
        await em.execute(
          `INSERT INTO scope_values (tenant_id, scope_kind, scope_ref, key, value, cleared, enforced,
             version, seq, updated_by, updated_at)
           VALUES (?::uuid, 'tenant', '', ?, ?::jsonb, false, false, 2, nextval('settings_seq'), 'usr_test', now())`,
          [tenant, key, JSON.stringify(value)],
        );
      await em.execute(migration5());
      // The migration leaves no academy entered: enter it again to read its rows.
      await enter(em, tenant);
      rows = await em.execute<(ValueRow & { scope_kind: string })[]>(
        `SELECT key, scope_kind, value, cleared, enforced, version, updated_by FROM scope_values
          WHERE tenant_id = ?::uuid ORDER BY key COLLATE "C"`,
        [tenant],
      );
      history = await em.execute<HistoryRow[]>(
        `SELECT key, before, after, version, actor FROM value_history
          WHERE tenant_id = ?::uuid ORDER BY key COLLATE "C"`,
        [tenant],
      );
    });
    expect(rows).toEqual([
      {
        key: ENABLED,
        scope_kind: "tenant",
        value: null,
        cleared: true,
        enforced: false,
        version: 3,
        updated_by: ACTOR,
      },
      {
        key: PROVIDER,
        scope_kind: "tenant",
        value: null,
        cleared: true,
        enforced: false,
        version: 3,
        updated_by: ACTOR,
      },
      {
        key: "support.mailbox",
        scope_kind: "tenant",
        value: "academy@example.test",
        cleared: false,
        enforced: false,
        version: 2,
        updated_by: "usr_test",
      },
    ]);
    expect(history).toEqual([
      { key: ENABLED, before: true, after: null, version: 3, actor: ACTOR },
      { key: PROVIDER, before: "intercom", after: null, version: 3, actor: ACTOR },
    ]);
  });
});
