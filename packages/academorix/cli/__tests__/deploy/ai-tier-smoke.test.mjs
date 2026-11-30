import assert from "node:assert/strict";
import { test } from "node:test";

import { formatReport } from "../../src/core/scripts/deploy/ai-tier-smoke.script.mjs";

test("prints the run, each tier and one line per model, never a token", () => {
  const lines = formatReport({
    region: "eu-north-1",
    pass: false,
    tiers: [
      { tier: "deep", model: "moonshotai.kimi-k2.5", fallback: "zai.glm-5" },
      { tier: "fast", model: "zai.glm-4.7-flash", fallback: null },
    ],
    models: [
      {
        model: "zai.glm-5",
        inEffectFor: ["main"],
        status: "pass",
        reason: null,
        httpStatus: 200,
        errorType: null,
        latencyMs: 812,
      },
      {
        model: "minimax.minimax-m2.5",
        inEffectFor: [],
        status: "fail",
        reason: "not_callable",
        httpStatus: 403,
        errorType: "AccessDeniedException",
        latencyMs: 120,
      },
      {
        model: "openai.gpt-oss-20b",
        inEffectFor: [],
        status: "skipped",
        reason: "not_offered",
        httpStatus: 0,
        errorType: null,
        latencyMs: 0,
      },
    ],
  });
  assert.equal(lines[0], "Region eu-north-1: FAIL");
  assert.match(lines[1], /tier deep +moonshotai\.kimi-k2\.5 → fallback zai\.glm-5/);
  assert.match(lines[2], /fallback none/);
  assert.match(lines[3], /PASS +zai\.glm-5 \(in effect: main\) http 200 812 ms/);
  assert.match(
    lines[4],
    /FAIL +minimax\.minimax-m2\.5 not_callable http 403 AccessDeniedException/,
  );
  assert.match(lines[5], /SKIPPED openai\.gpt-oss-20b not_offered 0 ms/);
});
