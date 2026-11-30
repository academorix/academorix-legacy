import { describe, expect, it } from "vitest";

import { sdkName } from "../sdk-name.function";

describe("sdkName", () => {
  it("reads iOS case names and Android enum names the same way", () => {
    expect(sdkName("waitingForInput")).toBe("waiting_for_input");
    expect(sdkName("WAITING_FOR_INPUT")).toBe("waiting_for_input");
    expect(sdkName("requiresCapture")).toBe("requires_capture");
    expect(sdkName("TAP_TO_PAY_DEVICE")).toBe("tap_to_pay_device");
    expect(sdkName("declinedByStripeAPI")).toBe("declined_by_stripe_api");
    expect(sdkName("stripeM2")).toBe("stripe_m2");
  });
});
