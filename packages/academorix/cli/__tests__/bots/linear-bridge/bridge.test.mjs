// Bridge and CLI tests: fake fetch, fake env, fake dispatcher, a temp state directory. No lane is ever nudged.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
const read = readFileSync;
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearTokenCache } from "../../../src/core/bots/linear-bridge/functions/token.function.mjs";
import {
  createSeenStore,
  nudgeText,
  parseLaneList,
  pickLane,
  poll,
} from "../../../src/core/bots/linear-bridge/functions/bridge.function.mjs";
import { createLinear } from "../../../src/core/bots/linear-bridge/functions/linear.function.mjs";
import { lanesFor } from "../../../src/core/bots/linear-bridge/functions/roles.function.mjs";
import { run } from "../../../src/core/scripts/bots/linear-bridge/cli.script.mjs";
import {
  DUMMY,
  LANE_LIST,
  fakeDispatcher,
  fakeEnv,
  fakeLinear,
  issueNode,
} from "../../fixtures/bots/linear-bridge/__tests__/fixtures.mjs";

beforeEach(() => clearTokenCache());

const quietLog = () => {
  const lines = [];
  return { lines, info: (m) => lines.push(m), error: (m) => lines.push(m) };
};
const tmp = () => mkdtempSync(join(tmpdir(), "linear-bridge-"));

function setup({ pages, list = LANE_LIST, failFor, bots = ["salma"], dir = tmp() } = {}) {
  const f = fakeLinear({ pages });
  const env = fakeEnv(["salma", "kai", "rasim", "hadi", "maya", "amin"]);
  const dispatcher = fakeDispatcher({ list, failFor });
  const log = quietLog();
  const go = (extra = {}) =>
    poll({
      bots,
      linearFor: (bot) => createLinear({ bot, env, fetch: f.fetch }),
      dispatcher,
      store: createSeenStore(dir),
      log,
      ...extra,
    });
  return { f, env, dispatcher, log, dir, go };
}

test("a new issue is handed to the first idle lane of its role as '<ACA-id>: <title> <url>'", async () => {
  const s = setup({ pages: [[issueNode(7)]] });
  const rows = await s.go();
  assert.equal(s.dispatcher.nudges.length, 1);
  // ai-day1 is at 100% and encore-gen is stopped: green-base is the first idle lane of service-builder
  assert.deepEqual(s.dispatcher.nudges[0], {
    lane: "green-base",
    text: "ACA-7: Invented task number 7 https://linear.app/academorix/issue/ACA-7/invented-task-7",
  });
  assert.equal(rows[0].why, "first idle lane of the role");
});

test("a seen issue is not dispatched twice, across polls and across a restart", async () => {
  const s = setup({ pages: [[issueNode(7)]] });
  await s.go();
  await s.go();
  await s.go({ store: createSeenStore(s.dir) }); // a fresh process reads seen.json
  assert.equal(s.dispatcher.nudges.length, 1);
});

test("seen.json holds ids, identifiers and timestamps only: no token, secret or issue text", async () => {
  const s = setup({ pages: [[issueNode(7, { title: "Secret roadmap wording" })]] });
  await s.go();
  const raw = readFileSync(join(s.dir, "seen.json"), "utf8");
  const data = JSON.parse(raw);
  const [row] = Object.values(data.bots.salma);
  assert.deepEqual(Object.keys(row).sort(), ["at", "identifier"]);
  for (const bad of [DUMMY.token, DUMMY.secret, DUMMY.clientId, "Secret roadmap", "linear.app"])
    assert.ok(!raw.includes(bad), bad);
});

test("one row per lane per poll, the rest wait for the next poll; priority first", async () => {
  const s = setup({
    pages: [
      [issueNode(1, { priority: 0 }), issueNode(2, { priority: 1 }), issueNode(3, { priority: 3 })],
    ],
  });
  s.dispatcher.list = () =>
    `LANE STATE MEM 5H-USED\ngreen-base running 0G 10\nmember-standard running 0G 10\n`;
  const rows = await s.go();
  assert.deepEqual(
    s.dispatcher.nudges.map((n) => [n.lane, n.text.split(":")[0]]),
    [
      ["green-base", "ACA-2"],
      ["member-standard", "ACA-3"],
    ],
  );
  assert.equal(rows.find((r) => r.identifier === "ACA-1").held, true); // both idle lanes have their row
});

test("a held issue is dispatched on the next poll", async () => {
  const s = setup({ pages: [[issueNode(1), issueNode(2)]] });
  s.dispatcher.list = () =>
    `LANE STATE MEM 5H-USED\ngreen-base running 0G 10\nmember-standard stopped - 10\n`;
  const first = await s.go();
  assert.deepEqual(
    s.dispatcher.nudges.map((n) => n.text.split(":")[0]),
    ["ACA-1"],
  );
  assert.equal(first.find((r) => r.identifier === "ACA-2").held, true);
  await s.go();
  assert.deepEqual(
    s.dispatcher.nudges.map((n) => n.text.split(":")[0]),
    ["ACA-1", "ACA-2"],
  );
  assert.equal(s.dispatcher.nudges.length, 2);
});

