/**
 * @file dsl-rota-write-surface.test.ts
 * @description ACA-3090 (CTO ruling 2 Dec): no production endpoint can write safety's safeguarding
 * lead rota (`dsl_rota`). The rota is derived from iam's `dsl` grants only.
 *
 *   - endpoint surface: no `syncDslRota`, and no write endpoint on a rota path except the grants
 *     check (`dslRotaCheck` / its cron) and the delivery monitor's dead-letter clear;
 *   - writers: every production file that writes `dsl_rota` (an ORM create / remove / update of a
 *     `DslRow`, a raw INSERT / UPDATE / DELETE, or a move spec) is on a short list, each decided by
 *     iam's grants: `setRotaMember` (private; every call takes iam's answer from `holdsDslNow`), the
 *     caller's own `enrolInRota` (returns early unless the caller's session grants make them a
 *     lead), and the account-merge move (a user id rename, never a new member);
 *   - the test-only seed (`seedDslRota`): imported by no production file, and it refuses to run
 *     outside a test runtime before it touches the database.
 *
 * A new writer, a new rota endpoint or a production import of the seed fails here and must be
 * reviewed as a safeguarding change.
 * Purpose: keep the rota single-source. Boundary: reads source files only. Runtime: plain vitest
 * (no Encore runtime needed). Governing contract: Linear ACA-3090 (refs ACA-3088).
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { assertRotaSeedAllowed, rotaSeedAllowed } from "./dsl-rota-seed";

const here = dirname(fileURLToPath(import.meta.url));
/** services/care/safety/src */
const SRC = join(here, "..");
/** services/ */
const SERVICES = join(here, "../../../..");

/** Production TypeScript files under `dir` (no test folders, no test files, no generated code). */
function productionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (["__tests__", "node_modules", "encore.gen", "dist"].includes(e.name)) continue;
      out.push(...productionFiles(join(dir, e.name)));
    } else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts"))
      out.push(join(dir, e.name));
  }
  return out;
}

const safetyFiles = productionFiles(SRC).map((f) => ({
  path: relative(SRC, f).split("\\").join("/"),
  text: readFileSync(f, "utf8"),
}));

/** Every `export const X = api({ ... })` in safety: name, method, path. */
function endpoints(): { name: string; method: string; path: string; file: string }[] {
  const out: { name: string; method: string; path: string; file: string }[] = [];
  const re = /export\s+const\s+(\w+)\s*=\s*api(?:\.raw)?\s*\(\s*\{([^}]*)\}/g;
  for (const f of safetyFiles)
    for (const m of f.text.matchAll(re)) {
      const opts = m[2]!;
      out.push({
        name: m[1]!,
        method: /method:\s*"([A-Z*]+)"/.exec(opts)?.[1] ?? "?",
        path: /path:\s*"([^"]+)"/.exec(opts)?.[1] ?? "?",
        file: f.path,
      });
    }
  return out;
}

/**
 * The kinds of `dsl_rota` write a file makes (empty: none). ORM writes are found through the
 * variables a file reads `DslRow` rows into.
 */
