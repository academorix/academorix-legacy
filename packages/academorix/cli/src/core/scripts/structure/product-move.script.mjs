#!/usr/bin/env node
// The product move, as a plan (product boundaries, 17 Nov 2026). Dry run by default; `--apply --only <unit>` really moves ONE unit
// (a clean tree, one unit at a time, the lead's word on the window first).
//
//   node packages/academorix/cli/bin/academorix.mjs structure product-move                      the plan, text
//   node packages/academorix/cli/bin/academorix.mjs structure product-move --json               the plan, JSON
//   node packages/academorix/cli/bin/academorix.mjs structure product-move --list <file>        also write every file move (old -> new), one per line
//   node packages/academorix/cli/bin/academorix.mjs structure product-move --root <dir>         plan for another worktree or branch (a lane's), same rules
//   node packages/academorix/cli/bin/academorix.mjs structure product-move --layout core|all    core units keep their domain folders (default) | every unit under its product
//   node packages/academorix/cli/bin/academorix.mjs structure product-move --maps-from <ref>    where the member-standard module maps are read from
//
// ONE MOVE PER SERVICE. For each unit the step is: (1) `git mv` its files to the product path
// (services/<product>/<service>, packages/<product>/<package>; the folder NAME is kept, so `encore gen client` sees the same
// declaring directory); (2) rewrite every relative import, re-export, dynamic import() and vi.mock in the tree that reaches
// a moved file, and every file string that names an old path; (3) hand the unit to the member-standard engine
// (packages/academorix/cli/src/core/scripts/structure/move-unit.script.mjs on feat/member-standard-2026-11-17) with its new unit path and its reviewed map, for the
// src/modules shape. Steps 1 and 2 are this script; step 3 is that engine, unchanged.
//
// RE-RUNNABLE ON ANY BRANCH. The plan is computed from the tree it is pointed at, never from a stored list:
// a file a lane added under a moved folder is moved with it (a folder moves whole); a file under a split unit is placed by
// the file rules (a new file that matches no rule stays with the unit's own product and is listed as unclassified);
// a unit already moved is `done` and is skipped; a unit with files under BOTH paths is `partial` (a lane wrote to the old
// path after the move): its stragglers are moved too, and a straggler whose target already exists with other content is
// a conflict, listed, never overwritten. Re-running after a run changes nothing.
// What it cannot do: split one file between two products (it moves whole files), and re-cut a migration for a table that
// changes database (listed as `by hand`).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMap,
  importsOf,
  makeLocator,
} from "../../structure/functions/product-map.function.mjs";
import { isFrozenRecordPath } from "../../structure/functions/migration-record.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const SELF_PLACEMENT = resolve(here, "data/product-units.json");
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/**
 * The folder a unit goes to, or null when it stays. `layout` is "core" (core keeps its domain folders) or "all".
 * The platform never moves: its services already sit in services/platform and its packages in packages/figentra.
 * `moveTo` in the placement table names a folder explicitly (oversight-api becomes packages/oversight/api).
 */
export function targetOf(unit, product, layout, moveTo = null) {
  if (moveTo) return moveTo === unit.id ? null : moveTo;
  if (unit.kind !== "service" && unit.kind !== "package") return null; // apps, workers and infra keep their folders
  if (product === "platform" || product === null) return null;
  if (layout === "core" && product === "academorix") return null;
  const to = `${unit.kind === "service" ? "services" : "packages"}/${product}/${unit.id.split("/").at(-1)}`;
  return to === unit.id ? null : to;
}

/** Where a carved side of a SERVICE lands, or null (no name given, or a package: scaffolded later, not moved). */
export function carveTarget(placement, unitId, side, layout) {
  if (!unitId.startsWith("services/")) return null;
  const spec = placement.units?.[unitId]?.carve?.[side];
  if (!spec) return null;
  if (side === "platform") return null;
  const domain = unitId.split("/")[1];
  const base =
    side === "academorix" && layout === "core" ? `services/${domain}` : `services/${side}`;
  if (spec.stay)
    return { to: null, stay: true, merge: false, clean: false, note: spec.note ?? null };
  return {
    to: `${base}/${spec.name}`,
    merge: Boolean(spec.merge),
    clean: spec.clean !== false,
    note: spec.why ?? spec.note ?? null,
  };
}

