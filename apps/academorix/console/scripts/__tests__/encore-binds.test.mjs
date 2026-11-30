/** The console build drops the generated Encore client's method binds; nothing may need them. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  clientCallers,
  detachedClientMethods,
  isEncoreClient,
  stripServiceBinds,
} from "../../src/build/encore-binds.plugin.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const GENERATED = here(
  "../../../../../packages/academorix/api/src/core/generated/encore-client.ts",
);
/** The split client (services/scripts/gen-client.mjs): the service clients and their binds live here. */
const SPLIT = here("../../../../../packages/academorix/api/src/core/generated/encore/");

test("only the generated client is transformed", () => {
  assert.equal(isEncoreClient(GENERATED), true);
  assert.equal(isEncoreClient(`${GENERATED}?v=1`), true);
  // The split client: the service clients (and their binds) live in one file per service.
  assert.equal(isEncoreClient(GENERATED.replace(/encore-client\.ts$/, "encore/people.ts")), true);
  assert.equal(isEncoreClient(here("../../src/main.tsx")), false);
});

test("the binds go, line for line; nothing else changes", () => {
  const src = [
    "        constructor(baseClient: BaseClient) {",
    "            this.baseClient = baseClient",
    "            this.listAthletes = this.listAthletes.bind(this)",
    "            this.getAthlete = this.getAthlete.bind(this)",
    "        }",
    "        const boundFetch = fetch.bind(this);",
    "            this.a = this.b.bind(this)",
  ].join("\n");
  const out = stripServiceBinds(src).split("\n");
  assert.equal(out.length, 7);
  assert.deepEqual(out, [
    "        constructor(baseClient: BaseClient) {",
    "            this.baseClient = baseClient",
    "",
    "",
    "        }",
    "        const boundFetch = fetch.bind(this);",
    "            this.a = this.b.bind(this)",
  ]);
});

test("the generated client loses every service bind and still reads no method off `this`", () => {
  const code = readdirSync(SPLIT)
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => readFileSync(join(SPLIT, f), "utf8"))
    .join("\n");
  const out = stripServiceBinds(code);
  assert.ok(code.length - out.length > 50_000, "the generator's bind lines were not found");
  assert.equal(out.split("\n").length, code.split("\n").length);
  assert.doesNotMatch(out, /this\.\w+\.bind\(this\)/);
  // Methods are only ever called on `this` inside the client (`this.baseClient.…` aside).
  const reads = [...out.matchAll(/this\.(\w+)(?!\s*\(|\s*=|\w)/g)].map((m) => m[1]);
  const methods = new Set(
    [...code.matchAll(/this\.(\w+) = this\.\1\.bind\(this\)/g)].map((m) => m[1]),
  );
  assert.deepEqual(
    reads.filter((r) => methods.has(r)),
    [],
  );
});

test("every way a method can leave its service client is found", () => {
  const found = (src) => detachedClientMethods(src).length;
  // Allowed: a method called in place, across lines, or with `?.()`; the whole client passed on.
  assert.equal(found("await c.enc.people.listAthletes({ limit: 5 })"), 0);
  assert.equal(found("const r = await c.enc.people\n  .listAthletes()"), 0);
  assert.equal(found("c.enc?.people?.listAthletes?.()"), 0);
  assert.equal(found("await uploadFile(c.enc, key, file);\nreadonly enc: Client;"), 0);
  // Refused: detached, stored or bound methods.
  assert.equal(found("const f = c.enc.people.listAthletes;"), 1);
  assert.equal(found("run(c.enc.people.listAthletes, q)"), 1);
  assert.equal(found("c.enc.people.listAthletes.bind(x)"), 1);
  assert.equal(found("c.enc.people?.listAthletes;"), 1);
  // Refused: a service client leaving its expression (alias, argument), so `p.m` could detach.
  assert.equal(found("const p = c.enc.people;\nqueryFn: p.listAthletes"), 1);
  assert.equal(found("useThing(c.enc.people)"), 1);
  // Refused: bracket access and destructuring.
  assert.equal(found('c.enc["people"].listAthletes()'), 1);
  assert.ok(found("c.enc.people[name]()") >= 1);
  assert.ok(found("const { people } = c.enc;") >= 1);
  assert.ok(found("const { listAthletes } = c.enc.people;") >= 1);
  // A file without the API client: `enc` is someone else's (a TextEncoder).
  assert.equal(found("const enc = new TextEncoder();\nconst b = enc.encode(s);"), 0);
  // Other names for the client: a `Client` parameter, an alias of `c.enc`, `new Client(…)`.
  assert.equal(found("function f(api: Client) { return api.people.listAthletes; }"), 1);
  assert.equal(found("const e = c.enc;\nconst f = e.people.listAthletes;"), 1);
  assert.equal(found("const x = new Client(url);\nlater(x.people.listAthletes);"), 1);
});

test("console and package sources never take a method off a service client", () => {
  // the build plugins sat in build/ beside src/ until owner rule b moved them under src/; their docs show the calls they rewrite
  const found = clientCallers([here("../../src"), here("../../../../../packages")])
    .filter(({ file }) => !file.includes("/src/build/"))
    .flatMap(({ file, src }) => detachedClientMethods(src).map((d) => `${file}:${d}`));
  assert.deepEqual(found, []);
});
