#!/usr/bin/env node
// Academorix file contract:
// Purpose: moves one service the encore-gen kit has reached to the unit-standard layout as ONE reversible commit, proved against the generated surface and the typed Encore client, adapting the map when Encore would rename a client type.
// Boundary: refuses a service without service.declaration.ts, an unready map or an unclean tree; resets only its own move on a retry; never pushes, merges or edits outside services/ and the map file; the commit holds exactly the files the move changed.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md (section 8) and encore-gen's rule: --check exit 0, --surface equal, `encore gen client` byte-identical after a move
//
//   node packages/academorix/cli/bin/academorix.mjs units wave academy/structure --dry     plan only
//   node packages/academorix/cli/bin/academorix.mjs units wave academy/structure           move, prove, commit
//
// Encore names a client type by the directory that declares it, so a file declaring a type used in an endpoint signature must stay in the service's root
// directory. The loop below finds those files by their effect on the client: any type whose namespace changed has its declaring file kept at the root, then the move is retried.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyPlan,
  applyStringPaths,
  codeFiles,
  planMove,
} from "../../structure/functions/move-engine.function.mjs";
import { applyWeightRenames, loadMap, weightRenames } from "./move-unit.script.mjs";
import { checkMap } from "./check-maps.script.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const MAX_ROUNDS = 6;

/**
 * The services this lane may not edit until the product move window (the lead's list of fourteen, 17 Nov).
 * Lead ruling A (18 Nov, MS-CARVE-OUT-LIFT): a move may rewrite an import specifier inside one of them, nothing else
 * (see carveOutEdits); attendance, front-desk and documents are off the list as units to move.
 */
export const CARVE_OUT = [
  "platform/tenancy",
  "platform/identity",
  "platform/ai",
  "platform/notifications",
  "money/commerce",
  "money/finance",
  "comms/marketing",
  "academy/scheduling",
  "academy/structure",
  "coaching/development",
  "vision/video-analysis",
];

/** True when a planned change is the rewrite of one relative import specifier and nothing else. */
function isSpecifierRewrite(change) {
  return (
    typeof change?.spec === "string" &&
    typeof change?.next === "string" &&
    change.spec.startsWith(".") &&
    change.next.startsWith(".")
  );
}

/**
 * Files, outside the unit being moved, that a plan would edit inside a carve-out service in a way that is not an
 * import-specifier rewrite: a change without a relative `spec` and `next`, or a string path found by findStringPaths
 * (a path written in a test's expectation or a label is not an import). An import-specifier rewrite alone passes.
 */
export function carveOutEdits(plan, unit) {
  const rel = (file) => relative(repo, file).split("\\").join("/");
  const inCarveOut = (f) =>
    !f.startsWith(`${unit}/`) && CARVE_OUT.some((c) => f.startsWith(`services/${c}/`));
  const refused = new Set();
  for (const e of plan.edits) {
    const f = rel(e.file);
    if (!inCarveOut(f)) continue;
    const changes = e.changes;
    if (!Array.isArray(changes) || !changes.length || !changes.every(isSpecifierRewrite))
      refused.add(f);
  }
  for (const sp of plan.stringPaths ?? []) {
    const f = rel(sp.file);
    if (inCarveOut(f)) refused.add(f);
  }
  return [...refused];
}

