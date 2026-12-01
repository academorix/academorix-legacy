import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  availableSteps,
  pnpmArgs,
  regenerate,
  scriptsOf,
  STEPS,
} from "../../src/core/scripts/merge/regen-after-merge.script.mjs";
import { legacyScripts } from "../../src/config/legacy-scripts.config.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

test("the steps cover the generators named in the goal 1 order, in dependency order", () => {
  const ids = STEPS.map((s) => s.id);
  for (const id of ["settings", "tours-seed", "api", "api-inventory", "oversight-spec"])
    assert.ok(ids.includes(id), id);
  // the per-stage steps are gone: the API pipeline runs client, contract and hooks + Refine in order
  for (const id of ["encore-client", "contract-client", "hooks"]) assert.ok(!ids.includes(id), id);
  const before = (a, b) => assert.ok(ids.indexOf(a) < ids.indexOf(b), `${a} before ${b}`);
  before("tours-seed", "api");
  before("settings", "api");
  before("service-declarations", "api");
  before("service-declarations", "api-inventory");
  before("api", "api-inventory");
  before("api-inventory", "api-catalogue");
  before("api-catalogue", "addon-facts");
});

/**
 * The root steps whose generator is a root package.json script, not a CLI command (Window B: gen.mjs, mcp-manifest.mjs,
 * ai-tool-table.mjs, product-map.script.mjs). Every other root step is a command of the legacy table.
 */
const ROOT_PACKAGE_SCRIPTS = ["api", "mcp-manifest", "ai-tool-table", "product-map"];

test("the root steps that are no CLI command are exactly ROOT_PACKAGE_SCRIPTS", () => {
  const name = (x) => (Array.isArray(x) ? x[0] : x);
  assert.deepEqual(
    STEPS.filter(
      (s) => s.pkg === null && s.id !== "contract-parts" && !legacyScripts[name(s.gen)],
    ).map((s) => s.id),
    ROOT_PACKAGE_SCRIPTS,
  );
});

