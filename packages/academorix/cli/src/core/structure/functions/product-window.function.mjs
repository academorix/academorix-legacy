// The window runbook as code (product boundaries): the order of the whole-unit moves, the commit of each, the
// files that commit stages. Pure functions; the CLI is packages/academorix/cli/src/core/scripts/structure/product-window.script.mjs. Nothing here moves a file.
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

export const CO_AUTHOR = "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>";

/** The moves that still have work, in the placement table's `windowOrder`; a unit it does not name goes last, by path. */
export function orderUnits(moves, windowOrder = []) {
  const rank = (m) => {
    const i = windowOrder.indexOf(m.unit);
    return i < 0 ? windowOrder.length : i;
  };
  return moves
    .filter((m) => m.state !== "done")
    .sort((a, b) => rank(a) - rank(b) || (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
}

const name = (path) => path.split("/").at(-1);

/** One commit per unit, reversible on its own. The subject stays inside the repository's 100-character limit. */
export function commitMessage(move) {
  const subject = `refactor(product-move): ${name(move.unit)} moves to ${move.to}`;
  return [
    subject.length > 100 ? `${subject.slice(0, 97)}...` : subject,
    "",
    `One whole unit of the product move: ${move.unit} to ${move.to} (${move.files} files), imports and file strings`,
    "rewritten by packages/academorix/cli/src/core/scripts/structure/product-move.script.mjs, placement table re-keyed.",
    "",
    CO_AUTHOR,
    "",
  ].join("\n");
}

/** Where to find pnpm: on PATH, else the version `mise` installed. Null when neither (the lockfile step is then by hand). */
export function findPnpm({ env = process.env, exists = existsSync, miseWhich = () => null } = {}) {
  for (const dir of (env.PATH ?? "").split(delimiter))
    if (dir && exists(join(dir, "pnpm"))) return join(dir, "pnpm");
  return miseWhich();
}

export const LOCKFILE_ARGS = ["install", "--lockfile-only", "--offline", "--ignore-scripts"];
