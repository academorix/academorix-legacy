// node --test tools/scripts/module-gates.test.mjs  (part of pnpm repo:check:test)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FLAGS_PATH,
  GATES_PATH,
  callsFunction,
  checkFromDisk,
  checkModuleGates,
  definitions,
  exposedEndpoints,
  gateCalls,
  parseModules,
  readsFlag,
} from "./module-gates.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// ---- fixtures, in memory -------------------------------------------------------------------
const FLAGS = `import x from "y";
export const MODULE_FLAGS = {
  // --- academy ---
  structure: { label: "Structure", pilot: true },
  bookings: {
    label: "Bookings",
    pilot: false,
    note: "off",
  },
  globalIds: { label: "Global", pilot: true, staging: false },
  coaches: { label: "Coaches", pilot: true, note: "same source as staff." },
  trials: { label: "Trials", pilot: false },
  studio: { label: "Studio", pilot: false },
  payments: { label: "Payments", pilot: false },
  financeOps: { label: "Finance ops", pilot: false },
  messages: { label: "Messages", pilot: false },
} as const satisfies Record<string, ModuleFlag>;
`;

const endpoint = (name, body) => `export const ${name} = api(
  { expose: true, auth: true, method: "GET", path: "/${name}" },
  async () =>
    guard(async () => {
      const a = tenantCaller();
${body}
      return {};
    }),
);
`;
const internal = (name) => `export const ${name} = api(
  { expose: false, method: "POST", path: "/internal/${name}" },
  async () => ({}),
);
`;
const gateLine = (key) => `      await gate.requireModule("${key}", a.tenantID);`;
const GATED = endpoint("bookingList", gateLine("bookings"));
const UNGATED = endpoint(
  "bookingList",
  '      // requireModule("bookings", a.tenantID) is only named here',
);
const PAYMENTS_CALLER = `export async function paymentsCaller(): Promise<Caller> {
  const a = tenantCaller();
  await moneyGate.requireModule("payments", a.tenantID);
  return a;
}
`;

const FILES = {
  "academy/facilities/endpoints.ts":
    GATED + endpoint("facilitiesList", "") + internal("bookingSweep"),
  "academy/people/trials/trials.ts": endpoint("trialList", gateLine("trials")),
  "coaching/studio/boards.ts":
    endpoint("boards", gateLine("studio")) + endpoint("studioLineups", ""),
  "platform/person-registry/api.ts": endpoint("links", gateLine("globalIds")),
  // `paymentsCaller` is defined outside the payments paths: its gate call is mapped by `calls`
  "money/commerce/shared.ts": PAYMENTS_CALLER,
  // one file, two modules: each endpoint is the module's that gates it
  "money/commerce/api-admin.ts":
    'import { paymentsCaller } from "./shared";\n\n' +
    endpoint("orders", "      await paymentsCaller();") +
    endpoint("pnl", gateLine("financeOps")),
  "comms/messaging/gate.ts": `export async function gatedCaller() {
  const r = await config.moduleFlag({ key: "messages" }, undefined);
  return r;
}
`,
  "comms/messaging/api.ts": endpoint("inbox", "      await gatedCaller();"),
  "academy/staff/coaches.ts": internal("coachSync"),
};

const GATES = {
  structure: { gate: "on-everywhere" },
  bookings: {
    gate: "server",
    paths: ["academy/facilities/endpoints.ts"],
    open: { facilitiesList: "Spaces: the facilities module." },
  },
  globalIds: { gate: "server", paths: ["platform/person-registry"] },
  coaches: { gate: "none", paths: ["academy/staff/coaches.ts"], reason: "the staff module's" },
  trials: { gate: "server", paths: ["academy/people/trials"] },
  studio: {
    gate: "server",
    paths: ["coaching/studio"],
    open: { studioLineups: "The schedule's matches view reads it." },
  },
  payments: {
    gate: "server",
    paths: ["money/commerce/api-admin.ts"],
    calls: ["paymentsCaller"],
  },
  financeOps: { gate: "server", paths: ["money/commerce/api-admin.ts"] },
  messages: {
    gate: "own",
    paths: ["comms/messaging"],
    reads: "comms/messaging/gate.ts",
    calls: ["gatedCaller"],
  },
};

