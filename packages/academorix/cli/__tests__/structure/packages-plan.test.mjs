// Academorix file contract:
// Purpose: proves `academorix structure packages`: flat files go to their concern folder, pinned files and exports maps stay, tests follow their subject, test kits reach testing/, every importer is rewritten, a second apply changes nothing.
// Boundary: builds a throwaway git repository under the OS temp directory; never touches a real package.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { verifyPublicSpecifiers } from "../../src/core/structure/functions/packages-verify.function.mjs";
import {
  applyFixups,
  applyPackageMoves,
  repairMovedPaths,
  rewriteBaselines,
} from "../../src/core/structure/functions/packages-apply.function.mjs";
import {
  appliedState,
  buildPackagesPlan,
  replacePackage,
  summarize,
  concernFor,
  onlyPackage,
  pendingMoves,
  packageLevelTestMoves,
  withPackageTests,
} from "../../src/core/structure/functions/packages-plan.function.mjs";

const base = mkdtempSync(join(tmpdir(), "packages-plan-"));
after(() => rmSync(base, { recursive: true, force: true }));

const concerns = {
  skipPackages: ["packages/figentra/consumer"],
  testKit: "testing",
  packages: {
    "packages/figentra/demo": {
      rules: [["^(alpha|alpha-extra)$", "core"]],
      default: "helpers",
    },
  },
};
const PKG = "packages/figentra/demo";
const EXPORTS = {
  ".": { "academorix-source": "./src/index.ts", default: "./dist/index.mjs" },
  "./util": { "academorix-source": "./src/util.ts", default: "./dist/util.mjs" },
};

let repo;
const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const read = (path) => readFileSync(join(repo, path), "utf8");
const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });

before(() => {
  repo = join(base, "repo");
  mkdirSync(repo, { recursive: true });
  put(
    `${PKG}/package.json`,
    `${JSON.stringify({ name: "@academorix/demo", exports: EXPORTS }, null, 2)}\n`,
  );
  put(
    `${PKG}/src/index.ts`,
    'export * from "./alpha";\nexport * from "./beta";\nexport * from "./util";\n',
  );
  put(`${PKG}/src/alpha.ts`, 'import { beta } from "./beta";\nexport const alpha = beta + 1;\n');
  put(`${PKG}/src/beta.ts`, "export const beta = 1;\n");
  put(`${PKG}/src/util.ts`, 'import { alpha } from "./alpha";\nexport const util = alpha;\n');
  put(`${PKG}/src/widget-test-kit.ts`, "export const kit = 1;\n");
  put(`${PKG}/src/types.d.ts`, "declare module '*.txt';\n");
  put(
    `${PKG}/src/alpha.test.ts`,
    'import { alpha } from "./alpha";\nimport { kit } from "./widget-test-kit";\nvoid [alpha, kit];\n',
  );
  put(`${PKG}/src/__tests__/beta.test.ts`, 'import { beta } from "../beta";\nvoid beta;\n');
  put(
    `${PKG}/src/__tests__/read-json.test.ts`,
    'import { alpha } from "../alpha";\nexport const url = new URL("../alpha.ts", import.meta.url);\nvoid alpha;\n',
  );
  put(`${PKG}/src/fixtures/data.json`, "{}\n");
  put(`${PKG}/src/generated/.gitkeep`, "");
  put(
    `${PKG}/src/__tests__/data.test.ts`,
    'import { alpha } from "../alpha";\nexport const a = new URL(`../fixtures/${alpha}.json`, import.meta.url);\nexport const b = new URL("../generated/out.html", import.meta.url);\n',
  );
  put("docs/policy.md", "# policy\n");
  put(
    `${PKG}/src/__tests__/policy.test.ts`,
    'import policy from "../../../../../docs/policy.md?raw";\nimport { alpha } from "../alpha";\nvoid [policy, alpha];\n',
  );
  put(
    `${PKG}/src/http/__tests__/alpha-twin.test.ts`,
    'import { alpha } from "../../alpha";\nvoid alpha;\n',
  );
  put(
    `${PKG}/src/__tests__/alpha-twin.test.ts`,
    'import { alpha } from "../alpha";\nvoid alpha;\n',
  );
  put(
    ".generated/query-keys-baseline.json",
    `${JSON.stringify({ [`${PKG}/src/a.ts`]: 1, [`${PKG}/src/z.ts`]: 2 }, null, 2)}\n`,
  );
  put("services/x/migrations/1_init.up.sql", "-- see packages/figentra/demo/src/beta.ts\n");
  put(`${PKG}/README.md`, "The code is in `src/alpha.ts` and `src/beta.ts`.\n");
  put(
    "packages/figentra/consumer/package.json",
    `${JSON.stringify({ name: "@academorix/consumer" }, null, 2)}\n`,
  );
  put(
    "packages/figentra/consumer/src/use.ts",
    `import { alpha } from "../../demo/src/alpha";\nexport const path = "${PKG}/src/beta.ts";\nexport const keep = "../../demo/src/util.ts";\nexport const seg = join(root, "packages", "figentra", "demo", "src", "beta.ts");\nvoid alpha;\n`,
  );
  git("init", "-q");
  git("config", "user.email", "t@t.test");
  git("config", "user.name", "t");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
});