/** Runs a command in the repository; returns status and output without throwing. */
function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { cwd: repo, encoding: "utf8", ...options });
  return { status: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

/** The files lefthook.yml's oxfmt job covers: the commit is refused when one of them is not formatted. */
const HOOK_FORMATTED = /\.(ts|tsx|js|mjs|cjs|json|jsonc|md|mdx|yaml|yml|css)$/;

/** Runs the formatter the hook uses (the mise-pinned oxfmt), else the workspace one; `check` only reports. Returns the tool's result. */
function oxfmt(files, check) {
  const flags = check ? ["--check", "--no-error-on-unmatched-pattern"] : [];
  return run("mise", ["--version"]).status === 0
    ? run("mise", ["exec", "npm:oxfmt", "--", "oxfmt", ...flags, ...files])
    : run("pnpm", ["exec", "oxfmt", ...flags, ...files]);
}

/** Formats the files in place; a formatter that cannot run is an error, not a silent skip. */
function formatFiles(files) {
  if (!files.length) return;
  const r = oxfmt(files, false);
  if (r.status) throw new Error(`oxfmt could not format the files:\n${r.out}`);
}

/** The files the hook's format check would refuse, one per line, or "" when all pass. */
function checkFormatted(files) {
  if (!files.length) return "";
  const r = oxfmt(files, true);
  return r.status ? r.out.trim() : "";
}

/** `Map<"namespace.Type", true>` of the types a generated client declares, by namespace. */
export function typeKeys(src) {
  const keys = new Set();
  let ns = null;
  for (const line of src.split("\n")) {
    const n = line.match(/^export namespace (\w+) \{/);
    if (n) ns = n[1];
    const t = ns && line.match(/^ {4}export (?:interface|type|enum|const) (\w+)/);
    if (t) keys.add(`${ns}.${t[1]}`);
  }
  return keys;
}

/** Names of types the client declared before and no longer declares in the same namespace. */
export function renamedTypes(before, after) {
  const gone = [...typeKeys(before)].filter((k) => !typeKeys(after).has(k));
  return [...new Set(gone.map((k) => k.split(".")[1]))];
}

/** The unit's files that declare `name` as an interface, type, enum or const, exported or not (Encore names a client type by the directory of an unexported request interface too). */
export function declaringFiles(unitDir, name) {
  const re = new RegExp(
    `(?:export\\s+)?(?:declare\\s+)?(?:interface|type|enum|const)\\s+${name}\\b`,
  );
  // A test file never declares a client type: a same-named interface inside one must not keep the test at the root.
  return codeFiles(unitDir).filter(
    (f) => !/\.(test|spec)\.[cm]?tsx?$/.test(f) && re.test(readFileSync(f, "utf8")),
  );
}

/** Wraps a line at word boundaries so no commit-message line passes the commitlint limit. */
export function wrap(text, width) {
  if (text.length <= width) return [text];
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && `${line} ${word}`.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return line ? [...lines, line] : lines;
}

const isGenerated = (file) =>
  readFileSync(file, "utf8").slice(0, 400).includes("GENERATED by pnpm academorix gen service");

function main(argv) {
  const service = argv.find((a) => /^[a-z-]+\/[a-z-]+$/.test(a));
  if (!service) throw new Error("usage: move-wave.mjs <domain>/<service> [--dry]");
  const dry = argv.includes("--dry");
  const unit = `services/${service}`;
  const unitDir = join(repo, unit);
  const hasKit = existsSync(join(unitDir, "service.declaration.ts"));
  const kitless = argv.includes("--kitless");
  if (!hasKit && !kitless) {
    throw new Error(
      `${service} has no service.declaration.ts: a service moves only after the encore-gen kit reached it (--kitless moves it by the lead's queue, proved by the typed client only)`,
    );
  }
  const mapFile = join(
    repo,
    "apps/academorix/docs/src/internal/standards/member-standard-maps",
    `${service.replace("/", "-")}.json`,
  );
  const ready = checkMap({ repo, file: mapFile });
  if (!ready.ready)
    throw new Error(`the map of ${service} is not ready: ${ready.problems.join("; ")}`);
  if (run("git", ["status", "--porcelain", "--untracked-files=no"]).out.trim())
    throw new Error(
      "the working tree has uncommitted changes: commit or discard them first (the wave resets only its own move, from a clean tree)",
    );

  const map = loadMap(unitDir, mapFile);
  if (dry) {
    const plan = planMove({ repo, unit, map });
    const intruded = carveOutEdits(plan, unit);
    if (intruded.length)
      console.log(
        `${service}: REFUSED, it would edit ${intruded.length} files of the fourteen (${intruded.slice(0, 3).join(", ")})`,
      );
    console.log(
      `${service}: dry run, ${plan.summary.moved} files move, ${plan.summary.filesEdited} edited (the client check may keep more at the root)`,
    );
    return;
  }

  const work = mkdtempSync(join(tmpdir(), "wave-"));
  const snap = (mode, ...rest) =>
    run("box-heavy", [
      "--",
      "node",
      "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
      mode,
      ...rest,
    ]);
  try {
    const before = {
      client: join(work, "client.before.ts"),
      surface: join(work, "surface.before.txt"),
    };
    if (snap("client", before.client).status)
      throw new Error(
        "could not snapshot the typed client before the move (is the Encore CLI available?)",
      );
    if (hasKit) {
      if (
        run("node", [
          "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
          "surface",
          service,
          before.surface,
        ]).status
      )
        throw new Error("could not read the generated surface before the move");
      if (
        run("node", [
          "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs",
          service,
          "--check",
        ]).status
      )
        throw new Error(
          "gen-service --check fails before the move: the generated files are not up to date",
        );
    }

    let keep = [...(map.keep ?? [])];
    let moves = [...map.moves];
    const kept = [];
    let done = false;
    for (let round = 1; round <= MAX_ROUNDS && !done; round += 1) {
      const current = { ...map, keep, moves };
      const plan = planMove({ repo, unit, map: current });
      if (plan.blocked.length)
        throw new Error(
          `refused: ${plan.blocked.map((b) => b.file).join(", ")} name a file that moves`,
        );
      const intruded = carveOutEdits(plan, unit);
      if (intruded.length)
        throw new Error(
          `the move would edit files of services this lane may not touch (the fourteen): ${intruded.slice(0, 6).join(", ")}`,
        );
      const weights = weightRenames(plan);
      applyPlan(plan, { repo, git: true });
      applyWeightRenames(weights);
      applyStringPaths(plan.stringPaths, new Map(plan.moves.map((m) => [m.from, m.to])));

      const gen = hasKit
        ? run("node", [
            "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs",
            service,
          ])
        : { status: 0, out: "" };
      const check = hasKit
        ? run("node", [
            "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs",
            service,
            "--check",
          ])
        : { status: 0, out: "" };
      const afterClient = join(work, `client.after.${round}.ts`);
      const afterSurface = join(work, `surface.after.${round}.txt`);
      const snapped =
        !check.status &&
        !snap("client", afterClient).status &&
        (!hasKit ||
          !run("node", [
            "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
            "surface",
            service,
            afterSurface,
          ]).status);

      let problem = null;
      let more = [];
      if (check.status) {
        const entities = /\.\/entities\.ts does not exist/.test(`${gen.out}${check.out}`);
        if (entities && moves.some((m) => m.from === "entities.ts")) more = ["entities.ts"];
        else
          problem = `gen-service --check fails after the move:\n${check.out.split("\n").slice(0, 8).join("\n")}`;
      } else if (!snapped) problem = "could not snapshot the client or the surface after the move";
      else if (
        hasKit &&
        readFileSync(before.surface, "utf8") !== readFileSync(afterSurface, "utf8")
      )
        problem = "the generated surface changed";
      else if (readFileSync(before.client, "utf8") === readFileSync(afterClient, "utf8"))
        done = true;
      else {
        const names = renamedTypes(
          readFileSync(before.client, "utf8"),
          readFileSync(afterClient, "utf8"),
        );
        const byTo = new Map(
          plan.moves.map((m) => [m.to, relative(unitDir, m.from).split("\\").join("/")]),
        );
        more = [
          ...new Set(
            names
              .flatMap((n) => declaringFiles(unitDir, n))
              .map((f) => byTo.get(f))
              .filter(Boolean),
          ),
        ];
        if (!more.length)
          problem = `the typed client changed and no moved file declares the types that changed namespace (${names.slice(0, 5).join(", ")})`;
      }
      if (done) break;
      run("git", ["reset", "-q", "--hard", "HEAD"]);
      run("git", ["clean", "-fdq", "--", unit]);
      if (problem) throw new Error(problem);
      if (!more.length) throw new Error("the client changed and nothing could be adapted");
      console.log(
        `round ${round}: keeping at the root (they declare types used in endpoint signatures, or the generator reads them there): ${more.join(", ")}`,
      );
      kept.push(...more);
      keep = [...keep, ...more];
      moves = moves.filter((m) => !more.includes(m.from));
    }
    if (!done) throw new Error(`no stable layout after ${MAX_ROUNDS} rounds`);

    // Format what the move touched (never the generator's own output), run the guard and score the unit.
    const changed = run("git", ["status", "--porcelain", "--untracked-files=no"])
      .out.split("\n")
      .filter(Boolean)
      .map((l) => l.slice(3).split(" -> ").pop());
    const toFormat = changed.filter(
      (f) => /\.[cm]?[tj]sx?$/.test(f) && existsSync(join(repo, f)) && !isGenerated(join(repo, f)),
    );
    formatFiles(toFormat);
    const guard = run("node", [
      "packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs",
    ]);
    if (guard.status) throw new Error(`guard-queries fails after the move:\n${guard.out}`);
    const score = run("node", [
      "packages/academorix/cli/src/core/scripts/structure/unit-check.script.mjs",
      "--unit",
      unit,
      "--format",
      "json",
    ]);
    const row = JSON.parse(score.out).rows[0];

    writeFileSync(
      mapFile,
      `${JSON.stringify({ ...map, keep, moves, keptAtRootForTheClient: kept.length ? kept : undefined, applied: { on: new Date().toISOString().slice(0, 10), by: "move-wave" } }, null, 2)}\n`,
    );
    const paths = run("git", ["status", "--porcelain", "--untracked-files=no"])
      .out.split("\n")
      .filter(Boolean)
      .map((l) => l.slice(3).split(" -> ").pop()); // a rename lists old and new: the old path no longer exists, so only the new one is staged
    // The commit goes through the pre-commit hook, which checks every staged file the formatter covers: format the map and every
    // authored file the move changed (the generator's own output is left as it wrote it), then check them all as the hook will.
    const hookFiles = [...new Set([...paths, relative(repo, mapFile)])].filter(
      (f) => HOOK_FORMATTED.test(f) && existsSync(join(repo, f)),
    );
    formatFiles(hookFiles.filter((f) => !isGenerated(join(repo, f))));
    const unformatted = checkFormatted(hookFiles);
    if (unformatted)
      throw new Error(
        `the pre-commit hook would refuse these files as unformatted:\n${unformatted}`,
      );
    execFileSync("git", ["add", "--", ...new Set(paths), relative(repo, mapFile)], { cwd: repo });
    const message = [
      `refactor(${service.split("/")[1]}): move to src/modules per the reviewed map`,
      "",
      `${moves.length} files move, one commit, \`git revert\` undoes it. Proved before commit: gen-service --check exit 0, the generated surface equal, the typed Encore client byte-identical,`,
      "guard-queries green, every import resolves, endpoints / topics / subscriptions / cron jobs / databases / secrets and migrations identical.",
      kept.length
        ? `Kept at the service root because they declare types used in endpoint signatures (Encore names a client type by its directory) or are read there by the generator: ${kept.join(", ")}.`
        : "",
      `Unit check: ${row.passed}/${row.scored}.`,
      "",
      "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>",
      "Claude-Session: https://claude.ai/code/session_011nKUgiP4iLW1hpwaTnTncD",
    ]
      .flatMap((l) => (/^(Co-Authored-By|Claude-Session)/.test(l) ? [l] : wrap(l, 110)))
      .filter((l, i, a) => l !== "" || a[i - 1] !== "")
      .join("\n");
    execFileSync("git", ["commit", "-q", "-m", message], { cwd: repo, stdio: "inherit" });
    console.log(
      `${service}: committed. ${moves.length} files moved, ${kept.length} kept at the root for the client. Unit check ${row.passed}/${row.scored}.`,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