test("lane choice: unreadable list takes the first lane; no idle lane takes the first lane, and says so", () => {
  assert.deepEqual(pickLane(["a", "b"], null), {
    lane: "a",
    why: "lane list unreadable: first lane of the role",
  });
  const busy = "LANE STATE MEM 5H-USED\na running 0G 100\nb stopped - 3\n";
  assert.deepEqual(pickLane(["a", "b"], busy), {
    lane: "a",
    why: "no lane of the role is idle: first lane of the role",
  });
  const idle = "LANE STATE MEM 5H-USED\na running 0G 95\nb idle 0G 0\n";
  assert.equal(pickLane(["a", "b"], idle).lane, "b");
  assert.equal(pickLane(["a"], idle, new Map([["a", 1]])).lane, null);
  assert.equal(pickLane(["a", "b"], idle, new Map([["b", 1]])).lane, null); // the only idle lane is taken: hold, not a busy lane
  assert.deepEqual(parseLaneList(LANE_LIST)["encore-gen"], { state: "stopped", used: 29 });
});

test("a dispatcher failure is reported and the issue stays unseen for the next poll", async () => {
  const s = setup({ pages: [[issueNode(7)]], failFor: "green-base" });
  const rows = await s.go();
  assert.ok(rows[0].error);
  assert.equal(existsSync(join(s.dir, "seen.json")), false);
  s.dispatcher.nudge = async (lane, text) => s.dispatcher.nudges.push({ lane, text });
  await s.go();
  assert.equal(s.dispatcher.nudges.length, 1);
});

test("roles: lead and designer have no lane and are not polled; Oversight issues go to the oversight lane only", async () => {
  assert.deepEqual(lanesFor("rawan"), []);
  assert.deepEqual(lanesFor("tala"), []);
  assert.deepEqual(lanesFor("salma", { project: "Oversight" }), ["oversight"]);
  assert.ok(!lanesFor("salma", { project: "Platform" }).includes("oversight"));
  const s = setup({
    pages: [[issueNode(9, { project: { name: "Oversight" } })]],
    bots: ["rawan", "salma"],
  });
  await s.go();
  assert.deepEqual(
    s.dispatcher.nudges.map((n) => n.lane),
    ["oversight"],
  );
  assert.ok(s.log.lines.some((l) => /rawan: no box lane/.test(l)));
});

test("the nudge title is one short line of data: control characters out, a person's details withheld", () => {
  const base = { identifier: "ACA-5", url: "https://linear.app/x" };
  assert.equal(
    nudgeText({ ...base, title: "line one\nline two\u0007" }),
    "ACA-5: line one line two https://linear.app/x",
  );
  assert.equal(
    nudgeText({ ...base, title: "write to someone@example.com" }),
    "ACA-5: (title withheld) https://linear.app/x",
  );
  assert.ok(nudgeText({ ...base, title: "x".repeat(500) }).length < 200);
});

test("dry mode calls nothing: no token, no API, no lane, no state file", async () => {
  const s = setup({ pages: [[issueNode(7)]] });
  await s.go({ dry: true });
  assert.equal(s.f.calls.length, 0);
  assert.equal(s.dispatcher.nudges.length, 0);
  assert.equal(s.dispatcher.listCalls, 0);
  assert.equal(existsSync(join(s.dir, "seen.json")), false);
});

// CLI -------------------------------------------------------------------------------------------------------

const cli = async (
  argv,
  { env = fakeEnv(["salma"]), pages, dir = tmp(), list = LANE_LIST, echo } = {},
) => {
  const f = fakeLinear({ pages, echo });
  const dispatcher = fakeDispatcher({ list });
  const out = [];
  const err = [];
  const code = await run(argv, {
    env,
    fetch: f.fetch,
    dispatcher,
    stateDir: dir,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
  });
  return { code, out: out.join(""), err: err.join(""), f, dispatcher, dir };
};

test("cli poll --bot salma hands over and prints identifiers and lanes only", async () => {
  const r = await cli(["poll", "--bot", "salma"], {
    pages: [[issueNode(7, { title: "Wording stays out of stdout" })]],
  });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /ACA-7 -> green-base/);
  assert.ok(!r.out.includes("Wording stays"));
  assert.equal(r.dispatcher.nudges.length, 1);
});

test("cli: a missing credential pair makes the run DRY and calls nothing", async () => {
  const r = await cli(["poll"], { env: fakeEnv(["salma"]), pages: [[issueNode(7)]] }); // the other bots' pairs are missing
  assert.equal(r.code, 0);
  assert.match(r.out, /DRY/);
  assert.match(r.out, /dry: salma/);
  assert.equal(r.f.calls.length, 0);
  assert.equal(r.dispatcher.nudges.length, 0);
  const p = await cli(["progress", "kai", "ACA-1", "hello"], { env: {} });
  assert.equal(p.code, 0);
  assert.match(p.out, /dry: would post progress on ACA-1 as kai/);
  assert.equal(p.f.calls.length, 0);
});

