import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { ConfigProblem } from "../config.function.ts";
import { failureRows, mustStop } from "../config-failure.function.ts";

const bad: ConfigProblem = { variable: "VITE_OVERSIGHT_API_URL", reason: "not_https" };
const typo: ConfigProblem = { variable: "VITE_OVERSIGHT_MODE", reason: "unknown_mode" };

describe("when a wrong setting stops the app", () => {
  it("production stops on any problem and starts on none", () => {
    assert.equal(mustStop([], "production"), false);
    assert.equal(mustStop([bad], "production"), true);
    assert.equal(mustStop([typo], "production"), true);
  });
  it("the demo stops only for a mode word it does not know, so a typo of production is never a quiet demo", () => {
    assert.equal(mustStop([bad], "demo"), false);
    assert.equal(mustStop([typo], "demo"), true);
  });
});

describe("what the stop page says", () => {
  it("names the variable and a reason that is in both catalogues, never the value", () => {
    const en = JSON.parse(
      readFileSync(
        new URL(
          "../../../../../../packages/figentra/i18n/assets/lang/en/oversight.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as Record<string, string>;
    const ar = JSON.parse(
      readFileSync(
        new URL(
          "../../../../../../packages/figentra/i18n/assets/lang/ar/oversight.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as Record<string, string>;
    const reasons: ConfigProblem["reason"][] = [
      "unknown_mode",
      "not_a_url",
      "not_https",
      "carries_a_key",
      "bad_build_id",
      "not_a_dsn",
    ];
    for (const row of failureRows(reasons.map((reason) => ({ variable: "X", reason })))) {
      assert.ok(en[row.reasonKey], `en has ${row.reasonKey}`);
      assert.ok(ar[row.reasonKey], `ar has ${row.reasonKey}`);
    }
    assert.deepEqual(failureRows([bad]), [
      { variable: "VITE_OVERSIGHT_API_URL", reasonKey: "oversight.configFailure.reason.not_https" },
    ]);
  });
});
