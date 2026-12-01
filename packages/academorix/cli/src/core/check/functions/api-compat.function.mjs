// repo-check adapter: wire differences since the baseline release (F2).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BASELINE, compareApi } from "#core/scripts/api/api-compat.script.mjs";
import { finding } from "./findings.function.mjs";

const INVENTORY = "apps/academorix/journeys/src/__tests__/api/inventory.json";
const CATALOGUE = "apps/academorix/help/src/internal/api/actions.json";

export async function run({ root }) {
  const baselinePath = join(root, BASELINE);
  if (!existsSync(baselinePath)) return [];
  const { ref } = JSON.parse(readFileSync(baselinePath, "utf8"));
  const show = (path) => {
    try {
      return execFileSync("git", ["show", `${ref}:${path}`], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      return null;
    }
  };
  const base = show(INVENTORY);
  if (base === null)
    return [
      finding({
        check: "api-compat",
        rule: "baseline-unreadable",
        severity: "warn",
        path: BASELINE,
        message: `The baseline commit ${ref} is not in this clone, so nothing was compared.`,
        fix: "Fetch the commit (a full clone, or `git fetch origin <ref>`).",
      }),
    ];
  const baseCatalogue = show(CATALOGUE);
  const headCatalogue = join(root, CATALOGUE);
  return compareApi({
    base: JSON.parse(base),
    head: JSON.parse(readFileSync(join(root, INVENTORY), "utf8")),
    baseCatalogue: baseCatalogue ? JSON.parse(baseCatalogue) : null,
    headCatalogue: existsSync(headCatalogue)
      ? JSON.parse(readFileSync(headCatalogue, "utf8"))
      : null,
  });
}