function rotaWrites(text: string): string[] {
  const found = new Set<string>();
  if (
    /\b(?:create|upsert|upsertMany|insert|insertMany|nativeInsert|nativeUpdate|nativeDelete)\s*\(\s*DslRow\b/.test(
      text,
    )
  )
    found.add("orm-create-or-native");
  if (/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+dsl_rota\b/i.test(text)) found.add("sql");
  if (/table:\s*"dsl_rota"/.test(text)) found.add("move-spec");
  // Each variable a `DslRow` row is read into, with the text it lives in (to the end of the
  // top-level declaration that reads it), so a reused name elsewhere in the file isn't counted.
  const scoped: { v: string; scope: string }[] = [];
  const reads = [
    /(?:const|let)\s+(\w+)\s*=\s*await\s+\w+\.findOne(?:OrFail)?\s*\(\s*DslRow\b/g,
    /for\s*\(\s*const\s+(\w+)\s+of\s+await\s+\w+\.find\s*\(\s*DslRow\b/g,
  ];
  for (const re of reads)
    for (const m of text.matchAll(re)) {
      const end = text.indexOf("\n}\n", m.index);
      scoped.push({ v: m[1]!, scope: text.slice(m.index, end === -1 ? undefined : end) });
    }
  for (const { v, scope } of scoped)
    if (
      new RegExp(`\\.remove\\(\\s*${v}\\s*\\)`).test(scope) ||
      new RegExp(`Object\\.assign\\(\\s*${v}\\s*,`).test(scope) ||
      new RegExp(`\\b${v}\\.(?:name|userId|tenantId|updatedAt)\\s*=[^=]`).test(scope)
    )
      found.add("orm-update-or-remove");
  return [...found].sort();
}

/** An import of the test-only seed (static or dynamic). */
const SEED_IMPORT = /(?:from\s+|import\(\s*)["'][^"']*dsl-rota-seed(?:\.ts|\.js)?["']/;

/** The only production writers of the rota, each decided by iam's grants (see the file header). */
const ALLOWED_WRITERS: Record<string, string[]> = {
  "modules/dsl_rota/actions/dsl-rota-check.ts": ["orm-create-or-native", "orm-update-or-remove"],
  "modules/read_model/services/core.service.ts": ["sql"],
  "modules/safety/functions/account-merge-moves.ts": ["move-spec"],
};

/** The write endpoints allowed on a rota path: the grants check and the delivery monitor. */
const ALLOWED_ROTA_WRITE_ENDPOINTS = [
  "POST /internal/safety/dsl-rota-delivery/check",
  "POST /internal/safety/dsl-rota-delivery/dead-letters/clear",
  "POST /internal/safety/dsl-rota/check",
  "POST /internal/safety/dsl-rota/check/cron",
];

describe("the safeguarding lead rota has no production write path but iam's grants (ACA-3090)", () => {
  it("the scan sees safety's endpoints (sanity)", () => {
    const names = endpoints().map((e) => e.name);
    expect(names).toContain("dslRotaMembers");
    expect(names).toContain("dslRotaCheck");
    expect(names.length).toBeGreaterThan(20);
  });

  it("no endpoint named syncDslRota, and no write endpoint on the rota's own path", () => {
    const eps = endpoints();
    expect(eps.filter((e) => e.name === "syncDslRota")).toEqual([]);
    expect(eps.filter((e) => e.path === "/internal/safety/dsl-rota" && e.method !== "GET")).toEqual(
      [],
    );
    const rotaWriters = eps
      .filter((e) => /rota/i.test(e.path) && e.method !== "GET")
      .map((e) => `${e.method} ${e.path}`)
      .sort();
    expect(rotaWriters).toEqual(ALLOWED_ROTA_WRITE_ENDPOINTS);
  });

  it("only the grants-derived writers touch dsl_rota", () => {
    const writers: Record<string, string[]> = {};
    for (const f of safetyFiles) {
      const kinds = rotaWrites(f.text);
      if (kinds.length > 0) writers[f.path] = kinds;
    }
    expect(writers).toEqual(ALLOWED_WRITERS);
  });

  it("the rota check writes only what iam answers now, through a private writer", () => {
    const check = safetyFiles.find((f) => f.path === "modules/dsl_rota/actions/dsl-rota-check.ts")!;
    expect(check.text).not.toMatch(/export\s+(?:async\s+)?function\s+setRotaMember/);
    const calls = [...check.text.matchAll(/setRotaMember\(em,\s*tenantId,\s*userId,\s*(\w+)\)/g)];
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const c of calls) expect(c[1]).toBe("holds");
    const holdsFrom = [...check.text.matchAll(/const\s+holds\s*=\s*await\s+(\w+)\(/g)].map(
      (m) => m[1],
    );
    expect(holdsFrom.length).toBe(calls.length);
    for (const h of holdsFrom) expect(h).toBe("holdsDslNow");
  });

  it("a caller enrols only themself, and only when their own grants make them a lead", () => {
    const core = safetyFiles.find(
      (f) => f.path === "modules/read_model/services/core.service.ts",
    )!.text;
    const start = core.indexOf("export async function enrolInRota(");
    expect(start).toBeGreaterThan(-1);
    const body = core.slice(start, core.indexOf("\n}\n", start));
    expect(body.indexOf("if (!holdsDsl(a)) return;")).toBeGreaterThan(-1);
    expect(body.indexOf("if (!holdsDsl(a)) return;")).toBeLessThan(
      body.indexOf("INSERT INTO dsl_rota"),
    );
    expect(body).toContain('fromPublicId("user", a.userID)');
    // The one SQL write in the file is this one.
    expect(core.match(/INSERT\s+INTO\s+dsl_rota/gi)).toHaveLength(1);
  });

  it("the scan catches the shape the removed endpoint had", () => {
    const removed = `
      for (const r of await em.find(DslRow, {})) if (!keep.has(r.userId)) em.remove(r);
      const cur = await em.findOne(DslRow, { userId });
      if (cur) Object.assign(cur, { name });
      else em.create(DslRow, { tenantId, userId, name });`;
    expect(rotaWrites(removed)).toEqual(["orm-create-or-native", "orm-update-or-remove"]);
    expect(rotaWrites("await em.find(DslRow, {})")).toEqual([]);
    expect(rotaWrites("DELETE FROM dsl_rota WHERE user_id = ?")).toEqual(["sql"]);
  });

  it("no production file in any service imports the test-only seed", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) {
          if (["__tests__", "node_modules", "encore.gen", "dist"].includes(e.name)) continue;
          walk(join(dir, e.name));
        } else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")) {
          const f = join(dir, e.name);
          const text = readFileSync(f, "utf8");
          if (SEED_IMPORT.test(text)) offenders.push(relative(SERVICES, f));
        }
      }
    };
    walk(SERVICES);
    expect(offenders).toEqual([]);
    // The pattern does see a real import (the care test world's).
    expect(SEED_IMPORT.test(readFileSync(join(here, "test-world.ts"), "utf8"))).toBe(true);
  });
});

