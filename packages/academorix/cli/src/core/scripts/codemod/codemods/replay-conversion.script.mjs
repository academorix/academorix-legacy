#!/usr/bin/env node
// Replay the generator conversion of the services on ANY base, with one command and a clean check.
//
//   node packages/academorix/cli/bin/academorix.mjs codemod replay-conversion [--write | --check] [--ref <base>] [service ...]
//       the conversions come from the COMMITTED bundle: packages/academorix/cli/src/config/codemod/codemods/conversions/ (one patch per service
//       plus conversions.json: the list of ids and the parent commit the patches were cut from);
//   node packages/academorix/cli/bin/academorix.mjs codemod replay-conversion --from <branch|sha> [--since <sha>] [--write | --check] ...
//       the conversions come straight from the diff `--since..--from` of the lane's branch;
//   node packages/academorix/cli/bin/academorix.mjs codemod replay-conversion --export --from <branch|sha> [--since <sha>]
//       cuts the committed bundle from the lane's branch (the service folder diffs, generated files included).
//
// What it does, per converted service (a folder holding service.declaration.ts at `--from`; or the services
// named on the command line):
//   1. If the working tree already holds the service's declaration, the conversion is present (a merge or an
//      earlier replay brought it): nothing is applied.
//   2. Otherwise it takes the diff `--since..--from` of the service folder (the generated files too: a conversion
//      also removes code from files it adopts, for example a second keyspace moved out of cache.ts) and applies it
//      with `git apply --3way`; the generated files are then rewritten by step 3, so only a hand merge of what
//      ANOTHER lane changed in the same file can remain. A service whose hand-written part does not apply is reported, left untouched and the
//      run fails: that service needs a hand merge. The imports of moved types in services/platform/service-kit tests are part of the
//      diff of the commit that moved them and are applied with it.
//   3. It regenerates every converted service with `gen-service.mjs --adopt` (the first write over a hand-written
//      file needs the flag; later runs never do).
//   4. The check: `gen-service.mjs --all --check` exits 0, and a second run of step 3 changes no file (idempotent).
// `--check` does step 1 and 2 as a 3-way apply of each patch into a SCRATCH index built from HEAD (the same merge
// `--write` does, so a conflict with a committed change of another lane shows here as "need a hand merge") and
// writes nothing in the repository or the working tree; it reads HEAD, not uncommitted edits, and does not run steps
// 3 and 4. `--write` changes the working tree only:
// it never commits, never pushes, never touches a file outside services/ and never runs encore.
// `--since` defaults to the merge base of `--from` and HEAD. `--ref` (default HEAD) is the revision the surface of
// each converted service is compared with after the replay (a difference is a WARN: another lane may have changed it).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../../..");
const GEN = join(root, "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs");
const BUNDLE = join(here, "../../../../config/codemod/codemods/conversions");
const patchName = (id) => `${id.replace("/", "__")}.patch`;
/** Test files outside the services that import a type a conversion moved (their one-line import fixes). */
const LIB_PATHS = [
  "services/platform/service-kit/__tests__/contracts-ocr.test.ts",
  "services/platform/service-kit/__tests__/contracts-verification.test.ts",
  "services/platform/service-kit/__tests__/contracts.test.ts",
];

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    ...opts,
  });
  return { status: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}
const git = (...a) => run("git", a);

function parseArgs(argv) {
  const o = {
    services: [],
    mode: "check",
    from: null,
    since: null,
    ref: "HEAD",
    exportBundle: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write") o.mode = "write";
    else if (a === "--check") o.mode = "check";
    else if (a === "--export") o.exportBundle = true;
    else if (a === "--from") o.from = argv[++i];
    else if (a === "--since") o.since = argv[++i];
    else if (a === "--ref") o.ref = argv[++i];
    else if (a.startsWith("--")) throw new Error(`unknown flag ${a}`);
    else {
      const id = a.replace(/^services\//, "").replace(/\/$/, "");
      // A service id is "<area>/<name>": nothing else may reach a path or a file name.
      if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(id))
        throw new Error(`not a service id (area/name): ${a}`);
      o.services.push(id);
    }
  }
  if (o.exportBundle && !o.from) throw new Error("--export needs --from <branch|sha>");
  return o;
}

