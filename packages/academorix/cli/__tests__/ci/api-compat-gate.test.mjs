// node --test packages/academorix/cli/__tests__/ci/api-compat-gate.test.mjs  (deploy split w2, ACA-2928; CTO ~20:45Z 30 Nov 2026, FIG-88)
//
// The API-compatibility gate: may a front end (or an app build) go out against the backend an environment already
// serves? Proves, on small fixtures shaped like the generated client and apps/e2e/src/__tests__/api/inventory.json:
//   - a compatible front end is allowed (pure additions on the API side are fine);
//   - a new endpoint the front end calls is refused, named (method + path + service.endpoint);
//   - a changed response shape is refused, named with what differs;
//   - request changes (a new required field, a dropped field, a narrower enum) are refused;
//   - a missing or unreadable stored inventory is refused (fail closed, exit 2);
//   - `live` reads the serving revision from GET /health only, never fetches with --fetch no, and fails closed when
//     the API cannot be reached.
// And, once, the real generated client against the real inventory of this commit: compatible with itself.
// The other direction (w3, owner "sort all cases", CTO ~20:55Z 30 Nov 2026): a BACKEND against every deployed client:
//   - `calls` writes a client's call list (each call with the shape it was built against);
//   - a backend removing an endpoint a deployed client calls is refused, naming both the client and the call;
//   - a backend changing a response shape a SUPPORTED mobile version uses is refused (version named);
//   - a version below forceUpdateBelow is not checked; an unknown policy checks every recorded version;
//   - an additive backend is allowed; an unreadable call list refuses (fail closed, exit 2).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CLIENT_PATH,
  GateInputError,
  INVENTORY_PATH,
  backendGate,
  compareVersions,
  contractCalls,
  makeCallList,
  mobileCallLists,
  supportFloor,
  gate,
  indexInventory,
  liveRevision,
  LEGACY_INVENTORY_PATH,
  main,
  report,
  routeOf,
} from "../../src/core/scripts/check/api-compat-gate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

// --- fixtures -------------------------------------------------------------------------------------------------------

/** A generated client whose CONTRACT_METHODS table calls the given service.function names. */
function client(rows) {
  const lines = rows.map(
    ([method, encore]) =>
      `  ${method}: { part: "TestApi", service: "x", endpoint: "GET /x", encore: [${encore.map((e) => `"${e}"`).join(", ")}], idempotent: false, resource: "x", sensitive: false },`,
  );
  return `// generated\nexport const CONTRACT_METHODS = {\n${lines.join("\n")}\n} as const;\n`;
}

const STR = { type: "string" };
const NUM = { type: "number" };
/** A typed endpoint as the inventory lists it. */
function ep(
  service,
  endpoint,
  method,
  path,
  { fields = [], response = { type: "void" }, auth = true } = {},
) {
  return {
    service,
    endpoint,
    kind: "typed",
    methods: [method],
    path,
    auth,
    expose: true,
    raw: false,
    tags: [],
    pathParams: [...path.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1]),
    fields: [
      ...[...path.matchAll(/:([A-Za-z]+)/g)].map((m) => ({
        name: m[1],
        wireName: m[1],
        in: "path",
        required: true,
        schema: STR,
      })),
      ...fields,
    ],
    response,
  };
}
const field = (name, inWhere, required, schema = STR) => ({
  name,
  wireName: name,
  in: inWhere,
  required,
  schema,
});
const obj = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
});

const athleteResponse = () =>
  obj({
    id: STR,
    name: STR,
    status: { type: "string", enum: ["active", "paused"] },
    tags: { type: "array", items: STR },
  });
