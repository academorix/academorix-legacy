// Academorix file contract:
// Purpose: proves `structure apps-replay`: a replay of the committed plan on the base commit equals the tip when every pass is in the CLI or its layout, names the file of an unrecorded hand edit, goes identical once the edit is recorded as a fixup, fails on a failed apply, and works only in a new or empty scratch folder.
// Boundary: builds throwaway git repositories under the OS temp directory; never touches the real repository or a real app; the replay's install and apply steps are the test's own.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 4)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { applyApp } from "../../src/core/structure/functions/apps-apply.function.mjs";
import { buildAppsPlan } from "../../src/core/structure/functions/apps-plan.function.mjs";
import {
  LAYOUT_FILE,
  authoredPaths,
  checkScratch,
  replayApps,
} from "../../src/core/structure/functions/apps-replay.function.mjs";

const root = mkdtempSync(join(tmpdir(), "apps-replay-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const git = (repo, ...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });

const FILES = {
  "apps/demo/package.json": '{ "scripts": { "test": "node --test src/lib/*.test.ts" } }\n',
  "apps/demo/src/main.tsx":
    'import { Panel } from "./components/panel";\nexport const m = Panel;\n',
  "apps/demo/src/components/panel.tsx":
    'import { price } from "../lib/price";\nexport function Panel() { return price; }\n',
  "apps/demo/src/lib/price.ts": "export const price = 1;\n",
  "apps/demo/src/lib/price.test.ts":
    'import { price } from "./price";\nexport const t = [price];\n',
  "apps/academorix/docs/src/internal/standards/demo.md": "See apps/demo/src/lib/price.ts.\n",
};

const CONFIG = {
  rules: [
    { from: "src/", kind: "loose" },
    { from: "src/lib/", kind: "lib" },
    { from: "src/components/", kind: "components" },
  ],
  entries: ["src/main.tsx"],
  fixups: [
    {
      file: "apps/demo/package.json",
      from: "src/lib/*.test.ts",
      to: "src/functions/__tests__/*.test.ts",
    },
  ],
};

/** A repository with the base commit, the plan the layout gives it, and the tip the apply makes (committed). */
function history() {
  const repo = join(root, `repo${(n += 1)}`);
  for (const [p, t] of Object.entries(FILES)) {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), t);
  }
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "replay test");
  git(repo, "config", "user.email", "replay@example.invalid");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD").trim();
  const plan = buildAppsPlan(repo, { apps: { demo: CONFIG } });
  applyApp({
    repoRoot: repo,
    name: "demo",
    config: CONFIG,
    moves: plan.apps.demo.moves,
    format: false,
  });
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "tip");
  return { repo, base, plan };
}

/** The replay of a history: no overlay (the fixture has no CLI), no install, the apply run on the scratch clone. */
function replay({ repo, base, plan }, config = CONFIG, extra = {}) {
  const scratch = join(root, `scratch${(n += 1)}`);
  const r = replayApps({
    repoRoot: repo,
    baseRef: base,
    scratch,
    overlay: [],
    install: () => {},
    apply: (dir) => {
      applyApp({ repoRoot: dir, name: "demo", config, moves: plan.apps.demo.moves, format: false });
    },
    ...extra,
  });
  return { r, scratch };
}

test("a replay of the plan on the base equals the tip, and the scratch clone is removed", () => {
  const h = history();
  const { r, scratch } = replay(h);
  assert.equal(r.identical, true);
  assert.deepEqual(r.differs, []);
  assert.equal(r.code, 0);
  assert.equal(r.base, h.base);
  assert.equal(existsSync(scratch), false);
  // nothing in the repository changed: the tip is still the tip and the tree is clean
  assert.equal(git(h.repo, "status", "--porcelain").trim(), "");
});

test("an unrecorded hand edit at the tip makes the replay differ and names the file; recording it makes it identical", () => {
  const h = history();
  const file = join(h.repo, "apps/demo/src/functions/price.ts");
  writeFileSync(file, readFileSync(file, "utf8").replace("= 1;", "= 1; // by hand"));
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "hand edit");
  const open = replay(h).r;
  assert.equal(open.identical, false);
  assert.deepEqual(open.differs, ["apps/demo/src/functions/price.ts"]);
  const recorded = {
    ...CONFIG,
    fixups: [
      ...CONFIG.fixups,
      {
        file: "apps/demo/src/functions/price.ts",
        from: "export const price = 1;\n",
        to: "export const price = 1; // by hand\n",
      },
    ],
  };
  const closed = replay(h, recorded).r;
  assert.equal(closed.identical, true, closed.differs.join(", "));
});

test("a file the tip has and the replay does not make is named too", () => {
  const h = history();
  writeFileSync(join(h.repo, "apps/demo/src/functions/extra.ts"), "export const extra = 2;\n");
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "a file made by hand");
  const r = replay(h).r;
  assert.equal(r.identical, false);
  assert.deepEqual(r.differs, ["apps/demo/src/functions/extra.ts"]);
});

test("a failed apply is not identical, whatever the tree holds", () => {
  const h = history();
  const { r } = replay(h, CONFIG, { apply: () => ({ code: 3, output: "boom" }) });
  assert.equal(r.identical, false);
  assert.equal(r.code, 3);
  assert.equal(r.output, "boom");
});

