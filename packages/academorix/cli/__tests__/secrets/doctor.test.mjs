import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSecrets, parseSecretList } from "../../src/core/scripts/secrets/doctor.script.mjs";

const listing = `
Secret Key          Production  Development  Local  Preview  Specific Envs
BetterAuthSecret    ✓           ✓            ✓      ✗
GoogleClientSecret  ✗           ✗            ✗      ✗        staging
OldSecret           ✓           ✗            ✗      ✗
`;

test("parses set marks per type and env-specific overrides", () => {
  const s = parseSecretList(listing);
  assert.deepEqual([...s.get("BetterAuthSecret").types], ["production", "development", "local"]);
  assert.deepEqual([...s.get("GoogleClientSecret").types], []);
  assert.deepEqual([...s.get("GoogleClientSecret").envs], ["staging"]);
});

test("refuses output it does not recognise", () => {
  assert.throws(() => parseSecretList("something else"));
});

test("reports declared-but-unset and stored-but-undeclared names", () => {
  const stored = parseSecretList(listing);
  const declared = new Set(["BetterAuthSecret", "GoogleClientSecret", "AppleTeamId"]);
  assert.deepEqual(compareSecrets(declared, stored, { type: "development" }), {
    missing: ["AppleTeamId", "GoogleClientSecret"],
    undeclared: ["OldSecret"],
  });
  // The staging override counts for the staging environment.
  assert.deepEqual(
    compareSecrets(declared, stored, { type: "development", env: "staging" }).missing,
    ["AppleTeamId"],
  );
});