const base = () => ({
  note: "fixture",
  total: 4,
  endpoints: [
    ep("people", "getAthlete", "GET", "/people/athletes/:id", { response: athleteResponse() }),
    ep("people", "listAthletes", "GET", "/people/athletes", {
      fields: [field("limit", "query", false, NUM)],
      response: obj({ items: { type: "array", items: athleteResponse() } }),
    }),
    ep("people", "updateAthlete", "PATCH", "/people/athletes/:id", {
      fields: [
        field("idempotencyKey", "header", true),
        field("name", "body", false),
        field("status", "body", false, { type: "string", enum: ["active", "paused"] }),
      ],
      response: athleteResponse(),
    }),
    ep("video-analysis", "listClips", "GET", "/video/clips", { response: obj({ count: NUM }) }),
  ],
});
const CALLS = client([
  ["getAthlete", ["people.getAthlete"]],
  ["listAthletes", ["people.listAthletes"]],
  ["updateAthlete", ["people.updateAthlete"]],
  ["clips", ["video_analysis.listClips"]],
  ["signOut", []],
]);
const clone = (v) => structuredClone(v);
const find = (inv, name) => inv.endpoints.find((e) => `${e.service}.${e.endpoint}` === name);

// --- the reader -----------------------------------------------------------------------------------------------------

test("contractCalls reads every CONTRACT_METHODS row, the adapter's own session methods with no API call", () => {
  assert.deepEqual(contractCalls(CALLS), [
    { method: "getAthlete", encore: ["people.getAthlete"] },
    { method: "listAthletes", encore: ["people.listAthletes"] },
    { method: "updateAthlete", encore: ["people.updateAthlete"] },
    { method: "clips", encore: ["video_analysis.listClips"] },
    { method: "signOut", encore: [] },
  ]);
  assert.throws(() => contractCalls("export const x = 1;\n"), GateInputError);
  assert.throws(() => contractCalls(client([])), /empty/);
  assert.throws(
    () => contractCalls(`${CALLS.replace("} as const", '  oops: "not a row",\n} as const')}`),
    /unreadable CONTRACT_METHODS line/,
  );
});

test("routes ignore path parameter names; an inventory with a duplicate key is refused", () => {
  assert.equal(routeOf("GET", "/a/:id/b/:other"), "GET /a/:/b/:");
  assert.equal(routeOf("GET", "/files/*path"), "GET /files/*");
  const dup = base();
  dup.endpoints.push(clone(dup.endpoints[0]));
  assert.throws(() => indexInventory(dup), /lists people\.getAthlete twice/);
  assert.throws(() => indexInventory({ endpoints: [] }), /not an API inventory/);
  assert.throws(() => indexInventory(null), /not an API inventory/);
});

// --- the verdict ----------------------------------------------------------------------------------------------------

test("a compatible front end is allowed: the same API, or one that only adds", () => {
  const same = gate({ clientText: CALLS, clientInventory: base(), deployedInventory: base() });
  assert.deepEqual(same, { ok: true, calls: 4, deployed: 4, problems: [] });

  const grown = base();
  // a new endpoint nobody calls, a new optional request field, a new response field, a renamed path parameter
  grown.endpoints.push(ep("people", "archiveAthlete", "POST", "/people/athletes/:id/archive"));
  find(grown, "people.listAthletes").fields.push(field("cursor", "query", false));
  find(grown, "people.getAthlete").response.properties.photoUrl = {
    type: "string",
    nullable: true,
  };
  const g = find(grown, "people.getAthlete");
  g.path = "/people/athletes/:athleteId";
  g.fields[0] = field("athleteId", "path", true);
  const r = gate({ clientText: CALLS, clientInventory: base(), deployedInventory: grown });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.deepEqual(report(r, "the front ends at abc"), [
    "OK: all 4 API calls of the front ends at abc are served unchanged by the deployed API (5 endpoints)",
  ]);
});

test("a new endpoint the front end calls is refused, naming method, path and service.endpoint", () => {
  const release = base();
  release.endpoints.push(ep("people", "archiveAthlete", "POST", "/people/athletes/:id/archive"));
  const text = client([
    ...contractCalls(CALLS).map((c) => [c.method, c.encore]),
    ["archive", ["people.archiveAthlete"]],
  ]);
  const r = gate({ clientText: text, clientInventory: release, deployedInventory: base() });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, [
    {
      route: "POST /people/athletes/:id/archive",
      name: "people.archiveAthlete",
      what: ["missing: the deployed API has no POST /people/athletes/:id/archive"],
    },
  ]);
  assert.deepEqual(report(r, "the front ends at abc"), [
    "REFUSED: 1 of the 5 API calls of the front ends at abc are missing or changed in the deployed API",
    "  POST /people/athletes/:id/archive (people.archiveAthlete): missing: the deployed API has no POST /people/athletes/:id/archive",
  ]);
});

