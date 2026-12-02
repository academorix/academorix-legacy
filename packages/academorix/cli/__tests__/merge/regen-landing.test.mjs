#!/usr/bin/env node
/* Tests for regen-landing.mjs (node:test): arguments, selection, the registry against the repository,
 * snapshots, and the whole plan with injected effects, so nothing real is run or written. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  GENERATORS,
  LANDING_CHECKS,
  ROOT,
  commandFor,
  diffSnapshots,
  formatList,
  formatReport,
  onPath,
  parseArgs,
  runPlan,
  selectGenerators,
  snapshotTree,
} from "../../src/core/scripts/merge/regen-landing.script.mjs";

const script = fileURLToPath(
  new URL("../../src/core/scripts/merge/regen-landing.script.mjs", import.meta.url),
);

test("arguments", () => {
  const o = parseArgs([
    "--check-only",
    "--only=ids,i18n",
    "--skip",
    "client",
    "--include",
    "theming",
    "--no-install",
    "--offline",
    "--no-heavy-wrap",
    "--json",
    "--bogus",
  ]);
  assert.equal(o.checkOnly, true);
  assert.deepEqual(o.only, ["ids", "i18n"]);
  assert.deepEqual(o.skip, ["client"]);
  assert.deepEqual(o.include, ["theming"]);
  assert.equal(o.install, false);
  assert.equal(o.offline, true);
  assert.equal(o.heavyWrap, false);
  assert.equal(o.json, true);
  assert.deepEqual(o.unknown, ["--bogus"]);
  const d = parseArgs([]);
  assert.equal(d.install, true);
  assert.equal(d.heavyWrap, true);
  assert.equal(d.only, null);
});

test("selection: everything but the opt-in ones, --only, --skip, --include", () => {
  const all = selectGenerators(parseArgs([])).picked.map((g) => g.name);
  assert.ok(all.includes("ids") && all.includes("i18n"));
  assert.ok(!all.includes("theming"), "theme files are off by default");
  assert.ok(
    selectGenerators(parseArgs(["--include", "theming"])).picked.some((g) => g.name === "theming"),
  );
  assert.deepEqual(
    selectGenerators(parseArgs(["--only", "events,ids"])).picked.map((g) => g.name),
    ["ids", "events"],
    "registry order, not argument order",
  );
  assert.ok(
    !selectGenerators(parseArgs(["--skip", "client,help"])).picked.some((g) => g.name === "client"),
  );
  assert.deepEqual(selectGenerators(parseArgs(["--only", "nope", "--skip", "x"])).unknown, [
    "nope",
    "x",
  ]);
});

test("the registry is well formed: unique names, a write and a check each, ids before what reads them", () => {
  const names = GENERATORS.map((g) => g.name);
  assert.equal(new Set(names).size, names.length);
  for (const g of GENERATORS) {
    assert.ok(g.what && g.regen.length && g.check.length && g.writes.length, g.name);
    assert.notDeepEqual(g.regen, g.check, `${g.name}: the write and the check differ`);
  }
  const at = (n) => names.indexOf(n);
  assert.ok(
    at("ids") < at("client") && at("client") < at("contract") && at("contract") < at("hooks"),
  );
  assert.ok(at("settings") < at("inventory"));
  assert.ok(GENERATORS.find((g) => g.name === "client").needs === "encore");
  assert.ok(GENERATORS.find((g) => g.name === "theming").optIn);
});

/** Every package.json of the workspace, by name. */
function workspacePackages() {
  const dirs = [
    "apps",
    "apps/academorix",
    "apps/oversight",
    "apps/sites",
    "packages/academorix",
    "packages/figentra",
    "packages/oversight",
    "packages/venue",
    "tools",
  ];
  const found = { "@academorix/backend": join(ROOT, "services/package.json") };
  for (const d of dirs)
    for (const name of existsSync(join(ROOT, d)) ? readdirSync(join(ROOT, d)) : []) {
      const file = join(ROOT, d, name, "package.json");
      if (existsSync(file)) found[JSON.parse(readFileSync(file, "utf8")).name] = file;
    }
  return found;
}

test("every command in the registry points at something that exists", () => {
  const pkgs = workspacePackages();
  const cmds = [
    ...GENERATORS.flatMap((g) => [g.regen, g.check]),
    ...LANDING_CHECKS.map((c) => c.check),
  ];
  for (const cmd of cmds) {
    const [bin, ...args] = cmd;
    if (bin === "node") {
      assert.ok(existsSync(join(ROOT, args[0])), `${args[0]} exists`);
    } else if (bin === "pnpm") {
      assert.equal(args[0], "--filter");
      const file = pkgs[args[1]];
      assert.ok(file, `${args[1]} is a workspace package`);
      const scripts = JSON.parse(readFileSync(file, "utf8")).scripts ?? {};
      assert.ok(scripts[args[2]], `${args[1]} has the script ${args[2]}`);
    } else if (bin === "sh") {
      for (const m of args[1].matchAll(/node (\S+\.mjs)/g))
        assert.ok(existsSync(join(ROOT, m[1])), `${m[1]} exists`);
    } else assert.fail(`unexpected command ${bin}`);
  }
});