describe("the test-only seed refuses to run outside a test runtime (ACA-3090)", () => {
  it("is allowed only under a test runtime", () => {
    expect(rotaSeedAllowed({ nodeEnv: "test", encoreEnvType: null })).toBe(true);
    expect(rotaSeedAllowed({ nodeEnv: undefined, encoreEnvType: "test" })).toBe(true);
    expect(rotaSeedAllowed({ nodeEnv: "production", encoreEnvType: "production" })).toBe(false);
    expect(rotaSeedAllowed({ nodeEnv: undefined, encoreEnvType: "development" })).toBe(false);
    expect(rotaSeedAllowed({ nodeEnv: "development", encoreEnvType: "ephemeral" })).toBe(false);
    expect(rotaSeedAllowed({ nodeEnv: undefined, encoreEnvType: null })).toBe(false);
  });

  it("throws, before any database access, outside a test runtime", async () => {
    await expect(
      assertRotaSeedAllowed({ nodeEnv: "production", encoreEnvType: "production" }),
    ).rejects.toThrow(/test-only \(ACA-3090\)/);
    await expect(assertRotaSeedAllowed({ nodeEnv: "test", encoreEnvType: null })).resolves.toBe(
      undefined,
    );
    const seed = readFileSync(join(here, "dsl-rota-seed.ts"), "utf8");
    const body = seed.slice(seed.indexOf("export async function seedDslRota("));
    const guardAt = body.indexOf("await assertRotaSeedAllowed();");
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(body.indexOf('import("../database/orm")'));
    // No static import in the seed: nothing database-side loads with the module.
    expect(seed).not.toMatch(/^import\s/m);
  });
});
