import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  SHIM_MARK,
  applyMoves,
  applyRegistry,
  rewriteReferences,
  shimText,
} from "../../../src/core/structure/tools-apply.function.mjs";
import { tempRepo } from "../../../src/testing/index.mjs";

const CLI = "packages/academorix/cli";
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

function fixture() {
  const root = tempRepo({
    "tools/ci/check-x.mjs":
      'import { f } from "../scripts/lib/shared.mjs";\nconst root = resolve(here, "../..");\n// node tools/ci/check-x.mjs --strict\nexport { f, root };\n',
    "tools/scripts/lib/shared.mjs": "export const f = 1;\n",
    "tools/ci/budget.json": "{}\n",
    ".github/workflows/ci.yml":
      "      - run: node tools/ci/check-x.mjs --strict\n      - run: pnpm check:x\n      - run: cat tools/ci/budget.json\n",
    "apps/a/package.json": JSON.stringify({
      scripts: { lint: "node ../../tools/ci/check-x.mjs src" },
    }),
    "package.json": JSON.stringify({
      scripts: { "check:x": "node tools/ci/check-x.mjs", build: "turbo run build" },
    }),
  });
  git(root, "init", "-q");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.test", "add", "-A");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-qm", "base");
  const plan = {
    files: {
      "tools/ci/check-x.mjs": {
        to: `${CLI}/src/scripts/check/check-x.script.mjs`,
        kind: "script",
        group: "check",
      },
      "tools/scripts/lib/shared.mjs": {
        to: `${CLI}/src/core/check/shared.function.mjs`,
        kind: "lib",
        group: "check",
      },
      "tools/ci/budget.json": {
        to: `${CLI}/src/config/check/budget.json`,
        kind: "data",
        group: "check",
      },
    },
    rootScripts: {
      "check:x": {
        command: "check x",
        was: "node tools/ci/check-x.mjs",
        steps: [{ argv: ["node", "tools/ci/check-x.mjs"] }],
      },
      build: { keep: true, body: "turbo run build" },
    },
    commands: [{ command: "check x", replaces: ["check:x"], impl: ["tools/ci/check-x.mjs"] }],
    extraCommands: [],
    rootPackageScriptsAfter: { build: "turbo run build" },
  };
  return { root, plan };
}

test("moves, wrappers and the reference rewrite turn the old layout into the new one", () => {
  const { root, plan } = fixture();
  assert.equal(applyMoves(root, plan).length, 3);
  assert.ok(existsSync(join(root, plan.files["tools/ci/check-x.mjs"].to)));
  assert.equal(existsSync(join(root, "tools/ci/check-x.mjs")), false);

  const registry = applyRegistry(root, plan);
  assert.equal(registry.commands, 2, "check x, and test all which is always there");
  assert.match(
    readFileSync(join(root, `${CLI}/src/commands/check/x.command.mjs`), "utf8"),
    /check-x\.script\.mjs/,
  );
  assert.match(
    readFileSync(join(root, `${CLI}/src/config/legacy-scripts.config.mjs`), "utf8"),
    /"check:x": "check x"/,
  );

  const changed = rewriteReferences(root, plan);
  assert.ok(changed.length >= 4);
  // relative import and root climb follow the file to its new depth
  const script = readFileSync(join(root, plan.files["tools/ci/check-x.mjs"].to), "utf8");
  assert.match(script, /from "\.\.\/\.\.\/core\/check\/shared\.function\.mjs"/);
  assert.match(
    script,
    /resolve\(here, "\.\.", "\.\.", "\.\.", "\.\.", "\.\.", "\.\."\)|resolve\(here, "(\.\.\/){6}"\)|resolve\(here, "(\.\.\/){5}\.\."\)/,
  );
  // a workflow calls the command; a data path is the new path; the old root script name is the command
  const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(workflow, /node packages\/academorix\/cli\/bin\/academorix\.mjs check x --strict/);
  assert.match(workflow, /pnpm academorix check x/);
  assert.match(workflow, /cat packages\/academorix\/cli\/src\/config\/check\/budget\.json/);
  // a unit's package.json keeps its relative prefix
  assert.match(
    readFileSync(join(root, "apps/a/package.json"), "utf8"),
    /node \.\.\/\.\.\/packages\/academorix\/cli\/bin\/academorix\.mjs check x src/,
  );
  // the root package.json keeps only the standard scripts
  assert.deepEqual(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts, {
    build: "turbo run build",
  });
});

test("a second run of every phase changes nothing", () => {
  const { root, plan } = fixture();
  applyMoves(root, plan);
  applyRegistry(root, plan);
  rewriteReferences(root, plan);
  assert.equal(applyMoves(root, plan).length, 0);
  assert.equal(applyRegistry(root, plan).written, 0);
  assert.equal(rewriteReferences(root, plan).length, 0);
});

test("the wrapper runs the moved script with the same arguments", () => {
  const { root, plan } = fixture();
  applyMoves(root, plan);
  applyRegistry(root, plan);
  const wrapper = readFileSync(join(root, `${CLI}/src/commands/check/x.command.mjs`), "utf8");
  assert.match(wrapper, /passthrough: true/);
  assert.match(
    wrapper,
    /@repo\/packages\/academorix\/cli\/src\/scripts\/check\/check-x\.script\.mjs/,
  );
});

test("a shim is a tiny exec of the moved file and carries the removal mark", () => {
  const sh = shimText(
    "tools/scripts/seed-env.sh",
    "packages/academorix/cli/src/scripts/deploy/seed-env.sh",
  );
  assert.match(
    sh,
    /^#!\/usr\/bin\/env bash\n# temporary shim \(ACA-2841\): remove after box cutover\n/,
  );
  assert.match(
    sh,
    /exec bash .*\.\.\/\.\.\/packages\/academorix\/cli\/src\/scripts\/deploy\/seed-env\.sh" "\$@"/,
  );
  const mjs = shimText(
    "tools/scripts/api-inventory.mjs",
    "packages/academorix/cli/src/scripts/api/api-inventory.script.mjs",
  );
  assert.match(mjs, /^#!\/usr\/bin\/env node\n\/\/ temporary shim \(ACA-2841\)/);
  assert.match(
    mjs,
    /\.\.\/\.\.\/packages\/academorix\/cli\/src\/scripts\/api\/api-inventory\.script\.mjs/,
  );
  assert.equal(SHIM_MARK, "temporary shim (ACA-2841): remove after box cutover");
});