test("cli: neither stdout nor stderr ever holds the token, the secret or the client id", async () => {
  const cases = [
    cli(["poll", "--bot", "salma"], { pages: [[issueNode(7)]] }),
    cli(["poll", "--bot", "salma"], {
      echo: `rejected token ${DUMMY.token} secret ${DUMMY.secret} id ${DUMMY.clientId}`,
    }),
    cli(["progress", "salma", "ACA-42", "Pushed the branch."]),
    cli(["progress", "salma", "ACA-42", `leaked ${DUMMY.token}`]),
    cli(["progress", "salma", "ACA-42", `leaked ${DUMMY.secret} and a@b.com`]),
    cli(["state", "salma", "ACA-42", "In Progress"]),
    cli(["state", "salma", "ACA-42", "Done"]),
    cli(["link", "salma", "ACA-42", "https://github.com/o/r/pull/3", "A PR"]),
    cli(["link", "salma", "ACA-42", "http://insecure"]),
    cli(["bogus"]),
  ];
  for (const r of await Promise.all(cases)) {
    const all = `${r.out}\n${r.err}`;
    for (const bad of [DUMMY.token, DUMMY.secret, DUMMY.clientId])
      assert.ok(!all.includes(bad), `leak in: ${all}`);
  }
});

test("cli: a leaked token in an API error message is redacted from the output", async () => {
  const r = await cli(["poll", "--bot", "salma"], { echo: `rejected ${DUMMY.token}` });
  assert.equal(r.code, 1);
  assert.match(r.err, /\[redacted\]/);
});

test("cli: Done is refused live and in dry mode (exit 3), nothing is sent", async () => {
  const live = await cli(["state", "salma", "ACA-42", "Done"]);
  assert.equal(live.code, 3);
  assert.match(live.err, /refused: .*Done follows the train landing/);
  assert.equal(live.f.calls.length, 0);
  const dry = await cli(["state", "--dry", "salma", "ACA-42", "Completed"]);
  assert.equal(dry.code, 3);
  const okDry = await cli(["state", "--dry", "salma", "ACA-42", "In Review"]);
  assert.equal(okDry.code, 0);
  assert.equal(okDry.f.calls.length, 0);
  const custom = await cli(["state", "salma", "ACA-42", "Shipped"]);
  assert.equal(custom.code, 3);
  assert.ok(!custom.f.ops().includes("Move"));
});

test("cli: progress, state and link run live with credentials", async () => {
  const p = await cli(["progress", "salma", "ACA-42", "Tests", "written."]);
  assert.equal(p.code, 0, p.err);
  assert.match(p.out, /ACA-42: progress posted as salma \(comment\)/);
  const s = await cli(["state", "salma", "ACA-42", "In", "Progress"]);
  assert.match(s.out, /Todo -> In Progress/);
  const l = await cli(["link", "salma", "ACA-42", "https://github.com/o/r/pull/3", "Bridge", "PR"]);
  assert.match(l.out, /link attached as salma/);
});

test("cli: refusal rules and usage errors exit 3 and 2 without a request", async () => {
  for (const text of ["mail a@b.com", "call +971 50 123 4567", "ghp_" + "A".repeat(30)]) {
    const r = await cli(["progress", "salma", "ACA-42", text]);
    assert.equal(r.code, 3, text);
    assert.equal(r.f.calls.length, 0);
  }
  for (const argv of [
    [],
    ["poll", "--bot", "nope"],
    ["poll", "--wat"],
    ["progress", "salma", "bad", "x"],
    ["progress", "salma", "ACA-1"],
    ["state", "salma", "ACA-1"],
    ["link", "salma", "ACA-1"],
  ]) {
    const r = await cli(argv);
    assert.equal(r.code, 2, argv.join(" "));
    assert.equal(r.f.calls.length, 0);
  }
});

test("the package script exists and only bridge.mjs writes a file (seen.json)", () => {
  const pkg = JSON.parse(read(new URL("../../../../../../package.json", import.meta.url), "utf8"));
  assert.equal(
    pkg.scripts["bots:linear-bridge"],
    undefined,
    "the root script is gone: bots linear-bridge is a command",
  );
  // the only file the bridge writes is seen.json, from bridge.mjs
  for (const f of [
    "core/bots/linear-bridge/functions/token.function.mjs",
    "core/bots/linear-bridge/functions/linear.function.mjs",
    "core/scripts/bots/linear-bridge/cli.script.mjs",
    "core/bots/linear-bridge/functions/safety.function.mjs",
    "core/bots/linear-bridge/functions/dispatcher.function.mjs",
  ])
    assert.ok(
      !/writeFile|appendFile|createWriteStream/.test(
        read(new URL(`../../../src/${f}`, import.meta.url), "utf8"),
      ),
      f,
    );
});
