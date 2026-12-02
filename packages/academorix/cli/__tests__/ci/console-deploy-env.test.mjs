#!/usr/bin/env node
/*
 * The console's deploy-like gate (console bundle diet, 28 Nov 2026): packages/academorix/cli/src/config/ci/console-deploy-env.json lists every public
 * build variable the deploy builds the console with (inert values), the gates export it, the deploy never fills a key the
 * console build lacks, and the budget fails a keyless measurement in CI.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  deployLike,
  isCi,
  keylessMessage,
  keylessProblem,
  listedNames,
  readDeployEnv,
  shellExports,
} from "../../src/core/scripts/ci/console-deploy-env.script.mjs";

const root = fileURLToPath(new URL("../../../../..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const list = readDeployEnv();
const listed = new Set(listedNames(list));

/** `VITE_*` names in a text (whole names: `INVITE_PATH` is not `VITE_PATH`). */
const viteNames = (text) =>
  [...text.matchAll(/(?<![A-Za-z0-9_])VITE_[A-Z0-9_]*[A-Z0-9]/g)].map((m) => m[0]);

/** Source files of a folder (tests, node_modules and build output skipped). */
function sources(dir) {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (["node_modules", "dist", ".turbo", "locales", "generated-tests"].includes(n)) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|m?js|html)$/.test(n) && !/\.(test|spec|stories)\./.test(n)) out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** The workspace packages the console builds with: its workspace dependencies, transitively (their own dependencies). */
function consolePackages() {
  const dirs = new Map();
  const find = (d, depth) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n.startsWith(".")) continue;
      const p = join(d, n);
      if (!statSync(p).isDirectory()) continue;
      if (existsSync(join(p, "package.json")))
        dirs.set(JSON.parse(readFileSync(join(p, "package.json"), "utf8")).name, p);
      else if (depth > 0) find(p, depth - 1);
    }
  };
  find(join(root, "packages"), 2);
  const seen = new Set();
  const visit = (pkg, withDev) => {
    const deps = { ...pkg.dependencies, ...(withDev ? pkg.devDependencies : {}) };
    for (const [name, version] of Object.entries(deps)) {
      if (!String(version).startsWith("workspace:") || seen.has(name) || !dirs.has(name)) continue;
      seen.add(name);
      visit(JSON.parse(readFileSync(join(dirs.get(name), "package.json"), "utf8")), false);
    }
  };
  visit(JSON.parse(read("apps/academorix/console/package.json")), true);
  return [...seen].map((name) => dirs.get(name));
}

test("every VITE_ variable the deploy builds the console with is listed, and its optional keys are public keys", () => {
  const script = read("packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh");
  const block = /deploy_console\(\) \{[\s\S]*?\n\}/.exec(script)?.[0] ?? "";
  const set = [...block.matchAll(/(?<![A-Za-z0-9_])(VITE_[A-Z0-9_]+)=/g)].map((m) => m[1]);
  assert.ok(set.length >= 9, "deploy_console sets the console's URL variables");
  for (const name of set)
    assert.ok(Object.hasOwn(list.build, name), `${name} (deploy_console) is not in build`);
  const optional = /OPTIONAL_KEYS=\(([^)]*)\)/.exec(script)?.[1] ?? "";
  const keys = optional.split(/\s+/).filter((k) => k.startsWith("VITE_"));
  assert.ok(keys.length >= 8, "OPTIONAL_KEYS names the console's public keys");
  for (const name of keys)
    assert.ok(list.publicKeys.includes(name), `${name} (OPTIONAL_KEYS) is not a public key`);
  // Oversight is its own app with its own build (deploy_oversight sets VITE_OVERSIGHT_MODE, ACA-2864): the console's
  // deploy-like list covers the console's build and nothing of Oversight's.
  const consoleScript = script.replace(/deploy_oversight\(\) \{[\s\S]*?\n\}/, "");
  assert.notEqual(consoleScript, script, "deploy_oversight is found and left out");
  for (const name of viteNames(consoleScript))
    assert.ok(listed.has(name), `${name} (deploy-frontends.sh) is not listed`);
});

