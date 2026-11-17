import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { consentGate, type ConsentInput } from "./assistant-consent-model";

const base: ConsentInput = {
  enforced: true,
  unavailable: false,
  pending: false,
  failed: false,
  answeredAt: "",
};

describe("consentGate", () => {
  it("asks once: unanswered asks, answered does not", () => {
    assert.equal(consentGate(base), "ask");
    assert.equal(consentGate({ ...base, answeredAt: "2026-11-17T09:00:00.000Z" }), "answered");
  });
  it("never flashes the question before the server has answered", () => {
    assert.equal(consentGate({ ...base, pending: true }), "loading");
    assert.equal(consentGate({ ...base, enforced: undefined }), "loading");
  });
  it("does not guess when the answer failed", () => {
    assert.equal(consentGate({ ...base, failed: true }), "error");
  });
  it("asks nothing when AI is off or the server does not enforce choices", () => {
    assert.equal(consentGate({ ...base, unavailable: true }), "skip");
    assert.equal(consentGate({ ...base, enforced: false }), "skip");
  });
});
