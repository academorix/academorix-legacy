#!/usr/bin/env node
/*
 * What a pull request changes, read safely, and the step outputs CI hands on.
 *
 *   - changedFiles: `git diff -z` with core.quotePath off, so a path git would quote (non-ASCII,
 *     control characters, quotes) comes back as its real bytes instead of a "\303\251…" string that
 *     matches no prefix. isOddPath flags anything outside plain printable ASCII: callers then run
 *     everything rather than guess.
 *   - verifyScope: whether ci.yml's verify may run `turbo --affected` (a pull request into
 *     integrate/** whose every non-note change sits inside a workspace tree) or must run everything
 *     (a pull request into main; a change turbo can't map to a workspace, such as tools/**,
 *     .github/**, ci/**, apps/academorix/docs/src/internal/** data or a root manifest, which turbo would count as affecting nothing).
 *   - writeGithubOutputs: GITHUB_OUTPUT lines in the heredoc form, refusing control characters.
 *
 * `node packages/academorix/cli/bin/academorix.mjs ci changed-files verify-scope --base-ref <ref> [--base <rev>] [--head <rev>]
 *  [--github-output]` prints the decision as JSON (and writes `affected`, `reason`).
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** True for a path that isn't plain printable ASCII without spaces, quotes or backslashes. */
export function isOddPath(path) {
  return path.length === 0 || /[^\x21-\x7e]|["'\\`]/.test(path);
}

export const isNote = (path) => /\.mdx?$/i.test(path);

/**
 * The paths changed between two revisions (renames as the old path removed and the new one added),
 * exactly as stored: NUL-separated, never quoted.
 */
export function changedFiles(cwd, base, head) {
  const r = spawnSync(
    "git",
    ["-c", "core.quotePath=false", "diff", "-z", "--name-only", "--no-renames", base, head],
    { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  if (r.status !== 0) throw new Error(`git diff ${base} ${head}: ${r.stderr.trim()}`);
  return r.stdout.split("\0").filter(Boolean);
}

/** The workspace trees turbo maps a change to; anything else it treats as affecting no package. */
const WORKSPACE_TREE = /^(apps|packages|services|tests)\//;

/**
 * The internal documents of the Help Centre app: data that backend tests read at run time (the Domain Connect template),
 * which turbo cannot map to the package that reads it. They sat in docs/ before the docs move, outside every workspace
 * tree, so a change there ran everything; it still does.
 */
const INTERNAL_DOCS = /^apps\/academorix\/docs\/src\/internal\//;

/**
 * Whether verify may scope a pull request to its affected workspaces.
 * @param {string[]} changed repository-relative paths
 * @param {{ baseRef: string }} pr the pull request's base branch
 * @returns {{ affected: boolean, reason: string }}
 */
export function verifyScope(changed, { baseRef }) {
  if (baseRef === "main") return { affected: false, reason: "pull request into main: everything" };
  const odd = changed.filter(isOddPath);
  if (odd.length)
    return { affected: false, reason: `${odd.length} changed path(s) with unusual characters` };
  // the CLI package holds the repo's tools: a change to it counts as outside the workspaces (everything), as tools/** did
  const outside = changed.filter(
    (p) =>
      !isNote(p) &&
      (!WORKSPACE_TREE.test(p) ||
        p.startsWith("packages/academorix/cli/") ||
        INTERNAL_DOCS.test(p)),
  );
  if (outside.length)
    return {
      affected: false,
      reason: `changes outside the workspaces (${outside.slice(0, 3).join(", ")}${outside.length > 3 ? ` +${outside.length - 3}` : ""}): everything`,
    };
  return { affected: true, reason: "the affected workspaces (turbo --affected)" };
}

/**
 * Append step outputs to GITHUB_OUTPUT as `name<<delimiter` blocks. A value with a control
 * character (newline included) is refused: no value can end its block early or forge another.
 * @param {Record<string, string | number>} outputs
 */
export function writeGithubOutputs(outputs, file = process.env.GITHUB_OUTPUT) {
  if (!file) return;
  const delimiter = `EOF_${randomBytes(12).toString("hex")}`;
  const blocks = Object.entries(outputs).map(([name, raw]) => {
    const value = String(raw);
    if (!/^[a-z][a-z0-9_-]*$/i.test(name)) throw new Error(`bad output name ${name}`);
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(value))
      throw new Error(`output ${name} has a control character`);
    return `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
  });
  appendFileSync(file, blocks.join(""));
}

function main() {
  const argv = process.argv.slice(2);
  const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  if (argv[0] !== "verify-scope") {
    console.error("usage: changed-files.mjs verify-scope --base-ref <ref> [--github-output]");
    process.exit(2);
  }
  const repo =
    opt("--repo") ?? join(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const head = opt("--head") ?? "HEAD";
  const changed = changedFiles(repo, opt("--base") ?? `${head}^1`, head);
  const scope = verifyScope(changed, { baseRef: opt("--base-ref") ?? "" });
  console.log(JSON.stringify({ ...scope, changed: changed.length }));
  if (argv.includes("--github-output"))
    writeGithubOutputs({ affected: String(scope.affected), reason: scope.reason });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
