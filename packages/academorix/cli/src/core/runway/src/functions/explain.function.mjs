#!/usr/bin/env node
// runway explain: the EXACT commands a unit's driver would run for an environment, as text. It never runs them.
// It reads the root runway.yaml and the unit's runway.yaml, finds the driver for the unit's kind in the root `drivers` map,
// prints the driver's commands, notes and the files they are equivalent to, and proves the equivalence: each driver reads the
// real workflow / script and checks that the command it printed is written there (design
// cbc6fc6270:docs/plans/runway-standard-design-2026-11-17.md, section 11 step 4). Calls no network, reads no secret, runs nothing.
//
//   node packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs [--root <dir>] <unit> --env <dev|preview|demo|staging|staging-aws|production|production-aws>
//        [--target <word>] [--pr <n>] [--format text|json]
//
//   --target  the frontend deploy target (console, web, docs, operator, sites, all); default: the unit's own
//   --pr      the pull request number (needed by the preview environment of a Worker or the mobile app)
//
// Exit 0: explained and the equivalence holds. Exit 1: the unit, its environment or its driver is unknown, an AWS environment's
// account breaks the root file's rule (refused, as deploy-plan.mjs does), or the equivalence check found a problem.
// Exit 2: a usage error.
//
// --format json is stable (version 1):
//   { version, unit, env, kind, driver, account, commands: [], notes: [], equivalentTo: [{ file, what }],
//     equivalence: { ok, problems: [] } }
//
// Driver modules (packages/academorix/cli/src/core/runway/src/drivers/<name>.mjs: wrangler, encore, eas, cdk, none) export
//   explain({ unit, doc, env, root, rootDoc, options }) -> { driver, commands, notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }
// Exports `runExplain` (no printing) and `renderText` / `renderJson` for the tests.

import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { loadRoot, loadUnits } from "#core/runway/functions/runway-lib.function.mjs";

export const ENVS = [
  "dev",
  "preview",
  "demo",
  "staging",
  "staging-aws",
  "production",
  "production-aws",
];
const FORMATS = ["text", "json"];
const here = dirname(fileURLToPath(import.meta.url));

/** The logical environment of a key: `staging-aws` is staging, `production-aws` is production. */
const logicalEnv = (name) => name.replace(/-aws$/, "");

/** The account rule (as deploy-plan.mjs does): an AWS account the root file does not allow for the logical environment. */
export function accountRefusal(rootDoc, env, account) {
  if (!account || !rootDoc) return null;
  const logical = logicalEnv(env);
  const allowed = rootDoc.environments?.[logical]?.aws;
  if (!Array.isArray(allowed)) return null;
  if (rootDoc.accounts?.[account]?.provider !== "aws") return null;
  return allowed.includes(account) ? null : { account, environment: logical };
}

/** The driver module for a name of the root file's `drivers` map; null when there is none. */
async function loadDriver(name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name ?? "") || name === "common") return null;
  const file = join(here, "..", "drivers", "functions", `${name}.function.mjs`);
  if (!existsSync(file)) return null;
  return import(pathToFileURL(file).href);
}

/**
 * Explain one unit in one environment. Returns { code, error?, result? }: code 0 explained and equivalent, 1 refused or
 * not equivalent (`result` is still set when something could be explained), 2 usage.
 */
export async function runExplain({ root, unit, env, options = {} }) {
  if (!ENVS.includes(env)) return { code: 2, error: `--env must be one of ${ENVS.join(", ")}` };
  const rootFile = loadRoot(root);
  if (!rootFile || rootFile.error)
    return { code: 1, error: rootFile ? `runway.yaml: ${rootFile.error}` : "no root runway.yaml" };
  const rootDoc = rootFile.doc;
  const found = loadUnits(root).find((u) => u.doc?.unit === unit);
  if (!found) return { code: 1, error: `unknown unit ${unit}` };
  const doc = found.doc;
  const e = doc.environments?.[env];
  if (!e)
    return {
      code: 1,
      error: `unit ${unit} has no environment ${env} (it has ${Object.keys(doc.environments ?? {}).join(", ") || "none"})`,
    };
  const refused = accountRefusal(rootDoc, env, e.account);
  if (refused)
    return {
      code: 1,
      error: `refused: account ${refused.account} is not allowed for ${refused.environment}`,
    };
  const driverName = rootDoc.drivers?.[doc.kind];
  if (!driverName)
    return {
      code: 1,
      error: `no driver for kind ${doc.kind} (the root file's drivers map names ${Object.keys(rootDoc.drivers ?? {}).join(", ")})`,
    };
  const driver = await loadDriver(driverName);
  if (!driver) return { code: 1, error: `driver ${driverName} (kind ${doc.kind}) has no module` };

  const args = { unit, doc, env, root, rootDoc, options };
  let explained;
  try {
    explained = driver.explain(args);
  } catch (err) {
    return { code: err?.usage ? 2 : 1, error: String(err.message ?? err) };
  }
  const equivalence = driver.verifyEquivalence({ root, unit, doc, env, options, rootDoc });
  const result = {
    version: 1,
    unit,
    env,
    kind: doc.kind,
    driver: explained.driver ?? driverName,
    account: e.account ?? null,
    commands: explained.commands,
    notes: explained.notes,
    equivalentTo: explained.equivalentTo,
    equivalence,
  };
  return { code: equivalence.ok ? 0 : 1, result };
}

export function renderText(r) {
  const out = [
    `runway explain: ${r.unit}, ${r.env} (kind ${r.kind}, driver ${r.driver}${r.account ? `, account ${r.account}` : ""})`,
  ];
  out.push(
    "",
    r.commands.length
      ? "commands (nothing is run):"
      : "commands: none (nothing to run for this driver)",
  );
  r.commands.forEach((c, i) => out.push(`  ${i + 1}. ${c}`));
  if (r.notes.length) out.push("", "notes:", ...r.notes.map((n) => `  - ${n}`));
  if (r.equivalentTo.length)
    out.push("", "equivalent to:", ...r.equivalentTo.map((q) => `  - ${q.file}: ${q.what}`));
  out.push("", `equivalence: ${r.equivalence.ok ? "ok" : "FAILED"}`);
  for (const p of r.equivalence.problems) out.push(`  - ${p}`);
  return `${out.join("\n")}\n`;
}

export const renderJson = (r) => `${JSON.stringify(r, null, 2)}\n`;

const USAGE =
  "usage: explain.mjs [--root <dir>] <unit> --env <dev|preview|demo|staging|staging-aws|production|production-aws> [--target <word>] [--pr <n>] [--format text|json]";

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      options: {
        root: { type: "string" },
        env: { type: "string" },
        target: { type: "string" },
        pr: { type: "string" },
        format: { type: "string" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    console.error(String(e.message));
    console.error(USAGE);
    return 2;
  }
  const { values, positionals } = parsed;
  const format = values.format ?? "text";
  if (positionals.length !== 1 || !values.env || !FORMATS.includes(format)) {
    console.error(USAGE);
    return 2;
  }
  if (values.pr !== undefined && !/^[0-9]+$/.test(values.pr)) {
    console.error("--pr must be a pull request number");
    return 2;
  }
  const root = resolve(
    values.root ?? resolve(here, "..", "..", "..", "..", "..", "..", "..", ".."),
  );
  const { code, error, result } = await runExplain({
    root,
    unit: positionals[0],
    env: values.env,
    options: { target: values.target, pr: values.pr },
  });
  if (error) {
    console.error(`runway explain: ${error}`);
    if (code === 2) console.error(USAGE);
  }
  if (result) process.stdout.write((format === "json" ? renderJson : renderText)(result));
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
