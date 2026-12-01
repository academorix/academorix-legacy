import { describe, expect, it } from "vitest";

import { CARD_TERMINAL_SDK } from "../../__tests__/card-terminal-sdk.fixture";
import { paymentOutcome } from "../payment-outcome.function";

describe("paymentOutcome", () => {
  it("reads the intent's status on either platform", () => {
    expect(paymentOutcome({ paymentIntent: { id: "pi_1", status: "succeeded" } })).toBe(
      "succeeded",
    );
    expect(paymentOutcome({ paymentIntent: { id: "pi_1", status: "SUCCEEDED" } })).toBe(
      "succeeded",
    );
    expect(paymentOutcome({ paymentIntent: { id: "pi_1", status: "requiresCapture" } })).toBe(
      "processing",
    );
    expect(paymentOutcome({ paymentIntent: { id: "pi_1", status: "PROCESSING" } })).toBe(
      "processing",
    );
    expect(paymentOutcome({ paymentIntent: { id: "pi_1", status: "canceled" } })).toBe("canceled");
    expect(
      paymentOutcome({ paymentIntent: { id: "pi_1", status: "REQUIRES_PAYMENT_METHOD" } }),
    ).toBe("declined");
  });

  it("reads a declined or cancelled card from the SDK's error code", () => {
    expect(paymentOutcome({ error: CARD_TERMINAL_SDK.error.iosDeclined })).toBe("declined");
    expect(paymentOutcome({ error: CARD_TERMINAL_SDK.error.androidDeclined })).toBe("declined");
    expect(paymentOutcome({ error: CARD_TERMINAL_SDK.error.androidCanceled })).toBe("canceled");
  });

  it("answers null when the answer says nothing about the card", () => {
    expect(paymentOutcome({ error: CARD_TERMINAL_SDK.error.iosNotConnected })).toBeNull();
    expect(paymentOutcome({ error: CARD_TERMINAL_SDK.error.offModule })).toBeNull();
    expect(paymentOutcome({})).toBeNull();
    expect(paymentOutcome({ paymentIntent: { id: "pi_1", status: "sdk_99" } })).toBeNull();
  });
});
