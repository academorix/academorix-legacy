import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { describe, expect, it } from "vitest";

import { createModuleSettings, type ModuleSettingsPort } from "./module-settings";

/*
 * The helper behind every service's academy settings (spec 049, task 9): a read resolves the
 * stored values over the defaults, a first read moves the former table row exactly once, a
 * write sends only what changed, and a stale `expectedVersion` writes nothing.
 */

const UUID = "0198a5c0-0000-7000-8000-000000000001";
const TENANT = toPublicId("tenant", UUID);

const fakeEm = () =>
  ({ getFilterParams: () => ({ tenantId: TENANT }) }) as unknown as EntityManager;

interface Row {
  key: string;
  value: unknown;
  rowVersion: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

function harness(init: Row[] = []) {
  const rows = new Map(init.map((r) => [r.key, r]));
  const imports: { key: string; value: unknown; actor?: string }[] = [];
  let reads = 0;
  const port: ModuleSettingsPort = {
    async tenantValuesInternal({ prefix }) {
      reads++;
      return { entries: [...rows.values()].filter((r) => r.key.startsWith(prefix)) };
    },
    async importLegacyOverrides({ rows: incoming, actor }) {
      for (const r of incoming) {
        imports.push({ key: r.key, value: r.value, actor });
        const cur = rows.get(r.key);
        rows.set(r.key, {
          key: r.key,
          value: r.value,
          rowVersion: (cur?.rowVersion ?? 0) + 1,
          updatedBy: actor ?? null,
          updatedAt: new Date().toISOString(),
        });
      }
      return { written: incoming.length, unchanged: 0 };
    },
  };
  return { port, rows, imports, reads: () => reads };
}

interface S {
  limit: number;
  label: string;
  tags: string[];
}
const defaults = (): S => ({ limit: 3, label: "", tags: [] });

describe("module settings", () => {
  it("answers the defaults when nothing is stored and the stored value over them", async () => {
    const h = harness([
      {
        key: "demo.limit",
        value: 9,
        rowVersion: 2,
        updatedBy: "usr_a",
        updatedAt: "2026-10-01T00:00:00.000Z",
      },
    ]);
    const s = createModuleSettings<S>({
      module: "demo",
      fields: ["limit", "label", "tags"],
      defaults,
      port: h.port,
      systemActor: "system:demo",
    });
    const snap = await s.read(fakeEm());
    expect(snap.values).toEqual({ limit: 9, label: "", tags: [] });
    expect(snap.version).toBe(2);
    expect(snap.updatedBy).toBe("usr_a");
  });

  it("moves the former row once: copied under the member who saved it, then dropped", async () => {
    const h = harness();
    let legacy: { values: Record<string, unknown>; updatedBy: string | null } | null = {
      values: { limit: 5, tags: ["a"] },
      updatedBy: UUID,
    };
    let drops = 0;
    const s = createModuleSettings<S>({
      module: "demo",
      fields: ["limit", "label", "tags"],
      defaults,
      port: h.port,
      systemActor: "system:demo",
      legacy: {
        peek: async () => legacy,
        drop: async () => {
          drops++;
          legacy = null;
        },
      },
    });
    expect((await s.read(fakeEm())).values).toEqual({ limit: 5, label: "", tags: ["a"] });
    expect(h.imports.map((i) => i.key).sort()).toEqual(["demo.limit", "demo.tags"]);
    expect(h.imports[0]!.actor).toMatch(/^usr_/);
    expect(drops).toBe(1);
    await s.read(fakeEm());
    expect(h.imports).toHaveLength(2); // the second read found nothing to move
    expect(drops).toBe(1);
  });

  it("a row of unknown author is moved under the system actor", async () => {
    const h = harness();
    const s = createModuleSettings<S>({
      module: "demo",
      fields: ["limit"],
      defaults,
      port: h.port,
      systemActor: "system:demo",
      legacy: {
        peek: async () => ({ values: { limit: 4 }, updatedBy: null }),
        drop: async () => {},
      },
    });
    await s.read(fakeEm());
    expect(h.imports[0]!.actor).toBe("system:demo");
  });

  it("writes only the fields that changed, as the saving member", async () => {
    const h = harness();
    const s = createModuleSettings<S>({
      module: "demo",
      fields: ["limit", "label", "tags"],
      defaults,
      port: h.port,
      systemActor: "system:demo",
    });
    const em = fakeEm();
    const cur = await s.read(em);
    const out = await s.write(em, cur, { limit: 3, label: "North" }, "usr_writer");
    expect(h.imports).toEqual([{ key: "demo.label", value: "North", actor: "usr_writer" }]);
    expect(out?.values.label).toBe("North");
    expect(out?.version).toBe(1);
  });

  it("a stale expected version writes nothing", async () => {
    const h = harness([
      { key: "demo.limit", value: 9, rowVersion: 4, updatedBy: null, updatedAt: null },
    ]);
    const s = createModuleSettings<S>({
      module: "demo",
      fields: ["limit"],
      defaults,
      port: h.port,
      systemActor: "system:demo",
    });
    const em = fakeEm();
    const cur = await s.read(em);
    expect(await s.write(em, cur, { limit: 1 }, "usr_w", 3)).toBeNull();
    expect(h.imports).toEqual([]);
    expect((await s.write(em, cur, { limit: 1 }, "usr_w", 4))?.values.limit).toBe(1);
  });

  it("keeps a snapshot for the cache window, drops it on a write and on invalidate", async () => {
    let t = 0;
    const h = harness();
    const s = createModuleSettings<S>({
      module: "demo",
      fields: ["limit"],
      defaults,
      port: h.port,
      systemActor: "system:demo",
      cache: { ttlMs: 1000, now: () => t },
    });
    const em = fakeEm();
    await s.read(em);
    await s.read(em);
    expect(h.reads()).toBe(1);
    t = 1500;
    await s.read(em);
    expect(h.reads()).toBe(2);
    await s.write(em, await s.read(em), { limit: 8 }, "usr_w");
    expect((await s.read(em)).values.limit).toBe(8);
    s.invalidate(TENANT);
    await s.read(em);
    expect(h.reads()).toBeGreaterThan(3);
  });
});
