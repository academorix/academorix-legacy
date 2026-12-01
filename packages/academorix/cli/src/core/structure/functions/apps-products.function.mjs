// Academorix file contract:
// Purpose: the Window B products pass of the apps area (ACA-2841): every app and worker moves to its product folder (`apps/<product>/<app>`, `workers/<product>/<worker>`; the shared integrations to `packages/integrations/<name>`) through the shared move tool, then the configured fixups for the paths no tool can read (workspace globs, loop words in scripts), then the regenerated product map; idempotent.
// Boundary: whole-folder moves of the units named in apps-products.json only; never edits the lockfile, records or the structure plans (the apps rule of the move tool decides); a placement whose source is gone or whose target exists is not pending.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (sections 1, 4 and 8) and packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { runFixups } from "./apps-apply.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const configFile = join(here, "../../../config/structure/apps-products.json");
const MOVE_TOOL = join(here, "../../scripts/structure/codemods/move.script.mjs");

/** The committed products configuration (src/config/structure/apps-products.json): the placements, the fixups after them. */
export const readProducts = () => JSON.parse(readFileSync(configFile, "utf8"));

/** A placement into a folder inside the old one (`apps/sites/renderer` to `apps/sites/renderer`): the unit's own package.json says whether it has moved. */
const grows = (p) => p.to.startsWith(`${p.from}/`);

/** The placements still to do: the unit is at its old folder and not yet at the new one. */
export function pendingPlacements(repoRoot, placements) {
  return placements.filter((p) =>
    grows(p)
      ? existsSync(join(repoRoot, p.from, "package.json"))
      : existsSync(join(repoRoot, p.from)) && !existsSync(join(repoRoot, p.to)),
  );
}

/** Removes the folders under `dir` that hold nothing (the moves leave them behind), except those in `keep` and their parents. */
export function pruneEmptyDirs(dir, keep = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory() && !keep.some((k) => k === p || k.startsWith(`${p}/`)))
      pruneEmptyDirs(p, keep);
  }
  if (readdirSync(dir).length === 0 && !keep.includes(dir)) rmdirSync(dir);
}

/**
 * Where a repo path is after the placements (a longest-prefix map: `apps/academorix/cms/x` to `apps/academorix/cms/x`). A path that is already in
 * a placed folder stays (`apps/sites/renderer/x` is not moved into `apps/sites/renderer/sites`), so mapping twice changes nothing.
 */
export function placeOf(path, placements) {
  if (placements.some((p) => path === p.to || path.startsWith(`${p.to}/`))) return path;
  let best = null;
  for (const p of placements)
    if (
      (path === p.from || path.startsWith(`${p.from}/`)) &&
      (!best || p.from.length > best.from.length)
    )
      best = p;
  return best ? best.to + path.slice(best.from.length) : path;
}

/**
 * The lockfile with its workspace importers placed: every importer key and every `link:` path (relative to its importer) is mapped
 * through the placements, then the importers are put in the key order pnpm writes (plain sorted). Only text of importers changes:
 * the packages and snapshots are not touched, so no dependency can move. Idempotent. The main document of the lockfile is the last
 * one (a pnpm 12 lockfile starts with the document of its own tool).
 */
export function placeLockfile(text, placements) {
  const lines = text.split("\n");
  const at = lines.lastIndexOf("importers:");
  if (at < 0) return text;
  let end = at + 1;
  while (end < lines.length && (lines[end] === "" || lines[end].startsWith(" "))) end += 1;
  const blocks = [];
  for (const line of lines.slice(at + 1, end)) {
    // `  apps/academorix/cms:` opens an importer; `  packages/shared/integrations/shopify: {}` is an importer with no dependencies
    const key = /^ {2}(\S.*?):( \{\})?$/.exec(line);
    if (key) blocks.push({ key: key[1], empty: Boolean(key[2]), body: [] });
    else if (blocks.length && line !== "") blocks.at(-1).body.push(line);
  }
  const placed = blocks.map(({ key, empty, body }) => {
    const next = placeOf(key, placements);
    return {
      key: next,
      empty,
      body: body.map((line) =>
        line.replace(/link:(\S+)/, (m, rel) => {
          const target = placeOf(posix.normalize(posix.join(key, rel)), placements);
          return `link:${posix.relative(next, target)}`;
        }),
      ),
    };
  });
  placed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const out = placed.flatMap(({ key, empty, body }) => [
    `  ${key}:${empty ? " {}" : ""}`,
    ...body,
    "",
  ]);
  return [...lines.slice(0, at + 1), ...out, ...lines.slice(end)].join("\n");
}

