// node packages/academorix/cli/__tests__/check/guard-queries.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import {
  directQueries,
  isEndpointFile,
  MIN_COVERED_FILES,
} from "../../src/core/scripts/check/guard-queries.script.mjs";

// A planted direct query fails, wherever it sits.
assert.deepEqual(
  directQueries(`const orm = await getOrm();\nconst r = await orm.em.find(Row, {});`),
  [2],
);
assert.deepEqual(
  directQueries(`const rows = await orm\n  .em.fork().getConnection().execute("x");`),
  [1],
);
assert.deepEqual(directQueries(`x(); await orm . em.fork().execute("select 1");`), [1]);

// The tenant em inside withTenant is fine.
assert.deepEqual(
  directQueries(`return withTenant(orm, a, (em) => em.find(Row, {}));\nawait em.execute("x");`),
  [],
);

// An allow marker on the line or up to two lines above, with a reason.
assert.deepEqual(
  directQueries(`// guard-queries: global known_tenants\nconst r = orm.em.fork();`),
  [],
);
assert.deepEqual(
  directQueries(`// guard-queries: global index\n\n\nconst r = orm.em.fork();`),
  [4],
);
assert.deepEqual(directQueries(`const r = orm.em.fork(); // guard-queries: global cron index`), []);
assert.deepEqual(directQueries(`// guard-queries: global\nconst r = orm.em.fork();`), [2]);

// Comments mentioning orm.em are ignored.
assert.deepEqual(directQueries(`// never use orm.em here\n * orm.em is global`), []);

// Endpoint files only, never tests.
assert.equal(isEndpointFile("care/documents/src/modules/documents/actions/api.action.ts"), true);
assert.equal(
  isEndpointFile("academorix/development/src/modules/development/actions/api-goals.action.ts"),
  true,
);
assert.equal(isEndpointFile("care/documents/api.test.ts"), false);
// After the unit-standard move an endpoint lives in <verb>-<noun>.action.ts or <noun>.query.ts.
assert.equal(isEndpointFile("care/documents/src/modules/forms/actions/sign-form.action.ts"), true);
assert.equal(isEndpointFile("care/documents/src/modules/forms/queries/list-forms.query.ts"), true);
assert.equal(
  isEndpointFile("care/documents/src/modules/forms/actions/__tests__/sign-form.action.test.ts"),
  false,
);
assert.equal(isEndpointFile("care/documents/src/modules/forms/models/form.model.ts"), false);
assert.equal(isEndpointFile("care/documents/internal.ts"), false);
assert.equal(isEndpointFile("id/identity/src/modules/identity/actions/api-keys.action.ts"), true);

console.log("guard-queries self-test passed");

// The floor is the coverage of 17 Nov 2026: a smaller one would let a rename switch the guard off.
assert.equal(MIN_COVERED_FILES, 650);
