import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  AUDIT_EVENT,
  DB_CONCURRENCY,
  DEPLOY_GUARD_HEADER,
  DEPLOY_GUARD_TOKEN_MIN,
  presentedToken,
  readAll,
  readDatabase,
  serveDeployMigrations,
  SQL_TABLE_PRESENT,
  SQL_VERSIONS,
  summarise,
  tokenMatches,
  usableToken,
  type AuditLine,
  type DatabaseRead,
  type ServeDeps,
} from "../modules/deploy/functions/deploy-migrations";

/*
 * `GET /internal/deploy/migrations` (ACA-2851), the pure rules, with fakes only (no Encore, no
 * database, no real token). Threat model under test: the endpoint leaks nothing but migration
 * versions; the token is narrow (one secret, one header, one endpoint), compared in constant time
 * and refused (404, nothing read) when wrong, missing or unset; every call writes one audit line
 * that never holds a token.
 */

const TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const OTHER = "fake-deploy-guard-token-for-tests-9876543210";

const here = fileURLToPath(new URL(".", import.meta.url));
const services = fileURLToPath(new URL("../../../..", import.meta.url));

function fakeDatabases(reads: Record<string, () => Promise<DatabaseRead>>) {
  const calls: string[] = [];
  const databases = Object.entries(reads).map(([name, read]) => ({
    name,
    read: () => {
      calls.push(name);
      return read();
    },
  }));
  return { databases, calls };
}

function deps(over: Partial<ServeDeps> = {}) {
  const audits: AuditLine[] = [];
  let admits = 0;
  const { databases, calls } = fakeDatabases({
    safety: async () => [{ version: "19", dirty: false }],
    marketing: async () => [
      { version: "52", dirty: false },
      { version: "50", dirty: false },
      { version: "52", dirty: false },
    ],
    fresh: async () => null,
  });
  const d: ServeDeps = {
    header: TOKEN,
    configured: TOKEN,
    admit: async () => {
      admits++;
      return true;
    },
    databases,
    audit: (line) => audits.push(line),
    revision: "0123456789abcdef0123456789abcdef01234567",
    ...over,
  };
  return { d, audits, calls, admits: () => admits };
}

describe("the token", () => {
  it("a configured value shorter than the minimum counts as unset", () => {
    expect(DEPLOY_GUARD_TOKEN_MIN).toBe(32);
    expect(usableToken(undefined)).toBeUndefined();
    expect(usableToken("")).toBeUndefined();
    expect(usableToken("x".repeat(31))).toBeUndefined();
    expect(usableToken("x".repeat(32))).toBe("x".repeat(32));
  });

  it("only one non-empty header value is a presented token (a repeated header is refused)", () => {
    expect(DEPLOY_GUARD_HEADER).toBe("x-deploy-guard-token");
    expect(presentedToken(undefined)).toBeUndefined();
    expect(presentedToken("")).toBeUndefined();
    expect(presentedToken([TOKEN, TOKEN])).toBeUndefined();
    expect(presentedToken(TOKEN)).toBe(TOKEN);
  });

  it("matches only the exact value; a missing side matches nothing; any length is safe", () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    expect(tokenMatches(OTHER, TOKEN)).toBe(false);
    expect(tokenMatches(TOKEN.slice(0, -1), TOKEN)).toBe(false);
    expect(tokenMatches(`${TOKEN}x`, TOKEN)).toBe(false);
    expect(tokenMatches("x", TOKEN)).toBe(false);
    expect(tokenMatches("y".repeat(10_000), TOKEN)).toBe(false);
    expect(tokenMatches(undefined, TOKEN)).toBe(false);
    expect(tokenMatches(TOKEN, undefined)).toBe(false);
    expect(tokenMatches(undefined, undefined)).toBe(false);
  });

  it("is compared in constant time: both sides hashed to equal length, then timingSafeEqual, never ===", () => {
    const src = readFileSync(
      join(here, "../modules/deploy/functions/deploy-migrations.ts"),
      "utf8",
    );
    const start = src.indexOf("export function tokenMatches(");
    const body = src.slice(start, src.indexOf("\n}\n", start));
    expect(body).toMatch(/createHash\("sha256"\)\.update\(presented, "utf8"\)\.digest\(\)/);
    expect(body).toMatch(/createHash\("sha256"\)\.update\(expected, "utf8"\)\.digest\(\)/);
    expect(body).toMatch(/return timingSafeEqual\(a, b\);/);
    // The only comparisons are the undefined checks: no early exit on the values themselves.
    const comparisons = body.match(/[!=]==?/g) ?? [];
    expect(comparisons).toEqual(["===", "==="]);
    expect(body).not.toMatch(/presented\s*[!=]==?\s*expected|expected\s*[!=]==?\s*presented/);
    expect(body).not.toMatch(/\.length/);
  });
});

