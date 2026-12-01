#!/usr/bin/env node
// Academorix file contract:
// Purpose: `academorix check service-data-imports`: fails when a service's non-test code imports another service's
//          database code (`src/database/**`, `src/infra/database.ts`) or its generated audit publisher
//          (`audit-publish*.ts`).
// Boundary: reads services/**/*.ts; writes nothing.
// Runtime: node
// Governing contract: services/AGENTS.md (one database per service); ACA-2958 C2
//
// Why (ACA-2958 C2): the Window B structure transplant paired same-named files across services, so workforce's
// 13 files imported calendar-sync's `getOrm` (its entity list has no workforce row: `Cannot set properties of
// undefined (setting '__schema')`), scheduling's import batches read and wrote messaging's database, and iam,
// messaging, safety and community published their audit rows through another service's generated publisher.
// A service reaches its own database through its own `src/database/orm.ts`, and records audit through its own
// generated `audit-publish` file. Another service's data is read through that service's API (`~encore/clients`)
// or its topics, never through its ORM.
//
// Tests are not checked: a test may seed or read another service's tables through its ORM (it runs in one
// process). A file outside every service (services/scripts, the service kit) is checked against every service.
//
//   node packages/academorix/cli/bin/academorix.mjs check service-data-imports [--root <repo root>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set(["node_modules", ".encore", "encore.gen", "dist", "build"]);
const EXT = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", "/index.ts", "/index.tsx"];

/** True for a test file or test helper: `*.test.*`, `*.spec.*`, or anything under `__tests__/`, `test/`, `tests/` or `testing/`. */
export const isTestPath = (rel) =>
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel) || /(^|\/)(__tests__|tests?|testing)\//.test(rel);

/**
 * The data-owning part of a service a path names, or null: its database code (`src/database/…`,
 * `src/infra/database.ts`) or its generated audit publisher (`…/audit-publish.function.ts`, `…/audit-publish.ts`).
 * @param {string} inService  the path relative to the service root
 */
export function dataPart(inService) {
  if (inService.startsWith("src/database/")) return "database";
  if (inService === "src/infra/database.ts") return "database";
  if (/(^|\/)audit-publish(\.function)?\.ts$/.test(inService)) return "audit-publish";
  return null;
}

const stripComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

/** Every relative module specifier of a source, with its line: static and type imports, re-exports, `import()`, `vi.mock()`, `require()`. */
export function specifiers(source) {
  const src = stripComments(source);
  const out = [];
  const re =
    /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+|\bvi\.(?:mock|doMock|importActual)\s*\(\s*|\brequire\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/gm;
  for (const m of src.matchAll(re))
    out.push({ spec: m[1], line: src.slice(0, m.index).split("\n").length });
  return out;
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(path.join(dir, e.name));
    } else if (/\.(m?ts|tsx)$/.test(e.name) && !e.name.endsWith(".d.ts")) {
      yield path.join(dir, e.name);
    }
  }
}

function resolveSpec(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const e of EXT) {
    const c = base + e;
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

/** The service roots under `<root>/services`: every folder holding an `encore.service.ts`, repo-relative. */
export function serviceRoots(root) {
  const roots = [];
  for (const f of walk(path.join(root, "services")))
    if (path.basename(f) === "encore.service.ts")
      roots.push(path.relative(root, path.dirname(f)).split(path.sep).join("/"));
  return roots.sort((a, b) => b.length - a.length);
}

/**
 * Every non-test import of another service's database code or audit publisher under `<root>/services`:
 * [{ file, line, spec, target, owner, part }] (paths repo-relative; `owner` is the service the target belongs to).
 */
export function scan(root) {
  const roots = serviceRoots(root);
  const ownerOf = (rel) => roots.find((r) => rel.startsWith(`${r}/`)) ?? null;
  const out = [];
  for (const file of walk(path.join(root, "services"))) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (isTestPath(rel)) continue;
    const mine = ownerOf(rel);
    for (const { spec, line } of specifiers(fs.readFileSync(file, "utf8"))) {
      const t = resolveSpec(file, spec);
      if (!t) continue;
      const target = path.relative(root, t).split(path.sep).join("/");
      const owner = ownerOf(target);
      if (!owner || owner === mine) continue;
      const part = dataPart(target.slice(owner.length + 1));
      if (part) out.push({ file: rel, line, spec, target, owner, part });
    }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--root");
  const root =
    i >= 0
      ? path.resolve(process.argv[i + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const bad = scan(root);
  if (bad.length) {
    console.error(
      "check-service-data-imports: a service imports only its own database code and audit publisher (ACA-2958 C2):",
    );
    for (const b of bad)
      console.error(
        `  ${b.file}:${b.line} imports ${b.owner}'s ${b.part} (${b.target}): use this service's own, or ${b.owner}'s API`,
      );
    process.exit(1);
  }
  console.log(
    "check-service-data-imports: no service imports another service's database or audit publisher",
  );
}
