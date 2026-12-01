import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  blockedLanguages,
  templateBlocks,
  testOutcome,
  unavailableFallbacks,
} from "../channels-model";

describe("channels card rules (13.8)", () => {
  it("reads a test result as one of three words", () => {
    assert.equal(testOutcome({ status: "sent" }), "sent");
    assert.equal(testOutcome({ status: "skipped" }), "skipped");
    assert.equal(testOutcome({ status: "failed" }), "failed");
    assert.equal(testOutcome({ status: "weird" as never }), "failed");
  });

  it("names the template languages that cannot send", () => {
    assert.equal(templateBlocks("APPROVED"), false);
    assert.equal(templateBlocks("PENDING"), false);
    assert.equal(templateBlocks("MISSING"), true);
    assert.deepEqual(
      blockedLanguages([
        { language: "en", status: "APPROVED" },
        { language: "ar", status: "REJECTED" },
        { language: "ru", status: "MISSING" },
      ]),
      ["ar", "ru"],
    );
  });

  it("finds fallback hops that are not set up", () => {
    const channels = [
      { channel: "sms", available: false },
      { channel: "email", available: true },
    ];
    assert.deepEqual(unavailableFallbacks(["sms", "email"], channels), ["sms"]);
    assert.deepEqual(unavailableFallbacks([], channels), []);
  });
});