test("the plan names every move and pins what the exports map names", () => {
  const plan = buildPackagesPlan(repo, concerns);
  const moves = Object.fromEntries(plan.packages[PKG].moves.map((m) => [m.from, m.to]));
  assert.equal(moves[`${PKG}/src/alpha.ts`], `${PKG}/src/core/alpha.ts`);
  assert.equal(moves[`${PKG}/src/beta.ts`], `${PKG}/src/helpers/beta.ts`);
  assert.equal(moves[`${PKG}/src/widget-test-kit.ts`], `${PKG}/src/testing/widget-test-kit.ts`);
  assert.equal(moves[`${PKG}/src/alpha.test.ts`], `${PKG}/src/core/__tests__/alpha.test.ts`);
  assert.equal(
    moves[`${PKG}/src/__tests__/beta.test.ts`],
    `${PKG}/src/helpers/__tests__/beta.test.ts`,
  );
  assert.equal(moves[`${PKG}/src/util.ts`], undefined, "named in the exports map");
  assert.equal(moves[`${PKG}/src/index.ts`], undefined);
  assert.equal(moves[`${PKG}/src/types.d.ts`], undefined);
  const pinned = plan.packages[PKG].pinned.map((p) => p.file.split("/src/")[1]);
  assert.deepEqual(pinned, ["index.ts", "types.d.ts", "util.ts"]);
  assert.equal(plan.summary.undecided, 0);
  assert.deepEqual(buildPackagesPlan(repo, concerns), plan, "deterministic");
});

test("a file with no concern is reported, not guessed", () => {
  assert.equal(concernFor({ rules: [["^a$", "x"]] }, "b.ts"), undefined);
  assert.equal(concernFor({ rules: [["^a$", "x"]], default: "core" }, "b.ts"), "core");
  assert.equal(concernFor({ rules: [], testKit: "testing" }, "a-test-kit.ts"), "testing");
});

test("apply moves the files, rewrites every importer and leaves the exports map alone", () => {
  const plan = buildPackagesPlan(repo, concerns);
  assert.equal(appliedState(repo, plan), "none");
  const manifest = read(`${PKG}/package.json`);
  const result = applyPackageMoves(repo, onlyPackage(plan, PKG));
  assert.equal(result.moved, plan.packages[PKG].moves.length);
  assert.deepEqual(result.broken, []);
  assert.ok(existsSync(join(repo, `${PKG}/src/core/alpha.ts`)));
  assert.ok(!existsSync(join(repo, `${PKG}/src/alpha.ts`)));
  assert.equal(read(`${PKG}/package.json`), manifest, "exports map unchanged");
  assert.equal(
    read(`${PKG}/src/index.ts`),
    'export * from "./core/alpha";\nexport * from "./helpers/beta";\nexport * from "./util";\n',
  );
  assert.equal(read(`${PKG}/src/util.ts`).split("\n")[0], 'import { alpha } from "./core/alpha";');
  assert.equal(
    read(`${PKG}/src/core/alpha.ts`).split("\n")[0],
    'import { beta } from "../helpers/beta";',
  );
  assert.equal(
    read(`${PKG}/src/core/__tests__/alpha.test.ts`),
    'import { alpha } from "../alpha";\nimport { kit } from "../../testing/widget-test-kit";\nvoid [alpha, kit];\n',
  );
  assert.ok(
    read(`${PKG}/src/core/__tests__/read-json.test.ts`).includes(
      'new URL("../alpha.ts", import.meta.url)',
    ),
    "a path literal that still points at the moved file stays valid",
  );
  assert.equal(
    read(`${PKG}/README.md`),
    "The code is in `src/core/alpha.ts` and `src/helpers/beta.ts`.\n",
  );
  const consumer = read("packages/figentra/consumer/src/use.ts");
  assert.ok(consumer.includes('from "../../demo/src/core/alpha"'));
  assert.ok(consumer.includes(`"${PKG}/src/helpers/beta.ts"`));
  assert.ok(consumer.includes('"../../demo/src/util.ts"'), "a pinned file keeps its path");
  assert.ok(
    consumer.includes('"packages", "figentra", "demo", "src", "helpers", "beta.ts"'),
    "a path written as separate segments follows the move",
  );
});

