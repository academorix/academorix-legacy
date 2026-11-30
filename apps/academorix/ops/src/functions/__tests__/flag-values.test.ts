import assert from "node:assert/strict";
import { test } from "node:test";

import { flagFormatHint, userOverridableKeys } from "../flag-values.function.ts";

test("each kind of text flag gets its own hint", () => {
  assert.deepEqual(flagFormatHint({ kind: "pattern", example: "claude-sonnet-5-5" }), {
    key: "ops.flags.format.id",
    values: { example: "claude-sonnet-5-5" },
  });
  assert.equal(
    flagFormatHint({ kind: "pattern", example: "claude-haiku-5-5", allowEmpty: true })?.key,
    "ops.flags.format.idOrEmpty",
  );
  assert.deepEqual(flagFormatHint({ kind: "integer", min: 1000, max: 1000000 }), {
    key: "ops.flags.format.integer",
    values: { min: 1000, max: 1000000 },
  });
  assert.deepEqual(flagFormatHint({ kind: "enum", values: ["us", "global"] }), {
    key: "ops.flags.format.enum",
    values: { list: "us, global" },
  });
  assert.deepEqual(flagFormatHint({ kind: "domains", max: 20 }), {
    key: "ops.flags.format.domains",
    values: { max: 20 },
  });
  assert.deepEqual(flagFormatHint({ kind: "list", example: "studio,coach", max: 50 }), {
    key: "ops.flags.format.list",
    values: { example: "studio,coach", max: 50 },
  });
  assert.equal(
    flagFormatHint({ kind: "json-map", example: '{"a":"b"}', max: 50 })?.key,
    "ops.flags.format.json",
  );
  assert.equal(flagFormatHint(undefined), null);
});

test("only the switches the catalogue allows per account are offered, in its order", () => {
  const catalogue = {
    studio: { label: "Coach Studio", type: "boolean", userOverridable: false },
    earlyAccess: { label: "Early-access previews", type: "boolean", userOverridable: true },
    "ai.model": { label: "Model id", type: "string", userOverridable: true },
    beta: { label: "Beta", type: "boolean", userOverridable: true },
  };
  assert.deepEqual(userOverridableKeys(catalogue), [
    { id: "earlyAccess", label: "Early-access previews" },
    { id: "beta", label: "Beta" },
  ]);
  assert.deepEqual(userOverridableKeys({}), []);
});
