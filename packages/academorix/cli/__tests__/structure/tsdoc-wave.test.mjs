// Academorix file contract:
// Purpose: proves the TSDoc tool takes its sentence from the endpoint's own doc text or its method, path and key, inserts it above the export only, and leaves a documented or sentence-less file alone.
// Boundary: pure functions on small source excerpts; the wave itself (git, Encore) is exercised by running it on a service.
// Runtime: node
// Governing contract: Stackra ADR 0007
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  docSentence,
  sentenceFor,
  withTsdoc,
} from "../../src/core/scripts/structure/tsdoc-wave.script.mjs";

const WITH_DOC =
  'import { defineQuery } from "x";\n\nexport const listPasses = defineQuery({\n  key: "pass.list",\n  doc: "`GET /wallet/passes` - the holder\'s passes. Newest first.",\n  endpoint: { method: "GET", path: "/wallet/passes" },\n});\n';
const NO_DOC =
  'export const revokePass = defineAction({\n  key: "pass.revoke",\n  doc: null,\n  endpoint: { method: "PUT", path: "/wallet/passes/:id/revoke" },\n});\n';

test("the sentence is the first one of the endpoint's own doc text", () => {
  assert.equal(docSentence(WITH_DOC), "`GET /wallet/passes` - the holder's passes.");
  assert.equal(docSentence(NO_DOC), undefined);
});

test("without a doc the sentence names the method, path and key, and nothing is invented", () => {
  assert.equal(
    sentenceFor(NO_DOC, "Action"),
    "The `PUT /wallet/passes/:id/revoke` action (key `pass.revoke`).",
  );
  assert.equal(sentenceFor("export const x = defineQuery({\n});\n", "Query"), undefined);
});

test("the line goes above the export only, and a documented export is left alone", () => {
  const out = withTsdoc(WITH_DOC);
  assert.match(
    out,
    /\n\n\/\*\* `GET \/wallet\/passes` - the holder's passes\. \*\/\nexport const listPasses = defineQuery\(\{/,
  );
  assert.equal(withTsdoc(out), out);
  assert.equal(withTsdoc("export const x = 1;\n"), "export const x = 1;\n");
  assert.equal(
    withTsdoc("export const x = defineQuery({\n});\n"),
    "export const x = defineQuery({\n});\n",
  );
});
