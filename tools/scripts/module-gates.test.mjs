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
const GATED = endpoint("bookingList", '      await gate.requireModule("bookings", a.tenantID);');
const UNGATED = endpoint(
  "bookingList",
  '      // requireModule("bookings", a.tenantID) is only named here',
);

const FILES = {
  "academy/facilities/endpoints.ts": GATED + internal("bookingSweep"),
  "platform/person-registry/api.ts": endpoint(
    "links",
    '      await gate.requireModule("globalIds", a.tenantID);',
  ),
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
  bookings: { gate: "server", paths: ["academy/facilities/endpoints.ts"] },
  globalIds: { gate: "server", paths: ["platform/person-registry"] },
  coaches: { gate: "none", paths: ["academy/staff/coaches.ts"], reason: "the staff module's" },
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

// ---- parsing ---------------------------------------------------------------------------------
test("parseModules reads every module with its pilot and staging defaults", () => {
  assert.deepEqual(
    parseModules(FLAGS).map(({ key, pilot, staging }) => [key, pilot, staging]),
    [
      ["structure", true, true],
      ["bookings", false, true],
      ["globalIds", true, false],
      ["coaches", true, true],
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

test("exposedEndpoints skips internal endpoints; gateCalls skips comments", () => {
  assert.deepEqual(
    exposedEndpoints(FILES["academy/facilities/endpoints.ts"]).map((e) => e.name),
    ["bookingList"],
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
  const files = { ...FILES, "academy/facilities/endpoints.ts": UNGATED };
  const f = run({ files });
  assert.deepEqual(rules(f), ["path-not-gated"]);
  assert.match(f[0].message, /bookings/);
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
        gates: {
          ...GATES,
          bookings: {
            gate: "server",
            paths: ["academy/facilities/endpoints.ts", "academy/staff/coaches.ts"],
          },
        },
      }),
    ),
    ["path-without-endpoints"],
  );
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
    "academy/staff/roster.ts": endpoint(
      "roster",
      '      await gate.requireModule("bookings", a.tenantID);',
    ),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["gate-call-unmapped"]);
  assert.equal(f[0].path, "services/academy/staff/roster.ts");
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
