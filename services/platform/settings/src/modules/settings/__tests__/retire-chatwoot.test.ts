import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";

/*
 * Settings migration 4 (ACA-2838): a stored "chatwoot" provider and the two retired Chatwoot keys
 * fall back to the Registry default, on the platform layer and on the academy layer; every other
 * value is untouched. The file runs exactly as the migrator runs it, on seeded rows, inside one
 * transaction that is rolled back, so the shared test database keeps nothing.
 */

const RETIRED_PROVIDER = "support.chat.provider";
const BASE_URL = "support.chatwoot.baseUrl";
const WEBSITE_TOKEN = "support.chatwoot.websiteToken";
const ALL = [RETIRED_PROVIDER, BASE_URL, WEBSITE_TOKEN];
const ACTOR = "system:retire-chatwoot";

const migration4 = () =>
  readFileSync(
    join(__dirname, "..", "..", "..", "database", "migrations", "4_retire_chatwoot.up.sql"),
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

/** Enter one academy for the rest of the transaction (scope_values and value_history are RLS). */
const enter = (em: EntityManager, tenant: string) =>
  em.execute(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);

describe("settings migration 4: the retired Chatwoot values fall back to the default", () => {
  it("resets a stored chatwoot provider and both Chatwoot keys on the platform layer, once", async () => {
    let rows: ValueRow[] = [];
    let history: HistoryRow[] = [];
    let again: ValueRow[] = [];
    let historyAgain: HistoryRow[] = [];
    await inRollback(async (em) => {
      await seedPlatform(em, RETIRED_PROVIDER, "chatwoot", true);
      await seedPlatform(em, BASE_URL, "https://desk.figentra.com");
      await seedPlatform(em, WEBSITE_TOKEN, "abcDEF123456");
      await em.execute(migration4());
      rows = await platformRows(em, ALL);
      history = await platformHistory(em);
      await em.execute(migration4()); // a second run writes nothing
      again = await platformRows(em, ALL);
      historyAgain = await platformHistory(em);
    });
    expect(rows).toEqual(
      [...ALL].sort().map((key) => ({
        key,
        value: null,
        cleared: true,
        enforced: false,
        version: 4,
        updated_by: ACTOR,
      })),
    );
    expect(history.map((h) => [h.key, h.before, h.after, h.version])).toEqual([
      [RETIRED_PROVIDER, "chatwoot", null, 4],
      [BASE_URL, "https://desk.figentra.com", null, 4],
      [WEBSITE_TOKEN, "abcDEF123456", null, 4],
    ]);
    for (const h of history) expect(h.reason).toMatch(/ACA-2838/);
    expect(again).toEqual(rows);
    expect(historyAgain).toEqual(history);
  });

  it("leaves every other provider value and every other key exactly as it was", async () => {
    for (const provider of ["none", "selfhosted"]) {
      let before: ValueRow[] = [];
      let after: ValueRow[] = [];
      let history: HistoryRow[] = [];
      await inRollback(async (em) => {
        await seedPlatform(em, RETIRED_PROVIDER, provider);
        await seedPlatform(em, "support.mailbox", "help@example.test");
        before = await platformRows(em, [RETIRED_PROVIDER, "support.mailbox"]);
        await em.execute(migration4());
        after = await platformRows(em, [RETIRED_PROVIDER, "support.mailbox"]);
        history = await platformHistory(em);
      });
      expect(before).toHaveLength(2);
      expect(after, provider).toEqual(before);
      expect(history, provider).toEqual([]);
    }
  });

  it("is safe where nothing was ever stored", async () => {
    let rows: ValueRow[] | undefined;
    let history: HistoryRow[] | undefined;
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM platform_values WHERE key IN (${marks(ALL)})`, ALL);
      await em.execute(migration4());
      rows = await platformRows(em, ALL);
      history = await platformHistory(em);
    });
    expect(rows).toEqual([]);
    expect(history).toEqual([]);
  });

  it("an academy-layer chatwoot value falls back too, with its history row in that academy only", async () => {
    const tenant = randomUUID();
    let rows: (ValueRow & { scope_kind: string })[] = [];
    const seeds: [string, unknown][] = [
      [RETIRED_PROVIDER, "chatwoot"],
      [BASE_URL, "https://desk.figentra.com"],
      ["support.chat.enabled", true],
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
      await em.execute(migration4());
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
        key: "support.chat.enabled",
        scope_kind: "tenant",
        value: true,
        cleared: false,
        enforced: false,
        version: 2,
        updated_by: "usr_test",
      },
      {
        key: RETIRED_PROVIDER,
        scope_kind: "tenant",
        value: null,
        cleared: true,
        enforced: false,
        version: 3,
        updated_by: ACTOR,
      },
      {
        key: BASE_URL,
        scope_kind: "tenant",
        value: null,
        cleared: true,
        enforced: false,
        version: 3,
        updated_by: ACTOR,
      },
    ]);
    expect(history).toEqual([
      { key: RETIRED_PROVIDER, before: "chatwoot", after: null, version: 3, actor: ACTOR },
      {
        key: BASE_URL,
        before: "https://desk.figentra.com",
        after: null,
        version: 3,
        actor: ACTOR,
      },
    ]);
  });
});