/** True when the lockfile still names an importer at an old place. */
export function lockfileUnplaced(repoRoot, placements) {
  const file = join(repoRoot, "pnpm-lock.yaml");
  return (
    existsSync(file) &&
    placeLockfile(readFileSync(file, "utf8"), placements) !== readFileSync(file, "utf8")
  );
}

/** Fixups whose `from` text is still in their file (a missing file is not pending). */
export function pendingProductFixups(repoRoot, fixups = []) {
  return fixups.filter((f) => {
    const p = join(repoRoot, f.file);
    return existsSync(p) && readFileSync(p, "utf8").includes(f.from);
  });
}

/**
 * The product map is made from the tree and the placement table, so its own tool makes it again after anything that moves a file or
 * corrects the table (the products pass, the refine stage); a second run changes nothing.
 */
export function regenerateProductMap(repoRoot) {
  const tool = join(
    repoRoot,
    "packages/academorix/cli/src/core/scripts/structure/product-map.script.mjs",
  );
  if (existsSync(tool) && existsSync(join(repoRoot, ".generated/product-map.json")))
    execFileSync(process.execPath, [tool], { cwd: repoRoot, stdio: "ignore", maxBuffer: 1 << 28 });
}

/** Moves plus fixups still to apply. */
export function pendingProducts(repoRoot, config = readProducts()) {
  return (
    pendingPlacements(repoRoot, config.placements).length +
    pendingProductFixups(repoRoot, config.fixups).length +
    (lockfileUnplaced(repoRoot, config.placements) ? 1 : 0)
  );
}

/**
 * Runs the shared move tool for the pending placements (`structure move` with the `apps` rule: relative imports, path tokens in code and
 * data files, Markdown links, then every path string, the package filters and the product map), then the configured fixups.
 * @returns {{ moved: number, fixups: number, unmatchedFixups: string[] }}
 */
export function applyProducts(repoRoot, config = readProducts()) {
  const pending = pendingPlacements(repoRoot, config.placements);
  if (pending.length) {
    // a target inside its own source exists first, so the tool moves the files one by one (a folder cannot be moved into itself)
    for (const p of pending) if (grows(p)) mkdirSync(join(repoRoot, p.to), { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "apps-products-"));
    try {
      const spec = join(dir, "moves.json");
      writeFileSync(
        spec,
        JSON.stringify({ moves: pending.map(({ from, to }) => ({ from, to })), rules: ["apps"] }),
      );
      // the tool finds the repository from its own location, so it runs from the checkout that holds this file
      execFileSync(process.execPath, [MOVE_TOOL, spec], {
        cwd: repoRoot,
        stdio: ["ignore", "ignore", "inherit"],
        maxBuffer: 1 << 28,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // the per-file moves into a folder inside the old one leave its empty folders behind
  const keep = config.placements.map((p) => join(repoRoot, p.to));
  for (const p of config.placements) if (grows(p)) pruneEmptyDirs(join(repoRoot, p.from), keep);
  const report = { fixups: 0, unmatchedFixups: [] };
  runFixups(repoRoot, config.fixups, report, new Set());
  regenerateProductMap(repoRoot);
  // the lockfile: its importers follow their units (the packages and snapshots are never edited)
  const lock = join(repoRoot, "pnpm-lock.yaml");
  if (existsSync(lock))
    writeFileSync(lock, placeLockfile(readFileSync(lock, "utf8"), config.placements));
  return { moved: pending.length, ...report };
}
