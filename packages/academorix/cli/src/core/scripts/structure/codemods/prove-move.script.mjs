#!/usr/bin/env node
// Academorix file contract:
// Purpose: the three proofs of a move made by packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs: the endpoint inventory is unchanged, the generated
//   client is unchanged, the tests are green.
// Boundary: reads and compares; writes only into the snapshot folder it is given; never commits; the tests run only with --tests
//   (the testbed runs them once, not box 1).
// Runtime: node
// Governing contract: the reorganising plan (handover/REORGANISING-PLAN.md), section 2: "the same inventory of endpoints and the
//   same generated client before and after; every test green".
//
//   node packages/academorix/cli/bin/academorix.mjs structure prove-move <plan.json> --before <dir>   on the UNMOVED tree: snapshot the inventory (and the client)
//   node packages/academorix/cli/bin/academorix.mjs structure prove-move <plan.json> --after <dir>    on the MOVED tree: compare, then the checks
//   ... --client   include the generated client (needs the Encore CLI; slow: run it through box-heavy)
//   ... --tests    also run the typecheck and the unit tests of what the plan moved (lane-test per service)
//   ... --root <tree>   another worktree
//
// 1. Inventory: apps/academorix/journeys/src/__tests__/api/inventory.json lists every endpoint (service, name, path, auth, fields, response) and the file and
//    line it is declared at. A move may change only that `source`. So: the inventory with `source` removed must be byte-identical
//    before and after, and the committed file must be what the generator writes now (`api-inventory --check`).
// 2. Client: the generated Encore client must keep every line (it lists services by directory, so a move may only reorder it;
//    the move commit then carries the regenerated file).
// 3. Tests: typecheck of the backend and the changed packages, then the tests of each moved service.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INVENTORY = "apps/academorix/journeys/src/__tests__/api/inventory.json";
const CLIENT = "packages/academorix/api/src/core/generated/encore-client.ts";

const sha = (text) => createHash("sha256").update(text).digest("hex");
/** The client as a multiset of lines: Encore lists services in directory order, so a move may only reorder it. */
export const sortedDigest = (text) => sha(text.split("\n").sort().join("\n"));

/** The inventory without the places it is declared at: what a move must leave alone. */
export function inventoryDigest(text) {
  const strip = (v) =>
    Array.isArray(v)
      ? v.map(strip)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([k]) => k !== "source")
              .map(([k, x]) => [k, strip(x)]),
          )
        : v;
  return sha(JSON.stringify(strip(JSON.parse(text))));
}

/** The services a plan moves: the Encore service folders under services/<area>/<service> (or services/<product>/<service>). */
export function movedServices(plan) {
  return (plan.moves ?? [])
    .filter((m) => /^services\/[^/]+\/[^/]+$/.test(m.to))
    .map((m) => m.to.split("/").at(-1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const arg = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
  const planFile = argv.find((a) => !a.startsWith("--") && a.endsWith(".json"));
  const root = resolve(
    arg("--root") ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../../.."),
  );
  const before = arg("--before");
  const after = arg("--after");
  if (!planFile || (!before && !after)) {
    console.error(
      "usage: prove-move.mjs <plan.json> --before <dir> | --after <dir> [--client] [--tests] [--root <tree>]",
    );
    process.exit(2);
  }
  const plan = JSON.parse(readFileSync(resolve(planFile), "utf8"));
  const run = (cmd, args) =>
    spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const pnpm = (args) =>
    run(existsSync(join(root, "node_modules/.bin/pnpm")) ? "node_modules/.bin/pnpm" : "pnpm", args);
  const read = (p) => readFileSync(join(root, p), "utf8");
  const results = [];
  const record = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
  };

  /** The inventory the generator writes now, as a digest; the tracked file is put back so the proof leaves no trace. */
  const regenerated = () => {
    run("node", ["packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs"]);
    const d = inventoryDigest(read(INVENTORY));
    run("git", ["checkout", "--", INVENTORY]);
    return d;
  };

  /** The client the generator writes now, as a digest (null when it fails); the tracked file is put back. */
  const regeneratedClient = () => {
    const gen = run("node", ["services/scripts/gen-client.mjs"]); // what `pnpm --filter @academorix/backend gen:client` runs
    if (gen.status !== 0) return null;
    const text = read(CLIENT);
    run("git", ["checkout", "--", CLIENT]);
    return { sorted: sortedDigest(text), exact: sha(text) };
  };

  if (before) {
    mkdirSync(resolve(before), { recursive: true });
    const staleBefore =
      run("node", [
        "packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs",
        "--check",
      ]).status !== 0;
    writeFileSync(join(resolve(before), "inventory.sha"), regenerated());
    writeFileSync(join(resolve(before), "inventory.stale"), String(staleBefore));
    if (argv.includes("--client")) {
      const c = regeneratedClient();
      if (c === null) {
        console.error("gen:client failed on the unmoved tree: the client proof cannot run");
        process.exit(1);
      }
      writeFileSync(join(resolve(before), "client.sha"), JSON.stringify(c));
    }
    console.log(
      `snapshot written to ${resolve(before)}${staleBefore ? " (the committed inventory was already stale before the move)" : ""}`,
    );
    process.exit(0);
  }

  // 1. endpoint inventory
  const staleBefore = readFileSync(join(resolve(after), "inventory.stale"), "utf8") === "true";
  const checkNow =
    run("node", [
      "packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs",
      "--check",
    ]).status === 0;
  const was = readFileSync(join(resolve(after), "inventory.sha"), "utf8");
  record("1a inventory unchanged (source lines aside)", regenerated() === was);
  if (staleBefore)
    console.log(
      `INFO 1b committed inventory: stale before the move too (${checkNow ? "current" : "still stale"} after); regenerate it on its own piece`,
    );
  else
    record(
      "1b committed inventory matches the generator",
      checkNow,
      checkNow
        ? ""
        : "the move left it stale: run pnpm academorix api inventory in the move commit",
    );
  // 2. generated client
  if (argv.includes("--client")) {
    const now = regeneratedClient();
    if (now === null) record("2 generated client unchanged", false, "gen:client failed");
    else {
      const wasClient = JSON.parse(readFileSync(join(resolve(after), "client.sha"), "utf8"));
      record(
        "2 generated client unchanged (same lines, order aside)",
        now.sorted === wasClient.sorted,
      );
      if (now.sorted === wasClient.sorted && now.exact !== wasClient.exact)
        console.log(
          "INFO 2b the client lists the services in a new order (Encore orders by directory): run gen:client in the move commit",
        );
    }
  } else console.log("SKIP 2 generated client (run with --client through box-heavy)");
  // 3. tests
  if (argv.includes("--tests")) {
    const tc = pnpm(["--filter", "@academorix/backend", "typecheck"]);
    record("3a typecheck of the backend", tc.status === 0);
    for (const svc of movedServices(plan)) {
      const t = run("lane-test", [svc]);
      record(`3b tests of ${svc}`, t.status === 0);
    }
  } else
    console.log(
      `SKIP 3 tests (the testbed runs them once): pnpm --filter @academorix/backend typecheck; ${movedServices(
        plan,
      )
        .map((s) => `lane-test ${s}`)
        .join("; ")}`,
    );
  process.exit(results.some((r) => !r.ok) ? 1 : 0);
}