describe("the answer holds migration versions and nothing else", () => {
  it("rows become sorted unique versions, the highest and the dirty flag", () => {
    expect(
      summarise("marketing", [
        { version: "52", dirty: false },
        { version: "50", dirty: true },
        { version: "52", dirty: false },
      ]),
    ).toEqual({ name: "marketing", state: "read", versions: [50, 52], highest: 52, dirty: true });
    expect(summarise("fresh", null)).toEqual({
      name: "fresh",
      state: "read",
      versions: [],
      highest: null,
      dirty: false,
    });
    expect(summarise("empty", [])).toEqual({
      name: "empty",
      state: "read",
      versions: [],
      highest: null,
      dirty: false,
    });
  });

  it("a version that is not a whole number makes that database unreadable, never echoed", () => {
    const out = summarise("odd", [{ version: "12; drop", dirty: false }]);
    expect(out).toEqual({
      name: "odd",
      state: "unreadable",
      versions: [],
      highest: null,
      dirty: false,
    });
    expect(JSON.stringify(out)).not.toContain("drop");
  });

  it("a failing or late database is unreadable, without its error text; at most DB_CONCURRENCY at once", async () => {
    let open = 0;
    let peak = 0;
    const slowly = async (): Promise<DatabaseRead> => {
      open++;
      peak = Math.max(peak, open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return [{ version: "3", dirty: false }];
    };
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `db${i}`, read: slowly }));
    const failing = {
      name: "broken",
      read: async (): Promise<DatabaseRead> => {
        throw new Error("connection to 10.0.0.7 refused for user reader password hunter2");
      },
    };
    const late = { name: "late", read: () => new Promise<DatabaseRead>(() => {}) };
    const out = await readAll([...many, failing, late], 50);
    expect(peak).toBeLessThanOrEqual(DB_CONCURRENCY);
    expect(out.map((d) => d.name)).toEqual([...many.map((m) => m.name), "broken", "late"]);
    expect(out.find((d) => d.name === "broken")).toEqual({
      name: "broken",
      state: "unreadable",
      versions: [],
      highest: null,
      dirty: false,
    });
    expect(out.find((d) => d.name === "late")?.state).toBe("unreadable");
    expect(JSON.stringify(out)).not.toMatch(/10\.0\.0\.7|hunter2|refused/);
  });

  it("served: 200 with { databases } only, each with exactly name, state, versions, highest, dirty", async () => {
    const { d, calls } = deps();
    const answer = await serveDeployMigrations(d);
    expect(answer.status).toBe(200);
    expect(Object.keys(answer.body)).toEqual(["databases"]);
    expect(answer.body).toEqual({
      databases: [
        { name: "safety", state: "read", versions: [19], highest: 19, dirty: false },
        { name: "marketing", state: "read", versions: [50, 52], highest: 52, dirty: false },
        { name: "fresh", state: "read", versions: [], highest: null, dirty: false },
      ],
    });
    const served = answer.status === 200 ? answer.body.databases : [];
    expect(served).toHaveLength(3);
    for (const db of served)
      expect(Object.keys(db).sort()).toEqual(["dirty", "highest", "name", "state", "versions"]);
    expect(calls).toEqual(["safety", "marketing", "fresh"]);
    expect(JSON.stringify(answer.body)).not.toContain(TOKEN);
  });
});

describe("refusals: 404 before anything is read", () => {
  it("unset secret (or too short): 404 at once, not even counted, nothing read", async () => {
    for (const configured of [undefined, "", "short-placeholder"]) {
      const { d, calls, audits, admits } = deps({ configured });
      const answer = await serveDeployMigrations(d);
      expect(answer).toEqual({ status: 404, body: { code: "not_found", message: "not found" } });
      expect(calls).toEqual([]);
      expect(admits()).toBe(0);
      expect(audits.map((a) => a.reason)).toEqual(["unset"]);
    }
  });

  it("missing, empty, repeated or wrong token: the same 404, nothing read", async () => {
    const cases: [ServeDeps["header"], string][] = [
      [undefined, "missing"],
      ["", "missing"],
      [[TOKEN, TOKEN], "missing"],
      [OTHER, "mismatch"],
      [TOKEN.toUpperCase(), "mismatch"],
      [`${TOKEN} `, "mismatch"],
    ];
    const bodies = new Set<string>();
    for (const [header, reason] of cases) {
      const { d, calls, audits, admits } = deps({ header });
      const answer = await serveDeployMigrations(d);
      expect(answer.status).toBe(404);
      bodies.add(JSON.stringify(answer.body));
      expect(calls).toEqual([]);
      expect(admits()).toBe(1);
      expect(audits.map((a) => a.reason)).toEqual([reason]);
    }
    // One answer for every refusal (and the same as an unset secret): no oracle.
    const unset = await serveDeployMigrations(deps({ configured: undefined }).d);
    bodies.add(JSON.stringify(unset.body));
    expect(bodies.size).toBe(1);
  });

  it("over the per-address limit: 429 before the token is compared, nothing read", async () => {
    const { d, calls, audits } = deps({ admit: async () => false });
    const answer = await serveDeployMigrations(d);
    expect(answer.status).toBe(429);
    expect(calls).toEqual([]);
    expect(audits.map((a) => a.reason)).toEqual(["rate_limited"]);
  });
});