test("every generated file the registry names is in the repository", () => {
  for (const g of GENERATORS)
    for (const w of g.writes) assert.ok(existsSync(join(ROOT, w)), `${g.name}: ${w}`);
});

test("diffSnapshots lists added, changed and cleaned paths, sorted", () => {
  const before = new Map([
    ["a.ts", "M:1"],
    ["b.ts", "M:2"],
    ["c.ts", "M:3"],
  ]);
  const after = new Map([
    ["a.ts", "M:1"],
    ["b.ts", "M:9"],
    ["d.ts", "??:4"],
  ]);
  assert.deepEqual(diffSnapshots(before, after), ["b.ts", "c.ts", "d.ts"]);
  assert.deepEqual(diffSnapshots(before, before), []);
});

test("snapshotTree reads git status -z, hashes content, skips a rename's source", () => {
  const stdout = [" M docs/a.json", "?? new.ts", "R  to.ts", "from.ts", " D gone.ts", ""].join(
    "\0",
  );
  const snap = snapshotTree({
    run: () => ({ status: 0, stdout }),
    root: "/r",
    read: (p) => {
      if (p.endsWith("gone.ts")) throw new Error("ENOENT");
      return `content of ${p}`;
    },
  });
  assert.deepEqual([...snap.keys()].sort(), ["docs/a.json", "gone.ts", "new.ts", "to.ts"]);
  assert.match(snap.get("docs/a.json"), /^M:[0-9a-f]{12}$/);
  assert.equal(snap.get("gone.ts"), "D:gone");
  assert.notEqual(snap.get("docs/a.json"), snap.get("new.ts"));
});

test("onPath and commandFor", () => {
  assert.equal(onPath("x", { env: { PATH: "/a:/b" }, exists: (p) => p === "/b/x" }), true);
  assert.equal(onPath("x", { env: { PATH: "/a" }, exists: () => false }), false);
  const heavy = { heavy: true };
  assert.deepEqual(commandFor(["node", "x"], heavy, { heavyWrap: true, haveBoxHeavy: true }), [
    "box-heavy",
    "--",
    "node",
    "x",
  ]);
  assert.deepEqual(commandFor(["node", "x"], heavy, { heavyWrap: false, haveBoxHeavy: true }), [
    "node",
    "x",
  ]);
  assert.deepEqual(commandFor(["node", "x"], heavy, { heavyWrap: true, haveBoxHeavy: false }), [
    "node",
    "x",
  ]);
  assert.deepEqual(
    commandFor(["node", "x"], { heavy: false }, { heavyWrap: true, haveBoxHeavy: true }),
    ["node", "x"],
  );
  assert.deepEqual(commandFor(["pnpm", "install"], null, { heavyWrap: true, haveBoxHeavy: true }), [
    "pnpm",
    "install",
  ]);
});

/** A fake world: records every command, answers from `fail`, and shows files changing as generators run. */
function fakeWorld({ fail = [], writes = {}, tools = ["box-heavy", "encore"] } = {}) {
  const calls = [];
  const files = new Map();
  const run = (cmd) => {
    const line = cmd.join(" ");
    calls.push(line);
    for (const [needle, paths] of Object.entries(writes))
      if (line.includes(needle) && !line.includes("--check") && !line.includes("check"))
        for (const p of paths) files.set(p, `M:${calls.length}`);
    return fail.some((f) => line.includes(f))
      ? { status: 1, stdout: "", stderr: `boom: ${line}` }
      : { status: 0, stdout: "", stderr: "" };
  };
  return { calls, run, snapshot: () => new Map(files), have: (b) => tools.includes(b) };
}

test("a clean run: lockfile, then each generator's write and check, then the landing checks", () => {
  const w = fakeWorld({
    writes: { "id-types.script.mjs": ["ids.ts"], "event-catalogue": ["events.json"] },
  });
  const report = runPlan(parseArgs(["--only", "ids,events"]), w);
  assert.equal(report.ok, true);
  assert.equal(report.lockfile.ok, true);
  assert.deepEqual(w.calls, [
    "pnpm install --frozen-lockfile",
    "node packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs",
    "node packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs --check",
    "node packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs",
    "node packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs --check",
    "node packages/academorix/cli/src/core/scripts/check/check-migration-numbers.script.mjs",
  ]);
  assert.deepEqual(
    report.generators.map((g) => [g.name, g.status, g.changed]),
    [
      ["ids", "ok", ["ids.ts"]],
      ["events", "ok", ["events.json"]],
    ],
  );
  assert.deepEqual(report.changed, ["events.json", "ids.ts"]);
  const text = formatReport(report);
  assert.match(text, /2 file\(s\) changed by regeneration/);
  assert.match(text, /changed: ids\.ts/);
  assert.match(text, /regen:landing: ok/);
});