test("an endpoint that moved is refused and the message says where the deployed API serves it", () => {
  const deployed = base();
  find(deployed, "people.getAthlete").path = "/people/v2/athletes/:id";
  const r = gate({ clientText: CALLS, clientInventory: base(), deployedInventory: deployed });
  assert.deepEqual(
    r.problems.map((p) => [p.route, p.name, p.what]),
    [
      [
        "GET /people/athletes/:id",
        "people.getAthlete",
        [
          "missing: the deployed API has no GET /people/athletes/:id (it serves people.getAthlete as GET /people/v2/athletes/:id)",
        ],
      ],
    ],
  );
});

test("a changed response shape is refused, naming the call and each difference", () => {
  // The release (front end) expects the newer shape: a field the deployed API does not serve yet, a new enum value it
  // reads, and a required field the deployed API may leave out; plus a type change inside an array.
  const release = base();
  const want = find(release, "people.getAthlete").response;
  want.properties.photoUrl = STR;
  want.required.push("photoUrl");
  const list = find(release, "people.listAthletes").response.properties.items.items;
  list.properties.tags = { type: "array", items: NUM };
  const deployed = base();
  find(deployed, "video-analysis.listClips").response = obj({ count: STR });
  find(deployed, "people.updateAthlete").response.properties.status.enum.push("archived");
  const r = gate({ clientText: CALLS, clientInventory: release, deployedInventory: deployed });
  assert.equal(r.ok, false);
  const by = Object.fromEntries(r.problems.map((p) => [p.name, p]));
  assert.deepEqual(Object.keys(by).sort(), [
    "people.getAthlete",
    "people.listAthletes",
    "people.updateAthlete",
    "video_analysis.listClips",
  ]);
  assert.deepEqual(by["people.getAthlete"].what, ["response.photoUrl: missing (the app reads it)"]);
  assert.equal(by["people.getAthlete"].route, "GET /people/athletes/:id");
  assert.deepEqual(by["people.listAthletes"].what, [
    "response.items[].tags[]: type string, the app expects number",
  ]);
  assert.deepEqual(by["people.updateAthlete"].what, [
    'response.status: "archived" can be served but the app does not know it',
  ]);
  assert.deepEqual(by["video_analysis.listClips"].what, [
    "response.count: type string, the app expects number",
  ]);
  const lines = report(r, "x");
  assert.match(lines[0], /^REFUSED: 4 of the 4 API calls of x are missing or changed/);
  assert.ok(
    lines.includes(
      "  GET /video/clips (video_analysis.listClips): response.count: type string, the app expects number",
    ),
  );
});

test("a nullable or optional response field the app requires is refused", () => {
  const deployed = base();
  const resp = find(deployed, "people.getAthlete").response;
  resp.properties.name = { type: "string", nullable: true };
  resp.required = resp.required.filter((n) => n !== "id");
  const r = gate({ clientText: CALLS, clientInventory: base(), deployedInventory: deployed });
  assert.deepEqual(r.problems.find((p) => p.name === "people.getAthlete").what, [
    "response.id: may be missing, the app requires it",
    "response.name: may be null, the app does not take null",
  ]);
});

test("request changes are refused: a new required field, a dropped field, a narrower enum, a new sign-in", () => {
  const deployed = base();
  const upd = find(deployed, "people.updateAthlete");
  upd.fields.push(field("reason", "body", true));
  upd.fields = upd.fields.filter((f) => f.name !== "name");
  upd.fields.find((f) => f.name === "status").schema = { type: "string", enum: ["active"] };
  find(deployed, "video-analysis.listClips").auth = true;
  const release = base();
  find(release, "video-analysis.listClips").auth = false;
  const r = gate({ clientText: CALLS, clientInventory: release, deployedInventory: deployed });
  const by = Object.fromEntries(r.problems.map((p) => [p.name, p.what]));
  assert.deepEqual(by["people.updateAthlete"], [
    'request body status: "paused" is sent but the API does not take it',
    "request body reason: the API needs it, the app does not send it",
    "request body name: sent by the app, the API does not take it",
  ]);
  assert.deepEqual(by["video_analysis.listClips"], ["the deployed API now needs sign-in"]);
});