/**
 * Every file move of the plan: Map old -> new. Whole-unit moves and file-clean service carves.
 * Also returns the slices it leaves in place and why.
 */
export function buildMoveMapping(map, { layout = "core", carves = true } = {}) {
  const { files, units, placement, placer } = map;
  const mapping = new Map();
  const left = [];
  const locate = makeLocator(units);
  for (const f of files) {
    const id = locate(f);
    if (!id) continue;
    const unit = units.find((u) => u.id === id);
    const info = placer.ofFile(id, f);
    const base = placer.ofUnit(id).product;
    const rel = f.slice(id.length + 1);
    let to = null;
    // `carves: false` (a whole-unit move): every file goes with its unit; a carve is a separate step, scaffolded by hand.
    if (carves && info.rule && info.product !== base) {
      const c = carveTarget(placement, id, info.product, layout);
      if (c?.clean) to = `${c.to}/${rel}`;
      else if (c)
        left.push({ file: f, side: info.product, why: "mixed code: extract by hand first" });
      else if (id.startsWith("services/") && info.product !== "platform")
        left.push({ file: f, side: info.product, why: "no carve name given" });
      else
        left.push({
          file: f,
          side: info.product,
          why: id.startsWith("packages/")
            ? "package slice: scaffolded, not moved"
            : "platform slice stays",
        });
    }
    if (!to) {
      const t = targetOf(unit, base, layout, placement.units?.[id]?.moveTo ?? null);
      if (t && f !== id) to = `${t}/${rel}`;
    }
    if (to && to !== f) mapping.set(f, to);
  }
  return { mapping, left };
}

const EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
/** Resolve an extensionless or directory import against a file set: the file it names, or null. */
export function resolveIn(set, target, { withKind = false } = {}) {
  const hit = (file, kind) => (withKind ? { file, kind } : file);
  if (set.has(target)) return hit(target, "exact");
  for (const e of EXTS) if (set.has(target + e)) return hit(target + e, "ext");
  for (const e of EXTS)
    if (set.has(`${target}/index${e}`)) return hit(`${target}/index${e}`, "dir");
  return null;
}

/**
 * Simulate step 2 over the whole tree: for every relative specifier that resolves to a moved file (or sits in a moved file),
 * the specifier it must become. Nothing is written. Returns { rewrites, byFile, unresolvedAfter }.
 */
export function simulateRewrites(root, files, mapping) {
  const set = new Set(files);
  const after = new Set(files.map((f) => mapping.get(f) ?? f));
  const rewrites = [];
  let unresolvedAfter = 0;
  for (const f of files) {
    if (!CODE.test(f)) continue;
    let text;
    try {
      text = readFileSync(resolve(root, f), "utf8");
    } catch {
      continue;
    }
    const f2 = mapping.get(f) ?? f;
    for (const { spec, line } of importsOf(text)) {
      if (!spec.startsWith(".")) continue;
      const found = resolveIn(set, posix.normalize(posix.join(posix.dirname(f), spec)), {
        withKind: true,
      });
      if (!found) continue; // an asset or a path the repo does not track: not ours to judge
      const target = found.file;
      const t2 = mapping.get(target) ?? target;
      if (f2 === f && t2 === target) continue;
      const noExt =
        found.kind === "dir"
          ? posix.dirname(t2)
          : found.kind === "exact"
            ? t2
            : t2.replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json)$/, "");
      let next = posix.relative(posix.dirname(f2), noExt);
      if (!next.startsWith(".")) next = `./${next}`;
      if (next === spec) continue;
      if (!resolveIn(after, posix.normalize(posix.join(posix.dirname(f2), next))))
        unresolvedAfter += 1;
      rewrites.push({ file: f, line, from: spec, to: next });
    }
  }
  return { rewrites, unresolvedAfter };
}