test("--check-only never runs a writer; --no-install skips the lockfile; --offline is passed", () => {
  const w = fakeWorld();
  runPlan(parseArgs(["--check-only", "--only", "ids", "--no-install"]), w);
  assert.deepEqual(w.calls, [
    "node packages/academorix/cli/src/core/scripts/gen/id-types.script.mjs --check",
    "node packages/academorix/cli/src/core/scripts/check/check-migration-numbers.script.mjs",
  ]);
  const w2 = fakeWorld();
  runPlan(parseArgs(["--only", "ids", "--offline"]), w2);
  assert.equal(w2.calls[0], "pnpm install --frozen-lockfile --offline");
  assert.match(
    formatReport(
      { ...runPlan(parseArgs(["--check-only", "--only", "ids"]), fakeWorld()) },
      { checkOnly: true },
    ),
    /nothing was written/,
  );
});

test("a failing check is reported, the run goes on, and the exit is not ok", () => {
  const w = fakeWorld({ fail: ["event-catalogue.script.mjs --check"] });
  const report = runPlan(parseArgs(["--only", "ids,events,measures"]), w);
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.generators.map((g) => g.status),
    ["ok", "failed", "ok"],
  );
  assert.match(report.generators[1].note, /the check failed/);
  assert.match(report.generators[1].note, /boom/);
  assert.match(formatReport(report), /FAILED/);
});

test("a failing generator is not checked on top of a broken write", () => {
  const w = fakeWorld({ fail: ["measure.script.mjs"] });
  const report = runPlan(parseArgs(["--only", "measures", "--no-install"]), w);
  assert.equal(report.generators[0].status, "failed");
  assert.match(report.generators[0].note, /the generator failed/);
  assert.ok(
    !w.calls.includes(
      "node packages/academorix/cli/src/core/scripts/gen/measure.script.mjs --check",
    ),
  );
});

test("a stale lockfile is reported and fails the run, without being fixed", () => {
  const w = fakeWorld({ fail: ["pnpm install"] });
  const report = runPlan(parseArgs(["--only", "ids"]), w);
  assert.equal(report.lockfile.ok, false);
  assert.match(report.lockfile.note, /never edits it/);
  assert.equal(report.ok, false);
  assert.ok(w.calls.every((c) => !c.includes("pnpm install") || c.includes("--frozen-lockfile")));
});

test("a generator whose tool is missing is skipped, not failed", () => {
  const w = fakeWorld({ tools: [] });
  const report = runPlan(parseArgs(["--only", "client", "--no-install"]), w);
  assert.equal(report.generators[0].status, "skipped");
  assert.match(report.generators[0].note, /encore/);
  assert.equal(report.ok, true);
  assert.ok(!w.calls.some((c) => c.includes("gen-client")));
});

test("heavy generators go through box-heavy when the box has it", () => {
  const w = fakeWorld();
  runPlan(parseArgs(["--only", "inventory", "--no-install"]), w);
  assert.equal(
    w.calls[0],
    "box-heavy -- node packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs",
  );
  const w2 = fakeWorld();
  runPlan(parseArgs(["--only", "inventory", "--no-install", "--no-heavy-wrap"]), w2);
  assert.equal(
    w2.calls[0],
    "node packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs",
  );
});

test("with nothing changed the report says so", () => {
  const report = runPlan(parseArgs(["--only", "ids", "--no-install"]), fakeWorld());
  assert.match(formatReport(report), /No generated file changed/);
});

test("--list prints every generator, the commands and the landing checks, and runs nothing", () => {
  const r = spawnSync(process.execPath, [script, "--list"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  for (const g of GENERATORS) assert.ok(r.stdout.includes(g.name), g.name);
  assert.match(r.stdout, /landing checks/);
  assert.match(r.stdout, /\[--include\]/);
  assert.equal(formatList().split("\n")[0], "generators (in order):");
});

test("the command line refuses an unknown argument or generator with exit 2", () => {
  assert.equal(spawnSync(process.execPath, [script, "--bogus"], { encoding: "utf8" }).status, 2);
  assert.equal(
    spawnSync(process.execPath, [script, "--only", "nope"], { encoding: "utf8" }).status,
    2,
  );
});