/** Folders holding a service.declaration.ts at `rev`: "<area>/<name>". */
function convertedAt(rev) {
  const r = git("ls-tree", "-r", "--name-only", rev, "--", "services");
  return r.out
    .split("\n")
    .filter((p) => /^services\/[a-z0-9-]+\/[a-z0-9-]+\/service\.declaration\.ts$/.test(p))
    .map((p) => p.split("/").slice(1, 3).join("/"))
    .sort();
}

/** The hand-written part of a service's conversion: from the lane's branch, or from the committed bundle. */
function conversionPatch(o, since, id) {
  if (o.from && id === "_lib")
    return git("diff", "--binary", `${since}..${o.from}`, "--", ...LIB_PATHS).out;
  if (o.from) {
    return git("diff", "--binary", `${since}..${o.from}`, "--", `services/${id}`).out;
  }
  const f = join(BUNDLE, patchName(id));
  return existsSync(f) ? readFileSync(f, "utf8") : "";
}

/** Cut the committed bundle: one patch per converted service and the list. */
function exportBundle(o) {
  const since = git(
    "rev-parse",
    o.since ?? git("merge-base", o.from, "HEAD").out.trim(),
  ).out.trim();
  const ids = o.services.length ? o.services : convertedAt(o.from);
  mkdirSync(BUNDLE, { recursive: true });
  for (const id of ids) {
    const text = conversionPatch({ ...o }, since, id);
    writeFileSync(join(BUNDLE, patchName(id)), text);
    console.log(`  ${id}: ${text.split("\n").length} lines`);
  }
  const lib = git("diff", "--binary", `${since}..${o.from}`, "--", ...LIB_PATHS).out;
  writeFileSync(join(BUNDLE, "_lib.patch"), lib);
  console.log(`  _lib: ${lib.split("\n").length} lines`);
  const tip = git("rev-parse", o.from).out.trim();
  writeFileSync(
    join(BUNDLE, "conversions.json"),
    `${JSON.stringify({ note: "cut by replay-conversion.mjs --export; do not edit", since, from: tip, ids }, null, 2)}\n`,
  );
  console.log(
    `replay --export: ${ids.length} patches cut from ${tip.slice(0, 9)} (parent ${since.slice(0, 9)}) into ${BUNDLE}`,
  );
  return 0;
}

/**
 * The 3-way apply of `diff` against HEAD in a scratch index (GIT_INDEX_FILE): the merge `--write` does, with
 * no change to the repository's index or working tree. A conflict leaves the scratch index unmerged and the
 * exit status non-zero.
 */
