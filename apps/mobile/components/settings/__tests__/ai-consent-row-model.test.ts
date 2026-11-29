import { describe, expect, it } from "vitest";

import { selfConsentReadable, showAiConsentRow } from "../ai-consent-row-model";

/*
 * Settings' own Academorix AI consent row for an adult athlete (C9) follows the server's consent
 * list, which follows the academy's AI switch (D3, CTO ruling ACA-2588), never the platform engine.
 */

const ALWAYS = ["photo", "video", "medical_sharing", "data_sharing"] as const;
const self = "ath_self";

describe("showAiConsentRow", () => {
  it("shows the row while the server lists the AI question for the academy", () => {
    expect(
      showAiConsentRow({
        selfAthleteId: self,
        availability: { reason: null },
        visibleKinds: [...ALWAYS, "ai"],
      }),
    ).toBe(true);
  });

  it("hides the row while the academy's AI is off (the server leaves the AI question out)", () => {
    for (const reason of ["academy_off", "platform_off", null] as const)
      expect(
        showAiConsentRow({ selfAthleteId: self, availability: { reason }, visibleKinds: ALWAYS }),
      ).toBe(false);
  });

  it("follows the consent list, not the platform switch: platform off, academy asks", () => {
    expect(
      showAiConsentRow({
        selfAthleteId: self,
        availability: { reason: "platform_off" },
        visibleKinds: [...ALWAYS, "ai"],
      }),
    ).toBe(true);
  });

  it("never for an athlete under 18, nor without an own athlete record", () => {
    expect(
      showAiConsentRow({
        selfAthleteId: self,
        availability: { reason: "minor_athlete" },
        visibleKinds: [...ALWAYS, "ai"],
      }),
    ).toBe(false);
    expect(
      showAiConsentRow({
        selfAthleteId: null,
        availability: { reason: null },
        visibleKinds: [...ALWAYS, "ai"],
      }),
    ).toBe(false);
  });

  it("stays hidden while either answer is loading", () => {
    expect(
      showAiConsentRow({ selfAthleteId: self, availability: undefined, visibleKinds: ["ai"] }),
    ).toBe(false);
    expect(
      showAiConsentRow({
        selfAthleteId: self,
        availability: { reason: null },
        visibleKinds: undefined,
      }),
    ).toBe(false);
  });
});

describe("selfConsentReadable", () => {
  it("reads the own consent card only for an adult athlete once availability answered", () => {
    expect(selfConsentReadable(self, { reason: "academy_off" })).toBe(true);
    expect(selfConsentReadable(self, { reason: "minor_athlete" })).toBe(false);
    expect(selfConsentReadable(self, undefined)).toBe(false);
    expect(selfConsentReadable(null, { reason: null })).toBe(false);
  });
});
