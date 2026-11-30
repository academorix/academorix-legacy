// node --test packages/academorix/cli/__tests__/deploy/cf-cache-bindings.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  envBlockRange,
  missingIn,
  withIds,
  workerName,
} from "../../src/core/scripts/deploy/cf-cache-bindings.script.mjs";

const SAMPLE = `// top comment with "quotes" and a { brace
{
  "name": "academorix-web",
  "kv_namespaces": [{ "binding": "NEXT_INC_CACHE_KV", "id": "prodid" }],
  "env": {
    "staging": {
      "name": "academorix-web-staging", // a "staging" comment }
      "kv_namespaces": [{ "binding": "NEXT_INC_CACHE_KV", "id": "stagingid" }],
    },
    "dev": {
      "name": "academorix-web-dev",
      /* block { comment */
      "kv_namespaces": [{ "binding": "NEXT_INC_CACHE_KV" }],
      "d1_databases": [{ "binding": "NEXT_TAG_CACHE_D1", "database_name": "academorix-web-dev-tags" }],
      "vars": { "X": "https://a.example/{b}" },
    },
  },
}
`;

test("finds exactly the named env block", () => {
  const dev = SAMPLE.slice(...envBlockRange(SAMPLE, "dev"));
  assert.match(dev, /^\{/);
  assert.match(dev, /\}$/);
  assert.equal(workerName(dev), "academorix-web-dev");
  assert.match(dev, /"vars": \{ "X": "https:\/\/a\.example\/\{b\}" \}/);
  const staging = SAMPLE.slice(...envBlockRange(SAMPLE, "staging"));
  assert.equal(workerName(staging), "academorix-web-staging");
  assert.equal(envBlockRange(SAMPLE, "preview"), null);
  assert.equal(envBlockRange(SAMPLE, "name"), null);
});

test("reports and fills only the bindings without ids", () => {
  const dev = SAMPLE.slice(...envBlockRange(SAMPLE, "dev"));
  assert.deepEqual(missingIn(dev), { kv: true, d1Name: "academorix-web-dev-tags" });
  const staging = SAMPLE.slice(...envBlockRange(SAMPLE, "staging"));
  assert.deepEqual(missingIn(staging), { kv: false, d1Name: null });
  const filled = withIds(dev, { kvId: "k1", d1Id: "d1" });
  assert.deepEqual(missingIn(filled), { kv: false, d1Name: null });
  assert.match(filled, /"binding": "NEXT_INC_CACHE_KV", "id": "k1"/);
  assert.match(filled, /"database_name": "academorix-web-dev-tags", "database_id": "d1"/);
});

test("the landing's dev and preview blocks are ready for it", () => {
  const text = readFileSync(
    new URL("../../../../../apps/academorix/landing/wrangler.jsonc", import.meta.url),
    "utf8",
  );
  for (const env of ["dev", "preview"]) {
    const range = envBlockRange(text, env);
    assert.ok(range, env);
    const block = text.slice(...range);
    assert.equal(workerName(block), `academorix-web-${env}`);
    assert.deepEqual(missingIn(block), { kv: true, d1Name: `academorix-web-${env}-tags` });
  }
  // Production and staging keep their pinned ids.
  assert.deepEqual(missingIn(text.slice(...envBlockRange(text, "staging"))), {
    kv: false,
    d1Name: null,
  });
});