function scratchApply(diff) {
  const dir = mkdtempSync(join(tmpdir(), "replay-index-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index") };
  try {
    const seed = spawnSync("git", ["read-tree", "HEAD"], { cwd: root, env, encoding: "utf8" });
    if (seed.status !== 0) return { status: seed.status ?? 1, stderr: seed.stderr };
    const r = spawnSync("git", ["apply", "--cached", "--3way", "-"], {
      cwd: root,
      env,
      input: diff,
      encoding: "utf8",
    });
    return { status: r.status ?? 1, stderr: r.stderr ?? "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Put paths back as HEAD has them after a failed 3-way apply: unstage (clears unmerged entries), restore, clean. */
function restorePaths(paths) {
  git("reset", "-q", "HEAD", "--", ...paths);
  git("checkout", "--", ...paths);
  git("clean", "-fdq", "--", ...paths);
  return git("status", "--porcelain", "--", ...paths).out.trim();
}

function treeHash(dir) {
  const h = createHash("sha256");
  const walk = (d) => {
    for (const e of readdirSync(d).sort()) {
      if (e === "node_modules" || e === "encore.gen" || e === ".encore") continue;
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else h.update(`${p.slice(dir.length)}\0${readFileSync(p)}\0`);
    }
  };
  walk(dir);
  return h.digest("hex");
}

function main(argv) {
  const o = parseArgs(argv);
  if (o.exportBundle) return exportBundle(o);
  const listFile = join(BUNDLE, "conversions.json");
  const bundle =
    !o.from && existsSync(listFile) ? JSON.parse(readFileSync(listFile, "utf8")) : null;
  const since =
    o.since ?? (o.from ? git("merge-base", o.from, "HEAD").out.trim() : (bundle?.since ?? ""));
  const ids = o.services.length ? o.services : o.from ? convertedAt(o.from) : (bundle?.ids ?? []);
  if (!ids.length) {
    console.error(`replay: no conversions: give --from <branch> or commit the bundle (--export)`);
    return 2;
  }
  const source = o.from ?? "the committed bundle";
  const lines = [];
  const failed = [];
  const present = [];
  const applied = [];

  if (o.mode === "check") {
    // Report what a write would do; nothing is touched.
    for (const id of ids) {
      if (git("cat-file", "-e", `HEAD:services/${id}/service.declaration.ts`).status === 0) {
        present.push(id);
        continue;
      }
      const diff = conversionPatch(o, since, id);
      const r = scratchApply(diff);
      (r.status === 0 ? applied : failed).push(id);
      if (r.status !== 0)
        lines.push(
          `  ${id}: the hand-written part would not apply: ${r.stderr.trim().split("\n")[0]}`,
        );
    }
    console.log(
      `replay --check (from ${source}, since ${String(since).slice(0, 9)}): ${present.length} already converted, ${applied.length} would apply, ${failed.length} need a hand merge`,
    );
    for (const l of lines) console.log(l);
    return failed.length ? 1 : 0;
  }

  if (
    git("status", "--porcelain", "--", "services", ":(exclude)services/node_modules").out.trim()
  ) {
    console.error("replay --write needs a clean services/ folder (commit or stash first)");
    return 2;
  }
  for (const id of ids) {
    if (git("cat-file", "-e", `HEAD:services/${id}/service.declaration.ts`).status === 0) {
      present.push(id);
      continue;
    }
    const diff = conversionPatch(o, since, id);
    const r = spawnSync("git", ["apply", "--3way", "-"], {
      cwd: root,
      input: diff,
      encoding: "utf8",
    });
    if (r.status === 0) applied.push(id);
    else {
      failed.push(id);
      lines.push(`  ${id}: ${r.stderr.trim().split("\n").slice(0, 3).join(" | ")}`);
      const left = restorePaths([`services/${id}`]); // leave the service as it was
      if (left)
        lines.push(`  ${id}: WARN the service folder is not as HEAD after the cleanup:\n${left}`);
    }
  }
  // The one-line import fixes of the tests outside the services (a moved type), when a service was applied.
  if (applied.length) {
    const lib = conversionPatch(o, since, "_lib");
    if (lib.trim()) {
      const r = spawnSync("git", ["apply", "--3way", "-"], {
        cwd: root,
        input: lib,
        encoding: "utf8",
      });
      if (r.status !== 0) {
        failed.push("_lib");
        lines.push(`  _lib: ${r.stderr.trim().split("\n").slice(0, 3).join(" | ")}`);
        const left = restorePaths(LIB_PATHS);
        if (left) lines.push(`  _lib: WARN the files are not as HEAD after the cleanup:\n${left}`);
      }
    }
  }
  // Regenerate every service that now has a declaration (adopt: the first write over hand-written files).
  const regen = (list) => {
    for (const id of list) {
      const r = run("node", [GEN, id, "--adopt"]);
      if (r.status !== 0) {
        failed.push(id);
        lines.push(`  ${id}: gen-service failed: ${(r.err || r.out).trim().split("\n")[0]}`);
      }
    }
  };
  const converted = [...present, ...applied];
  regen(converted);
  const afterFirst = treeHash(join(root, "services"));
  regen(converted);
  const afterSecond = treeHash(join(root, "services"));
  const idempotent = afterFirst === afterSecond;
  const check = run("node", [GEN, "--all", "--check"]);
  const surfaceWarn = [];
  for (const id of converted) {
    const a = run("node", [GEN, id, "--surface", "--ref", o.ref]);
    const b = run("node", [GEN, id, "--surface"]);
    if (a.out && a.out !== b.out) surfaceWarn.push(id);
  }
  console.log(
    `replay --write (from ${source}, since ${String(since).slice(0, 9)}): ${present.length} already converted, ${applied.length} applied, ${failed.length} need a hand merge`,
  );
  for (const l of lines) console.log(l);
  console.log(`  idempotent (a second regeneration changes no file): ${idempotent ? "yes" : "NO"}`);
  console.log(`  gen-service --all --check: ${check.status === 0 ? "clean" : "FAILS"}`);
  if (check.status !== 0) console.log(check.out.trim().split("\n").slice(-5).join("\n"));
  if (surfaceWarn.length)
    console.log(
      `  WARN surface differs from ${o.ref} for: ${surfaceWarn.join(", ")} (another lane may have changed Encore-visible literals: look)`,
    );
  return failed.length || !idempotent || check.status !== 0 ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  console.error(`replay: ${e.message}`);
  process.exitCode = 2;
}