test("a release whose client calls an endpoint its own inventory lacks cannot be decided (inconsistent release)", () => {
  const text = client([["ghost", ["people.ghost"]]]);
  assert.throws(
    () => gate({ clientText: text, clientInventory: base(), deployedInventory: base() }),
    /calls people\.ghost, which the release's own inventory lacks/,
  );
});

// --- the command line -----------------------------------------------------------------------------------------------

let tmp;
before(() => {
  tmp = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "api-compat-gate-"));
});
after(() => rmSync(tmp, { recursive: true, force: true }));

function files({ deployed = base(), release = base(), text = CALLS } = {}) {
  const f = {
    client: join(tmp, "client.ts"),
    release: join(tmp, "release.json"),
    deployed: join(tmp, "deployed.json"),
  };
  writeFileSync(f.client, text);
  writeFileSync(f.release, JSON.stringify(release));
  if (deployed === null) rmSync(f.deployed, { force: true });
  else
    writeFileSync(f.deployed, typeof deployed === "string" ? deployed : JSON.stringify(deployed));
  return f;
}
async function cli(argv, io = {}) {
  const out = [];
  const err = [];
  const rc = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), ...io });
  return { rc, out, err };
}
const checkArgs = (f) => [
  "check",
  "--client",
  f.client,
  "--client-inventory",
  f.release,
  "--deployed",
  f.deployed,
];

test("check: 0 for a compatible front end, 1 with each call named when refused", async () => {
  let f = files();
  let r = await cli([...checkArgs(f), "--label", "the front ends at abc"]);
  assert.equal(r.rc, 0, r.err.join("\n"));
  assert.match(r.out[0], /^OK: all 4 API calls of the front ends at abc/);

  const deployed = base();
  deployed.endpoints = deployed.endpoints.filter((e) => e.endpoint !== "listClips");
  f = files({ deployed });
  r = await cli(checkArgs(f));
  assert.equal(r.rc, 1);
  assert.deepEqual(r.out, [
    "REFUSED: 1 of the 4 API calls of the front end are missing or changed in the deployed API",
    "  GET /video/clips (video_analysis.listClips): missing: the deployed API has no GET /video/clips",
  ]);
});

test("check: a missing, empty or unreadable stored inventory is refused (fail closed, exit 2)", async () => {
  for (const deployed of [null, "", "{not json", JSON.stringify({ endpoints: [] })]) {
    const f = files({ deployed });
    const r = await cli(checkArgs(f));
    assert.equal(r.rc, 2, `${JSON.stringify(deployed)}: ${r.out.join("\n")}`);
    assert.equal(r.out.length, 0);
    assert.match(r.err[0], /^REFUSED \(cannot decide\): /);
  }
  // A wrong command line refuses too.
  for (const argv of [
    [],
    ["check"],
    ["check", "--client"],
    ["nope"],
    [...checkArgs(files()), "--extra", "x"],
  ]) {
    const r = await cli(argv);
    assert.equal(r.rc, 2, argv.join(" "));
  }
});

test("inventory: prints the endpoint count and sha256 of a valid inventory; refuses anything else", async () => {
  const f = files();
  const r = await cli(["inventory", f.deployed]);
  assert.equal(r.rc, 0);
  assert.match(r.out[0], /^endpoints=4 sha256=[0-9a-f]{64}$/);
  assert.equal((await cli(["inventory", join(tmp, "nope.json")])).rc, 2);
  assert.equal((await cli(["inventory", files({ deployed: "[]" }).deployed])).rc, 2);
});

// --- live: the serving revision from GET /health --------------------------------------------------------------------

