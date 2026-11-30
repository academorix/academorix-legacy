// Academorix file contract:
// Purpose: the Window B products pass of the apps area (ACA-2841): every app and worker moves to its product folder (`apps/<product>/<app>`, `workers/<product>/<worker>`; the shared integrations to `packages/integrations/<name>`) through the shared move tool, then the configured fixups for the paths no tool can read (workspace globs, loop words in scripts), then the regenerated product map; idempotent.
// Boundary: whole-folder moves of the units named in apps-products.json only; never edits the lockfile, records or the structure plans (the apps rule of the move tool decides); a placement whose source is gone or whose target exists is not pending.
// Runtime: node
// Governing contract: docs/standards/repo-layout.md (sections 1, 4 and 8) and packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runFixups } from "./apps-apply.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const configFile = join(here, "../../../config/structure/apps-products.json");
const MOVE_TOOL = join(here, "../../../scripts/structure/codemods/move.script.mjs");

/** The committed products configuration (src/config/structure/apps-products.json): the placements, the fixups after them. */
export const readProducts = () => JSON.parse(readFileSync(configFile, "utf8"));

/** A placement into a folder inside the old one (`apps/sites` to `apps/sites/sites`): the unit's own package.json says whether it has moved. */
const grows = (p) => p.to.startsWith(`${p.from}/`);

/** The placements still to do: the unit is at its old folder and not yet at the new one. */
export function pendingPlacements(repoRoot, placements) {
  return placements.filter((p) =>
    grows(p)
      ? existsSync(join(repoRoot, p.from, "package.json"))
      : existsSync(join(repoRoot, p.from)) && !existsSync(join(repoRoot, p.to)),
  );
}

/** Fixups whose `from` text is still in their file (a missing file is not pending). */
export function pendingProductFixups(repoRoot, fixups = []) {
  return fixups.filter((f) => {
    const p = join(repoRoot, f.file);
    return existsSync(p) && readFileSync(p, "utf8").includes(f.from);
  });
}

/** Moves plus fixups still to apply. */
export function pendingProducts(repoRoot, config = readProducts()) {
  return (
    pendingPlacements(repoRoot, config.placements).length +
    pendingProductFixups(repoRoot, config.fixups).length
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
  const report = { fixups: 0, unmatchedFixups: [] };
  runFixups(repoRoot, config.fixups, report, new Set());
  return { moved: pending.length, ...report };
}
