import { afterAll, describe, expect, it } from "vitest";
import { settings, website } from "~encore/clients";

import { idem } from "#lib/testing";
import { operatorWithCapabilities } from "../../../../platform/support/src/contracts/testing/test-world";
import { outcome } from "./test-world";

/*
 * The website's operator endpoints follow the platform setting `ops.reason.minLength` (CN-33a): the
 * Settings client reads it on the first operator call, so this is the first website call of this
 * file. The test lives in the website service on purpose: website already calls settings, a test
 * of the settings service calling website would close a service cycle.
 */

const MIN = "ops.reason.minLength";
const SHORT = "invalid_argument/operator_reason_must_be_characters";

describe("the website's operator reason follows ops.reason.minLength", () => {
  let both: Awaited<ReturnType<typeof operatorWithCapabilities>> | null = null;

  afterAll(async () => {
    if (!both) return;
    await settings.resetValueWithReason(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: MIN,
        reason: "putting the shortest reason back to its default",
      },
      { authData: both },
    );
  });

  it("raised to 20, a 15-character reason is refused and a 25-character one passes the reason check", async () => {
    both = await operatorWithCapabilities(["website", "platform_config"], { name: "Walt Both" });
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: MIN,
        value: 20,
        reason: "raising the shortest operator reason to twenty",
      },
      { authData: both },
    );
    const status = (reason: string) =>
      website.setWebsiteStatus(
        { idempotencyKey: idem(), key: "no_such_chip", status: "live", reason },
        { authData: both! },
      );
    // The reason is checked before anything else: short is refused, long enough gets as far as
    // the missing chip.
    expect(await outcome(status("fifteen chars.."))).toBe(SHORT);
    expect(await outcome(status("x".repeat(25)))).toBe("not_found/website_not_found");
  });
});
