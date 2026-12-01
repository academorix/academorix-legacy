import { errorCodeOf } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settings, support } from "~encore/clients";

import type { AuthData } from "../../../service-kit/auth-data";
import { idem } from "../../../service-kit/testing";
import { STEP_UP_ACTIONS_KEY } from "../modules/support/actions/step-up-actions";
import { operatorWithCapabilities } from "../contracts/testing/test-world";

/*
 * The operator step-up policy (R1-108c, ACA-1051): the platform setting
 * `support.operator.stepUpActions` makes a listed lower-stakes write ask for a fresh second factor
 * too. The value is set BEFORE this file's first support call that reads it, so support's cached
 * platform set is the one with the action listed (each test file runs in its own process).
 *
 * The dead-letter retry is listed: with a factor proved 11 minutes ago it is refused with
 * `operator_step_up_required` before the reason or the delivery are looked at; with a fresh one
 * it gets as far as `not_found` for the made-up delivery. Revoking an academy invite is not
 * listed: a stale factor still reaches its own `not_found`.
 */

const STEP_UP = "permission_denied/operator_step_up_required";

/** The refusal as `<encore code>/<stable code>`, or "ok". */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (typeof e !== "object" || e === null) return `thrown/${String(e)}`;
    const code = "code" in e ? String(e.code) : "-";
    return `${code}/${errorCodeOf("details" in e ? e.details : undefined) ?? "-"}`;
  }
};

describe("the operator step-up policy (ACA-1051)", () => {
  let admin: AuthData;
  let fresh: AuthData;
  let stale: AuthData;

  beforeAll(async () => {
    admin = await operatorWithCapabilities(["support", "platform_config"], {
      name: "Stella Policy",
    });
    fresh = await operatorWithCapabilities(["support"], { name: "Fred Fresh" });
    stale = await operatorWithCapabilities(["support"], { name: "Stan Stale", fresh: false });
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: STEP_UP_ACTIONS_KEY,
        value: ["deadLetterRetry"],
        reason: "dead-letter retries resend mail: ask for a fresh factor first",
      },
      { authData: admin },
    );
  });

  afterAll(async () => {
    if (!admin) return;
    await settings.resetValueWithReason(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: STEP_UP_ACTIONS_KEY,
        reason: "putting the operator step-up policy back to its default",
      },
      { authData: admin },
    );
  });

  const retry = (a: AuthData) =>
    support.operatorRetryDeadLetter(
      {
        id: "dlv_step_up_policy",
        idempotencyKey: idem(),
        reason: "the provider was down at 09:00",
      },
      { authData: a },
    );

  it("a listed write asks a stale factor to confirm again", async () => {
    expect(await outcome(retry(stale))).toBe(STEP_UP);
  });

  it("a listed write passes the step-up with a fresh factor", async () => {
    expect(await outcome(retry(fresh))).toMatch(/^not_found/);
  });

  it("a write that is not listed does not ask", async () => {
    const r = await outcome(
      support.revokeAcademyInvite({ id: "inv_step_up_policy" }, { authData: stale }),
    );
    expect(r).not.toBe(STEP_UP);
  });

  it("the setting refuses an action that is not on the optional list", async () => {
    const r = await outcome(
      settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "platform",
          key: STEP_UP_ACTIONS_KEY,
          value: ["suspend"],
          reason: "trying to list an always-asking write as optional",
        },
        { authData: admin },
      ),
    );
    expect(r).toMatch(/^invalid_argument/);
  });

  it("an operator without platform_config cannot change the policy", async () => {
    const r = await outcome(
      settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "platform",
          key: STEP_UP_ACTIONS_KEY,
          value: [],
          reason: "turning the extra step-up off without the role",
        },
        { authData: fresh },
      ),
    );
    expect(r).not.toBe("ok");
  });
});
