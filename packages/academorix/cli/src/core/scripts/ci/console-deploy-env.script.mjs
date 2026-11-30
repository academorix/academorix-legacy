#!/usr/bin/env node
// The console deploy's public build variables, with inert values (packages/academorix/cli/src/config/ci/console-deploy-env.json), for the places that
// MEASURE the console bundle: a gate builds what the deploy builds, keys included, so the budget sees the same bundle.
//
//   eval "$(node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --sh)"   export them in this shell (a variable already set is kept)
//   node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --github-env      append them to $GITHUB_ENV (later steps of the job)
//
// Never from the console's own build script: a dev or preview deploy with a key really unset must build without it.
// console-bundle-budget.mjs reads `deployLike` to fail a keyless measurement in CI.
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEPLOY_ENV_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../config/ci/console-deploy-env.json",
);

/** The list: `build` (name → inert value), `publicKeys`, `notSet`, `dropped` (name → what a build without it leaves out). */
export function readDeployEnv(file = DEPLOY_ENV_FILE) {
  const list = JSON.parse(readFileSync(file, "utf8"));
  for (const k of list.publicKeys)
    if (!Object.hasOwn(list.build, k)) throw new Error(`${k} is a public key but not in build`);
  return list;
}

/** Every name the list knows (what bundle-meta records as set or not). */
export const listedNames = (list) => [...Object.keys(list.build), ...list.notSet].sort();

/** Whether a CI environment variable says this runs in CI. */
export const isCi = (value) =>
  value !== undefined && !["", "0", "false"].includes(value.toLowerCase());

/**
 * Whether the build the metadata describes was deploy-like: every public key set. `record` is chunks.json `build`
 * (bundle-meta.ts): `{ appEnv, set: { NAME: boolean } }`, or undefined for a build that recorded nothing.
 */
export function deployLike(record, list) {
  const missing = list.publicKeys.filter((k) => record?.set?.[k] !== true);
  return {
    recorded: Boolean(record?.set),
    appEnv: record?.appEnv ?? "",
    keys: list.publicKeys.length,
    present: list.publicKeys.length - missing.length,
    missing,
  };
}

/** The budget's message for a keyless measurement. */
export function keylessMessage(status, list) {
  if (!status.recorded)
    return "not a deploy-like build: the build recorded no public build variables (apps/academorix/console/src/build/bundle-meta.plugin.ts); rebuild the console";
  const why = status.missing
    .map((k) => (list.dropped[k] ? `${k} unset, so ${list.dropped[k]}` : `${k} unset`))
    .join("; ");
  return (
    `not a deploy-like build: ${why}. Build with the public variables in packages/academorix/cli/src/config/ci/console-deploy-env.json ` +
    `(eval "$(node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --sh)"), as deploy-frontends.sh builds with the real keys`
  );
}

/**
 * The budget's failure for this build, or null: in CI (CI set), a build that is not deploy-like fails, unless it is a
 * deploy (CONSOLE_BUDGET_DEPLOY=1, deploy-frontends.sh: a key really unset there builds a SMALLER bundle, never an
 * under-measured one). Outside CI it never fails; the budget prints the deploy-like line either way.
 */
export function keylessProblem(status, list, env = process.env) {
  if (!isCi(env.CI) || env.CONSOLE_BUDGET_DEPLOY === "1") return null;
  if (status.recorded && status.missing.length === 0) return null;
  return keylessMessage(status, list);
}

const shQuote = (v) => `'${String(v).replaceAll("'", `'\\''`)}'`;

/** `export NAME='value'` lines for the variables not already set in `env` (a set one is kept: never overwrite). */
export function shellExports(list, env = process.env) {
  return Object.entries(list.build)
    .filter(([k]) => env[k] === undefined)
    .map(([k, v]) => `export ${k}=${shQuote(v)}`)
    .join("\n");
}

function main(argv) {
  const list = readDeployEnv();
  if (argv.includes("--sh")) {
    const out = shellExports(list);
    if (out) console.log(out);
    return 0;
  }
  if (argv.includes("--github-env")) {
    const file = process.env.GITHUB_ENV;
    if (!file) {
      console.error("--github-env needs GITHUB_ENV (a GitHub Actions step)");
      return 2;
    }
    const lines = Object.entries(list.build).filter(([k]) => process.env[k] === undefined);
    appendFileSync(file, lines.map(([k, v]) => `${k}=${v}\n`).join(""));
    console.log(
      `console deploy env: ${lines.length} public build variables (inert values) for the next steps`,
    );
    return 0;
  }
  console.error("usage: console-deploy-env.mjs --sh | --github-env");
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  process.exit(main(process.argv.slice(2)));
