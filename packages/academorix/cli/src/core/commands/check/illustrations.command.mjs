// Academorix file contract:
// Purpose: `academorix check illustrations`: check illustrations (was root script illustrations:check): the folders named, or the shared packages.
// Boundary: runs the moved tool unchanged (ACA-2841 step 5). With folders (each app's `lint`), it reads them from the working
//   directory; with none (CI's "Repository checks"), it reads the shared packages' src/ folders, as the root script did
//   (packages/academorix/*/src and packages/figentra/*/src then; with the products pass also oversight, venue and platform,
//   which hold the packages that sat there; the CLI (the repo tools) and the brand set's own package stay out, as before).
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const SCRIPT =
  "@repo/packages/academorix/cli/src/core/scripts/check/check-illustrations.script.mjs";
/** The product folders of the shared packages the repository check reads. */
export const SHARED_PRODUCTS = ["academorix", "figentra", "oversight", "venue", "platform"];
/**
 * Never read by the repository check: the CLI holds the repo tools (tools/ was never read), and the brand package draws the
 * brand set itself (its files sat outside src/ before the packages pass, so the root script never read them).
 */
const NOT_SHARED = new Set(["packages/academorix/cli", "packages/academorix/brand"]);

/**
 * The src/ folders of the shared packages, `packages/<product>/<package>/src`, sorted.
 * @param {string} repoRoot the repository root
 * @returns {string[]} absolute folders
 */
export function sharedSourceDirs(repoRoot) {
  const out = [];
  for (const product of SHARED_PRODUCTS) {
    const base = join(repoRoot, "packages", product);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base).sort()) {
      if (NOT_SHARED.has(`packages/${product}/${name}`)) continue;
      const src = join(base, name, "src");
      if (existsSync(src)) out.push(src);
    }
  }
  return out;
}

export default defineCommand({
  group: "check",
  name: "illustrations",
  summary: "check illustrations (was root script illustrations:check)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) =>
    runSteps(
      repoRoot,
      {
        default: [
          { argv: ["node", SCRIPT, ...(rawArgs.length ? [] : sharedSourceDirs(repoRoot))] },
        ],
      },
      rawArgs,
    ),
});
