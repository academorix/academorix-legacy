import assert from "node:assert/strict";
import { test } from "node:test";
import { agentsState } from "../../../src/core/commands/agents/functions/agents-state.function.mjs";
import { findRepoRoot } from "../../../src/core/functions/repo-root.function.mjs";

test("on the real tree .claude is exactly what .agents generates, and every roster role is used or proposed", () => {
  const state = agentsState(findRepoRoot(import.meta.dirname));
  assert.deepEqual(state.failures, []);
  assert.ok(
    state.results.length > 50,
    "agents, linked skills, settings and launch are all generated",
  );
});