test("a second apply changes nothing", () => {
  const plan = buildPackagesPlan(repo, concerns);
  const recorded = {
    ...plan,
    packages: {
      [PKG]: {
        ...plan.packages[PKG],
        moves: [
          { from: `${PKG}/src/alpha.ts`, to: `${PKG}/src/core/alpha.ts`, kind: "source" },
          { from: `${PKG}/src/beta.ts`, to: `${PKG}/src/helpers/beta.ts`, kind: "source" },
        ],
      },
    },
  };
  assert.equal(pendingMoves(repo, recorded).length, 0);
  assert.equal(appliedState(repo, recorded), "done");
  assert.equal(applyPackageMoves(repo, recorded).moved, 0);
});

test("new URL paths of a moved test keep pointing at the same place", () => {
  const moved = `${PKG}/src/core/__tests__/data.test.ts`;
  const text = read(moved);
  assert.ok(text.includes("new URL(`../../fixtures/${alpha}.json`, import.meta.url)"), text);
  assert.ok(
    text.includes('new URL("../../generated/out.html", import.meta.url)'),
    "a file that does not exist yet",
  );
  const done = [
    {
      from: `${PKG}/src/__tests__/data.test.ts`,
      to: moved,
    },
  ];
  assert.deepEqual(repairMovedPaths(repo, done), [], "a second repair changes nothing");
});

test("a relative ?raw import is a path and is kept valid; a colliding test stays", () => {
  const moved = read(`${PKG}/src/core/__tests__/policy.test.ts`);
  assert.ok(moved.includes('"../../../../../../docs/policy.md?raw"'), moved);
  assert.ok(existsSync(join(repo, `${PKG}/src/core/__tests__/alpha-twin.test.ts`)));
  assert.ok(
    existsSync(join(repo, `${PKG}/src/http/__tests__/alpha-twin.test.ts`)),
    "the second test with the same name stays in its own folder",
  );
});

test("one package can be re-planned on its own", () => {
  const committed = {
    version: 1,
    packages: { a: { pinned: [], moves: [{ from: "x", to: "y", kind: "source" }] } },
    undecided: [],
  };
  const fresh = { packages: { a: { pinned: [], moves: [] } }, undecided: [] };
  const merged = replacePackage(committed, fresh, "a");
  assert.deepEqual(merged.summary, summarize(merged.packages));
  assert.equal(merged.summary.moves, 0);
});

test("a hand fix is applied once and a fix that no longer fits is reported", () => {
  const file = `${PKG}/src/core/alpha.ts`;
  const fixups = [{ file, find: "beta + 1", replace: "beta + 2" }];
  assert.deepEqual(applyFixups(repo, fixups), { applied: [file], unmatched: [] });
  assert.ok(read(file).includes("beta + 2"));
  assert.deepEqual(
    applyFixups(repo, fixups),
    { applied: [], unmatched: [] },
    "second run: nothing",
  );
  const readme = [{ file: `${PKG}/README.md`, find: "`src/", replace: "`lib/", all: true }];
  applyFixups(repo, readme);
  assert.equal(
    read(`${PKG}/README.md`),
    "The code is in `lib/core/alpha.ts` and `lib/helpers/beta.ts`.\n",
    "all: every occurrence",
  );
  const stale = [{ file, find: "gone", replace: "also gone" }];
  assert.deepEqual(applyFixups(repo, stale).unmatched, [`${file}: gone`]);
});