/** The plan. `state` per unit: todo | done | partial. */
export function planMoves(map, root, { layout = "core", mapsFrom = null } = {}) {
  const { placement, files, units } = map;
  const set = new Set(files);
  const has = (prefix) => files.some((f) => f.startsWith(`${prefix}/`));
  const moves = [];
  for (const id of Object.keys(placement.units ?? {})) {
    const unit = units.find((u) => u.id === id) ?? {
      id,
      kind: id.startsWith("services/") ? "service" : id.startsWith("packages/") ? "package" : "app",
    };
    const product = placement.units[id].product ?? null;
    const to = targetOf(unit, product, layout, placement.units[id].moveTo ?? null);
    if (!to) continue;
    const oldHas = has(id);
    const newHas = has(to);
    const state = oldHas && newHas ? "partial" : oldHas ? "todo" : newHas ? "done" : "absent";
    const stragglers =
      state === "partial"
        ? files.filter((f) => f.startsWith(`${id}/`) && set.has(`${to}/${f.slice(id.length + 1)}`))
        : [];
    const domain = id.split("/")[1];
    const mapName = `${domain}-${id.split("/").at(-1)}.json`;
    let moduleMap = "n/a";
    if (unit.kind === "service") {
      const path = `apps/academorix/docs/src/internal/standards/member-standard-maps/${mapName}`;
      moduleMap = existsSync(resolve(root, path)) ? "in tree" : "absent";
      if (moduleMap === "absent" && mapsFrom) {
        try {
          execFileSync("git", ["cat-file", "-e", `${mapsFrom}:${path}`], {
            cwd: root,
            stdio: "ignore",
          });
          moduleMap = `on ${mapsFrom}`;
        } catch {
          moduleMap = "none yet";
        }
      }
    }
    moves.push({
      unit: id,
      kind: unit.kind,
      product,
      to,
      state,
      files: files.filter((f) => f.startsWith(`${id}/`)).length,
      conflicts: stragglers,
      moduleMap,
    });
  }
  return moves;
}

/** What each split carves out (service sides with a name), tables, and what is left for hand work. */
export function planCarves(map, layout = "core") {
  const { placement, placer, files } = map;
  const out = [];
  const seen = new Set();
  for (const r of placement.fileRules ?? []) {
    const base = placer.ofUnit(r.unit).product;
    if (!r.product || r.product === base || seen.has(`${r.unit}|${r.product}`)) continue;
    seen.add(`${r.unit}|${r.product}`);
    const sideFiles = files.filter(
      (f) =>
        f.startsWith(`${r.unit}/`) &&
        placer.ofFile(r.unit, f).product === r.product &&
        placer.ofFile(r.unit, f).rule,
    );
    const trs = (placement.tableRules ?? [])
      .filter((t) => t.unit === r.unit && t.product === r.product)
      .map((t) => new RegExp(t.match));
    const tables = (map.tables[r.unit]?.tables ?? []).filter((t) => trs.some((re) => re.test(t)));
    const c = carveTarget(placement, r.unit, r.product, layout);
    out.push({
      from: r.unit,
      side: r.product,
      to: c?.to ?? null,
      merge: c?.merge ?? false,
      files: sideFiles.length,
      tables,
      stay: Boolean(c?.stay),
      databaseMove: tables.length > 0 && !c?.stay,
      scriptable: Boolean(c?.clean) && r.unit.startsWith("services/"),
    });
  }
  // Table-only sides (no file rule): code is mixed into whole files; by hand.
  for (const t of placement.tableRules ?? []) {
    if (seen.has(`${t.unit}|${t.product}`)) continue;
    const base = placer.ofUnit(t.unit).product;
    if (t.product === base) continue;
    seen.add(`${t.unit}|${t.product}`);
    const re = (placement.tableRules ?? [])
      .filter((x) => x.unit === t.unit && x.product === t.product)
      .map((x) => new RegExp(x.match));
    const tables = (map.tables[t.unit]?.tables ?? []).filter((n) => re.some((r) => r.test(n)));
    const c = carveTarget(placement, t.unit, t.product, layout);
    out.push({
      from: t.unit,
      side: t.product,
      to: c?.to ?? null,
      merge: c?.merge ?? false,
      files: 0,
      tables,
      databaseMove: tables.length > 0,
      scriptable: false,
    });
  }
  return out;
}

/**
 * After a unit moved, the placement table is keyed by its new path: the unit entry, the file and table rules and
 * the carve sources that name it. `moveTo` is spent and removed. Idempotent: a unit already under its new key is left alone.
 */
export function rekeyPlacement(placement, unitMoves) {
  for (const { from, to } of unitMoves) {
    if (placement.units?.[from]) {
      placement.units[to] = placement.units[from];
      delete placement.units[from];
      delete placement.units[to].moveTo;
    }
    for (const list of [placement.fileRules ?? [], placement.tableRules ?? []])
      for (const r of list) if (r.unit === from) r.unit = to;
  }
  return placement;
}