test("a step runs only when its generator and its check exist on the branch", () => {
  const dir = mkdtempSync(join(tmpdir(), "regen-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        scripts: { "settings:gen": "x", "settings:gen:check": "x", "gen:client": "x" },
      }),
    );
    mkdirSync(join(dir, "packages/oversight/api"), { recursive: true });
    writeFileSync(
      join(dir, "packages/oversight/api/package.json"),
      JSON.stringify({ scripts: { "gen:spec": "x", "gen:spec:check": "x" } }),
    );
    // Every root generator but ROOT_PACKAGE_SCRIPTS is a CLI command (always there); those four are root
    // package.json scripts on Window B, so like a package step they need their scripts on the branch.
    const rootCommand = (s) =>
      s.pkg === null && s.id !== "contract-parts" && !ROOT_PACKAGE_SCRIPTS.includes(s.id);
    assert.deepEqual(
      availableSteps(dir).map((s) => s.id),
      STEPS.filter((s) => rootCommand(s) || s.id === "oversight-spec").map((s) => s.id),
      "a package step without its scripts is skipped",
    );
    const scripts = { "settings:gen": "x", "settings:gen:check": "x" };
    for (const s of STEPS.filter((x) => ROOT_PACKAGE_SCRIPTS.includes(x.id)))
      for (const name of [s.gen, s.check]) scripts[Array.isArray(name) ? name[0] : name] = "x";
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts }));
    assert.deepEqual(
      availableSteps(dir).map((s) => s.id),
      STEPS.filter(
        (s) => rootCommand(s) || ROOT_PACKAGE_SCRIPTS.includes(s.id) || s.id === "oversight-spec",
      ).map((s) => s.id),
      "with their root scripts, the four run too",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/*
 * The checks full-checks runs (packages/academorix/cli/src/core/scripts/ci/full-checks.sh, static_checks) that prove a committed generated file
 * is current, and the ones it runs that check something else. Train 6: regen said "current" while catalog:check,
 * ids:types:check and privacy:field-classes:check failed, because regen had no step for them.
 */
const FULL_CHECKS_GENERATED = [
  "catalog:check",
  "settings:gen:check",
  "gen:service:check",
  "gen:check",
  "gen:spec:check",
  "api:inventory",
  "api:catalogue:check",
  "api:mcp-manifest:check",
  "ai:tool-table:check",
  "events:catalogue:check",
  "ids:types:check",
  "measures:check",
  "privacy:field-classes:check",
  "addons:facts:check",
  "guides:check",
  "legal:check",
  "product:map:check",
];
const FULL_CHECKS_OTHER = [
  "repo:check",
  "structure:check",
  "api:registry:check",
  // A guard over the catalogue (no exposed write gated by a role name alone): it reports, it writes nothing.
  "api:role-gates:check",
  // A guard over the module server gates (every gated module's endpoints call it): it writes nothing.
  "modules:gates:check",
  "events:check",
  "queries:check",
  "ai-deps:check",
  // The Help Centre drift report (ACA-2686): it reads the code and the articles, writes nothing in the tree.
  "docs:check",
];

test("every generated-file check full-checks runs has a regen step (the list cannot drift)", () => {
  // a step's check, and the stage checks the API pipeline's check runs (gen.mjs --check: client, contract, hooks)
  const stepChecks = new Set(
    STEPS.flatMap((s) => [Array.isArray(s.check) ? s.check[0] : s.check, ...(s.stages ?? [])]),
  );
  // A root generator found by its scripts alone: `<check>` runs exactly `<gen>` plus ` --check`.
  const scripts = scriptsOf(root, null);
  const byCommand = new Map(Object.entries(scripts).map(([name, cmd]) => [cmd, name]));
  const rootGenerated = Object.entries(scripts)
    .filter(
      ([, cmd]) => cmd.endsWith(" --check") && byCommand.has(cmd.slice(0, -" --check".length)),
    )
    .map(([name]) => name);
  assert.ok(rootGenerated.includes("gen:client:check"), "the scan finds the root generators");
  // full-checks.sh (where present on the branch): every check it runs is classified here, so a new line there
  // cannot slip past as "not a generator".
  const sh = join(root, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh");
  if (existsSync(sh)) {
    const text = readFileSync(sh, "utf8");
    const body = text.slice(
      text.indexOf("static_checks() {"),
      text.indexOf("\n}", text.indexOf("static_checks() {")),
    );
    const run = [...body.matchAll(/^\s*run "([^"\s]+)[^"]*" pnpm/gm)].map((m) => m[1]);
    assert.ok(run.length > 0, "the scan reads full-checks.sh's static checks");
    const known = new Set([...FULL_CHECKS_GENERATED, ...FULL_CHECKS_OTHER]);
    assert.deepEqual(
      run.filter((c) => !known.has(c)),
      [],
      "a check full-checks runs is in neither list: put it in FULL_CHECKS_GENERATED (and add a step) or FULL_CHECKS_OTHER",
    );
  }
  for (const other of FULL_CHECKS_OTHER)
    assert.ok(!rootGenerated.includes(other), `${other} checks a generated file: it needs a step`);
  const missing = [...new Set([...FULL_CHECKS_GENERATED, ...rootGenerated])].filter(
    (c) => !stepChecks.has(c),
  );
  assert.deepEqual(missing, [], "generated-file checks with no regen-after-merge step");
});

test("this repository has every step's scripts", () => {
  assert.deepEqual(
    availableSteps(root).map((s) => s.id),
    STEPS.filter((s) => s.id !== "contract-parts").map((s) => s.id),
  );
});

test("pnpm arguments: root scripts, workspace scripts and a check with an extra argument", () => {
  assert.deepEqual(pnpmArgs(null, "settings:gen"), [
    "run",
    "--silent",
    "academorix",
    "gen",
    "settings",
  ]);
  assert.deepEqual(pnpmArgs("@academorix/oversight-api", "gen:spec:check"), [
    "--filter",
    "@academorix/oversight-api",
    "run",
    "--silent",
    "gen:spec:check",
  ]);
  assert.deepEqual(pnpmArgs(null, ["api:inventory", "--check"]), [
    "run",
    "--silent",
    "academorix",
    "api",
    "inventory",
    "--check",
  ]);
});

test("every generator runs before any check; a failing check or generator is reported", () => {
  const steps = [
    { id: "one", pkg: null, gen: "g1", check: "c1" },
    { id: "two", pkg: null, gen: "g2", check: "c2" },
  ];
  const calls = [];
  const r = regenerate(steps, {
    run: (args) => {
      calls.push(args.at(-1));
      return args.at(-1) === "c2" || args.at(-1) === "g1" ? 1 : 0;
    },
  });
  assert.deepEqual(calls, ["g1", "g2", "c1", "c2"]);
  assert.deepEqual(r, { failedGen: ["one"], failedCheck: ["two"] });
  const checksOnly = [];
  regenerate(steps, { checkOnly: true, run: (args) => (checksOnly.push(args.at(-1)), 0) });
  assert.deepEqual(checksOnly, ["c1", "c2"]);
});