const run = ({ flags = FLAGS, gates = GATES, files = FILES } = {}) => {
  const list = Object.entries(files).map(([path, text]) => ({ path, text }));
  const dirs = new Set(
    list.flatMap((f) => f.path.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"))),
  );
  return checkModuleGates({
    modules: parseModules(flags),
    gates,
    files: list,
    exists: (p) => dirs.has(p),
  });
};
const rules = (findings) => findings.map((f) => f.rule).sort();
/** A row of GATES with some fields replaced. */
const withRow = (key, patch) => ({ ...GATES, [key]: { ...GATES[key], ...patch } });

// ---- parsing ---------------------------------------------------------------------------------
test("parseModules reads every module with its pilot and staging defaults", () => {
  assert.deepEqual(
    parseModules(FLAGS).map(({ key, pilot, staging }) => [key, pilot, staging]),
    [
      ["structure", true, true],
      ["bookings", false, true],
      ["globalIds", true, false],
      ["coaches", true, true],
      ["trials", false, true],
      ["studio", false, true],
      ["payments", false, true],
      ["financeOps", false, true],
      ["messages", false, true],
    ],
  );
  assert.throws(() => parseModules("export const OTHER = {};\n"), /MODULE_FLAGS/);
  assert.throws(
    () => parseModules('export const MODULE_FLAGS = {\n  a: { label: "A" },\n};\n'),
    /no pilot/,
  );
});

test("exposedEndpoints reads streams with type arguments and options after a comment", () => {
  const stream = `export const sync = api.streamInOut<In, Out<A>, Frame>(
  { expose: true, auth: true, path: "/sync/:id" },
  async () => {},
);
`;
  assert.deepEqual(
    exposedEndpoints(stream).map((e) => e.name),
    ["sync"],
  );
  const commented = `export const clock = api(
  // sensitive: the body carries coordinates
  { expose: true, auth: true, method: "POST", path: "/clock", sensitive: true },
  async () => {},
);
`;
  assert.deepEqual(
    exposedEndpoints(commented).map((e) => e.name),
    ["clock"],
  );
});

test("exposedEndpoints gives each endpoint its own text, never a helper defined after it", () => {
  const text =
    endpoint("first", "") +
    `\nasync function manage() {\n  await gate.requireModule("bookings", "t");\n}\n\n` +
    endpoint("second", "      await manage();");
  const [first, second] = exposedEndpoints(text);
  assert.equal(first.name, "first");
  assert.ok(first.body.endsWith(");") && !first.body.includes("requireModule"));
  assert.equal(
    second.line,
    text.split("\n").findIndex((l) => l.startsWith("export const second")) + 1,
  );
  assert.match(second.body, /await manage\(\);/);
});

test("definitions reads a function with a long signature to its closing brace", () => {
  const text = `const x = 1;

async function manageCompetition(
  req: { id: string },
  op: string,
): Promise<Wire> {
  const a = tenantCaller();
  await gate.requireModule("competition", a.tenantID);
  return run(a, req, op);
}

export const y = 2;
`;
  const [d] = definitions(text, "manageCompetition");
  assert.equal(d.line, 3);
  assert.equal(d.end, 10);
  assert.deepEqual(
    gateCalls(d.text).map((c) => c.key),
    ["competition"],
  );
  assert.deepEqual(definitions(text, "manage"), []);
});

test("gateCalls counts the money gate's desk variant as payments, with true line numbers", () => {
  const text = "// a comment\nconst a = 1;\n  await moneyGate.requirePaymentsOrDesk(a.tenantID);\n";
  assert.deepEqual(gateCalls(text), [{ key: "payments", line: 3 }]);
  // the method's own declaration is not a call
  assert.deepEqual(gateCalls("  async requirePaymentsOrDesk(tenantId: string) {"), []);
});

test("exposedEndpoints skips internal endpoints; gateCalls skips comments", () => {
  assert.deepEqual(
    exposedEndpoints(FILES["academy/facilities/endpoints.ts"]).map((e) => e.name),
    ["bookingList", "facilitiesList"],
  );
  assert.deepEqual(
    gateCalls(GATED).map((c) => c.key),
    ["bookings"],
  );
  assert.deepEqual(gateCalls(UNGATED), []);
  assert.deepEqual(
    gateCalls('await gate.requireModuleForAcademy("enrollment", tenantId);').map((c) => c.key),
    ["enrollment"],
  );
});

test("callsFunction counts a call, not the function's own declaration; readsFlag needs the key", () => {
  assert.equal(callsFunction("export async function gatedCaller() {}", "gatedCaller"), false);
  assert.equal(callsFunction("const a = await gatedCaller();", "gatedCaller"), true);
  assert.equal(readsFlag(FILES["comms/messaging/gate.ts"], "messages"), true);
  assert.equal(readsFlag(FILES["comms/messaging/gate.ts"], "community"), false);
});

// ---- the check ---------------------------------------------------------------------------------
test("a complete, gated map has no finding", () => {
  assert.deepEqual(run(), []);
});

test("must fail: a module flag whose service has no server gate call (a client-only gate)", () => {
  const files = {
    ...FILES,
    "academy/facilities/endpoints.ts": UNGATED + endpoint("facilitiesList", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.match(f[0].message, /bookingList.*bookings/);
});

test("must fail: an ungated endpoint appended next to gated ones in facilities/endpoints.ts", () => {
  const before = FILES["academy/facilities/endpoints.ts"];
  const files = {
    ...FILES,
    "academy/facilities/endpoints.ts": before + endpoint("bookingExport", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(f[0].path, "services/academy/facilities/endpoints.ts");
  assert.equal(f[0].line, before.split("\n").length);
  assert.match(f[0].message, /`bookingExport`/);
});

test("must fail: a new file under people/trials with an ungated endpoint", () => {
  const files = {
    ...FILES,
    "academy/people/trials/trial-notes.ts": endpoint("trialNotes", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(f[0].path, "services/academy/people/trials/trial-notes.ts");
  assert.match(f[0].message, /`trialNotes` in module `trials`/);
});

test("must fail: a new file under coaching/studio with an ungated endpoint", () => {
  const files = {
    ...FILES,
    "coaching/studio/whiteboards.ts":
      endpoint("whiteboard", gateLine("studio")) + endpoint("whiteboardExport", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(f[0].path, "services/coaching/studio/whiteboards.ts");
  assert.match(f[0].message, /`whiteboardExport` in module `studio`/);
});

test("must fail: an open-on-purpose entry without a one-line reason", () => {
  for (const reason of ["", "   ", "two\nlines", null, 7]) {
    const f = run({ gates: withRow("studio", { open: { studioLineups: reason } }) });
    assert.deepEqual(rules(f), ["open-without-reason"], JSON.stringify(reason));
    assert.match(f[0].message, /studioLineups/);
  }
});

test("must fail: an open-on-purpose entry naming an endpoint that does not exist", () => {
  const open = { studioLineups: "The schedule reads it.", studioGhost: "Nothing has this name." };
  const f = run({ gates: withRow("studio", { open }) });
  assert.deepEqual(rules(f), ["open-unknown-endpoint"]);
  assert.match(f[0].message, /studioGhost/);
  // an endpoint of another row's paths is not this row's to open
  const elsewhere = { studioLineups: "The schedule reads it.", trialList: "Not a studio one." };
  assert.deepEqual(rules(run({ gates: withRow("studio", { open: elsewhere }) })), [
    "open-unknown-endpoint",
  ]);
});

test("must fail: an open-on-purpose entry for an endpoint that calls the gate", () => {
  const open = { studioLineups: "The schedule reads it.", boards: "Says open, but is gated." };
  assert.deepEqual(rules(run({ gates: withRow("studio", { open }) })), ["open-but-gated"]);
});

test("a declared helper gates the endpoints that call it; a helper without the gate does not", () => {
  // without `calls`, the endpoint that only calls the helper is ungated (once for each row that
  // lists its file), and the helper's gate call sits in no listed path
  assert.deepEqual(rules(run({ gates: withRow("payments", { calls: undefined }) })), [
    "endpoint-not-gated",
    "endpoint-not-gated",
    "gate-call-unmapped",
  ]);
  // the helper loses its gate call
  const files = {
    ...FILES,
    "money/commerce/shared.ts": PAYMENTS_CALLER.replace(/ {2}await moneyGate[^\n]*\n/, ""),
  };
  assert.deepEqual(rules(run({ files })), [
    "endpoint-not-gated",
    "endpoint-not-gated",
    "helper-not-gated",
  ]);
  // a local function of the same name, without the gate, in a file that does not import it
  const local = {
    ...FILES,
    "money/commerce/api-admin.ts":
      "async function paymentsCaller() {\n  return tenantCaller();\n}\n\n" +
      endpoint("orders", "      await paymentsCaller();") +
      endpoint("pnl", gateLine("financeOps")),
  };
  assert.deepEqual(rules(run({ files: local })), ["endpoint-not-gated", "endpoint-not-gated"]);
  // a name that is not a function name is refused (and gates nothing)
  assert.deepEqual(rules(run({ gates: withRow("payments", { calls: ["payments caller"] }) })), [
    "endpoint-not-gated",
    "endpoint-not-gated",
    "gate-call-unmapped",
    "row-invalid",
  ]);
});

test("one file, two modules: an endpoint another row gates is that module's", () => {
  // `pnl` (financeOps) is not ungated for payments, nor `orders` (payments) for financeOps
  assert.deepEqual(run(), []);
  // ...unless the other row no longer lists the file
  const gates = withRow("financeOps", { paths: ["money/commerce/shared.ts"] });
  assert.deepEqual(
    rules(run({ gates })).filter((r) => r === "endpoint-not-gated"),
    ["endpoint-not-gated"],
  );
});

test("must fail: a server path where every endpoint is open or another module's (stale)", () => {
  const files = { ...FILES, "academy/facilities/spaces.ts": endpoint("spaces", "") };
  const gates = withRow("bookings", {
    paths: ["academy/facilities/endpoints.ts", "academy/facilities/spaces.ts"],
    open: { facilitiesList: "Spaces.", spaces: "Spaces: the facilities module." },
  });
  assert.deepEqual(rules(run({ files, gates })), ["path-not-gated"]);
});

test("must fail: a new module shipped off without a row, or marked on-everywhere", () => {
  const flags = FLAGS.replace(
    "} as const",
    '  newThing: { label: "New", pilot: false },\n} as const',
  );
  assert.deepEqual(rules(run({ flags })), ["module-without-row"]);
  assert.deepEqual(
    rules(run({ flags, gates: { ...GATES, newThing: { gate: "on-everywhere" } } })),
    ["shipped-off-ungated"],
  );
  // staging: false is shipping off too (and its gate call then sits in no listed path)
  assert.deepEqual(rules(run({ gates: { ...GATES, globalIds: { gate: "on-everywhere" } } })), [
    "gate-call-unmapped",
    "shipped-off-ungated",
  ]);
});

test("must fail: a row for no module, a missing path, a stale path", () => {
  assert.deepEqual(rules(run({ gates: { ...GATES, ghost: { gate: "on-everywhere" } } })), [
    "row-without-module",
  ]);
  assert.deepEqual(
    rules(
      run({
        gates: { ...GATES, coaches: { gate: "none", paths: ["academy/nowhere.ts"], reason: "x" } },
      }),
    ),
    ["path-missing"],
  );
  assert.deepEqual(
    rules(
      run({
        gates: withRow("bookings", {
          paths: ["academy/facilities/endpoints.ts", "academy/staff/coaches.ts"],
        }),
      }),
    ),
    ["path-without-endpoints"],
  );
  assert.deepEqual(rules(run({ gates: withRow("bookings", { open: ["facilitiesList"] }) })), [
    "endpoint-not-gated",
    "row-invalid",
  ]);
});

test("must fail: a module declared without endpoints that has some", () => {
  const files = { ...FILES, "academy/staff/coaches.ts": endpoint("coachList", "") };
  assert.deepEqual(rules(run({ files })), ["path-has-endpoints"]);
});

test("must fail: an own gate whose flag read or calls are gone", () => {
  const noRead = {
    ...FILES,
    "comms/messaging/gate.ts": "export async function gatedCaller() {}\n",
  };
  assert.deepEqual(rules(run({ files: noRead })), ["flag-not-read"]);
  const noCall = { ...FILES, "comms/messaging/api.ts": endpoint("inbox", "") };
  assert.deepEqual(rules(run({ files: noCall })), ["path-not-gated"]);
});

test("must fail: a gate call in a path its module's row does not list", () => {
  const files = {
    ...FILES,
    "academy/staff/roster.ts": endpoint("roster", gateLine("bookings")),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["gate-call-unmapped"]);
  assert.equal(f[0].path, "services/academy/staff/roster.ts");
  assert.equal(f[0].line, 6);
});

// ---- the repository ---------------------------------------------------------------------------
test("the repository's map names every module of flags.ts, in a known kind", async () => {
  if (!existsSync(join(root, GATES_PATH))) return;
  const modules = parseModules(readFileSync(join(root, FLAGS_PATH), "utf8"));
  const findings = await checkFromDisk({ root });
  const shape = findings.filter((f) =>
    ["module-without-row", "row-without-module", "row-invalid", "path-missing"].includes(f.rule),
  );
  assert.deepEqual(shape, []);
  assert.ok(modules.length > 40);
});

test("must pass: the repository's tree, every exposed endpoint of every gated path", async () => {
  if (!existsSync(join(root, GATES_PATH))) return;
  assert.deepEqual(
    (await checkFromDisk({ root })).map((f) => `${f.rule}: ${f.path}:${f.line ?? ""}`),
    [],
  );
});
