// node --test packages/academorix/cli/__tests__/check/module-gates.test.mjs  (part of pnpm academorix test check)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  BASELINE_PATH,
  FLAGS_PATH,
  GATES_PATH,
  baselineEntries,
  callsFunction,
  checkFromDisk,
  checkModuleGates,
  definitions,
  exposedEndpoints,
  gateCalls,
  moneyEndpointsOutsideRows,
  parseModules,
  readServiceFiles,
  readsFlag,
} from "../../src/core/scripts/check/module-gates.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

// ---- fixtures, in memory -------------------------------------------------------------------
const FLAGS = `import x from "y";
export const MODULE_FLAGS = {
  // --- academy ---
  structure: { label: "Structure", pilot: true, tenantOverridable: false },
  bookings: {
    label: "Bookings",
    pilot: false,
    note: "off",
  },
  globalIds: { label: "Global", pilot: true, staging: false },
  coaches: {
    label: "Coaches",
    pilot: true,
    tenantOverridable: false,
    note: "same source as staff.",
  },
  trials: { label: "Trials", pilot: false },
  studio: { label: "Studio", pilot: false },
  payments: { label: "Payments", pilot: false },
  financeOps: { label: "Finance ops", pilot: false },
  messages: { label: "Messages", pilot: false },
} as const satisfies Record<string, ModuleFlag>;

const MODULE_FLAG_DEFINITIONS = Object.fromEntries(
  MODULE_KEYS.map((k) => {
    const m: ModuleFlag = MODULE_FLAGS[k];
    const def: FlagDefinition<"boolean"> = {
      label: m.label,
      // packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs reads these two lines (ACA-2583 D2 (b)).
      tenantOverridable: m.tenantOverridable ?? true,
      userOverridable: false,
    };
    return [k, def];
  }),
);

const after = 1;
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
  "venue/facilities/src/modules/facilities/actions/endpoints.action.ts":
    GATED + endpoint("facilitiesList", "") + internal("bookingSweep"),
  "academorix/people/src/modules/trials/actions/trials.action.ts": endpoint(
    "trialList",
    gateLine("trials"),
  ),
  "studio/studio/src/modules/boards/actions/boards.action.ts":
    endpoint("boards", gateLine("studio")) + endpoint("studioLineups", ""),
  "id/person-registry/src/modules/person_registry/actions/api.action.ts": endpoint(
    "links",
    gateLine("globalIds"),
  ),
  // `paymentsCaller` is defined outside the payments paths: its gate call is mapped by `calls`
  "pay/commerce/src/modules/commerce/services/shared.service.ts": PAYMENTS_CALLER,
  // one file, two modules: each endpoint is the module's that gates it
  "pay/commerce/src/modules/commerce/actions/api-admin.action.ts":
    'import { paymentsCaller } from "./shared";\n\n' +
    endpoint("orders", "      await paymentsCaller();") +
    endpoint("pnl", gateLine("financeOps")),
  "academorix/messaging/src/modules/messaging/functions/gate.function.ts": `export async function gatedCaller() {
  const r = await config.moduleFlag({ key: "messages" }, undefined);
  return r;
}
`,
  "academorix/messaging/src/modules/messaging/actions/api.action.ts": endpoint(
    "inbox",
    "      await gatedCaller();",
  ),
  "academy/staff/coaches.ts": internal("coachSync"),
  // a file outside every gated path whose one endpoint stays open on purpose (financeOps' openPaths)
  "pay/finance/src/modules/reporting/actions/overview.action.ts": endpoint("overview", ""),
  // a core module (on everywhere, no academy override): its gate takes the default in an outage
  "academy/structure/api.ts": endpoint("tree", gateLine("structure")),
};

const GATES = {
  structure: { gate: "server", paths: ["academy/structure/api.ts"], core: "The academy tree." },
  bookings: {
    gate: "server",
    paths: ["venue/facilities/src/modules/facilities/actions/endpoints.action.ts"],
    open: { facilitiesList: "Spaces: the facilities module." },
  },
  globalIds: { gate: "server", paths: ["id/person-registry"] },
  coaches: {
    gate: "none",
    paths: ["academy/staff/coaches.ts"],
    reason: "the staff module's",
    servedBy: ["structure"],
  },
  trials: { gate: "server", paths: ["academorix/people/src/modules/trials"] },
  studio: {
    gate: "server",
    paths: ["studio/studio"],
    open: { studioLineups: "The schedule's matches view reads it." },
  },
  payments: {
    gate: "server",
    paths: ["pay/commerce/src/modules/commerce/actions/api-admin.action.ts"],
    calls: ["paymentsCaller"],
  },
  financeOps: {
    gate: "server",
    paths: ["pay/commerce/src/modules/commerce/actions/api-admin.action.ts"],
    openPaths: ["pay/finance/src/modules/reporting/actions/overview.action.ts"],
    open: { overview: "The Reports page reads it." },
  },
  messages: {
    gate: "own",
    paths: ["academorix/messaging"],
    reads: "academorix/messaging/src/modules/messaging/functions/gate.function.ts",
    calls: ["gatedCaller"],
  },
};

/** The fixture's money baseline: every money endpoint of FILES sits in a row's file. */
const BASELINE = { endpoints: [] };

const run = ({ flags = FLAGS, gates = GATES, files = FILES, baseline = BASELINE } = {}) => {
  const list = Object.entries(files).map(([path, text]) => ({ path, text }));
  const dirs = new Set(
    list.flatMap((f) => f.path.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"))),
  );
  return checkModuleGates({
    modules: parseModules(flags),
    gates,
    files: list,
    exists: (p) => dirs.has(p),
    baseline,
  });
};
const rules = (findings) => findings.map((f) => f.rule).sort();
/** A row of GATES with some fields replaced. */
const withRow = (key, patch) => ({ ...GATES, [key]: { ...GATES[key], ...patch } });

// ---- parsing ---------------------------------------------------------------------------------
test("parseModules reads every module with its pilot, staging and override defaults", () => {
  assert.deepEqual(
    parseModules(FLAGS).map(({ key, pilot, staging, tenantOverridable, userOverridable }) => [
      key,
      pilot,
      staging,
      tenantOverridable,
      userOverridable,
    ]),
    [
      ["structure", true, true, false, false],
      ["bookings", false, true, true, false],
      ["globalIds", true, false, true, false],
      ["coaches", true, true, false, false],
      ["trials", false, true, true, false],
      ["studio", false, true, true, false],
      ["payments", false, true, true, false],
      ["financeOps", false, true, true, false],
      ["messages", false, true, true, false],
    ],
  );
  assert.throws(() => parseModules("export const OTHER = {};\n"), /MODULE_FLAGS/);
  assert.throws(
    () => parseModules('export const MODULE_FLAGS = {\n  a: { label: "A" },\n};\n'),
    /no pilot/,
  );
});

test("must fail: parseModules refuses a generator that derives the overrides another way", () => {
  const generator = [
    ["tenantOverridable: m.tenantOverridable ?? true,", "tenantOverridable: true,"],
    ["userOverridable: false,", "userOverridable: m.userOverridable ?? false,"],
    ["const MODULE_FLAG_DEFINITIONS =", "const MODULE_FLAG_CATALOGUE ="],
  ];
  for (const [from, to] of generator) {
    assert.ok(FLAGS.includes(from), from);
    assert.throws(() => parseModules(FLAGS.replace(from, to)), /MODULE_FLAG_DEFINITIONS must say/);
  }
});

test("must fail: the words in a note or a trailing comment are not the field (syntax tree, not text)", () => {
  // CTO ruling 3 (28 Nov 2026): `tenantOverridable: false` counts only as the entry's own field
  const inNote = FLAGS.replace(
    'structure: { label: "Structure", pilot: true, tenantOverridable: false },',
    'structure: { label: "Structure", pilot: true, note: "tenantOverridable: false" },',
  );
  const inComment = FLAGS.replace(
    'structure: { label: "Structure", pilot: true, tenantOverridable: false },',
    'structure: { label: "Structure", pilot: true }, // tenantOverridable: false',
  );
  const inBlockComment = FLAGS.replace(
    'structure: { label: "Structure", pilot: true, tenantOverridable: false },',
    'structure: { label: "Structure", pilot: true /* tenantOverridable: false */ },',
  );
  for (const flags of [inNote, inComment, inBlockComment]) {
    assert.notEqual(flags, FLAGS);
    const structure = parseModules(flags).find((m) => m.key === "structure");
    assert.equal(structure.tenantOverridable, true);
    // a core module must refuse the academy override: the words alone don't make it so
    assert.deepEqual(rules(run({ flags })), ["core-invalid"]);
  }
  // `staging: false` and `pilot` in a note are not the fields either
  const stagingNote = FLAGS.replace(
    'globalIds: { label: "Global", pilot: true, staging: false },',
    'globalIds: { label: "Global", pilot: true, note: "staging: false" },',
  );
  assert.equal(parseModules(stagingNote).find((m) => m.key === "globalIds").staging, true);
  assert.throws(
    () =>
      parseModules(
        FLAGS.replace(
          'trials: { label: "Trials", pilot: false },',
          'trials: { label: "pilot: false" },',
        ),
      ),
    /no pilot/,
  );
  // a value that is not a literal can't be read, so it is refused rather than guessed
  assert.throws(
    () =>
      parseModules(
        FLAGS.replace(
          'structure: { label: "Structure", pilot: true, tenantOverridable: false },',
          'structure: { label: "Structure", pilot: true, tenantOverridable: NO },',
        ),
      ),
    /tenantOverridable: true \| false/,
  );
  // the generator's two lines named only in a comment do not count
  const generatorInComment = FLAGS.replace(
    "      tenantOverridable: m.tenantOverridable ?? true,\n",
    "      // tenantOverridable: m.tenantOverridable ?? true,\n      tenantOverridable: true,\n",
  );
  assert.notEqual(generatorInComment, FLAGS);
  assert.throws(() => parseModules(generatorInComment), /MODULE_FLAG_DEFINITIONS must say/);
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
    exposedEndpoints(
      FILES["venue/facilities/src/modules/facilities/actions/endpoints.action.ts"],
    ).map((e) => e.name),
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
  assert.equal(
    readsFlag(
      FILES["academorix/messaging/src/modules/messaging/functions/gate.function.ts"],
      "messages",
    ),
    true,
  );
  assert.equal(
    readsFlag(
      FILES["academorix/messaging/src/modules/messaging/functions/gate.function.ts"],
      "community",
    ),
    false,
  );
});

// ---- the check ---------------------------------------------------------------------------------
test("a complete, gated map has no finding", () => {
  assert.deepEqual(run(), []);
});

test("must fail: a module flag whose service has no server gate call (a client-only gate)", () => {
  const files = {
    ...FILES,
    "venue/facilities/src/modules/facilities/actions/endpoints.action.ts":
      UNGATED + endpoint("facilitiesList", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.match(f[0].message, /bookingList.*bookings/);
});

test("must fail: an ungated endpoint appended next to gated ones in facilities/endpoints.ts", () => {
  const before = FILES["venue/facilities/src/modules/facilities/actions/endpoints.action.ts"];
  const files = {
    ...FILES,
    "venue/facilities/src/modules/facilities/actions/endpoints.action.ts":
      before + endpoint("bookingExport", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(
    f[0].path,
    "services/venue/facilities/src/modules/facilities/actions/endpoints.action.ts",
  );
  assert.equal(f[0].line, before.split("\n").length);
  assert.match(f[0].message, /`bookingExport`/);
});

test("must fail: a new file under people/trials with an ungated endpoint", () => {
  const files = {
    ...FILES,
    "academorix/people/src/modules/trials/actions/trial-notes.ts": endpoint("trialNotes", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(f[0].path, "services/academorix/people/src/modules/trials/actions/trial-notes.ts");
  assert.match(f[0].message, /`trialNotes` in module `trials`/);
});

test("must fail: a new file under studio/studio with an ungated endpoint", () => {
  const files = {
    ...FILES,
    "studio/studio/whiteboards.ts":
      endpoint("whiteboard", gateLine("studio")) + endpoint("whiteboardExport", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(f[0].path, "services/studio/studio/whiteboards.ts");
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
    "pay/commerce/src/modules/commerce/services/shared.service.ts": PAYMENTS_CALLER.replace(
      / {2}await moneyGate[^\n]*\n/,
      "",
    ),
  };
  assert.deepEqual(rules(run({ files })), [
    "endpoint-not-gated",
    "endpoint-not-gated",
    "helper-not-gated",
  ]);
  // a local function of the same name, without the gate, in a file that does not import it
  const local = {
    ...FILES,
    "pay/commerce/src/modules/commerce/actions/api-admin.action.ts":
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
  const gates = withRow("financeOps", {
    paths: ["pay/commerce/src/modules/commerce/services/shared.service.ts"],
  });
  assert.deepEqual(
    rules(run({ gates })).filter((r) => r === "endpoint-not-gated"),
    ["endpoint-not-gated"],
  );
});

test("must fail: a server path where every endpoint is open or another module's (stale)", () => {
  const files = { ...FILES, "venue/facilities/spaces.ts": endpoint("spaces", "") };
  const gates = withRow("bookings", {
    paths: [
      "venue/facilities/src/modules/facilities/actions/endpoints.action.ts",
      "venue/facilities/spaces.ts",
    ],
    open: { facilitiesList: "Spaces.", spaces: "Spaces: the facilities module." },
  });
  assert.deepEqual(rules(run({ files, gates })), ["path-not-gated"]);
});

test("must fail: a new module without a row, or marked on-everywhere (the retired kind)", () => {
  const flags = FLAGS.replace(
    "} as const",
    '  newThing: { label: "New", pilot: false },\n} as const',
  );
  assert.deepEqual(rules(run({ flags })), ["module-without-row"]);
  // CTO ruling D2 (a), ACA-2630: there is no fourth kind, on or off, overridable or not
  const f = run({ flags, gates: { ...GATES, newThing: { gate: "on-everywhere" } } });
  assert.deepEqual(rules(f), ["row-invalid"]);
  assert.match(f[0].message, /on-everywhere, a kind retired.*ACA-2630/);
  // a module on everywhere that refuses every override is refused the old kind just the same
  const everywhere = run({ gates: { ...GATES, structure: { gate: "on-everywhere" } } });
  assert.deepEqual(rules(everywhere), ["gate-call-unmapped", "none-invalid", "row-invalid"]);
  // (its gate call sits in no listed path, and coaches is then served by no gated module)
  assert.deepEqual(rules(run({ gates: { ...GATES, globalIds: { gate: "on-everywhere" } } })), [
    "gate-call-unmapped",
    "row-invalid",
  ]);
});

test("must fail: a core row for a module an academy can switch off, or that ships off", () => {
  // core = the gate takes the catalogue default (on) in a config outage: only for a module on
  // everywhere whose flag config refuses the academy override
  const flags = FLAGS.replace(
    'structure: { label: "Structure", pilot: true, tenantOverridable: false },',
    'structure: { label: "Structure", pilot: true },',
  );
  assert.notEqual(flags, FLAGS);
  const f = run({ flags });
  assert.deepEqual(rules(f), ["core-invalid"]);
  assert.equal(f[0].path, FLAGS_PATH);
  assert.match(f[0].message, /`structure` is `core`.*academy override/);
  // `tenantOverridable: true` said out loud is the same
  const explicit = flags.replace(
    'structure: { label: "Structure", pilot: true },',
    'structure: { label: "Structure", pilot: true, tenantOverridable: true },',
  );
  assert.deepEqual(rules(run({ flags: explicit })), ["core-invalid"]);
  // shipped off in production or in staging
  for (const off of [
    'structure: { label: "Structure", pilot: false, tenantOverridable: false },',
    'structure: { label: "Structure", pilot: true, staging: false, tenantOverridable: false },',
  ]) {
    const shipped = FLAGS.replace(
      'structure: { label: "Structure", pilot: true, tenantOverridable: false },',
      off,
    );
    assert.match(run({ flags: shipped })[0].message, /ships off/);
  }
  // a core reason must be one line, and only a server row takes one
  for (const core of ["", "   ", "two\nlines", 7])
    assert.deepEqual(rules(run({ gates: withRow("structure", { core }) })), ["core-invalid"]);
  assert.deepEqual(rules(run({ gates: withRow("messages", { core: "Messaging." }) })), [
    "core-invalid",
  ]);
  // without core the row is a plain server row (it fails closed), still valid
  assert.deepEqual(run({ gates: withRow("structure", { core: undefined }) }), []);
});

test("must fail: a none module whose flag takes a tenant override, or without its justification", () => {
  // a module without endpoints of its own (`none`) must refuse the academy override
  const none = FLAGS.replace("    tenantOverridable: false,\n    note:", "    note:");
  assert.notEqual(none, FLAGS);
  const f = run({ flags: none });
  assert.deepEqual(rules(f), ["overridable-without-gate"]);
  assert.match(f[0].message, /`coaches` has no endpoint of its own \(none\).*tenant override/);
  // a gated module may take the override (an operator turns it on for one academy)
  assert.deepEqual(
    run().filter((x) => x.rule === "overridable-without-gate"),
    [],
  );
  // a reason in one line, and the gated modules that serve its screens
  for (const reason of ["", " ", "a\nb", undefined])
    assert.deepEqual(rules(run({ gates: withRow("coaches", { reason }) })), ["none-invalid"]);
  for (const servedBy of [undefined, [], ["coaches"], ["ghost"], "structure"])
    assert.deepEqual(
      rules(run({ gates: withRow("coaches", { servedBy }) })),
      ["none-invalid"],
      JSON.stringify(servedBy),
    );
  // served by another none module is no justification
  const twoNone = {
    ...GATES,
    structure: { gate: "none", paths: [], reason: "x", servedBy: ["coaches"] },
  };
  assert.ok(rules(run({ gates: twoNone })).includes("none-invalid"));
  // no path at all is fine for a none module (nothing of its own on the server)
  assert.deepEqual(run({ gates: withRow("coaches", { paths: [] }) }), []);
});

test("openPaths: every endpoint there is named open; a new one fails until it is", () => {
  // the fixture's overview.ts is fine: its one endpoint is named in financeOps' open
  assert.deepEqual(run(), []);
  const files = {
    ...FILES,
    "pay/finance/src/modules/reporting/actions/overview.action.ts":
      endpoint("overview", "") + endpoint("overviewExport", ""),
  };
  const f = run({ files });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(f[0].path, "services/pay/finance/src/modules/reporting/actions/overview.action.ts");
  assert.match(f[0].message, /`overviewExport` in module `financeOps`'s openPaths/);
  // without its open entry the one endpoint fails too
  assert.deepEqual(rules(run({ gates: withRow("financeOps", { open: {} }) })), [
    "endpoint-not-gated",
  ]);
  // gating it means moving the file to `paths` (and dropping the entry)
  const gated = {
    ...FILES,
    "pay/finance/src/modules/reporting/actions/overview.action.ts": endpoint(
      "overview",
      gateLine("financeOps"),
    ),
  };
  assert.deepEqual(rules(run({ files: gated })), ["gate-call-unmapped", "open-but-gated"]);
});

test("must fail: an openPaths entry that is missing, stale, malformed or also a path", () => {
  // (the overview then sits in no row's file: a money endpoint outside the baseline too)
  assert.deepEqual(
    rules(run({ gates: withRow("financeOps", { openPaths: ["pay/finance/nowhere.ts"] }) })),
    ["money-endpoint-unlisted", "open-unknown-endpoint", "path-missing"],
  );
  assert.deepEqual(
    rules(
      run({
        gates: withRow("financeOps", { openPaths: ["academy/staff/coaches.ts"], open: {} }),
      }),
    ),
    ["money-endpoint-unlisted", "path-without-endpoints"],
  );
  assert.deepEqual(rules(run({ gates: withRow("financeOps", { openPaths: "overview" }) })), [
    "money-endpoint-unlisted",
    "open-unknown-endpoint",
    "row-invalid",
  ]);
  assert.deepEqual(
    rules(
      run({
        gates: withRow("financeOps", {
          openPaths: [
            "pay/finance/src/modules/reporting/actions/overview.action.ts",
            "pay/commerce/src/modules/commerce/actions/api-admin.action.ts",
          ],
        }),
      }),
    ),
    ["row-invalid"],
  );
});

test("must fail: a row for no module, a missing path, a stale path", () => {
  assert.deepEqual(rules(run({ gates: { ...GATES, ghost: { gate: "on-everywhere" } } })), [
    "row-without-module",
  ]);
  assert.deepEqual(
    rules(
      run({
        gates: {
          ...GATES,
          coaches: {
            gate: "none",
            paths: ["academy/nowhere.ts"],
            reason: "x",
            servedBy: ["structure"],
          },
        },
      }),
    ),
    ["path-missing"],
  );
  assert.deepEqual(
    rules(
      run({
        gates: withRow("bookings", {
          paths: [
            "venue/facilities/src/modules/facilities/actions/endpoints.action.ts",
            "academy/staff/coaches.ts",
          ],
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
    "academorix/messaging/src/modules/messaging/functions/gate.function.ts":
      "export async function gatedCaller() {}\n",
  };
  assert.deepEqual(rules(run({ files: noRead })), ["flag-not-read"]);
  const noCall = {
    ...FILES,
    "academorix/messaging/src/modules/messaging/actions/api.action.ts": endpoint("inbox", ""),
  };
  assert.deepEqual(rules(run({ files: noCall })), ["endpoint-not-gated", "path-not-gated"]);
});

test("must fail: an own gate checked per endpoint (ACA-2630), a new ungated one included", () => {
  // appended next to a gated endpoint in the same file
  const appended = {
    ...FILES,
    "academorix/messaging/src/modules/messaging/actions/api.action.ts":
      endpoint("inbox", "      await gatedCaller();") + endpoint("threadExport", ""),
  };
  const f = run({ files: appended });
  assert.deepEqual(rules(f), ["endpoint-not-gated"]);
  assert.equal(
    f[0].path,
    "services/academorix/messaging/src/modules/messaging/actions/api.action.ts",
  );
  assert.match(f[0].message, /`threadExport` in module `messages`'s paths.*gatedCaller/);
  // ...or in a new file under the row's directory
  const newFile = {
    ...FILES,
    "academorix/messaging/src/modules/messaging/actions/reports.action.ts": endpoint(
      "reportThread",
      "",
    ),
  };
  assert.deepEqual(rules(run({ files: newFile })), ["endpoint-not-gated"]);
  // named open with a one-line reason, it passes
  const open = { threadExport: "The member's own export: a privacy right." };
  assert.deepEqual(run({ files: appended, gates: withRow("messages", { open }) }), []);
  // the own row's open entries are held to the same rules as a server row's
  assert.deepEqual(
    rules(run({ files: appended, gates: withRow("messages", { open: { threadExport: "" } }) })),
    ["open-without-reason"],
  );
  assert.deepEqual(
    rules(run({ gates: withRow("messages", { open: { ghost: "Nothing has this name." } }) })),
    ["open-unknown-endpoint"],
  );
  assert.deepEqual(
    rules(run({ gates: withRow("messages", { open: { inbox: "Says open, but is gated." } }) })),
    ["open-but-gated"],
  );
  assert.deepEqual(rules(run({ gates: withRow("messages", { open: ["inbox"] }) })), [
    "row-invalid",
  ]);
});

test("an own gate's helper passes only when it starts with a gated call (fixed point)", () => {
  const helper = (body) => `async function threadFlag() {\n${body}  return 1;\n}\n\n`;
  const files = (body) => ({
    ...FILES,
    "academorix/messaging/src/modules/messaging/actions/api.action.ts":
      helper(body) +
      endpoint("inbox", "      await gatedCaller();") +
      endpoint("pin", "      await threadFlag();"),
  });
  const gates = withRow("messages", { calls: ["gatedCaller", "threadFlag"] });
  assert.deepEqual(run({ files: files("  await gatedCaller();\n"), gates }), []);
  // the helper does not call the gate: it gates nothing, and the endpoint that uses it is ungated
  assert.deepEqual(rules(run({ files: files(""), gates })), [
    "endpoint-not-gated",
    "helper-not-gated",
  ]);
  // not listed in calls: the endpoint that only calls it is ungated
  assert.deepEqual(rules(run({ files: files("  await gatedCaller();\n") })), [
    "endpoint-not-gated",
  ]);
  // a name defined nowhere
  assert.deepEqual(
    rules(run({ gates: withRow("messages", { calls: ["gatedCaller", "ghostFn"] }) })),
    ["helper-not-gated"],
  );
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

// ---- the money catch-all (CTO ruling 6) ------------------------------------------------------
/** FILES plus money files outside every row, and the baseline that lists them. */
const MONEY_FILES = {
  ...FILES,
  "pay/commerce/src/modules/billing/actions/api-billing.action.ts":
    endpoint("adminInvoices", "") + internal("invoiceSweep"),
  "pay/finance/src/modules/staff_file/actions/staff-file.action.ts": endpoint("staffFile", ""),
};
const MONEY_BASELINE = {
  endpoints: [
    "pay/commerce/src/modules/billing/actions/api-billing.action.ts#adminInvoices",
    "pay/finance/src/modules/staff_file/actions/staff-file.action.ts#staffFile",
  ],
};

test("the money baseline lists today's money endpoints outside every row, and they pass", () => {
  const list = Object.entries(MONEY_FILES).map(([path, text]) => ({ path, text }));
  assert.deepEqual(
    moneyEndpointsOutsideRows({ gates: GATES, files: list }),
    MONEY_BASELINE.endpoints,
  );
  assert.deepEqual(run({ files: MONEY_FILES, baseline: MONEY_BASELINE }), []);
});

test("must fail: a new exposed money endpoint in a new file under pay/commerce or pay/finance", () => {
  for (const file of ["pay/commerce/zz-new.ts", "pay/finance/zz-new.ts"]) {
    const files = { ...MONEY_FILES, [file]: endpoint("brandNewMoney", "") };
    const f = run({ files, baseline: MONEY_BASELINE });
    assert.deepEqual(rules(f), ["money-endpoint-unlisted"], file);
    assert.equal(f[0].path, `services/${file}`);
    assert.equal(f[0].line, 1);
    assert.match(f[0].message, /`brandNewMoney`/);
  }
  // ...and next to a baseline endpoint in an existing file (the baseline names endpoints, not files)
  const files = {
    ...MONEY_FILES,
    "pay/commerce/src/modules/billing/actions/api-billing.action.ts":
      MONEY_FILES["pay/commerce/src/modules/billing/actions/api-billing.action.ts"] +
      endpoint("adminInvoicesExport", ""),
  };
  assert.deepEqual(rules(run({ files, baseline: MONEY_BASELINE })), ["money-endpoint-unlisted"]);
  // an internal endpoint is not exposed, so it needs no entry
  const quiet = { ...MONEY_FILES, "pay/finance/zz-new.ts": internal("financeSweep") };
  assert.deepEqual(run({ files: quiet, baseline: MONEY_BASELINE }), []);
});

test("must fail: a stale, missing or malformed money baseline", () => {
  // an endpoint removed (or gated in a row's file) leaves its entry stale: the list only shrinks
  const removed = {
    ...MONEY_FILES,
    "pay/finance/src/modules/staff_file/actions/staff-file.action.ts": internal("staffSync"),
  };
  const f = run({ files: removed, baseline: MONEY_BASELINE });
  assert.deepEqual(rules(f), ["money-baseline-stale"]);
  assert.equal(f[0].path, BASELINE_PATH);
  for (const baseline of [null, {}, { endpoints: "all" }, { endpoints: ["academy/x.ts#y"] }])
    assert.deepEqual(
      rules(run({ baseline })).filter((r) => r.startsWith("money-")),
      ["money-baseline-invalid"],
      JSON.stringify(baseline),
    );
  assert.equal(
    baselineEntries({
      endpoints: [
        "pay/finance/src/modules/reporting/actions/journal.action.ts#exportLedgerJournal",
      ],
    }).length,
    1,
  );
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

/**
 * The real rows and the real tree, and `added(path, text)`: the findings the tree with `text`
 * appended to `path` (or added as a new file) has beyond the tree's own. A must-fail plant test
 * asserts only what its plant adds; the tree's own findings are the "must pass" test's (ACA-2958:
 * development 35ac9f5f30 and Window B carry the same 67), so a dirty tree can neither mask a plant
 * nor turn these tests red on its own. No row, path or baseline is changed here.
 *
 * @returns {Promise<{ gates: Record<string, any>, added: (path: string, text: string) => any[] }>}
 */
async function plantOnTree() {
  const { MODULE_SERVER_GATES: gates } = await import(pathToFileURL(join(root, GATES_PATH)).href);
  const modules = parseModules(readFileSync(join(root, FLAGS_PATH), "utf8"));
  const baseline = JSON.parse(readFileSync(join(root, BASELINE_PATH), "utf8"));
  const tree = readServiceFiles(root);
  const exists = (p) => existsSync(join(root, "services", p));
  const id = (f) => `${f.rule}|${f.path}|${f.message}`;
  const own = new Set(checkModuleGates({ modules, gates, files: tree, exists, baseline }).map(id));
  const added = (path, text) => {
    const has = tree.some((f) => f.path === path);
    const files = has
      ? tree.map((f) => (f.path === path ? { path, text: f.text + "\n" + text } : f))
      : [...tree, { path, text }];
    return checkModuleGates({ modules, gates, files, exists, baseline }).filter(
      (f) => !own.has(id(f)),
    );
  };
  return { gates, added };
}

test("must fail: a new file under care/medical with an ungated exposed endpoint (both rows)", async () => {
  const { gates, added } = await plantOnTree();
  assert.deepEqual(gates.medical.paths, ["care/medical"]);
  assert.deepEqual(gates.medicalRecords.paths, ["care/medical"]);
  const check = (text) => added("care/medical/zz-new.ts", text);
  const f = check(endpoint("medicalExport", ""));
  assert.deepEqual(rules(f), ["endpoint-not-gated", "endpoint-not-gated"]);
  for (const finding of f) assert.equal(finding.path, "services/care/medical/zz-new.ts");
  assert.deepEqual(f.map((x) => /in module `(\w+)`/.exec(x.message)?.[1]).sort(), [
    "medical",
    "medicalRecords",
  ]);
  // ...and gated as either module, it passes both rows
  assert.deepEqual(check(endpoint("medicalExport", gateLine("medical"))), []);
  assert.deepEqual(check(endpoint("medicalExport", gateLine("medicalRecords"))), []);
});

/**
 * Where a planted ungated endpoint lands on Window B's tree (ACA-2958), and the modules whose rows
 * must catch it. Written out from Window B's service homes, never read from flags.gates.ts: a row
 * still naming development's path (`academy/scheduling`, `care/safety/coach.ts`, ...) misses the
 * plant and the test fails.
 */
const PLANTED_AT_WB_PATHS = [
  ["academorix/scheduling/zz-new.ts", ["schedule"]],
  ["academorix/reports/zz-new.ts", ["reports"]],
  [
    "care/safety/src/modules/session_safety/actions/coach.action.ts",
    ["emergency", "incidents", "pickup", "raiseConcern"],
  ],
  [
    "platform/tenancy/src/modules/tenancy/actions/console.action.ts",
    ["regions", "seasons", "sports", "staff", "structure", "teams"],
  ],
  ["pay/commerce/src/modules/billing/actions/api-billing.action.ts", ["invoices", "memberships"]],
  ["academorix/people/src/modules/athletes/actions/athletes.action.ts", ["athletes"]],
  ["platform/notifications/src/modules/notifications/actions/api.action.ts", ["announcements"]],
  ["care/medical/zz-new.ts", ["medical", "medicalRecords"]],
  ["venue/facilities/zz-new.ts", ["facilities"]],
];

test("must fail: an ungated endpoint planted in a formerly on-everywhere module's paths (ACA-2630)", async () => {
  // only the findings the plant adds to the real tree's own count (see plantOnTree)
  const { added: check } = await plantOnTree();
  const modulesOf = (f) => f.map((x) => /in module `(\w+)`/.exec(x.message)?.[1]).sort();
  for (const [path, want] of PLANTED_AT_WB_PATHS) {
    const f = check(path, endpoint("plantedExport", ""));
    assert.deepEqual(
      f.map((x) => x.rule),
      want.map(() => "endpoint-not-gated"),
      path,
    );
    assert.deepEqual(modulesOf(f), want, path);
    for (const x of f) assert.equal(x.path, `services/${path}`, path);
    // gated as one of its modules, it passes every row that lists the file
    assert.deepEqual(check(path, endpoint("plantedExport", gateLine(want[0]))), [], path);
  }
});

test("must fail: an ungated endpoint planted at Window B's paths of a gated module is caught (ACA-2958)", async () => {
  // The real rows, the real tree, one planted endpoint. Only the findings the plant adds count: the
  // tree's own findings are the "must pass" test's (development 35ac9f5f30 has the same 67).
  const { MODULE_SERVER_GATES: gates } = await import(pathToFileURL(join(root, GATES_PATH)).href);
  const modules = parseModules(readFileSync(join(root, FLAGS_PATH), "utf8"));
  const baseline = JSON.parse(readFileSync(join(root, BASELINE_PATH), "utf8"));
  const tree = readServiceFiles(root);
  const exists = (p) => existsSync(join(root, "services", p));
  const id = (f) => `${f.rule}|${f.path}|${f.message}`;
  const known = new Set(
    checkModuleGates({ modules, gates, files: tree, exists, baseline }).map(id),
  );
  /** The findings the real tree with `text` appended to `path` (or added) adds to the tree's own. */
  const added = (path, text) => {
    const has = tree.some((f) => f.path === path);
    const files = has
      ? tree.map((f) => (f.path === path ? { path, text: f.text + "\n" + text } : f))
      : [...tree, { path, text }];
    return checkModuleGates({ modules, gates, files, exists, baseline }).filter(
      (f) => !known.has(id(f)),
    );
  };
  const modulesOf = (f) => f.map((x) => /in module `(\w+)`/.exec(x.message)?.[1]).sort();
  for (const [path, want] of PLANTED_AT_WB_PATHS) {
    const dir = path.split("/").slice(0, 2).join("/");
    assert.ok(exists(dir), `${dir} is a Window B service home`);
    const f = added(path, endpoint("plantedExport", ""));
    assert.deepEqual(
      f.map((x) => x.rule),
      want.map(() => "endpoint-not-gated"),
      path,
    );
    assert.deepEqual(modulesOf(f), want, path);
    for (const x of f) assert.equal(x.path, `services/${path}`, path);
    assert.match(f[0].message, /`plantedExport`/, path);
    // gated as one of its modules, it passes every row that lists the file
    assert.deepEqual(added(path, endpoint("plantedExport", gateLine(want[0]))), [], path);
  }
});

test("the repository: every module that refuses the academy override and ships on is core or none", async () => {
  const { MODULE_SERVER_GATES: gates } = await import(pathToFileURL(join(root, GATES_PATH)).href);
  const modules = parseModules(readFileSync(join(root, FLAGS_PATH), "utf8"));
  // the type-gated modules read tenancy, never config: no flag outage reaches them
  const typeGated = ["medical", "medicalRecords", "frontDesk"];
  for (const m of modules) {
    const row = gates[m.key];
    assert.ok(["server", "own", "none"].includes(row.gate), m.key);
    if (m.pilot && m.staging && !m.tenantOverridable && !typeGated.includes(m.key))
      assert.ok(
        (row.gate === "server" && typeof row.core === "string") || row.gate === "none",
        `${m.key} refuses the academy override: its row is core or none`,
      );
  }
});
