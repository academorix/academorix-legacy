#!/usr/bin/env node
// Report packages that drift from apps/academorix/help/src/internal/standards/package.md (ADR 0010).
//
//   node packages/academorix/cli/bin/academorix.mjs check package-shape [packages/<dir> …] [--strict] [--json]
//
// Warnings by default (exit 0); --strict exits 1 on any finding — CI switches to it once every package
// complies. Checks: required files, package.json fields and scripts, exports pointing at files that exist,
// src/index.ts as the public surface, no imports from services/ or apps/, no deep import into another
// package's src/, and the domain direction (a domain-<group> package imports only domain-core).
// Family rules: the figentra family never imports the academorix family and holds no product literal. They
// BLOCK (exit 1, with or without --strict) for every figentra package × rule at zero findings (ACA-385); the
// pairs in FAMILY_GRANDFATHERED still have findings and stay report-only until they clear. The list only
// shrinks: delete a pair the moment its package reaches zero for that rule.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { familyOf, isAcademorixSpecifier, productLiterals } from "./package-families.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const strict = process.argv.includes("--strict");
const asJson = process.argv.includes("--json");
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));

const REQUIRED_FILES = ["package.json", "tsconfig.json", "README.md", "AGENTS.md", "src/index.ts"];
const REQUIRED_SCRIPTS = ["typecheck", "test", "lint", "format:check"];
const CODE = /\.(ts|tsx|mts|js|mjs)$/;

function packageDirs() {
  if (only.length) return only.map((d) => resolve(root, d));
  const out = [];
  const walk = (d, depth) => {
    if (depth > 3) return;
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n.startsWith(".")) continue;
      const p = join(d, n);
      if (!statSync(p).isDirectory()) continue;
      if (existsSync(join(p, "package.json"))) out.push(p);
      walk(p, depth + 1); // nested packages (packages/academorix/domain/<group>)
    }
  };
  walk(join(root, "packages"), 0);
  return out;
}
function sources(dir) {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n === "dist" || n.startsWith(".")) continue;
      const p = join(d, n);
      const s = statSync(p);
      if (s.isDirectory()) {
        if (!existsSync(join(p, "package.json"))) walk(p); // a nested package is checked on its own
      } else if (CODE.test(n)) out.push(p);
    }
  };
  if (existsSync(join(dir, "src"))) walk(join(dir, "src"));
  return out;
}

const REPORT_ONLY = new Set(["family-direction", "family-literal"]);
const FAMILY_GRANDFATHERED = {
  "family-direction": [
    "packages/figentra/db",
    "packages/figentra/forms",
    "packages/figentra/i18n",
    "packages/figentra/identity",
    "packages/figentra/logic",
    "packages/figentra/tenancy",
  ],
  "family-literal": [
    "packages/figentra/analytics",
    "packages/figentra/audit",
    "packages/figentra/collaboration",
    "packages/figentra/forms",
    "packages/figentra/i18n",
    "packages/figentra/identity",
    "packages/figentra/tenancy",
    "packages/figentra/theming",
  ],
};
/** A family finding outside the grandfathered pairs blocks. */
const blocksFamily = (f) =>
  REPORT_ONLY.has(f.rule) && !FAMILY_GRANDFATHERED[f.rule].includes(f.package);