describe("the audit line", () => {
  it("every call writes exactly one line: served with counts, refused with the reason", async () => {
    const served = deps();
    served.d.databases = [
      ...served.d.databases,
      {
        name: "broken",
        read: async () => {
          throw new Error("down");
        },
      },
    ];
    await serveDeployMigrations(served.d);
    expect(served.audits).toEqual([
      {
        audit: AUDIT_EVENT,
        outcome: "served",
        reason: null,
        databases: 4,
        unreadable: 1,
        revision: "0123456789abcdef0123456789abcdef01234567",
      },
    ]);
    const refused = deps({ header: OTHER });
    await serveDeployMigrations(refused.d);
    expect(refused.audits).toEqual([
      {
        audit: AUDIT_EVENT,
        outcome: "refused",
        reason: "mismatch",
        databases: 0,
        unreadable: 0,
        revision: "0123456789abcdef0123456789abcdef01234567",
      },
    ]);
  });

  it("never holds the presented value or the secret, whatever the outcome", async () => {
    for (const over of [{}, { header: OTHER }, { header: undefined }, { configured: "short" }]) {
      const r = deps(over);
      await serveDeployMigrations(r.d);
      expect(r.audits).toHaveLength(1);
      const text = JSON.stringify(r.audits);
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(OTHER);
      expect(Object.keys(r.audits[0] ?? {}).sort()).toEqual([
        "audit",
        "databases",
        "outcome",
        "reason",
        "revision",
        "unreadable",
      ]);
    }
  });
});

// ---- wiring: one secret, one header, one endpoint; every database; constant SELECTs ----------------

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "encore.gen" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".ts")) out.push(p);
  }
  return out;
}
const sourceFiles = walk(services).filter((f) => !f.endsWith(".test.ts"));
const rel = (f: string) => relative(services, f).split("\\").join("/");
const guardSrc = readFileSync(join(here, "../modules/deploy/actions/deploy-guard.ts"), "utf8");
const secretsSrc = readFileSync(join(here, "../infra/secrets.ts"), "utf8");

