import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { describe, expect, it } from "vitest";

import { openDevSeedAllowed } from "../seed/policy";
import { testEnvKind, testEnvOnly } from "../test-env-only";

/*
 * ACA-2189: every `/dev/` endpoint is guarded. A `/dev/` path is a developer shortcut (a session
 * without a password, an open seed, a code read back, a trial expired by hand); where it may not
 * run it must answer `not_found`, as if the path did not exist. This test reads every service
 * source, finds each `api(...)` declaring a `/dev/` path and each Better Auth
 * `createAuthEndpoint("/dev/…")` (a literal or a `const` of the same file), and requires that its
 * handler's first check, before anything else is awaited, is one of the guards below followed by
 * a `not_found` throw:
 *
 *   - local-only (sync): `localDevOnly`, `devSignInAllowed`, `openDevSeedAllowed` —
 *       `if (!guard(env)) throw coded.notFound(…)` — and `openDevSeedHere` (no argument: it reads
 *       `appMeta()` itself), the one guard of the four open tenancy seeds (CTO 28 Nov, ACA-2654);
 *   - test environments (async; owner, 26 Nov: Dev tools on dev, staging and previews):
 *     `testEnvOnly` — Encore's environment, never production, plus a Cloudflare Access token
 *     outside a local run (platform/service-kit/test-env-only.ts) —
 *       `const access = await testEnvOnly(…); if (!access) throw coded.notFound(…)` or
 *       `if (!(await testEnvOnly(…))) throw coded.notFound(…)`;
 *       a Better Auth endpoint throws `new AuthAPIError("NOT_FOUND", …)` instead.
 *
 * A new `/dev/` endpoint without one of these, with another guard, a 403, or work awaited before
 * the guard, fails here. The planted-failure cases below prove the check itself still bites.
 */

/** The guards that admit exactly a local run (`encore run` / `encore test`). */
const LOCAL_GUARDS = [
  "localDevOnly",
  "devSignInAllowed",
  "openDevSeedAllowed",
  "openDevSeedHere",
] as const;

/** The four open tenancy seeds: public only because of their one shared guard, `openDevSeedHere`. */
const TENANCY_OPEN_SEEDS: readonly string[] = [
  "/dev/seed",
  "/dev/seed-world",
  "/dev/seed-world/start",
  "/dev/tenancy/founding-choice",
];
/** The async guard that also admits dev, previews and staging behind Cloudflare Access. */
const TEST_ENV_GUARD = "testEnvOnly";

const ROOT = resolve(__dirname, "../../..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === ".encore" ? [] : sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")
      ? [p]
      : [];
  });
}

/**
 * The text of the call opened by the `(` at `open`, up to its matching `)` (strings and comments
 * skipped, so an apostrophe in a comment can't run the call on to the end of the file).
 */
function callText(src: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") i = src.indexOf("\n", i) - 1;
    else if (c === "/" && src[i + 1] === "*") i = src.indexOf("*/", i + 2) + 1;
    else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

type EndpointKind = "api" | "auth";

interface DevEndpoint {
  file: string;
  path: string;
  kind: EndpointKind;
  body: string;
}

/** The `/dev/` endpoints declared in one source file (exported shape for the planted cases). */
function devEndpointsIn(file: string, src: string): DevEndpoint[] {
  if (!src.includes('"/dev/')) return [];
  const found: DevEndpoint[] = [];
  const api = /\bapi\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = api.exec(src))) {
    const text = callText(src, m.index + m[0].length - 1);
    const path = /path:\s*"(\/dev\/[^"]*)"/.exec(text)?.[1];
    if (path) found.push({ file, path, kind: "api", body: text });
  }
  const auth = /\bcreateAuthEndpoint\s*\(\s*(?:"([^"]*)"|([A-Za-z_$][\w$]*))/g;
  while ((m = auth.exec(src))) {
    const open = src.indexOf("(", m.index);
    const path = m[1] ?? new RegExp(`\\bconst\\s+${m[2]}\\s*=\\s*"([^"]*)"`).exec(src)?.[1] ?? "";
    if (path.startsWith("/dev/"))
      found.push({ file, path, kind: "auth", body: callText(src, open) });
  }
  return found;
}

