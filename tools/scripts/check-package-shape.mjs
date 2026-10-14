#!/usr/bin/env node
// Report packages that drift from docs/standards/package.md (ADR 0010).
//
//   node tools/scripts/check-package-shape.mjs [packages/<dir> …] [--strict] [--json]
//
// Warnings by default (exit 0); --strict exits 1 on any finding — CI switches to it once every package
// complies. Checks: required files, package.json fields and scripts, exports pointing at files that exist,
// src/index.ts as the public surface, no imports from services/ or apps/, no deep import into another
// package's src/, and the domain direction (a domain-<group> package imports only domain-core).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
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
    const target = typeof v === "string" ? v : (v?.import ?? v?.default ?? v?.types);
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
    for (const f of fs) console.log(`  ${strict ? "error" : "warn"} [${f.rule}] ${f.msg}`);
  }
  console.log(
    `\n${findings.length} finding(s) in ${by.size} package(s)${strict ? "" : " (warnings; --strict to fail)"}`,
  );
}
process.exit(strict && findings.length ? 1 : 0);