test("every VITE_ variable console code reads is listed (the console's source and the workspace packages it builds with)", () => {
  const files = [
    ...sources(join(root, "apps/academorix/console/src")),
    ...sources(join(root, "apps/academorix/console/src/build")),
    join(root, "apps/academorix/console/vite.config.ts"),
    join(root, "apps/academorix/console/index.html"),
    ...consolePackages().flatMap((dir) => sources(join(dir, "src"))),
  ];
  assert.ok(files.length > 500, `scanned ${files.length} files`);
  const missing = new Map();
  for (const file of files)
    for (const name of viteNames(readFileSync(file, "utf8")))
      if (!listed.has(name)) missing.set(name, file.slice(root.length));
  assert.deepEqual(
    [...missing],
    [],
    "add each to build (the deploy sets it) or notSet (no deploy sets it)",
  );
});

test("the list is consistent, and every value is inert (never a real key)", () => {
  for (const k of list.publicKeys) assert.ok(Object.hasOwn(list.build, k), `${k} not in build`);
  for (const k of list.notSet) assert.ok(!Object.hasOwn(list.build, k), `${k} in build and notSet`);
  for (const k of Object.keys(list.dropped))
    assert.ok(list.publicKeys.includes(k), `${k} dropped but not a key`);
  for (const k of list.publicKeys)
    assert.ok(list.dropped[k], `${k}: say what a build without it drops`);
  assert.equal(list.build.VITE_APP_ENV, "production");
  for (const [k, v] of Object.entries(list.build)) {
    assert.equal(typeof v, "string", k);
    const inert =
      ["", "production", "0", "console-deploy-like"].includes(v) ||
      /(?:^|\.)invalid(?:\/.*)?$/.test(v) ||
      /(?:^|[-_])inert(?:[-_.@]|$)/.test(v) ||
      /^(?:AW-)?0+$/.test(v);
    assert.ok(inert, `${k}=${v} does not look inert`);
    for (const url of v.match(/https?:\/\/[^/\s]+/g) ?? [])
      assert.match(url, /\.invalid$/, `${k}: hosts are .invalid`);
  }
});

test("a keyless measurement fails in CI, with what it drops; a deploy and a local run never fail on it", () => {
  const all = {
    appEnv: "production",
    set: Object.fromEntries(listedNames(list).map((n) => [n, true])),
  };
  const keyless = { appEnv: "production", set: { ...all.set, VITE_POSTHOG_KEY: false } };
  const ok = deployLike(all, list);
  assert.deepEqual(
    [ok.present, ok.keys, ok.missing],
    [list.publicKeys.length, list.publicKeys.length, []],
  );
  assert.equal(keylessProblem(ok, list, { CI: "true" }), null);
  const bad = deployLike(keyless, list);
  assert.deepEqual(bad.missing, ["VITE_POSTHOG_KEY"]);
  const msg = keylessProblem(bad, list, { CI: "true" });
  assert.match(
    msg,
    /^not a deploy-like build: VITE_POSTHOG_KEY unset, so the PostHog adapter and its after-consent loader are left out/,
  );
  assert.match(msg, /packages\/academorix\/cli\/src\/config\/ci\/console-deploy-env\.json/);
  assert.equal(keylessProblem(bad, list, { CI: "1", CONSOLE_BUDGET_DEPLOY: "1" }), null);
  assert.equal(keylessProblem(bad, list, {}), null);
  assert.equal(keylessProblem(bad, list, { CI: "false" }), null);
  // A build that recorded nothing (older metadata) is not deploy-like either.
  const none = deployLike(undefined, list);
  assert.equal(none.recorded, false);
  assert.match(keylessProblem(none, list, { CI: "true" }), /recorded no public build variables/);
  assert.equal(keylessMessage(none, list), keylessProblem(none, list, { CI: "1" }));
  for (const [v, ci] of [
    ["true", true],
    ["1", true],
    ["yes", true],
    ["0", false],
    ["false", false],
    ["", false],
  ])
    assert.equal(isCi(v), ci, v);
  assert.equal(isCi(undefined), false);
});