describe("wiring", () => {
  it("deploy-databases.ts names every database declared under services/, once, sorted", () => {
    const declared = new Set<string>();
    for (const f of sourceFiles)
      for (const m of readFileSync(f, "utf8").matchAll(/new\s+SQLDatabase\s*\(\s*"([\w-]+)"/g))
        if (m[1] !== undefined) declared.add(m[1]);
    const listSrc = readFileSync(
      join(here, "../modules/deploy/services/deploy-databases.ts"),
      "utf8",
    );
    const listed = [...listSrc.matchAll(/^ {4}name: "([\w-]+)",$/gm)].map((m) => m[1]);
    const named = [...listSrc.matchAll(/SQLDatabase\.named\("([\w-]+)"\)/g)].map((m) => m[1]);
    expect(declared.size).toBeGreaterThanOrEqual(41);
    expect(listed).toEqual([...declared].sort());
    expect(new Set(listed).size).toBe(listed.length);
    // config's own database is its `db`; every other one is reached by name exactly once.
    expect(named.sort()).toEqual([...declared].filter((n) => n !== "config").sort());
  });

  it("only deploy-guard.ts uses the database list, and nothing outside config imports it", () => {
    const users = sourceFiles
      .filter((f) => /from "\.\/deploy-databases"|deploy-databases"/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(users).toEqual(["platform/config/src/modules/deploy/actions/deploy-guard.ts"]);
  });

  it("DeployGuardToken is declared once, read only through readAppSecret, and no other file reads it or its header", () => {
    const declares: string[] = [];
    const holds: string[] = [];
    const headerUsers: string[] = [];
    for (const f of sourceFiles) {
      const text = readFileSync(f, "utf8");
      if (/secret\(\s*["'`]DeployGuardToken["'`]/.test(text)) declares.push(rel(f));
      if (/\bdeployGuardToken\b|configuredToken\b/.test(text)) holds.push(rel(f));
      if (/x-deploy-guard-token|DEPLOY_GUARD_HEADER/i.test(text)) headerUsers.push(rel(f));
    }
    // The declaration sits with the service's other secrets (infra/secrets.ts, the one place);
    // deploy-guard.ts imports the handle and is the only reader.
    expect(declares).toEqual(["platform/config/src/infra/secrets.ts"]);
    expect(holds).toEqual([
      "platform/config/src/infra/secrets.ts",
      "platform/config/src/modules/deploy/actions/deploy-guard.ts",
    ]);
    expect(headerUsers.sort()).toEqual([
      "platform/config/src/modules/deploy/actions/deploy-guard.ts",
      "platform/config/src/modules/deploy/functions/deploy-migrations.ts",
    ]);
    expect(secretsSrc.match(/secret\("DeployGuardToken"\)/g)).toHaveLength(1);
    expect(guardSrc.match(/secret\("DeployGuardToken"\)/g)).toBeNull();
    expect(guardSrc.match(/\bdeployGuardToken\b/g)).toHaveLength(2);
    expect(guardSrc).toMatch(/return readAppSecret\(deployGuardToken\);/);
    // The configured value goes to the constant-time comparison and nowhere else (r2's route, the two ledger
    // routes of r3, deploy-ledger.ts, and the retire route of r4, deploy-retire.ts).
    expect(guardSrc.match(/configuredToken\(\)/g)).toHaveLength(5);
    expect(guardSrc.match(/configured: configuredToken\(\),/g)).toHaveLength(4);
  });

  it("the endpoint: exposed GET, no session, sensitive (headers out of traces), one path", () => {
    const decl = guardSrc.slice(guardSrc.indexOf("api.raw("), guardSrc.indexOf("async (req, res)"));
    expect(decl).toMatch(/expose: true/);
    expect(decl).toMatch(/auth: false/);
    expect(decl).toMatch(/sensitive: true/);
    expect(decl).toMatch(/method: "GET"/);
    expect(decl).toMatch(/path: "\/internal\/deploy\/migrations"/);
    // r2's route plus the roll ledger's two (POST and GET /internal/deploy/rolls, r3; deploy-ledger.test.ts) and the
    // retire route (POST /internal/deploy/retires, r4; deploy-retire.test.ts).
    expect(guardSrc.match(/api(\.raw)?\(/g)).toHaveLength(4);
  });

  it("the only SQL is two constant SELECTs over schema_migrations, no parameters, nothing interpolated", () => {
    expect(SQL_TABLE_PRESENT).toBe(
      "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present",
    );
    expect(SQL_VERSIONS).toBe(
      "SELECT version::text AS version, dirty FROM public.schema_migrations",
    );
    const listSrc = readFileSync(
      join(here, "../modules/deploy/services/deploy-databases.ts"),
      "utf8",
    );
    const entries = [...listSrc.matchAll(/^ {4}name: "([\w-]+)",$/gm)].length;
    // Each entry: exactly these two calls, each with its constant and no second argument.
    const calls = [...listSrc.matchAll(/(\w+)\.(\w+)(?:<\w+>)?\(([^)]*)\)/g)]
      .filter((m) => m[1] !== "SQLDatabase")
      .map((m) => `${m[2]}(${m[3]})`);
    expect(calls).toHaveLength(entries * 2);
    expect(new Set(calls)).toEqual(
      new Set(["rawQueryRow(SQL_TABLE_PRESENT)", "rawQueryAll(SQL_VERSIONS)"]),
    );
    expect(listSrc).not.toMatch(
      /\.(exec|query|queryRow|queryAll|rawExec|rawQuery|begin|connectionString)\b/,
    );
    const code = listSrc
      .split("\n")
      .filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l))
      .join("\n");
    expect(code).not.toContain("`");
    // deploy-guard.ts holds no SQL and no database handle of its own.
    expect(guardSrc).not.toMatch(/SELECT|INSERT|UPDATE|DELETE|SQLDatabase|rawQuery|\.query/);
  });

  it("a database read asks for the table first and reads rows only when it exists", async () => {
    const calls: string[] = [];
    const missing = await readDatabase({
      name: "x",
      present: async () => {
        calls.push("present");
        return { present: false };
      },
      rows: async () => {
        calls.push("rows");
        return [];
      },
    });
    expect(missing).toBeNull();
    expect(calls).toEqual(["present"]);
    const rows = await readDatabase({
      name: "x",
      present: async () => ({ present: true }),
      rows: async () => [{ version: "4", dirty: false }],
    });
    expect(rows).toEqual([{ version: "4", dirty: false }]);
  });
});
