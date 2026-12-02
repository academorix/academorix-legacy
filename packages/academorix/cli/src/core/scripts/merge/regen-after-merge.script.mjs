#!/usr/bin/env node
// Regenerate every committed generated file after a merge, then prove each one is current (goal 1, 18 Nov).
//
//   pnpm academorix merge regen            run the generators in order, then every generator check; exit 1 if one differs
//   pnpm academorix merge regen --check    only the checks (what CI asks): exit 1 if a generated file is stale
//   pnpm academorix merge regen --list     print the steps this branch has
//
// The rule (apps/academorix/docs/src/internal/runbooks/merging-generated-files.md): nobody hand-merges a generated file. Take either side
// (the `generated` merge driver keeps ours), run this, commit what it wrote.
//
// A step runs only when its scripts exist on this branch (package.json of the root or of its package), so the
// same command works on every lane branch. Order: what a later generator reads comes first (settings before the
// API pipeline, which runs the encore client before the contract client and hooks; the inventory before the catalogues).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { legacyScripts } from "../../../config/legacy-scripts.config.mjs";
import { fileURLToPath } from "node:url";

/**
 * The generators. `pkg`: the workspace package whose script it is (null = the root package.json). Each step's
 * `check` must exit non-zero when the committed output differs from what `gen` writes.
 */
export const STEPS = [
  // The pnpm catalog first: it rewrites package.json version specifiers, which nothing below generates from.
  { id: "catalog", pkg: null, gen: "catalog:fix", check: "catalog:check" },
  // The public id kinds (id-types.ts) before the generators that read the packages that import them.
  { id: "id-types", pkg: null, gen: "ids:types", check: "ids:types:check" },
  // The platform tours' seed (services/academorix/assistant/src/modules/assistant/generated/platform-tours-seed.ts) is compiled from the
  // console and mobile story catalogues and the i18n words; the assistant service imports it, so it comes before
  // the Encore client (Encore parses the service). ACA-1540.
  { id: "tours-seed", pkg: null, gen: "tours:seed:gen", check: "tours:seed:gen:check" },
  { id: "settings", pkg: null, gen: "settings:gen", check: "settings:gen:check" },
  // The services' generated files from each service.declaration.ts, before the API pipeline (its Encore client)
  // and the inventory that read their endpoints (ACA-2464).
  { id: "service-declarations", pkg: null, gen: "gen:service", check: "gen:service:check" },
  // The cron gateway's dispatch table (ACA-3137) from every CronJob in services/; the gateway service imports it, so
  // it comes before the API pipeline (Encore parses the service). Its check fails on a cron missing or extra.
  { id: "cron-dispatch", pkg: null, gen: "crons:dispatch", check: "crons:dispatch:check" },
  // The API pipeline (packages/academorix/cli/src/core/scripts/deploy/gen.mjs): the Encore client, then the contract client, then hooks + the
  // console's Refine map, in that order.
  // `stages`: the per-stage checks `gen:check` runs (gen.mjs --check: client, contract, hooks). On Window B each is
  // also a CLI command (`academorix gen client --check` ...), so a merge's regen covers them through this one step.
  {
    id: "api",
    pkg: null,
    gen: "gen",
    check: "gen:check",
    stages: ["gen:client:check", "gen:contract:check", "gen:hooks:check"],
  },
  { id: "contract-parts", pkg: null, gen: "gen:contract-part", check: "gen:contract-part:check" },
  { id: "api-inventory", pkg: null, gen: "api:inventory", check: ["api:inventory", "--check"] },
  { id: "api-catalogue", pkg: null, gen: "api:catalogue", check: "api:catalogue:check" },
  { id: "addon-facts", pkg: null, gen: "addons:facts", check: "addons:facts:check" },
  // The Data residency page's list (apps/academorix/docs/src/internal/api/residency.json) from the domain's processor registry.
  { id: "residency-list", pkg: null, gen: "residency:list", check: "residency:list:check" },
  // The served legal modules from apps/academorix/docs/src/internal/policies/legal/v1.0.2 (ACA-2547); its check also proves every version
  // matches its SHA256SUMS and the archived v1.0 still renders to the modules production served.
  { id: "legal-v1", pkg: null, gen: "legal:gen", check: "legal:check" },
  { id: "events-catalogue", pkg: null, gen: "events:catalogue", check: "events:catalogue:check" },
  { id: "measures", pkg: null, gen: "measures", check: "measures:check" },
  // The Data residency list (apps/academorix/docs/src/internal/api/residency.json) is the processor registry's projection (ACA-1871).
  { id: "residency-list", pkg: null, gen: "residency:list", check: "residency:list:check" },
  // The field classification reads the entities and the merged privacy table; the guide anchors read the screens.
  {
    id: "field-classes",
    pkg: null,
    gen: "privacy:field-classes",
    check: "privacy:field-classes:check",
  },
  // The MCP manifest (ACA-2719) reads the action catalogue and the field classes, so it comes after both.
  { id: "mcp-manifest", pkg: null, gen: "api:mcp-manifest", check: "api:mcp-manifest:check" },
  // The generated AI tool table (ACA-2721) reads the manifest, so it comes right after it.
  { id: "ai-tool-table", pkg: null, gen: "ai:tool-table", check: "ai:tool-table:check" },
  // The public OpenAPI (ACA-2743) reads the catalogue, the inventory and the declarations' public marks.
  { id: "openapi", pkg: null, gen: "api:openapi", check: "api:openapi:check" },
  { id: "guide-anchors", pkg: null, gen: "guides:gen", check: "guides:check" },
  // The assistant's help corpora (services/academorix/assistant/src/modules/assistant/generated/): compiled from the locale catalogues,
  // the Help Centre articles and the marketing pages; their generators sit in services/scripts and each has a --check.
  {
    id: "help-corpus",
    pkg: "@academorix/backend",
    gen: "help-corpus:gen",
    check: ["help-corpus:gen", "--check"],
  },
  {
    id: "public-help-corpus",
    pkg: "@academorix/backend",
    gen: "public-help-corpus:gen",
    check: ["public-help-corpus:gen", "--check"],
  },
  {
    id: "oversight-spec",
    pkg: "@academorix/oversight-api",
    gen: "gen:spec",
    check: "gen:spec:check",
  },
  // The locale catalogues' Oversight coverage file; `check` also checks the merged catalogues themselves.
  { id: "locale-coverage", pkg: "@academorix/i18n", gen: "oversight:coverage", check: "check" },
  // The product-boundaries map reads the tracked tree under services, packages, apps, workers, infra and tests
  // (units, sizes, imports, tables), so it runs last, after every generator above has written (ACA-2838).
  { id: "product-map", pkg: null, gen: "product:map", check: "product:map:check" },
];

