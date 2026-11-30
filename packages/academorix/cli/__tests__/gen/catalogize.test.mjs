import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * catalogize.mjs in a throwaway git repository (lead, train 6 dry run, 18 Nov): the write keeps the workspace
 * file's comments (a held version's reason) and every file's final newline, leaves an unchanged file's bytes
 * alone, moves a free version into the catalog, and never touches services/package.json's encore.dev (the
 * Encore CLI writes it).
 */

const script = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/gen/catalogize.script.mjs",
);

const WORKSPACE = `packages:
  - "app"
  - "services"
catalog:
  # Held at 20: 24.19.x added an overload encore.dev does not match.
  "@types/node": 20.19.43
  react: 19.3.0
  # Pinned by hand: the native build breaks on 5.x.
  zod: 4.4.0
`;

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "catalogize-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, "pnpm-workspace.yaml"), WORKSPACE);
  mkdirSync(join(dir, "app"));
  mkdirSync(join(dir, "services"));
  writeFileSync(
    join(dir, "app/package.json"),
    `${JSON.stringify({ name: "app", dependencies: { react: "catalog:", "date-fns": "4.4.0" } }, null, 2)}\n`,
  );
  writeFileSync(
    join(dir, "services/package.json"),
    `${JSON.stringify({ name: "services", dependencies: { "encore.dev": "^1.58.8", zod: "catalog:" } }, null, 2)}\n`,
  );
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
}

const run = (dir, ...args) =>
  execFileSync("node", [script, ...args], { cwd: dir, encoding: "utf8" });

test("a write keeps comments, final newlines and encore.dev, and moves a free version", () => {
  const dir = repo();
  try {
    const servicesBefore = readFileSync(join(dir, "services/package.json"), "utf8");
    run(dir);
    const ws = readFileSync(join(dir, "pnpm-workspace.yaml"), "utf8");
    assert.match(
      ws,
      /# Held at 20: 24\.19\.x added an overload encore\.dev does not match\.\n {2}"@types\/node": 20\.19\.43/,
    );
    assert.match(ws, /# Pinned by hand: the native build breaks on 5\.x\.\n {2}zod: 4\.4\.0/);
    assert.match(ws, /\n {2}date-fns: 4\.4\.0\n/, "the free version moved into the catalog");
    assert.ok(ws.indexOf("date-fns") < ws.indexOf("react"), "in its sorted place");
    assert.ok(ws.endsWith("\n"));
    const app = readFileSync(join(dir, "app/package.json"), "utf8");
    assert.equal(JSON.parse(app).dependencies["date-fns"], "catalog:");
    assert.ok(app.endsWith("}\n"), "the final newline stays");
    // encore.dev is the Encore CLI's: the file is not even rewritten.
    assert.equal(readFileSync(join(dir, "services/package.json"), "utf8"), servicesBefore);
    // The guard passes after the write, and a second write changes nothing.
    assert.match(run(dir, "--check"), /catalog rule ok/);
    const snapshot = [ws, app];
    run(dir);
    assert.deepEqual(
      [
        readFileSync(join(dir, "pnpm-workspace.yaml"), "utf8"),
        readFileSync(join(dir, "app/package.json"), "utf8"),
      ],
      snapshot,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the guard names a free version, and not the exempt encore.dev", () => {
  const dir = repo();
  try {
    let out = "";
    try {
      run(dir, "--check");
    } catch (e) {
      out = String(e.stderr);
    }
    assert.match(out, /app\/package\.json: dependencies\.date-fns = 4\.4\.0/);
    assert.doesNotMatch(out, /encore\.dev/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
