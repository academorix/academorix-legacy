#!/usr/bin/env node
// Academorix file contract:
// Purpose: converts one kit service to encore-gen's per-action declaration files, under src/modules/<module>/, as ONE reversible commit proved against the generator, the generated surface and the typed Encore client.
// Boundary: runs encore-gen's own codemod (packages/academorix/cli/src/core/scripts/codemod/codemods/declaration-to-actions.script.mjs, layout modules) and its checks; never edits a file by hand, never pushes, merges or touches a path outside the service; resets only its own change when a gate fails.
// Runtime: node
// Governing contract: cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md (section 4.2) and the move rule: --check exit 0, --surface equal, `encore gen client` byte-identical
//
//   node packages/academorix/cli/bin/academorix.mjs units split platform/wallet > /tmp/split.log 2>&1     (write the output to a file, never through a pipe)
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wrap } from "./move-wave.script.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");

/** Runs a command in the repository; returns status and output without throwing. */
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: repo, encoding: "utf8" });
  return { status: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function main(service) {
  if (!/^[a-z-]+\/[a-z-]+$/.test(service))
    throw new Error("usage: split-wave.mjs <domain>/<service>");
  const unit = `services/${service}`;
  if (!existsSync(join(repo, unit, "service.declaration.ts")))
    throw new Error(`${service} has no service.declaration.ts: the kit has not reached it`);
  if (run("git", ["status", "--porcelain", "--untracked-files=no"]).out.trim())
    throw new Error("the working tree has uncommitted changes");
  if (
    /^\s*endpoints\s*:/m.test(readFileSync(join(repo, unit, "service.declaration.ts"), "utf8")) ===
    false
  )
    throw new Error(`${service} is already split (no inline endpoints)`);

  const work = mkdtempSync(join(tmpdir(), "split-"));
  const snap = (...args) =>
    run("box-heavy", [
      "--",
      "node",
      "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
      ...args,
    ]);
  try {
    const before = {
      client: join(work, "client.before.ts"),
      surface: join(work, "surface.before.txt"),
    };
    if (snap("client", before.client).status)
      throw new Error("could not snapshot the typed client before");
    if (
      run("node", [
        "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
        "surface",
        service,
        before.surface,
      ]).status
    )
      throw new Error("could not read the surface before");
    const fail = (message) => {
      run("git", ["reset", "-q", "--hard", "HEAD"]);
      run("git", ["clean", "-fdq", "--", unit]);
      throw new Error(message);
    };
    const codemod = run("node", [
      "packages/academorix/cli/src/core/scripts/codemod/codemods/declaration-to-actions.script.mjs",
      service,
      "--layout",
      "modules",
      "--write",
    ]);
    if (codemod.status)
      fail(`the codemod refused or failed:\n${codemod.out.split("\n").slice(0, 8).join("\n")}`);
    const check = run("node", [
      "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs",
      service,
      "--check",
    ]);
    if (check.status)
      fail(
        `gen-service --check fails after the split:\n${check.out.split("\n").slice(0, 8).join("\n")}`,
      );
    const after = {
      client: join(work, "client.after.ts"),
      surface: join(work, "surface.after.txt"),
    };
    if (
      run("node", [
        "packages/academorix/cli/src/core/scripts/structure/wave-snapshot.script.mjs",
        "surface",
        service,
        after.surface,
      ]).status
    )
      fail("could not read the surface after");
    if (readFileSync(before.surface, "utf8") !== readFileSync(after.surface, "utf8"))
      fail("the generated surface changed");
    if (snap("client", after.client).status) fail("could not snapshot the typed client after");
    if (readFileSync(before.client, "utf8") !== readFileSync(after.client, "utf8"))
      fail("the typed client changed");
    const guard = run("node", [
      "packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs",
    ]);
    if (guard.status) fail(`guard-queries fails after the split:\n${guard.out}`);

    const files = run("git", ["status", "--porcelain", "--untracked-files=all"])
      .out.split("\n")
      .filter(Boolean)
      .map((l) => l.slice(3).split(" -> ").pop());
    const outside = files.filter((f) => !f.startsWith(`${unit}/`));
    if (outside.length) fail(`the split touched files outside the service: ${outside.join(", ")}`);
    execFileSync("git", ["add", "--", ...files], { cwd: repo });
    const count = files.filter((f) => /\.(action|query)\.ts$/.test(f)).length;
    const message = [
      `refactor(${service.split("/")[1]}): one action or query file per endpoint under src/modules`,
      "",
      `Runs encore-gen's declaration-to-actions codemod (layout modules): ${count} endpoint files, service.declaration.ts keeps the order. Proved before commit: gen-service --check exit 0, the generated surface equal, the typed Encore client byte-identical, guard-queries green, the codemod's own proof (declaration hash and generated files unchanged). One commit, git revert undoes it.`,
      "",
      "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>",
      "Claude-Session: https://claude.ai/code/session_011nKUgiP4iLW1hpwaTnTncD",
    ]
      .flatMap((l) => (/^(Co-Authored-By|Claude-Session)/.test(l) ? [l] : wrap(l, 110)))
      .join("\n");
    execFileSync("git", ["commit", "-q", "-m", message], { cwd: repo, stdio: "inherit" });
    console.log(`${service}: split committed, ${count} endpoint files.`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