const REL = "a".repeat(40);
const REV = "b".repeat(40);
function fakeGit(map, calls) {
  return (args) => {
    calls.push(args.join(" "));
    if (args[0] === "cat-file") {
      const sha = args[2].replace("^{commit}", "");
      if (!(sha in map)) throw new Error("missing");
      return "";
    }
    if (args[0] === "show") {
      const [sha, path] = args[1].split(":");
      const v = map[sha]?.[path];
      if (v === undefined) throw new Error("no file");
      return v;
    }
    if (args[0] === "fetch") throw new Error("no network in the test");
    if (args[0] === "rev-parse") return `${REL}\n`;
    throw new Error(`unexpected git ${args.join(" ")}`);
  };
}
function health(body, status = 200) {
  const seen = [];
  const impl = async (url, init) => {
    seen.push({ url, method: init.method, redirect: init.redirect });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { impl, seen };
}

test("live: GET /health names the serving revision; its inventory and the release's are read from git", async () => {
  const map = {
    [REL]: { [CLIENT_PATH]: CALLS, [INVENTORY_PATH]: JSON.stringify(base()) },
    [REV]: { [INVENTORY_PATH]: JSON.stringify(base()) },
  };
  const gitCalls = [];
  const h = health({ ok: true, revision: REV });
  const r = await cli(["live", "--env", "production", "--release", REL, "--fetch", "no"], {
    fetchImpl: h.impl,
    runGit: fakeGit(map, gitCalls),
  });
  assert.equal(r.rc, 0, r.err.join("\n"));
  assert.match(
    r.out[0],
    /^OK: all 4 API calls of aaaaaaaaaa against production \(serving bbbbbbbbbb\)/,
  );
  assert.deepEqual(h.seen, [
    { url: "https://api.academorix.com/health", method: "GET", redirect: "error" },
  ]);
  assert.ok(!gitCalls.some((c) => c.startsWith("fetch")));

  // The deployed API lacks an endpoint the release calls: refused, named.
  const older = base();
  older.endpoints = older.endpoints.filter((e) => e.endpoint !== "updateAthlete");
  map[REV][INVENTORY_PATH] = JSON.stringify(older);
  const refused = await cli(["live", "--env", "staging", "--release", REL, "--fetch", "no"], {
    fetchImpl: health({ revision: REV }).impl,
    runGit: fakeGit(map, []),
  });
  assert.equal(refused.rc, 1);
  assert.ok(
    refused.out.includes(
      "  PATCH /people/athletes/:id (people.updateAthlete): missing: the deployed API has no PATCH /people/athletes/:id",
    ),
    refused.out.join("\n"),
  );
});

test("live fails closed: API unreachable, no revision, a revision git lacks with --fetch no, a bad --env or --base", async () => {
  const map = { [REL]: { [CLIENT_PATH]: CALLS, [INVENTORY_PATH]: JSON.stringify(base()) } };
  const cases = [
    [
      {
        fetchImpl: async () => {
          throw new Error("ECONNREFUSED");
        },
      },
      /cannot reach https:\/\/api\.academorix\.com\/health/,
    ],
    [{ fetchImpl: health({}, 503).impl }, /answered HTTP 503/],
    [{ fetchImpl: health({ revision: "abc" }).impl }, /names no full commit sha/],
    [
      { fetchImpl: health({ revision: REV }).impl },
      /git has no commit b{40} \(and this run never fetches\)/,
    ],
  ];
  for (const [io, re] of cases) {
    const gitCalls = [];
    const r = await cli(["live", "--env", "production", "--release", REL, "--fetch", "no"], {
      runGit: fakeGit(map, gitCalls),
      ...io,
    });
    assert.equal(r.rc, 2, r.out.join("\n"));
    assert.match(r.err[0], re);
    assert.ok(!gitCalls.some((c) => c.startsWith("fetch")), "--fetch no never fetches");
  }
  for (const argv of [
    ["live", "--env", "dev", "--release", REL],
    ["live", "--env", "production", "--release", "--upload-pack=x"],
    ["live", "--env", "production", "--release", REL, "--fetch", "maybe"],
    ["live", "--env", "production", "--release", REL, "--base", "http://api.academorix.com"],
    ["live", "--env", "production", "--release", REL, "--base", "https://api.academorix.com/x"],
  ]) {
    const r = await cli(argv, {
      fetchImpl: health({ revision: REV }).impl,
      runGit: fakeGit(map, []),
    });
    assert.equal(r.rc, 2, argv.join(" "));
  }
  await assert.rejects(
    liveRevision("https://x.invalid", health({ revision: REV.toUpperCase() }).impl),
    /full commit sha/,
  );
});

// --- the real files of this commit ----------------------------------------------------------------------------------

test(
  "the real generated client is served unchanged by this commit's own inventory",
  { skip: !existsSync(join(root, INVENTORY_PATH)) },
  () => {
    const inv = JSON.parse(readFileSync(join(root, INVENTORY_PATH), "utf8"));
    const r = gate({
      clientText: readFileSync(join(root, CLIENT_PATH), "utf8"),
      clientInventory: inv,
      deployedInventory: inv,
    });
    assert.equal(r.ok, true, JSON.stringify(r.problems.slice(0, 5)));
    assert.ok(r.calls > 100, `${r.calls} calls`);
  },
);

// --- the other direction: a backend against every deployed client (w3) -----------------------------------------------

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const listOf = (inv = base(), name = "web", version = null, sha = SHA_A) =>
  makeCallList({ clientText: CALLS, inventory: inv, client: name, version, sha });

test("calls: a client's call list holds every call with the shape it was built against; bad input refuses", async () => {
  const l = listOf();
  assert.equal(l.format, 1);
  assert.equal(l.client, "web");
  assert.deepEqual(
    l.calls.map((c) => `${c.service}.${c.endpoint}`),
    [
      "people.getAthlete",
      "people.listAthletes",
      "people.updateAthlete",
      "video-analysis.listClips",
    ],
  );
  assert.deepEqual(l.calls[0].response, athleteResponse());
  const f = files();
  let r = await cli([
    "calls",
    "--client",
    f.client,
    "--inventory",
    f.release,
    "--name",
    "mobile",
    "--version",
    "1.2.0",
    "--sha",
    SHA_B,
  ]);
  assert.equal(r.rc, 0, r.err.join("\n"));
  const out = JSON.parse(r.out[0]);
  assert.equal(out.version, "1.2.0");
  assert.equal(out.sha, SHA_B);
  assert.equal(out.calls.length, 4);
  for (const bad of [
    ["--name", "Web!"],
    ["--name", "web", "--version", "one"],
    ["--name", "web", "--sha", "abc"],
  ]) {
    r = await cli(["calls", "--client", f.client, "--inventory", f.release, ...bad]);
    assert.equal(r.rc, 2, bad.join(" "));
  }
  const thin = base();
  thin.endpoints = thin.endpoints.filter((e) => e.endpoint !== "listClips");
  assert.throws(
    () => listOf(thin),
    GateInputError,
    "a client calling what its own inventory lacks",
  );
});

test("backend removing an endpoint a deployed client calls: refused, naming the client and the call", () => {
  const backend = base();
  backend.endpoints = backend.endpoints.filter((e) => e.endpoint !== "listClips");
  const web = listOf();
  const r = backendGate({
    backendInventory: backend,
    clients: [{ label: "web (aaaaaaaaaa)", calls: web.calls }],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, [
    {
      client: "web (aaaaaaaaaa)",
      route: "GET /video/clips",
      name: "video_analysis.listClips",
      what: ["missing: the deployed API has no GET /video/clips"],
    },
  ]);
});

test("an additive backend is allowed: new endpoints, new optional request fields, new response fields", () => {
  const backend = base();
  backend.endpoints.push(ep("people", "archiveAthlete", "POST", "/people/athletes/:id/archive"));
  find(backend, "people.listAthletes").fields.push(field("cursor", "query", false));
  find(backend, "people.getAthlete").response.properties.photo = STR;
  const r = backendGate({
    backendInventory: backend,
    clients: [{ label: "web", calls: listOf().calls }],
  });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.calls, 4);
});

test("backend changing a response shape a supported mobile version uses: refused, naming the version; old versions are not checked", async () => {
  const dir = join(tmp, "mobile");
  rmSync(dir, { recursive: true, force: true });
  for (const [version, sha] of [
    ["1.0.0", SHA_A],
    ["1.2.0", SHA_B],
  ]) {
    mkdirSync(join(dir, version), { recursive: true });
    writeFileSync(
      join(dir, version, `${sha}.json`),
      JSON.stringify(listOf(base(), "mobile", version, sha)),
    );
  }
  const backend = base();
  find(backend, "people.getAthlete").response.properties.name = NUM;
  const release = join(tmp, "backend.json");
  writeFileSync(release, JSON.stringify(backend));
  // forceUpdateBelow 1.1.0: 1.0.0 must update first, 1.2.0 is supported.
  let r = await cli([
    "backend",
    "--release",
    release,
    "--mobile-dir",
    dir,
    "--force-update-below",
    "1.1.0",
    "--label",
    "the backend at bbbb",
  ]);
  assert.equal(r.rc, 1, r.err.join("\n"));
  assert.equal(
    r.out[0],
    "NOTE: not checked, below forceUpdateBelow 1.1.0 (they must update first): mobile 1.0.0",
  );
  assert.match(
    r.out[1],
    /^REFUSED: the backend at bbbb removes or changes 1 call\(s\) that deployed clients make/,
  );
  assert.ok(
    r.out.slice(2).every((l) => l.startsWith("  mobile 1.2.0 (bbbbbbbbbb): ")),
    r.out.join("\n"),
  );
  assert.ok(
    r.out.some((l) =>
      l.includes(
        "GET /people/athletes/:id (people.getAthlete): response.name: type number, the app expects string",
      ),
    ),
  );
  // The policy read from the API (one GET of /config/bootstrap): the floor is the lower of iOS and Android.
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return new Response(
      JSON.stringify({
        releases: [
          { platform: "ios", forceUpdateBelow: "1.3.0" },
          { platform: "android", forceUpdateBelow: "1.1.0" },
          { platform: "web", forceUpdateBelow: "9.0.0" },
        ],
      }),
      { status: 200 },
    );
  };
  r = await cli(
    [
      "backend",
      "--release",
      release,
      "--mobile-dir",
      dir,
      "--policy-base",
      "https://api.example.test",
    ],
    { fetchImpl },
  );
  assert.equal(r.rc, 1);
  assert.deepEqual(seen, ["https://api.example.test/config/bootstrap?platform=ios&version=0.0.0"]);
  assert.match(r.out[0], /below forceUpdateBelow 1\.1\.0 .*mobile 1\.0\.0$/);
  // An unreadable policy checks every recorded version (never fewer).
  r = await cli(
    [
      "backend",
      "--release",
      release,
      "--mobile-dir",
      dir,
      "--policy-base",
      "https://api.example.test",
    ],
    {
      fetchImpl: async () => {
        throw new Error("connect ECONNREFUSED");
      },
    },
  );
  assert.equal(r.rc, 1);
  assert.match(
    r.out[0],
    /^NOTE: the supported mobile versions are unknown .*every recorded version is checked$/,
  );
  assert.ok(r.out.some((l) => l.startsWith("  mobile 1.0.0 (aaaaaaaaaa): ")));
  assert.ok(r.out.some((l) => l.startsWith("  mobile 1.2.0 (bbbbbbbbbb): ")));
  // The same backend without the change: allowed.
  writeFileSync(release, JSON.stringify(base()));
  r = await cli([
    "backend",
    "--release",
    release,
    "--mobile-dir",
    dir,
    "--force-update-below",
    "0.0.0",
  ]);
  assert.equal(r.rc, 0, r.out.join("\n"));
  assert.match(
    r.out[0],
    /^OK: the backend serves every call of the 2 deployed client\(s\) unchanged/,
  );
});