function devEndpoints(): DevEndpoint[] {
  return sources(ROOT).flatMap((file) =>
    devEndpointsIn(relative(ROOT, file), readFileSync(file, "utf8")),
  );
}

const ARGS = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`;
const BRACE = String.raw`\s*(?:\{\s*)?`;

/** Whether the handler's first check is an allowed guard that throws `not_found`. */
function guardedFirst(e: Pick<DevEndpoint, "kind" | "body">): boolean {
  const notFound =
    e.kind === "auth"
      ? String.raw`throw\s+new\s+AuthAPIError\(\s*"NOT_FOUND"`
      : String.raw`throw\s+coded\.notFound\(`;
  const guards = [
    // if (!localGuard(env)) throw …
    String.raw`if\s*\(\s*!\s*(?:${LOCAL_GUARDS.join("|")})\s*${ARGS}\s*\)${BRACE}${notFound}`,
    // if (!(await testEnvOnly(…))) throw …
    String.raw`if\s*\(\s*!\s*\(\s*await\s+${TEST_ENV_GUARD}\s*${ARGS}\s*\)\s*\)${BRACE}${notFound}`,
    // const access = await testEnvOnly(…); if (!access) throw …
    String.raw`const\s+([A-Za-z_$][\w$]*)\s*=\s*await\s+${TEST_ENV_GUARD}\s*${ARGS}\s*;\s*if\s*\(\s*!\s*\1\s*\)${BRACE}${notFound}`,
  ];
  const at = guards
    .map((g) => new RegExp(g).exec(e.body)?.index)
    .filter((i): i is number => i !== undefined)
    .sort((a, b) => a - b)[0];
  if (at === undefined) return false;
  return !/\bawait\b/.test(e.body.slice(0, at));
}

describe("every /dev/ endpoint is guarded (ACA-2189)", () => {
  const endpoints = devEndpoints();

  it("finds the /dev/ endpoints", () => {
    // The scan must see the known ones, so a parsing slip can't make the check pass empty.
    expect(endpoints.map((e) => e.path)).toEqual(
      expect.arrayContaining([
        "/dev/sign-in",
        "/dev/seed",
        "/dev/expire-trial",
        "/dev/demo-accounts",
        "/dev/seed-sign-in",
      ]),
    );
    expect(endpoints.find((e) => e.path === "/dev/seed-sign-in")?.kind).toBe("auth");
  });

  it("guards each one before anything else runs, with a not_found refusal", () => {
    const unguarded = endpoints.filter((e) => !guardedFirst(e)).map((e) => `${e.path} (${e.file})`);
    expect(unguarded).toEqual([]);
  });

  it("the four open tenancy seeds all start with the one shared guard, openDevSeedHere (ACA-2654)", () => {
    const first = String.raw`if\s*\(\s*!\s*openDevSeedHere\s*\(\s*\)\s*\)${BRACE}throw\s+coded\.notFound\(`;
    const seeds = endpoints.filter(
      (e) => e.file.startsWith("platform/tenancy/") && TENANCY_OPEN_SEEDS.includes(e.path),
    );
    expect(seeds.map((e) => e.path).sort()).toEqual([...TENANCY_OPEN_SEEDS].sort());
    for (const e of seeds) {
      const at = new RegExp(first).exec(e.body)?.index;
      expect(at, e.path).toBeDefined();
      expect(/\bawait\b/.test(e.body.slice(0, at)), e.path).toBe(false);
    }
  });

  it("the local guards admit a local run and refuse every cloud environment", () => {
    const local = [
      { name: "local", type: "development", cloud: "local" },
      { name: "local", type: "test", cloud: "local" },
    ];
    const refused = [
      { name: "production", type: "production", cloud: "aws" },
      { name: "staging-aws", type: "production", cloud: "aws" },
      { name: "staging-gcp", type: "development", cloud: "gcp" },
      { name: "dev", type: "development", cloud: "aws" },
      { name: "pr-12", type: "ephemeral", cloud: "aws" },
      { name: "local", type: "production", cloud: "local" },
    ];
    for (const env of local) {
      expect(localDevOnly(env)).toBe(true);
      expect(openDevSeedAllowed(env)).toBe(true);
    }
    for (const env of refused) {
      expect(localDevOnly(env)).toBe(false);
      expect(openDevSeedAllowed(env)).toBe(false);
    }
  });

  it("the test-environment guard never answers in production, and wants Access outside local", async () => {
    for (const env of [
      { name: "production", type: "production", cloud: "aws" },
      { name: "production-aws", type: "production", cloud: "aws" },
      { name: "prod", type: "production", cloud: "encore" },
      { name: "production-gcp", type: "development", cloud: "gcp" },
      { name: "staging", type: "development", cloud: "encore" },
    ]) {
      expect(testEnvKind(env), JSON.stringify(env)).toBeNull();
      expect(await testEnvOnly(env, null)).toBeNull();
    }
    // Staging with no Access token (and, as shipped, possibly no Access settings): refused.
    expect(
      await testEnvOnly({ name: "staging-gcp", type: "development", cloud: "gcp" }, null),
    ).toBeNull();
    expect(await testEnvOnly({ name: "local", type: "test", cloud: "local" }, null)).not.toBeNull();
  });
});

describe("the ACA-2189 check catches planted failures", () => {
  const plant = (body: string, path = "/dev/planted") =>
    devEndpointsIn(
      "planted.ts",
      `export const x = api({ expose: true, auth: false, method: "POST", path: "${path}" }, ${body});`,
    );

  it("flags an unguarded endpoint, a late guard, another guard, a 403 and a missing throw", () => {
    const bad = [
      `async () => { return { ok: true }; }`,
      `async () => { await db.exec\`SELECT 1\`; if (!localDevOnly(appMeta().environment)) throw coded.notFound("x", "not found"); }`,
      `async () => { if (!someOtherGuard(appMeta().environment)) throw coded.notFound("x", "not found"); }`,
      `async () => { if (!localDevOnly(appMeta().environment)) throw coded.permissionDenied("x", "no"); }`,
      `async () => { const access = await testEnvOnly(appMeta().environment, requestAccessJwt()); return access; }`,
      `async () => { const access = await testEnvOnly(appMeta().environment, null); if (!access) throw APIError.permissionDenied("no"); }`,
      `async () => { const n = await count(); const access = await testEnvOnly(appMeta().environment, null); if (!access) throw coded.notFound("x", "not found"); }`,
    ];
    for (const body of bad) {
      const [e] = plant(body);
      expect(e, body).toBeDefined();
      expect(guardedFirst(e!), body).toBe(false);
    }
  });

  it("flags an unguarded Better Auth /dev/ endpoint, its path in a const", () => {
    const src = `
      const PATH = "/dev/planted-auth";
      export const p = () => ({ endpoints: { x: createAuthEndpoint(PATH, { method: "POST" }, async (c) => {
        const s = await c.context.internalAdapter.createSession("u");
        return c.json({ s });
      }) } });`;
    const [e] = devEndpointsIn("planted-auth.ts", src);
    expect(e?.path).toBe("/dev/planted-auth");
    expect(guardedFirst(e!)).toBe(false);
  });

  it("passes the allowed shapes", () => {
    const good = [
      `async () => { if (!localDevOnly(appMeta().environment)) throw coded.notFound("x", "not found"); }`,
      `async (req: R) => { if (!devSignInAllowed(appMeta().environment)) { throw coded.notFound("x", "not found"); } }`,
      `async () => { const access = await testEnvOnly(appMeta().environment, requestAccessJwt()); if (!access) throw coded.notFound("x", "not found"); }`,
      `async () => { if (!(await testEnvOnly(appMeta().environment, requestAccessJwt()))) throw coded.notFound("x", "not found"); }`,
    ];
    for (const body of good) {
      const [e] = plant(body);
      expect(guardedFirst(e!), body).toBe(true);
    }
    const auth = devEndpointsIn(
      "ok-auth.ts",
      `createAuthEndpoint("/dev/ok", { method: "POST" }, async (c) => {
        const access = await testEnvOnly(appMeta().environment, c.headers?.get("cf-access-jwt-assertion") ?? null);
        if (!access) throw new AuthAPIError("NOT_FOUND", { message: "not found" });
      })`,
    );
    expect(guardedFirst(auth[0]!)).toBe(true);
  });
});