test("the overlay lays the tip's own files over the base before the apply", () => {
  const h = history();
  // the tip's CLI stands in as one file; the base has an older copy of it
  mkdirSync(join(h.repo, "tool"), { recursive: true });
  writeFileSync(join(h.repo, "tool/cli.txt"), "base cli\n");
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "old cli");
  const base = git(h.repo, "rev-parse", "HEAD").trim();
  writeFileSync(join(h.repo, "tool/cli.txt"), "tip cli\n");
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "tip cli");
  let seen = "";
  const r = replayApps({
    repoRoot: h.repo,
    baseRef: base,
    scratch: join(root, `scratch${(n += 1)}`),
    overlay: ["tool"],
    install: () => {},
    apply: (dir) => {
      seen = readFileSync(join(dir, "tool/cli.txt"), "utf8");
    },
  });
  assert.equal(seen, "tip cli\n");
  assert.equal(r.identical, true);
});

test("the files the layout names as authored come from the tip; an unnamed hand-written file is still named as a difference", () => {
  const h = history();
  mkdirSync(join(h.repo, dirname(LAYOUT_FILE)), { recursive: true });
  const layout = (authored) => JSON.stringify({ apps: { demo: { ...CONFIG, authored } } });
  writeFileSync(join(h.repo, LAYOUT_FILE), layout(["AGENTS.md"]));
  writeFileSync(join(h.repo, "apps/demo/AGENTS.md"), "# apps/demo\n");
  writeFileSync(join(h.repo, "apps/demo/NOTES.md"), "not named\n");
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "hand-written unit files");
  assert.deepEqual(authoredPaths(h.repo, "HEAD"), ["apps/demo/AGENTS.md"]);
  assert.deepEqual(authoredPaths(h.repo, h.base), []);
  // the layout is part of what the tip owns (the real one sits in the CLI's src), AGENTS.md is named, NOTES.md is not
  const open = replay(h, CONFIG, { overlay: [LAYOUT_FILE] }).r;
  assert.equal(open.identical, false);
  assert.deepEqual(open.differs, ["apps/demo/NOTES.md"]);
  writeFileSync(join(h.repo, LAYOUT_FILE), layout(["AGENTS.md", "NOTES.md"]));
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "name it");
  const closed = replay(h, CONFIG, { overlay: [LAYOUT_FILE] }).r;
  assert.equal(closed.identical, true, closed.differs.join(", "));
});

test("an authored name is a path inside the unit, never one that leaves it or hides", () => {
  const h = history();
  mkdirSync(join(h.repo, dirname(LAYOUT_FILE)), { recursive: true });
  writeFileSync(
    join(h.repo, LAYOUT_FILE),
    JSON.stringify({ apps: { demo: { ...CONFIG, authored: ["src/main.tsx", "sub/AGENTS.md"] } } }),
  );
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "a path");
  assert.deepEqual(authoredPaths(h.repo, "HEAD"), [
    "apps/demo/src/main.tsx",
    "apps/demo/sub/AGENTS.md",
  ]);
  for (const bad of ["../x.md", ".hidden", "/abs.md", "a//b.md"]) {
    writeFileSync(
      join(h.repo, LAYOUT_FILE),
      JSON.stringify({ apps: { demo: { ...CONFIG, authored: [bad] } } }),
    );
    git(h.repo, "add", "-A");
    git(h.repo, "commit", "-q", "-m", `bad ${bad}`);
    assert.throws(() => authoredPaths(h.repo, "HEAD"), /authored file is a path inside the unit/);
  }
});

test("checkScratch: an absolute path that is new or empty, away from the repository, the home folder and the disk root", () => {
  const repo = join(root, "guard-repo");
  mkdirSync(repo, { recursive: true });
  assert.throws(() => checkScratch(repo, "relative/dir"), /absolute/);
  assert.throws(() => checkScratch(repo, ""), /absolute/);
  assert.throws(() => checkScratch(repo, "/"), /disk root|overlaps/);
  assert.throws(() => checkScratch(repo, homedir()), /home folder|overlaps/);
  assert.throws(() => checkScratch(repo, repo), /overlaps/);
  assert.throws(() => checkScratch(repo, root), /overlaps/);
  assert.throws(() => checkScratch(repo, join(repo, "inside")), /overlaps/);
  const full = join(root, "full");
  mkdirSync(full, { recursive: true });
  writeFileSync(join(full, "x"), "x");
  assert.throws(() => checkScratch(repo, full), /not empty/);
  const empty = join(root, "empty");
  mkdirSync(empty, { recursive: true });
  assert.equal(checkScratch(repo, empty), empty);
  assert.equal(checkScratch(repo, join(root, "new")), join(root, "new"));
});

test("a replay refuses a folder that holds files and leaves it as it was", () => {
  const h = history();
  const full = join(root, `full${(n += 1)}`);
  mkdirSync(full, { recursive: true });
  writeFileSync(join(full, "keep.txt"), "mine");
  assert.throws(
    () =>
      replayApps({
        repoRoot: h.repo,
        baseRef: h.base,
        scratch: full,
        overlay: [],
        install: () => {},
        apply: () => {},
      }),
    /not empty/,
  );
  assert.equal(readFileSync(join(full, "keep.txt"), "utf8"), "mine");
  assert.throws(() => replayApps({ repoRoot: h.repo, baseRef: "", scratch: full }), /base commit/);
});
