/**
 * The from-18 rule for the Footbar data-sharing consent (ACA-2674): from 18 only the athlete
 * records it; under 18 only a guardian does; staff and coaches never do.
 */
import { describe, expect, it } from "vitest";

import {
  footbarConsentGiverOf,
  footbarConsentGiverRefusal,
  type FootbarConsentGiver,
} from "../../coaching/wearables";

const code = (adult: boolean, giver: FootbarConsentGiver) =>
  footbarConsentGiverRefusal({ adult, giver })?.code ?? null;

describe("footbarConsentGiverRefusal", () => {
  it("from 18 the athlete gives it for themself", () => {
    expect(code(true, "athlete")).toBeNull();
  });

  it("from 18 a guardian or a staff member is refused", () => {
    expect(code(true, "guardian")).toBe("wearables_adult_athlete_decides");
    expect(code(true, "other")).toBe("wearables_adult_athlete_decides");
  });

  it("under 18 a guardian gives it", () => {
    expect(code(false, "guardian")).toBeNull();
  });

  it("under 18 the athlete themself or a staff member is refused", () => {
    expect(code(false, "athlete")).toBe("wearables_guardian_decides");
    expect(code(false, "other")).toBe("wearables_guardian_decides");
  });

  it("every refusal carries words to show", () => {
    const refusals = [true, false].flatMap((adult) =>
      (["athlete", "guardian", "other"] as const).flatMap(
        (giver) => footbarConsentGiverRefusal({ adult, giver }) ?? [],
      ),
    );
    expect(refusals).toHaveLength(4);
    expect(refusals.every((r) => r.message.length > 20)).toBe(true);
  });
});

describe("footbarConsentGiverOf", () => {
  const ath = "ath_1";

  it("the athlete's own login is the athlete", () => {
    expect(footbarConsentGiverOf(ath, { athleteId: ath, childIds: [] })).toBe("athlete");
  });

  it("a guardian of the athlete is a guardian", () => {
    expect(footbarConsentGiverOf(ath, { athleteId: null, childIds: ["ath_2", ath] })).toBe(
      "guardian",
    );
  });

  it("anyone else, or an empty feed, is other", () => {
    expect(footbarConsentGiverOf(ath, { athleteId: "ath_2", childIds: ["ath_3"] })).toBe("other");
    expect(footbarConsentGiverOf(ath, {})).toBe("other");
    expect(footbarConsentGiverOf(ath, { athleteId: "" })).toBe("other");
  });
});