test("backend: web call lists by --calls; nothing recorded is OK; unreadable input refuses (exit 2)", async () => {
  const release = join(tmp, "backend2.json");
  writeFileSync(release, JSON.stringify(base()));
  const web = join(tmp, "web.json");
  writeFileSync(web, JSON.stringify(listOf()));
  let r = await cli(["backend", "--release", release, "--calls", web, "--calls", web]);
  assert.equal(r.rc, 0, r.err.join("\n"));
  assert.match(r.out[0], /2 deployed client\(s\)/);
  r = await cli(["backend", "--release", release, "--mobile-dir", join(tmp, "no-such-dir")]);
  assert.equal(r.rc, 0);
  assert.match(r.out[0], /^OK: no deployed client is recorded/);
  writeFileSync(join(tmp, "bad.json"), JSON.stringify({ format: 9, client: "web", calls: [] }));
  for (const argv of [
    ["backend", "--release", release, "--calls", join(tmp, "bad.json")],
    ["backend", "--release", release, "--calls", join(tmp, "missing.json")],
    ["backend", "--release", join(tmp, "missing.json")],
    ["backend", "--calls", web],
    [
      "backend",
      "--release",
      release,
      "--force-update-below",
      "1.0.0",
      "--policy-base",
      "https://x.test",
    ],
  ]) {
    r = await cli(argv);
    assert.equal(r.rc, 2, argv.join(" "));
  }
  const dir = join(tmp, "mobile-bad");
  mkdirSync(join(dir, "latest"), { recursive: true });
  r = await cli([
    "backend",
    "--release",
    release,
    "--mobile-dir",
    dir,
    "--force-update-below",
    "0",
  ]);
  assert.equal(r.rc, 2);
  assert.throws(() => mobileCallLists(dir, null), GateInputError);
});

