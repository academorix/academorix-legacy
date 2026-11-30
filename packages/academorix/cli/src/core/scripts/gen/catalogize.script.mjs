#!/usr/bin/env node
/*
 * Owner rule (16 Nov 2026): no package.json holds the version of any package. Every external dependency says "catalog:" and its version
 * lives once, in pnpm-workspace.yaml. Internal packages keep "workspace:".
 *
 *   node packages/academorix/cli/bin/academorix.mjs check catalog --report   what would move, and every package that has more than one version (writes nothing)
 *   node packages/academorix/cli/bin/academorix.mjs check catalog            move every version into pnpm-workspace.yaml (`catalog:`; a second version of the same package
 *                                                goes to the named catalog `legacy`, a third to `legacy2`, and is reported)
 *   node packages/academorix/cli/bin/academorix.mjs check catalog --check    exit 1 and list any package.json dependency that is not "catalog:" or "workspace:" (the guard)
 *
 * Covers dependencies, devDependencies, peerDependencies and optionalDependencies. Left as they are and reported: link:, file:, git and URL
 * specs (they cannot be in a catalog).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const mode = process.argv.includes("--check")
  ? "check"
  : process.argv.includes("--report")
    ? "report"
    : "write";
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const files = execFileSync("git", ["ls-files", "-z", "--", "*package.json"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")
  .filter(
    (f) =>
      f && !f.includes("node_modules/") && !/(^|\/)(templates?|fixtures?|__fixtures__)\//.test(f),
  );

/**
 * Dependencies that keep their own version, by file and name, each with its reason. Neither the guard nor the
 * writer touches them.
 */
const EXEMPT = {
  "services/package.json": {
    // The Encore CLI (`encore gen`, `encore run`) writes this dependency itself as `^<its version>` and rewrites
    // the file (dropping its final newline): a `catalog:` here is undone by the next Encore command, so
    // regen-after-merge could never end clean (lead, train 6 dry run, 18 Nov). Its version stays aligned with
    // the catalog's `encore.dev` by hand.
    "encore.dev": "written by the Encore CLI itself",
  },
};
const exempt = (f, n) => Boolean(EXEMPT[f]?.[n]);

const isFree = (v) => typeof v === "string" && !/^(workspace:|catalog:)/.test(v);
const isCatalogable = (v) => isFree(v) && !/^(link:|file:|git[+:]|github:|https?:)/.test(v);

const manifests = files.map((f) => ({
  f,
  json: JSON.parse(readFileSync(`${root}/${f}`, "utf8")),
  raw: readFileSync(`${root}/${f}`, "utf8"),
}));

if (mode === "check") {
  const bad = [];
  for (const { f, json } of manifests)
    for (const field of FIELDS)
      for (const [n, v] of Object.entries(json[field] ?? {}))
        if (isFree(v) && !exempt(f, n)) bad.push(`${f}: ${field}.${n} = ${v}`);
  if (bad.length) {
    console.error(
      `catalog rule broken: ${bad.length} dependencies hold a version in a package.json (must be "catalog:" or "workspace:"):\n  ${bad.slice(0, 40).join("\n  ")}${bad.length > 40 ? `\n  ... and ${bad.length - 40} more` : ""}`,
    );
    console.error("Fix: node packages/academorix/cli/bin/academorix.mjs check catalog");
    process.exit(1);
  }
  console.log(
    `catalog rule ok: ${manifests.length} package.json files, no versions outside pnpm-workspace.yaml`,
  );
  process.exit(0);
}

const require = createRequire(import.meta.url);
const { parseDocument, YAMLMap } = require("yaml");
const wsPath = `${root}/pnpm-workspace.yaml`;
const doc = parseDocument(readFileSync(wsPath, "utf8"));
const existing = doc.get("catalog")?.toJSON?.() ?? {};

const votes = new Map(); // name -> Map(spec -> count)
const vote = (n, v, w = 1) => {
  if (!votes.has(n)) votes.set(n, new Map());
  votes.get(n).set(v, (votes.get(n).get(v) ?? 0) + w);
};
for (const [n, v] of Object.entries(existing)) vote(n, String(v), 1);
const skipped = [];
for (const { f, json } of manifests)
  for (const field of FIELDS)
    for (const [n, v] of Object.entries(json[field] ?? {})) {
      if (!isFree(v) || exempt(f, n)) continue;
      if (!isCatalogable(v)) {
        skipped.push(`${f}: ${field}.${n} = ${v}`);
        continue;
      }
      vote(n, v);
    }