const PACKAGE_DIRS = {
  "@academorix/backend": "services",
  "@academorix/oversight-api": "packages/oversight/api",
  "@academorix/i18n": "packages/figentra/i18n",
};

/** The scripts of the root package.json or of a workspace package, read from disk. */
export function scriptsOf(root, pkg) {
  const dir = pkg ? PACKAGE_DIRS[pkg] : ".";
  if (!dir) return {};
  try {
    // the root scripts became commands: their old names still count, through the legacy table
    const own = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8")).scripts ?? {};
    return pkg ? own : { ...legacyScripts, ...own };
  } catch {
    return {};
  }
}

const nameOf = (s) => (Array.isArray(s) ? s[0] : s);

/** The steps whose generator and check both exist on this branch. */
export function availableSteps(root, steps = STEPS) {
  return steps.filter((s) => {
    const scripts = scriptsOf(root, s.pkg);
    return Boolean(scripts[nameOf(s.gen)] && scripts[nameOf(s.check)]);
  });
}

/** The pnpm argument list for a step's script (`--filter <pkg>` for a workspace package). */
export function pnpmArgs(pkg, script) {
  const [name, ...rest] = Array.isArray(script) ? script : [script];
  // a root generator runs through the CLI: `pnpm run --silent academorix gen client --check`
  const words =
    !pkg && legacyScripts[name] ? ["academorix", ...legacyScripts[name].split(" ")] : [name];
  return [...(pkg ? ["--filter", pkg] : []), "run", "--silent", ...words, ...rest];
}

/**
 * Run the steps: every generator first (unless `checkOnly`), then every check. Returns the ids of the checks
 * that failed; `run(args)` returns an exit code (injectable for tests).
 */
export function regenerate(steps, { checkOnly = false, run, log = () => {} }) {
  const failedGen = [];
  if (!checkOnly)
    for (const s of steps) {
      log(`generate ${s.id}`);
      if (run(pnpmArgs(s.pkg, s.gen)) !== 0) failedGen.push(s.id);
    }
  const failedCheck = [];
  for (const s of steps) {
    log(`check ${s.id}`);
    if (run(pnpmArgs(s.pkg, s.check)) !== 0) failedCheck.push(s.id);
  }
  return { failedGen, failedCheck };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const argv = process.argv.slice(2);
  const steps = availableSteps(root);
  if (argv.includes("--list")) {
    for (const s of steps) console.log(`${s.id}: ${nameOf(s.gen)} / ${nameOf(s.check)}`);
    process.exit(0);
  }
  const { failedGen, failedCheck } = regenerate(steps, {
    checkOnly: argv.includes("--check"),
    run: (args) => spawnSync("pnpm", args, { cwd: root, stdio: "inherit" }).status ?? 1,
    log: (line) => console.log(`regen-after-merge: ${line}`),
  });
  if (failedGen.length)
    console.error(`regen-after-merge: generator failed: ${failedGen.join(", ")}`);
  if (failedCheck.length)
    console.error(
      `regen-after-merge: still differs after generating: ${failedCheck.join(", ")} (commit what the generators wrote; a check that fails right after its generator is a generator bug)`,
    );
  else console.log(`regen-after-merge: ${steps.length} generated outputs are current`);
  process.exitCode = failedGen.length || failedCheck.length ? 1 : 0;
}