test("versions compare numerically; the support floor needs both mobile platforms", async () => {
  assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
  assert.equal(compareVersions("1.2", "1.2.0"), 0);
  assert.throws(() => compareVersions("v1", "1"), GateInputError);
  const one = async () =>
    new Response(JSON.stringify({ releases: [{ platform: "ios", forceUpdateBelow: "1.0.0" }] }));
  await assert.rejects(supportFloor("https://api.example.test", one), GateInputError);
  await assert.rejects(supportFloor("http://api.example.test", one), GateInputError);
});

test("live: a production commit from before Window B is read at the old inventory path; a Window B one at the new", async () => {
  // before Window B: only tests/e2e/api/inventory.json exists at the served commit
  const old = {
    [REL]: { [CLIENT_PATH]: CALLS, [INVENTORY_PATH]: JSON.stringify(base()) },
    [REV]: { [LEGACY_INVENTORY_PATH]: JSON.stringify(base()) },
  };
  const calls = [];
  const r = await cli(["live", "--env", "production", "--release", REL, "--fetch", "no"], {
    fetchImpl: health({ revision: REV }).impl,
    runGit: fakeGit(old, calls),
  });
  assert.equal(r.rc, 0, r.err.join("\n"));
  assert.ok(calls.includes(`show ${REV}:${LEGACY_INVENTORY_PATH}`), "fell back to the old path");
  // the old path's content is really compared: an endpoint missing there refuses
  const older = base();
  older.endpoints = older.endpoints.filter((e) => e.endpoint !== "updateAthlete");
  old[REV][LEGACY_INVENTORY_PATH] = JSON.stringify(older);
  const refused = await cli(["live", "--env", "production", "--release", REL, "--fetch", "no"], {
    fetchImpl: health({ revision: REV }).impl,
    runGit: fakeGit(old, []),
  });
  assert.equal(refused.rc, 1);
  // a Window B commit: the new path is read, and the old one is never asked for
  const wb = {
    [REL]: { [CLIENT_PATH]: CALLS, [INVENTORY_PATH]: JSON.stringify(base()) },
    [REV]: { [INVENTORY_PATH]: JSON.stringify(base()), [LEGACY_INVENTORY_PATH]: "not json" },
  };
  const wbCalls = [];
  const ok = await cli(["live", "--env", "production", "--release", REL, "--fetch", "no"], {
    fetchImpl: health({ revision: REV }).impl,
    runGit: fakeGit(wb, wbCalls),
  });
  assert.equal(ok.rc, 0, ok.err.join("\n"));
  assert.ok(!wbCalls.some((c) => c.includes(LEGACY_INVENTORY_PATH)));
  // neither path: refused (fail closed), naming both
  const none = await cli(["live", "--env", "production", "--release", REL, "--fetch", "no"], {
    fetchImpl: health({ revision: REV }).impl,
    runGit: fakeGit({ [REL]: wb[REL], [REV]: {} }, []),
  });
  assert.equal(none.rc, 2);
  assert.match(none.err.join("\n"), /neither .* nor tests\/e2e\/api\/inventory\.json is in/);
});
