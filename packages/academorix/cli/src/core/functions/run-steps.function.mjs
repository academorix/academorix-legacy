// Academorix file contract:
// Purpose: runs the steps of a moved tool command exactly as the old root script ran them: in order, stopping at the first failure, extra arguments on the last step.
// Boundary: spawns children with inherited stdio in the caller's working folder (a package script that used to run from its own folder still does); a token `@repo/<path>` is resolved against the repository root; programs other than node, bash and pnpm run through `pnpm exec` so node_modules/.bin is on the path.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const REPO = "@repo/";

/** @param {string} repoRoot @param {string} token */
const resolveToken = (repoRoot, token) =>
  token.startsWith(REPO) ? join(repoRoot, token.slice(REPO.length)) : token;

/** @returns {string[]} every test file under __tests__/<group>, or all of __tests__ when group is "all" */
export function findTests(repoRoot, group) {
  const base = join(repoRoot, "packages/academorix/cli/__tests__");
  const dir = group === "all" ? base : join(base, group);
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "fixtures") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.test\.(mjs|cjs|js|ts)$/.test(e.name)) out.push(p);
    }
  };
  try {
    walk(dir);
  } catch {
    return [];
  }
  return out.sort();
}

/**
 * @param {string} repoRoot
 * @param {{ default?: object[], variants?: Record<string, object[]>, tests?: string, alsoTests?: string[] }} spec - `alsoTests`:
 *   repo-relative test files run with the `tests` group (each must exist)
 * @param {string[]} rawArgs
 * @returns {number} exit code
 */
export function runSteps(repoRoot, spec, rawArgs) {
  let steps = spec.default;
  let args = rawArgs;
  if (rawArgs[0] && spec.variants?.[rawArgs[0]]) {
    steps = spec.variants[rawArgs[0]];
    args = rawArgs.slice(1);
  }
  if (spec.tests) {
    const files = findTests(repoRoot, spec.tests);
    if (files.length === 0) {
      process.stderr.write(`no tests under __tests__/${spec.tests}\n`);
      return 1;
    }
    for (const rel of spec.alsoTests ?? []) {
      const p = join(repoRoot, rel);
      if (!existsSync(p)) {
        process.stderr.write(`a listed test is missing: ${rel}\n`);
        return 1;
      }
      if (!files.includes(p)) files.push(p);
    }
    steps = [
      { argv: ["node", "--no-warnings", "--experimental-transform-types", "--test", ...files] },
    ];
  }
  if (!steps) {
    process.stderr.write(`expected one of: ${Object.keys(spec.variants ?? {}).join(", ")}\n`);
    return 2;
  }
  for (const [i, step] of steps.entries()) {
    const last = i === steps.length - 1;
    // a shell step has a body and no argv (ACA-2841 C2: reading its argv threw before the body ran)
    const argv = (step.argv ?? []).map((t) => resolveToken(repoRoot, t));
    let program = argv[0];
    let rest = argv.slice(1);
    if (step.shell) {
      // a body that needs a shell (env defaults, globs): run it as written, with the extra arguments as "$@"
      [program, rest] = [
        "pnpm",
        ["exec", "sh", "-c", `${step.shell} "$@"`, "sh", ...(last ? args : [])],
      ];
    } else {
      if (last) rest = [...rest, ...args];
      if (program === "node") program = process.execPath;
      else if (program !== "bash" && program !== "pnpm")
        [program, rest] = ["pnpm", ["exec", program, ...rest]];
    }
    const result = spawnSync(program, rest, {
      stdio: "inherit",
      cwd: process.cwd(),
      env: process.env,
    });
    const code = result.status ?? 1;
    if (code !== 0 && !step.tolerateFailure) return code;
  }
  return 0;
}