const withoutVite = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith("VITE_")),
);

test("--sh exports the inert values exactly, and never overwrites a variable already set", () => {
  const out = shellExports(list, { VITE_API_URL: "https://kept.invalid" });
  assert.doesNotMatch(out, /VITE_API_URL=/);
  const r = spawnSync(
    "bash",
    [
      "-c",
      `eval "$(node packages/academorix/cli/src/core/scripts/ci/console-deploy-env.script.mjs --sh)"; printf '%s|%s|%s' "$VITE_POSTHOG_KEY" "$VITE_API_URL" "\${VITE_CONSOLE_URL-unset}"`,
    ],
    { cwd: root, env: { ...withoutVite, VITE_API_URL: "https://kept.invalid" }, encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${list.build.VITE_POSTHOG_KEY}|https://kept.invalid|`);
});

test("the gates export the list, the deploy and the desktop release pass as deploys, the console build never fills a key", () => {
  const ci = read(".github/workflows/ci.yml");
  const evalLine =
    'eval "$(node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --sh)"';
  const verify =
    /name: Lint, typecheck, build[\s\S]*?pnpm turbo run lint typecheck build/.exec(ci)?.[0] ?? "";
  assert.ok(verify.includes(evalLine), "ci.yml verify exports the list before the build");
  // CI trim t5 (FIG-88): ci.yml's hosted-production-path job is gone (no test on a GitHub-hosted runner); the box gate
  // checks build the console with the same list (box-gate-checks.sh, step verify).
  assert.doesNotMatch(
    ci,
    /\n  hosted-production-path:/,
    "ci.yml has no hosted-production-path job",
  );
  const box = read("packages/academorix/cli/src/core/scripts/box/box-gate-checks.sh");
  assert.ok(
    box.includes(
      'eval "$(node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --sh)" && pnpm',
    ),
    "the box gate checks export the list before the build",
  );
  const githubEnv =
    "node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --github-env";
  const desktop = read(".github/workflows/desktop-e2e.yml");
  assert.ok(
    desktop.indexOf(githubEnv) > 0 &&
      desktop.indexOf(githubEnv) <
        desktop.indexOf("- run: pnpm --filter @academorix/console build:staging"),
  );
  const snapshots = read(".github/workflows/update-snapshots.yml");
  const measure = snapshots.slice(snapshots.indexOf("measure-3d:\n    name:"));
  assert.ok(
    measure.indexOf(githubEnv) > 0 &&
      measure.indexOf(githubEnv) < measure.indexOf("exec vite build"),
  );
  const deploy =
    /deploy_console\(\) \{[\s\S]*?\n\}/.exec(
      read("packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh"),
    )?.[0] ?? "";
  assert.match(
    deploy,
    /CONSOLE_BUDGET_DEPLOY=1 \\\n\s+vault pnpm --filter @academorix\/console build/,
  );
  assert.match(read(".github/workflows/desktop-release.yml"), /CONSOLE_BUDGET_DEPLOY: "1"/);
  // The console's own build never fills a missing key: no wrapper, no env writes; the list is read for names only.
  const pkg = JSON.parse(read("apps/academorix/console/package.json"));
  for (const [name, script] of Object.entries(pkg.scripts))
    assert.doesNotMatch(script, /console-deploy-env/, `apps/academorix/console script ${name}`);
  const config = read("apps/academorix/console/vite.config.ts");
  assert.doesNotMatch(config, /console-deploy-env\.mjs|process\.env\.[A-Z_]+\s*=(?!=)/);
  assert.match(config, /deployEnvNames\(/);
  // Strict env mode: the budget's switches reach the task and its hash (VITE_* come by framework inference), and so
  // does TAURI_ENV_PLATFORM, which tells the desktop app's build from the web one (apps/academorix/console/src/build/desktop.plugin.ts).
  assert.match(
    read("apps/academorix/console/turbo.jsonc"),
    /"build":\s*\{[\s\S]*"env":\s*\["CI", "CONSOLE_BUDGET_DEPLOY", "TAURI_ENV_PLATFORM"\]/,
  );
});