test("the public specifiers still resolve and the exports maps equal the base", () => {
  const ok = verifyPublicSpecifiers(repo, { base: "HEAD" });
  assert.deepEqual([ok.exportsChanged, ok.unresolved], [[], []]);
  assert.ok(ok.specifiers >= 2);
  // an exports entry whose file was moved away is caught, and so is a changed map
  git("mv", `${PKG}/src/util.ts`, `${PKG}/src/gone.ts`);
  const broken = verifyPublicSpecifiers(repo, { base: "HEAD" });
  assert.equal(broken.unresolved.length, 1);
  assert.ok(broken.unresolved[0].startsWith("@academorix/demo/util"));
  const manifest = JSON.parse(read(`${PKG}/package.json`));
  manifest.exports["./util"]["academorix-source"] = "./src/gone.ts";
  writeFileSync(join(repo, `${PKG}/package.json`), JSON.stringify(manifest));
  const changed = verifyPublicSpecifiers(repo, { base: "HEAD" });
  assert.deepEqual(changed.exportsChanged, [PKG]);
  assert.deepEqual(changed.unresolved, []);
});

test("a baseline keyed by path follows the moved files, and an applied migration is never edited", () => {
  rewriteBaselines(repo, new Map([[`${PKG}/src/a.ts`, `${PKG}/src/b/a.ts`]]));
  const moved = JSON.parse(read(".generated/query-keys-baseline.json"));
  assert.deepEqual(Object.keys(moved), [`${PKG}/src/b/a.ts`, `${PKG}/src/z.ts`]);
  assert.equal(
    read("services/x/migrations/1_init.up.sql"),
    "-- see packages/figentra/demo/src/beta.ts\n",
  );
});

test("a test outside src (package root, test/ folder) goes into __tests__ beside it; helpers stay", () => {
  const dir = join(base, "loose");
  const at = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const run = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  const L = "packages/figentra/loose";
  const B = "packages/figentra/bare";
  at(`${L}/package.json`, '{ "name": "@academorix/loose" }\n');
  at(`${L}/src/index.ts`, "export const one = 1;\n");
  at(`${L}/test/fixtures.ts`, "export const fx = 1;\n");
  at(
    `${L}/test/one.test.ts`,
    'import { one } from "../src";\nimport { fx } from "./fixtures";\nvoid [one, fx];\n',
  );
  at(`${L}/test/__tests__/two.test.ts`, 'import { one } from "../../src";\nvoid one;\n');
  at(`${B}/package.json`, '{ "name": "@academorix/bare" }\n');
  at(`${B}/key.ts`, "export const key = 1;\n");
  at(`${B}/key.test.mjs`, 'import { key } from "./key.ts";\nvoid key;\n');
  run("init", "-q");
  run("config", "user.email", "t@t.test");
  run("config", "user.name", "t");
  run("add", "-A");
  run("commit", "-q", "-m", "base");
  const loose = { skipPackages: [], testKit: "testing", packages: {} };
  const plan = buildPackagesPlan(dir, loose);
  assert.deepEqual(plan.packages[L].moves, [
    { from: `${L}/test/one.test.ts`, to: `${L}/test/__tests__/one.test.ts`, kind: "test" },
  ]);
  assert.deepEqual(plan.packages[B].moves, [
    { from: `${B}/key.test.mjs`, to: `${B}/__tests__/key.test.mjs`, kind: "test" },
  ]);
  assert.deepEqual(
    withPackageTests(plan, dir, loose),
    plan,
    "adding the same moves twice changes nothing",
  );
  applyPackageMoves(dir, plan);
  const text = (p) => readFileSync(join(dir, p), "utf8");
  assert.equal(
    text(`${L}/test/__tests__/one.test.ts`),
    'import { one } from "../../src";\nimport { fx } from "../fixtures";\nvoid [one, fx];\n',
  );
  assert.equal(
    text(`${B}/__tests__/key.test.mjs`),
    'import { key } from "../key.ts";\nvoid key;\n',
  );
  assert.ok(existsSync(join(dir, `${L}/test/fixtures.ts`)), "a helper stays");
  // applied: nothing left to add to the record
  assert.deepEqual(packageLevelTestMoves(dir, loose), {});
});