const findings = [];
for (const dir of packageDirs()) {
  const rel = relative(root, dir);
  const add = (rule, msg) => findings.push({ package: rel, rule, msg });
  for (const f of REQUIRED_FILES) if (!existsSync(join(dir, f))) add("files", `missing ${f}`);
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  } catch {
    add("package.json", "unreadable");
    continue;
  }
  if (!pkg.name?.startsWith("@academorix/"))
    add("package.json", `name ${pkg.name} is not @academorix/*`);
  if (pkg.private !== true) add("package.json", `"private": true missing`);
  if (pkg.type !== "module") add("package.json", `"type": "module" missing`);
  if (!pkg.exports) add("package.json", "no exports map");
  for (const s of REQUIRED_SCRIPTS) if (!pkg.scripts?.[s]) add("scripts", `missing script ${s}`);
  for (const [k, v] of Object.entries(pkg.exports ?? {})) {
    // Hybrid exports (Wave D): dist/ is a build output, so check the source target.
    const target =
      typeof v === "string" ? v : (v?.["academorix-source"] ?? v?.import ?? v?.default ?? v?.types);
    if (typeof target === "string" && !target.includes("*") && !existsSync(join(dir, target)))
      add("exports", `${k} → ${target} does not exist`);
  }
  if (
    existsSync(join(dir, "AGENTS.md")) &&
    !/\bPII\b/.test(readFileSync(join(dir, "AGENTS.md"), "utf8"))
  )
    add("files", "AGENTS.md has no PII table");
  const index = join(dir, "src/index.ts");
  if (existsSync(index)) {
    const body = readFileSync(index, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    if (/\b(function|class)\s+\w|=>\s*\{|\bconst\s+\w+\s*=\s*(?!.*\bas const\b)[^;]*\(/.test(body))
      add("index", "src/index.ts holds logic; keep it to re-exports");
  }
  const family = familyOf(rel);
  if (
    family === "figentra" &&
    /(^|\/)academorix(\/|$)/.test(rel.replace(/^packages\/(figentra\/)?[^/]+\/?/, ""))
  )
    add("family-literal", `path contains an "academorix" folder`);
  for (const f of family === "figentra" ? sources(dir) : []) {
    const src = readFileSync(f, "utf8");
    const at = relative(root, f);
    for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*)["']([^"']+)["']/g))
      if (isAcademorixSpecifier(m[1]))
        add("family-direction", `${at} imports ${m[1]} (academorix family)`);
    const lits = productLiterals(src);
    if (lits.length)
      add("family-literal", `${at} has product literal(s): ${[...new Set(lits)].join(", ")}`);
  }
  const group = /^@academorix\/domain-([a-z]+)$/.exec(pkg.name ?? "")?.[1];
  for (const f of sources(dir)) {
    const src = readFileSync(f, "utf8");
    const at = relative(root, f);
    for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*)["']([^"']+)["']/g)) {
      const spec = m[1];
      if (spec.startsWith(".")) {
        const target = relative(root, resolve(dirname(f), spec));
        if (/^(services|apps)\//.test(target)) add("boundary", `${at} imports ${target}`);
        else if (!target.startsWith(rel + "/") && target.startsWith("packages/"))
          add("boundary", `${at} reaches into ${target} (import the package by name)`);
      } else if (/^@academorix\/[^/]+\/src\//.test(spec)) {
        add("boundary", `${at} deep-imports ${spec}`);
      } else if (group && group !== "core") {
        const other = /^@academorix\/domain(?:-([a-z]+))?(?:\/|$)/.exec(spec);
        if (other && other[1] !== "core" && other[1] !== group)
          add(
            "domain-direction",
            `${at} imports ${spec}; domain-${group} may import only domain-core`,
          );
      }
    }
  }
}

if (asJson) console.log(JSON.stringify(findings, null, 2));
else {
  const by = Map.groupBy(findings, (f) => f.package);
  for (const [p, fs] of by) {
    console.log(`${p}`);
    for (const f of fs)
      console.log(
        `  ${blocksFamily(f) || (strict && !REPORT_ONLY.has(f.rule)) ? "error" : "warn"} [${f.rule}] ${f.msg}`,
      );
  }
  console.log(
    `\n${findings.length} finding(s) in ${by.size} package(s)${strict ? "" : " (warnings; --strict to fail)"}`,
  );
}
const blocking = findings.filter(blocksFamily);
if (blocking.length && !asJson)
  console.log(
    `${blocking.length} blocking family finding(s): a figentra package at zero for a family rule stays there (ACA-385).`,
  );
process.exit(blocking.length || (strict && findings.some((f) => !REPORT_ONLY.has(f.rule))) ? 1 : 0);
