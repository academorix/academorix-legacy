/** The console build drops the generated Encore client's method binds; nothing may need them. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  clientCallers,
  detachedClientMethods,
  isEncoreClient,
  stripServiceBinds,
} from "../build/encore-binds.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const GENERATED = here("../../../packages/academorix/api/src/generated/encore-client.ts");

test("only the generated client is transformed", () => {
  assert.equal(isEncoreClient(GENERATED), true);
  assert.equal(isEncoreClient(`${GENERATED}?v=1`), true);
  assert.equal(isEncoreClient(here("../src/main.tsx")), false);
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
  const code = readFileSync(GENERATED, "utf8");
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

test("detached service methods are found", () => {
  assert.deepEqual(detachedClientMethods("await c.enc.people.listAthletes({ limit: 5 })"), []);
  assert.deepEqual(detachedClientMethods("c.enc.people\n  .listAthletes()"), []);
  assert.equal(detachedClientMethods("const f = c.enc.people.listAthletes;").length, 1);
  assert.equal(detachedClientMethods("run(enc.people.listAthletes, q)").length, 1);
  assert.equal(detachedClientMethods("enc.people.listAthletes.bind(x)").length, 1);
  assert.equal(detachedClientMethods("const { listAthletes } = c.enc.people;").length, 1);
});

test("console and API sources never take a method off a service client", () => {
  const found = clientCallers([
    here("../src"),
    here("../../../packages/academorix/api/src"),
  ]).flatMap(({ file, src }) => detachedClientMethods(src).map((d) => `${file}:${d}`));
  assert.deepEqual(found, []);
});