/**
 * The tsconfig `paths` entries a moved package needs: [specifier, target relative to services/]. Encore reads the
 * `@academorix/*` wildcard of services/tsconfig.json BEFORE node_modules, so a package that left packages/academorix
 * must be named one by one (found by the dry run of window B). Targets come from the package's own `academorix-source`
 * export condition.
 */
export function packagePathEntries(packageJson, to) {
  const out = [];
  for (const [key, value] of Object.entries(packageJson.exports ?? {})) {
    const src = typeof value === "object" ? value["academorix-source"] : null;
    if (typeof src !== "string" || !src.startsWith("./")) continue;
    out.push([
      key === "." ? packageJson.name : `${packageJson.name}/${key.slice(2)}`,
      `../${to}/${src.slice(2)}`,
    ]);
  }
  return out;
}

/** Insert the entries before the `@academorix/*` wildcard of a tsconfig text; an entry already there is left alone. */
export function addPathEntries(text, entries) {
  const wildcard = /^(\s*)"@academorix\/\*": \[/m.exec(text);
  const fresh = entries.filter(([spec]) => !text.includes(`"${spec}":`));
  if (!wildcard || !fresh.length) return text;
  const pad = wildcard[1];
  const lines = fresh.map(([spec, target]) => `${pad}"${spec}": ["${target}"],`).join("\n");
  return `${text.slice(0, wildcard.index)}${pad.replace(/\n/g, "")}// Product packages (product move): named one by one, before the wildcard below.\n${lines}\n${text.slice(wildcard.index)}`;
}

const TEXT_REF = /\.(json|jsonc|ya?ml|mjs|cjs|js|ts|tsx|sh|toml|py)$|(^|\/)\.gitattributes$/;
const REF_SKIP = /^(docs\/|\.claude\/|pnpm-lock\.yaml$)/;
export const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Files (not moving, not docs) whose text names an old unit path as a string. */
export function filesNaming(root, unitId, moving) {
  try {
    const out = execFileSync("git", ["grep", "-IlF", unitId, "--", "."], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return out
      .split("\n")
      .filter(
        (f) =>
          f &&
          TEXT_REF.test(f) &&
          !REF_SKIP.test(f) &&
          !isFrozenRecordPath(f) &&
          !moving.has(f) &&
          !f.startsWith(`${unitId}/`),
      );
  } catch {
    return [];
  }
}

/**
 * Apply a mapping to the tree: (1) rewrite every relative specifier that reaches a moved file or sits in one,
 * (2) rewrite file strings that name a moved unit's old path, (3) \`git mv\` every file. Idempotent: it works from what
 * the tree holds, so a second run finds nothing. A file whose target exists is a conflict: listed, never overwritten.
 */
export function applyMapping(root, files, mapping, { unitMoves = [] } = {}) {
  const started = Date.now();
  const set = new Set(files);
  const sim = simulateRewrites(root, files, mapping);
  const byFile = new Map();
  for (const r of sim.rewrites) (byFile.get(r.file) ?? byFile.set(r.file, []).get(r.file)).push(r);
  for (const [f, list] of byFile) {
    const path = resolve(root, f);
    const lines = readFileSync(path, "utf8").split("\n");
    for (const r of list) {
      const i = r.line - 1;
      for (const q of ['"', "'"]) {
        const at = lines[i].indexOf(`${q}${r.from}${q}`);
        if (at >= 0) {
          lines[i] =
            `${lines[i].slice(0, at)}${q}${r.to}${q}${lines[i].slice(at + r.from.length + 2)}`;
          break;
        }
      }
    }
    writeFileSync(path, lines.join("\n"));
  }
  const moving = new Set(mapping.keys());
  const stringFiles = new Set();
  for (const { from, to } of unitMoves) {
    const re = new RegExp(`${escapeRe(from)}(?![\\w-])`, "g");
    for (const f of filesNaming(root, from, moving)) {
      const path = resolve(root, f);
      const text = readFileSync(path, "utf8");
      const next = text.replace(re, to);
      if (next !== text) {
        writeFileSync(path, next);
        stringFiles.add(f);
      }
    }
  }
  const conflicts = [];
  let moved = 0;
  for (const [a, b] of mapping) {
    if (set.has(b)) {
      conflicts.push(`${a} -> ${b}`);
      continue;
    }
    mkdirSync(resolve(root, posix.dirname(b)), { recursive: true });
    execFileSync("git", ["mv", a, b], { cwd: root });
    moved += 1;
  }
  return {
    moved,
    conflicts,
    specifiersRewritten: sim.rewrites.length,
    filesRewritten: byFile.size,
    // where the rewritten files are now (a rewritten path can change a line's length: the formatter wants them again)
    rewrittenFiles: [...byFile.keys()].map((f) => mapping.get(f) ?? f),
    stringFiles: [...stringFiles],
    unresolvedAfter: sim.unresolvedAfter,
    seconds: (Date.now() - started) / 1000,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const arg = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
  const root = resolve(arg("--root") ?? resolve(here, "../../../../../../.."));
  const layout = arg("--layout") ?? "core";
  const map = buildMap(root, { placementPath: arg("--placement") ?? SELF_PLACEMENT });
  const moves = planMoves(map, root, { layout, mapsFrom: arg("--maps-from") });
  const carves = planCarves(map, layout);
  const { mapping, left } = buildMoveMapping(map, { layout });
  if (arg("--emit-plan")) {
    // A plan for the shared move tool (packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs): the whole-unit moves of one area, in the
    // tool's moves.json shape plus the service rule. Generated, committed, never hand-edited.
    const area = arg("--emit-plan");
    const onlyUnits = (arg("--only") ?? "").split(",").filter(Boolean); // one or more unit paths (the window runs one at a time)
    const units = moves.filter(
      (m) =>
        m.state !== "done" &&
        (!onlyUnits.length || onlyUnits.includes(m.unit)) &&
        (area === "all" ||
          (m.unit.startsWith("packages/") ? area === "packages" : m.unit.split("/")[1] === area)),
    );
    const slug = (u) => u.split("/").at(-1);
    const packages = {};
    for (const m of units.filter((x) => x.unit.startsWith("packages/")))
      packages[m.to] = JSON.parse(readFileSync(resolve(root, m.unit, "package.json"), "utf8")).name;
    const plan = {
      note: `Generated by pnpm academorix structure product-move --emit-plan ${area} from the placement table; do not edit by hand. Whole-unit moves of the product split (${layout} layout). Run: node packages/academorix/cli/bin/academorix.mjs structure move <this file> --dry-run`,
      moves: units.map((m) => ({ from: m.unit, to: m.to })),
      ...(Object.keys(packages).length ? { packages } : {}),
      rules: ["services"],
    };
    if (!plan.moves.length) {
      console.error(`product-move: no unit of "${area}" has a move left (done, or no such area).`);
      process.exit(2);
    }
    const out = resolve(
      root,
      arg("--out") ??
        `tools/scripts/codemods/move-plans/services-${area === "all" ? "all" : area}.json`,
    );
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
    console.log(
      `${out}: ${plan.moves.length} move(s): ${units.map((m) => slug(m.unit)).join(", ")}`,
    );
    process.exit(0);
  }
  if (argv.includes("--apply")) {
    const only = (arg("--only") ?? "").split(",").filter(Boolean);
    if (!only.length) {
      console.error(
        "product-move: --apply needs --only <unit path[,unit path]>: one unit (or one carved service) at a time.",
      );
      process.exit(2);
    }
    const dirty = execFileSync("git", ["status", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    // --allow-dirty is for a scratch tree only: it is ignored for the repository this script lives in.
    const scratch =
      argv.includes("--allow-dirty") && root !== resolve(here, "../../../../../../..");
    if (dirty && !scratch) {
      console.error("product-move: refused: the tree is not clean (commit first, Rule 0).");
      process.exit(2);
    }
    // A whole unit moves with all its files, the files of a carve included: the carve is a later, hand-scaffolded step.
    const whole = buildMoveMapping(map, { layout, carves: false }).mapping;
    const chosen = new Map([...whole].filter(([a]) => only.some((u) => a.startsWith(`${u}/`))));
    const unitMoves = moves
      .filter((m) => only.includes(m.unit) && m.state !== "done")
      .map((m) => ({ from: m.unit, to: m.to }));
    const result = applyMapping(root, map.files, chosen, { unitMoves });
    const formatter = resolve(root, "node_modules/.bin/oxfmt");
    const toFormat = [...result.rewrittenFiles, ...result.stringFiles].filter(
      (f) => /\.(ts|tsx|mjs|js|json)$/.test(f) && existsSync(resolve(root, f)),
    );
    for (let i = 0; i < toFormat.length && existsSync(formatter); i += 100) {
      try {
        execFileSync(formatter, ["-c", ".oxfmtrc.jsonc", ...toFormat.slice(i, i + 100)], {
          cwd: root,
          stdio: "ignore",
        });
      } catch {
        result.formatNeeded = true;
      }
    }
    const tsconfig = resolve(root, "services/tsconfig.json");
    for (const m of unitMoves.filter(
      (x) => x.to.startsWith("packages/") && !result.conflicts.length,
    )) {
      const pj = resolve(root, m.to, "package.json");
      if (!existsSync(pj) || !existsSync(tsconfig)) continue;
      const before = readFileSync(tsconfig, "utf8");
      const after = addPathEntries(
        before,
        packagePathEntries(JSON.parse(readFileSync(pj, "utf8")), m.to),
      );
      if (after !== before) {
        writeFileSync(tsconfig, after);
        (result.tsconfigPathsAdded ??= []).push(m.to);
        try {
          execFileSync(formatter, ["-c", ".oxfmtrc.jsonc", tsconfig], {
            cwd: root,
            stdio: "ignore",
          });
        } catch {
          result.formatNeeded = true;
        }
      }
    }
    const table = resolve(root, "packages/academorix/cli/src/config/structure/product-units.json");
    if (unitMoves.length && !result.conflicts.length && existsSync(table)) {
      writeFileSync(
        table,
        `${JSON.stringify(rekeyPlacement(JSON.parse(readFileSync(table, "utf8")), unitMoves), null, 2)}\n`,
      );
      try {
        // The repository's formatter checks this file at commit time: write it in the formatter's layout.
        execFileSync(resolve(root, "node_modules/.bin/oxfmt"), ["-c", ".oxfmtrc.jsonc", table], {
          cwd: root,
          stdio: "ignore",
        });
      } catch {
        result.placementFormatNeeded = true;
      }
      result.placementRekeyed = unitMoves.map((m) => `${m.from} -> ${m.to}`);
    }
    console.log(JSON.stringify(result, null, 1));
    process.exit(result.conflicts.length ? 3 : 0);
  }
  const sim = simulateRewrites(root, map.files, mapping);
  const unclassified = (map.placement.fileRules ?? []).length
    ? [...new Set(left.filter((l) => l.why === "no carve name given").map((l) => l.side))]
    : [];
  const plan = {
    root,
    layout,
    moves,
    carves,
    totals: {
      units: moves.length,
      fileMoves: mapping.size,
      importStatementsToRewrite: sim.rewrites.length,
      filesWithRewrites: new Set(sim.rewrites.map((r) => r.file)).size,
      unresolvedAfter: sim.unresolvedAfter,
      slicesLeftInPlace: left.length,
      conflicts: moves.reduce((n, m) => n + m.conflicts.length, 0),
      stateCounts: moves.reduce((acc, m) => ((acc[m.state] = (acc[m.state] ?? 0) + 1), acc), {}),
    },
    slicesLeftInPlaceBy: left.reduce((acc, l) => ((acc[l.why] = (acc[l.why] ?? 0) + 1), acc), {}),
    sidesWithoutName: unclassified,
  };
  if (arg("--list"))
    import("node:fs").then((fs) =>
      fs.writeFileSync(
        arg("--list"),
        [...mapping].map(([a, b]) => `${a} -> ${b}`).join("\n") +
          "\n\n# import rewrites (file:line  old -> new)\n" +
          sim.rewrites.map((r) => `${r.file}:${r.line}  ${r.from} -> ${r.to}`).join("\n") +
          "\n",
      ),
    );
  if (argv.includes("--json")) console.log(JSON.stringify(plan, null, 1));
  else {
    for (const m of moves)
      console.log(
        `${m.unit} -> ${m.to}  (${m.product}) ${m.state}, files ${m.files}, conflicts ${m.conflicts.length}, map ${m.moduleMap}`,
      );
    for (const c of carves)
      console.log(
        `carve ${c.from} -> ${c.to ?? (c.stay ? "(a module inside the unit: stays)" : "(no target)")}${c.merge ? " (merge into existing)" : ""} (${c.side}) files ${c.files}, tables ${c.tables.length}, db move ${c.databaseMove}, scriptable ${c.scriptable}`,
      );
    console.log(JSON.stringify(plan.totals));
  }
}
