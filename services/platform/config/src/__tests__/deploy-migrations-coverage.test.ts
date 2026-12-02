/**
 * Deploy migrations coverage guard (ACA-2932).
 *
 * A pure file scan (no Encore, no database): every `services/**\/migrations` folder belongs to a
 * service that declares an `SQLDatabase` with those migrations, and that database is named in
 * the deploy guard's list (`deploy-databases.ts`, read by `GET /internal/deploy/migrations`).
 * Every name in the list is, in turn, a database some service declares with a migrations folder
 * that exists. The showcase database (services/comms/showcase) was missing from the list; a
 * failure here names the service whose database is missing or the list entry that is stale.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const here = fileURLToPath(new URL(".", import.meta.url));
const services = fileURLToPath(new URL("../../../..", import.meta.url));

/** One `migrations` folder under services/ and the database its service declares for it. */
interface MigrationsFolder {
  /** The service folder, relative to services/ (for example `comms/showcase`; its `src/database` is the folder scanned). */
  service: string;
  /** The database names declared with `{ migrations: "../database/migrations" }` in the service folder. */
  databases: string[];
  /** The migration versions found in the folder (`<n>_<name>.up.sql`), ascending. */
  versions: number[];
}

/** What the guard reports: databases missing from the list, and list entries nothing declares. */
interface CoverageGaps {
  /** One line per service whose migrations are not covered, naming the service. */
  missing: string[];
  /** One line per list entry with no declaring service and migrations folder. */
  stale: string[];
}

const SKIP = new Set(["node_modules", "encore.gen"]);

/** Every directory named `migrations` under `dir`, skipping dependencies, generated code and dot folders. */
function migrationsDirs(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n) || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (!statSync(p).isDirectory()) continue;
    if (n === "migrations") out.push(p);
    else migrationsDirs(p, out);
  }
  return out;
}

/** Reads every migrations folder under services/ with the databases its service declares for it. */
function scanMigrationsFolders(root: string = services): MigrationsFolder[] {
  return migrationsDirs(root)
    .map((folder) => {
      const serviceDir = dirname(folder);
      const databases: string[] = [];
      for (const n of readdirSync(serviceDir)) {
        if (!n.endsWith(".ts") || n.endsWith(".test.ts")) continue;
        const text = readFileSync(join(serviceDir, n), "utf8");
        const decl =
          /new\s+SQLDatabase\s*\(\s*["'`]([\w-]+)["'`]\s*,\s*\{[^}]*migrations:\s*["'`]([^"'`]+)["'`]/g;
        for (const m of text.matchAll(decl))
          if (m[1] !== undefined && m[2] !== undefined && resolve(serviceDir, m[2]) === folder)
            databases.push(m[1]);
      }
      const versions = readdirSync(folder)
        .map((f) => /^(\d+)_.*\.up\.sql$/.exec(f)?.[1])
        .filter((v): v is string => v !== undefined)
        .map(Number)
        .sort((a, b) => a - b);
      return {
        // The database and its migrations sit in the service's `src/database` folder.
        service: relative(root, serviceDir)
          .split("\\")
          .join("/")
          .replace(/\/src\/database$/, ""),
        databases: databases.sort(),
        versions,
      };
    })
    .sort((a, b) => a.service.localeCompare(b.service));
}

/** The database names the deploy guard's list holds (`    name: "…",` entries of deploy-databases.ts). */
function listedDatabases(listSrc: string): string[] {
  return [...listSrc.matchAll(/^ {4}name: "([\w-]+)",$/gm)]
    .map((m) => m[1])
    .filter((n): n is string => n !== undefined);
}

/** Compares the migrations folders with the list; empty arrays mean every database is covered. */
function coverageGaps(
  folders: readonly MigrationsFolder[],
  listed: readonly string[],
): CoverageGaps {
  const inList = new Set(listed);
  const declared = new Set<string>();
  const missing: string[] = [];
  for (const f of folders) {
    const where = `services/${f.service}`;
    const versions =
      f.versions.length > 0 ? `migrations ${f.versions.join(", ")}` : "no migrations";
    if (f.databases.length === 0) {
      missing.push(`${where}: has a migrations folder but declares no SQLDatabase with it`);
      continue;
    }
    for (const name of f.databases) {
      declared.add(name);
      if (!inList.has(name))
        missing.push(
          `${where}: database "${name}" (${versions}) is missing from platform/config/src/modules/deploy/services/deploy-databases.ts`,
        );
    }
  }
  const stale = [...inList]
    .filter((name) => !declared.has(name))
    .map(
      (name) =>
        `platform/config/src/modules/deploy/services/deploy-databases.ts: "${name}" is listed but no service declares it with a migrations folder`,
    );
  return { missing, stale };
}

describe("deploy migrations coverage (pure file scan)", () => {
  const folders = scanMigrationsFolders();
  const listed = listedDatabases(
    readFileSync(join(here, "../modules/deploy/services/deploy-databases.ts"), "utf8"),
  );

  it("finds the services' migrations folders, each with at least one migration", () => {
    expect(folders.length).toBeGreaterThanOrEqual(47);
    const empty = folders
      .filter((f) => f.versions.length === 0)
      .map((f) => `services/${f.service}`);
    expect(
      empty,
      `migrations folders without an <n>_<name>.up.sql file: ${empty.join("; ")}`,
    ).toEqual([]);
  });

  it("every service with migrations has its database in the deploy list", () => {
    const { missing } = coverageGaps(folders, listed);
    expect(missing, missing.join("\n")).toEqual([]);
  });

  it("every deploy list entry is a database some service declares with migrations", () => {
    const { stale } = coverageGaps(folders, listed);
    expect(stale, stale.join("\n")).toEqual([]);
  });

  it("the showcase database is covered (ACA-2932)", () => {
    const showcase = folders.find((f) => f.service === "comms/showcase");
    expect(showcase?.databases).toEqual(["showcase"]);
    expect(showcase?.versions.slice(0, 2)).toEqual([1, 2]);
    expect(listed).toContain("showcase");
  });

  it("names the missing service and the stale entry when the list drifts", () => {
    const sample: MigrationsFolder[] = [
      { service: "comms/showcase", databases: ["showcase"], versions: [1, 2] },
      { service: "platform/config", databases: ["config"], versions: [1] },
      { service: "x/orphan", databases: [], versions: [1] },
    ];
    const gaps = coverageGaps(sample, ["config", "gone"]);
    expect(gaps.missing).toEqual([
      'services/comms/showcase: database "showcase" (migrations 1, 2) is missing from platform/config/src/modules/deploy/services/deploy-databases.ts',
      "services/x/orphan: has a migrations folder but declares no SQLDatabase with it",
    ]);
    expect(gaps.stale).toEqual([
      'platform/config/src/modules/deploy/services/deploy-databases.ts: "gone" is listed but no service declares it with a migrations folder',
    ]);
    expect(coverageGaps(sample.slice(0, 2), ["config", "showcase"])).toEqual({
      missing: [],
      stale: [],
    });
  });
});