const exactish = (s) => (s.match(/\d+\.\d+\.\d+/) ?? ["0.0.0"])[0].split(".").map(Number);
const cmp = (a, b) => {
  const x = exactish(a),
    y = exactish(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
const plan = { default: {}, legacy: {}, legacy2: {} };
const conflicts = [];
const unified = new Map();
for (const [n, m] of [...votes].sort((a, b) => a[0].localeCompare(b[0]))) {
  const specs = [...m].sort((a, b) => b[1] - a[1] || cmp(b[0], a[0])).map(([s]) => s); // most used first, ties: newest
  const exacts = [
    ...new Set(specs.map((x) => x.replace(/^[\^~]/, "")).filter((x) => /^\d+\.\d+\.\d+/.test(x))),
  ];
  if (exacts.length && new Set(exacts.map((x) => x.split(".")[0])).size === 1) {
    // same major everywhere: pin one exact version for all (owner: pin, one version per package)
    const best = exacts.sort(cmp).at(-1);
    plan.default[n] = best;
    unified.set(n, best);
    if (specs.length > 1) conflicts.push(`${n}: ${specs.join("  |  ")}  ->  ${best}`);
    continue;
  }
  plan.default[n] = specs[0];
  if (specs[1]) plan.legacy[n] = specs[1];
  if (specs[2]) plan.legacy2[n] = specs[2];
  if (specs.length > 1) conflicts.push(`${n}: ${specs.join("  |  ")}`);
}
const refFor = (n, v) =>
  unified.has(n)
    ? "catalog:"
    : plan.default[n] === v
      ? "catalog:"
      : plan.legacy[n] === v
        ? "catalog:legacy"
        : plan.legacy2[n] === v
          ? "catalog:legacy2"
          : null;

let edits = 0;
for (const m of manifests) {
  for (const field of FIELDS)
    for (const [n, v] of Object.entries(m.json[field] ?? {})) {
      if (!isCatalogable(v) || exempt(m.f, n)) continue;
      const r = refFor(n, v);
      if (!r) throw new Error(`no catalog slot for ${n}@${v}`);
      if (mode === "write") m.json[field][n] = r;
      edits++;
    }
}
console.log(
  `${edits} dependency versions in ${manifests.length} package.json files; ${Object.keys(plan.default).length} packages in the catalog; ${conflicts.length} packages with more than one version`,
);
if (conflicts.length)
  console.log(
    "MORE THAN ONE VERSION (unified to one exact version, or, if the majors differ, first = default catalog, second = catalog:legacy):\n  " +
      conflicts.join("\n  "),
  );
if (skipped.length) console.log("NOT CATALOGABLE (left as they are):\n  " + skipped.join("\n  "));
if (mode === "report") process.exit(0);

for (const m of manifests) {
  const indent = /^\{\n( +)"/.exec(m.raw)?.[1]?.length ?? 2;
  const next = JSON.stringify(m.json, null, indent) + (m.raw.endsWith("\n") ? "\n" : "");
  // Only a file whose dependencies moved is written: an unchanged one keeps its bytes as they are.
  if (JSON.stringify(JSON.parse(m.raw)) !== JSON.stringify(m.json))
    writeFileSync(`${root}/${m.f}`, next);
}
// The existing block keeps its position, its items' order and every comment (a held version's reason sits on its
// key): a version is changed in place and a new package is added in its sorted place, nothing is rebuilt.
const defaults = doc.get("catalog");
if (defaults) {
  const keyOf = (pair) => String(pair.key?.value ?? pair.key);
  for (const [k, v] of Object.entries(plan.default)) {
    if (defaults.has(k)) {
      if (String(defaults.get(k)) !== String(v)) defaults.set(k, v);
      continue;
    }
    defaults.set(k, v);
    const added = defaults.items.pop();
    const at = defaults.items.findIndex((p) => keyOf(p).localeCompare(k) > 0);
    defaults.items.splice(at < 0 ? defaults.items.length : at, 0, added);
  }
}
const legacy = {
  ...(Object.keys(plan.legacy).length ? { legacy: plan.legacy } : {}),
  ...(Object.keys(plan.legacy2).length ? { legacy2: plan.legacy2 } : {}),
};
for (const [name, o] of Object.entries(legacy)) {
  const mm = new YAMLMap();
  for (const [k, v] of Object.entries(o)) mm.set(k, v);
  doc.setIn(["catalogs", name], mm);
}
const wsText = String(doc);
if (wsText !== readFileSync(wsPath, "utf8")) writeFileSync(wsPath, wsText);
console.log("written: package.json files and pnpm-workspace.yaml");
