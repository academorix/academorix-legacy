import { describe, expect, it } from "vitest";

import { CARD_TERMINAL_SDK } from "../../__tests__/card-terminal-sdk.fixture";
import { sdkRefusal } from "../sdk-refusal.function";

describe("sdkRefusal", () => {
  it("answers permission_denied for a refused Bluetooth or location permission on either platform", () => {
    for (const error of [
      CARD_TERMINAL_SDK.error.iosBluetoothDenied,
      CARD_TERMINAL_SDK.error.androidBluetoothDenied,
      CARD_TERMINAL_SDK.error.androidLocationOff,
    ])
      expect(sdkRefusal(error)).toEqual({
        ok: false,
        error: { code: "permission_denied", capability: "card_terminal" },
      });
  });

  it("answers unavailable for anything else and never carries the SDK's message", () => {
    const refusal = sdkRefusal(CARD_TERMINAL_SDK.error.iosDeclined);
    expect(refusal).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "card_terminal" },
    });
    expect(JSON.stringify(refusal)).not.toContain("declined");
  });
});
