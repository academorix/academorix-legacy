import { afterEach, describe, expect, it } from "vitest";
import { ai, config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { overrideRateLimitClock } from "../../../../../service-kit/rate-limit";
import { opsWorld } from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { AI_PLATFORM_OFF } from "../actions/api.action";

/*
 * "Check now" in Settings → AI (POST /ai/settings/check): owners / admins only, refused while the
 * platform kill switch is off, once a minute per academy, never metered. Under encore test the
 * engine is the fake, so the check "succeeds" without reaching a provider, and Settings → AI then
 * reads the recorded "callable" (shown as Ready) instead of "unknown" (Not checked yet).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const killSwitch = (value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key: "ai.engine", value, reason: "test" },
    { authData: operator },
  );
const check = (who: AuthData, idempotencyKey = idem()) =>
  ai.checkAiProvider({ idempotencyKey }, { authData: who });
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const x = e as { code?: string; message?: string };
    return `${x.code}: ${x.message}`;
  }
};

describe("Check now (the academy's provider check)", () => {
  /** An exact minute boundary: the pinned rate-limit clock's window start. */
  const WINDOW_START = Date.UTC(2026, 0, 1, 12, 0, 0);
  afterEach(() => overrideRateLimitClock(null));

  it("only owners / admins: a coach is refused", async () => {
    const X = await opsWorld("aichkperm");
    expect(await failure(check(X.headCoach))).toMatch(/^permission_denied: /);
  });

  it("checks the provider in effect, records the outcome and costs nothing", async () => {
    const X = await opsWorld("aichkrun");
    const before = await ai.aiSettings({ authData: X.owner });
    const r = await check(X.owner);
    expect(r.result.provider).toBe(before.provider);
    expect(r.result.status).toBe("callable");
    const shown = r.settings.providers.find((p) => p.id === r.result.provider);
    expect(shown?.modelStatus).toBe("callable");
    // No question was metered: Settings → AI still counts no calls this month.
    expect(r.settings.usage?.calls ?? 0).toBe(before.usage?.calls ?? 0);
  });

  it("once a minute per academy; a retry with the same key answers the first result", async () => {
    const X = await opsWorld("aichkrate");
    // The limit counts fixed one-minute windows (lib/rate-limit.ts `rateLimitKey`), so on the wall
    // clock a first check at :59.8 and the next at :00.3 land in two windows and the second is let
    // through (ACA-2912: the ACA-2892 test track, 14:51:59.838 then 14:52:00.283). The handler
    // counts at `rateLimitNow()`, so the test pins that clock, as the station lookup does
    // (ACA-2172). The limit itself is untouched.
    let now = WINDOW_START;
    overrideRateLimitClock(() => now);
    const key = idem();
    const first = await check(X.owner, key);
    expect(await check(X.owner, key)).toEqual(first);
    now = WINDOW_START + 59_999; // still the same window, however long the calls took
    expect(await failure(check(X.owner))).toMatch(/^resource_exhausted: /);
  });

  it("is refused while the platform kill switch is off", async () => {
    const X = await opsWorld("aichkks");
    await killSwitch(false);
    try {
      expect(await failure(check(X.owner))).toBe(`failed_precondition: ${AI_PLATFORM_OFF}`);
    } finally {
      await killSwitch(null);
    }
  });
});
