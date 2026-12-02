// lane-clone-setup.sh (ACA-2974): the script parses (`sh -n`), --dry-run changes nothing, a bad lane key or worktree is
// refused, step 1 hands the worktree to `git-hooks.script.mjs install-lane`, and step 2 seeds the lane's pnpm
// cache-dir ONCE from the seed, never into a cache-dir that already has files and never from an empty seed.
// Every run is on a throwaway folder (LANE_CACHE_ROOT), with a fake hooks script that records its arguments.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/box/lane-clone-setup.sh",
);
const dir = mkdtempSync(join(tmpdir(), "lane-clone-setup-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A fake worktree whose hooks script records its arguments in <root>/hooks-args.txt. */
function fixture({ seedFiles = ["registry/meta.json"], laneFiles = [] } = {}) {
  const root = mkdtempSync(join(dir, "case-"));
  const worktree = join(root, "worktree");
  const scripts = join(worktree, "packages/academorix/cli/src/core/scripts/hooks");
  mkdirSync(scripts, { recursive: true });
  writeFileSync(
    join(scripts, "git-hooks.script.mjs"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(root, "hooks-args.txt"))}, process.argv.slice(2).join(" "));\n`,
  );
  const cacheRoot = join(root, "cache");
  const seed = join(cacheRoot, "seed-box1/pnpm");
  mkdirSync(seed, { recursive: true });
  for (const f of seedFiles) {
    mkdirSync(dirname(join(seed, f)), { recursive: true });
    writeFileSync(join(seed, f), "seed\n");
  }
  const lane = join(cacheRoot, "lane-a/pnpm");
  if (laneFiles.length > 0) {
    mkdirSync(lane, { recursive: true });
    for (const f of laneFiles) writeFileSync(join(lane, f), "lane\n");
  }
  return { root, worktree, cacheRoot, seed, lane, args: join(root, "hooks-args.txt") };
}

function run(f, args) {
  return spawnSync("sh", [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, LANE_CACHE_ROOT: f.cacheRoot },
  });
}

test("the script parses with sh -n", () => {
  const r = spawnSync("sh", ["-n", SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("a first run installs the lane hooks and seeds an empty lane cache-dir from the seed", () => {
  const f = fixture();
  const r = run(f, ["lane-a", f.worktree]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(f.args, "utf8"), `install-lane --root ${f.worktree}`);
  assert.equal(readFileSync(join(f.lane, "registry/meta.json"), "utf8"), "seed\n");
  assert.match(r.stdout, /--frozen-lockfile --offline --ignore-scripts/);
});

test("a lane cache-dir that already has files is not seeded again", () => {
  const f = fixture({ laneFiles: ["mine.json"] });
  const r = run(f, ["lane-a", f.worktree]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /already has files; not seeding/);
  assert.deepEqual(readdirSync(f.lane), ["mine.json"]);
});

test("an empty seed is an error: nothing is seeded and the report line is named", () => {
  const f = fixture({ seedFiles: [] });
  const r = run(f, ["lane-a", f.worktree]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /need-networked-install\.txt/);
  assert.ok(!existsSync(f.lane));
});

test("--dry-run runs no hooks script and seeds nothing", () => {
  const f = fixture();
  const r = run(f, ["lane-a", f.worktree, "--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[dry-run\] would run: node .*install-lane/);
  assert.match(r.stdout, /\[dry-run\] would seed/);
  assert.ok(!existsSync(f.args));
  assert.ok(!existsSync(f.lane));
});

test("a lane key that is a path, empty or hidden is refused before anything runs", () => {
  const f = fixture();
  for (const key of ["../x", "a/b", "", ".hidden", "a b"]) {
    const r = run(f, [key, f.worktree]);
    assert.equal(r.status, 2, `key '${key}'`);
  }
  assert.ok(!existsSync(f.args));
});

test("a worktree without the hooks script, and wrong arguments, are refused", () => {
  const f = fixture();
  assert.equal(run(f, ["lane-a", join(f.root, "nope")]).status, 2);
  mkdirSync(join(f.root, "empty"));
  assert.equal(run(f, ["lane-a", join(f.root, "empty")]).status, 2);
  assert.equal(run(f, ["lane-a"]).status, 2);
  assert.equal(run(f, ["lane-a", f.worktree, "--force"]).status, 2);
});
