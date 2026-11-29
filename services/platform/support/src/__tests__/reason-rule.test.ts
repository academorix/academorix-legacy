import { errorCodeOf } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settings, support } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { idem } from "../../../../lib/testing";
import { operatorWithCapabilities } from "../contracts/testing/test-world";

/*
 * The support service's operator endpoints follow the platform settings `ops.reason.minLength` /
 * `.maxLength` (CN-33a, ACA-1107), like the Settings write path and the website's operator
 * endpoints. Both values are set BEFORE this file's first support call that reads the rule, so
 * support's cached platform set is the raised one (each test file runs in its own process).
 * The endpoint is the dead-letter retry: the reason is checked before the delivery is looked up,
 * so a reason that passes gets as far as `not_found` for the made-up delivery id.
 */

const MIN = "ops.reason.minLength";
const MAX = "ops.reason.maxLength";
const SHORT = "invalid_argument/support_reason_must_be_characters";

/** The refusal as `<encore code>/<stable code>`, or "ok". */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

describe("support's operator reason follows ops.reason.* (ACA-1107)", () => {
  let op: AuthData;

  beforeAll(async () => {
    op = await operatorWithCapabilities(["support", "platform_config"], { name: "Rhea Rule" });
    for (const [key, value, reason] of [
      [MIN, 20, "raising the shortest operator reason to twenty"],
      [MAX, 1000, "allowing operator reasons of up to a thousand"],
    ] as const)
      await settings.putValue(
        { idempotencyKey: idem(), scope: "platform", key, value, reason },
        { authData: op },
      );
  });

  afterAll(async () => {
    if (!op) return;
    for (const key of [MIN, MAX])
      await settings.resetValueWithReason(
        {
          idempotencyKey: idem(),
          scope: "platform",
          key,
          reason: "putting the operator reason rule back to its default",
        },
        { authData: op },
      );
  });

  const retry = (reason: string) =>
    support.operatorRetryDeadLetter(
      { id: "dlv_reason_rule", idempotencyKey: idem(), reason },
      { authData: op },
    );

  it("with the minimum raised to 20, 19 characters are refused and 20 pass the reason check", async () => {
    expect(await outcome(retry("x".repeat(19)))).toBe(SHORT);
    expect(await outcome(retry("x".repeat(20)))).toMatch(/^not_found/);
  });

  it("with the maximum above 500, a 600-character reason passes the reason check", async () => {
    expect(await outcome(retry("x".repeat(600)))).toMatch(/^not_found/);
    expect(await outcome(retry("x".repeat(1001)))).toBe(SHORT);
  });

  it("a 600-character reason goes through support to config (the announcement): config applies the rule support sent", async () => {
    // State operational with no message: no banner, the platform's normal state.
    const r = await support.setAnnouncement(
      {
        idempotencyKey: idem(),
        state: "operational",
        message: null,
        until: null,
        reason: "y".repeat(600),
      },
      { authData: op },
    );
    expect(r.state).toBe("operational");
  });
});
