import type { CommunicationPrefs } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { prefsToAdopt } from "../contact-prefs-model";

const saved: CommunicationPrefs = { channels: ["push", "email"], language: "en" };
const edited: CommunicationPrefs = { channels: ["sms"], language: "ar" };

describe("prefsToAdopt", () => {
  it("adopts the guardian's saved prefs once, when they arrive", () => {
    expect(prefsToAdopt(null, { communication: saved })).toBe(saved);
  });
  it("waits while the guardian's link is not loaded", () => {
    expect(prefsToAdopt(null, undefined)).toBeNull();
  });
  it("never overwrites what is already in the editor (a later refetch)", () => {
    expect(prefsToAdopt(edited, { communication: saved })).toBeNull();
    expect(prefsToAdopt(saved, { communication: edited })).toBeNull();
  });
});
