import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canSaveConsent,
  consentGate,
  consentSelection,
  type ConsentInput,
} from "./assistant-consent-model";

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

describe("consent form", () => {
  const f = { loadedPreset: undefined, picked: null, settingsLoaded: true } as const;
  it("preselects nothing while permissions are loading", () => {
    assert.equal(consentSelection(f), null);
    assert.equal(canSaveConsent(f), false);
  });
  it("never preselects the server's default for someone who has not answered (N5a)", () => {
    assert.equal(consentSelection({ ...f, loadedPreset: "read_and_act" }), null);
    assert.equal(canSaveConsent({ ...f, loadedPreset: "read_and_act" }), false);
    assert.equal(consentSelection({ ...f, loadedPreset: "read_only", picked: "custom" }), "custom");
  });
  it("saves nothing until the settings have loaded", () => {
    assert.equal(canSaveConsent({ ...f, picked: "ask_first", settingsLoaded: false }), false);
    assert.equal(canSaveConsent({ ...f, picked: "ask_first" }), true);
  });
});
