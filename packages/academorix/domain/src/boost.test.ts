import { describe, expect, it } from "vitest";

import {
  BOOST_PROMOTES,
  BOOST_STATES,
  boostBudgetBounds,
  boostPictureCheck,
  boostShownStatus,
  dailyFromTotal,
  metaReviewOf,
  boostDays,
  boostEditable,
  boostMaxSpendMinor,
  boostMaySpend,
  canTransitionBoost,
  maskAdAccountId,
  META_AGE_MIN,
  metaAmountToMinor,
  metaTargeting,
  validateBoostDraft,
  validateBoostMeta,
  type BoostDraft,
  type BoostMetaPart,
} from "./boost";

const NOW = new Date("2026-12-01T08:00:00Z");

const meta = (over: Partial<BoostMetaPart> = {}): BoostMetaPart => ({
  headline: "Free trial session",
  primaryText: "Bring your family to a free trial at our academy this month.",
  link: "https://demo.academorix.com/trial",
  area: { latitude: 25.2, longitude: 55.27, radiusKm: 10 },
  dailyBudgetMinor: 5_000,
  currency: "AED",
  ...over,
});

const draft = (over: Partial<BoostDraft> = {}): BoostDraft => ({
  name: "December trials",
  startsAt: "2026-12-02T00:00:00Z",
  endsAt: "2026-12-09T00:00:00Z",
  meta: meta(),
  ownChannels: ["email"],
  ...over,
});

describe("boost states", () => {
  it("lets a boost move only along its path", () => {
    expect(canTransitionBoost("draft", "submitted")).toBe(true);
    expect(canTransitionBoost("submitted", "launching")).toBe(true);
    expect(canTransitionBoost("launching", "active")).toBe(true);
    expect(canTransitionBoost("active", "paused")).toBe(true);
    expect(canTransitionBoost("paused", "active")).toBe(true);
    expect(canTransitionBoost("paused", "ended")).toBe(true);
    // never straight to spending, never back from an end
    expect(canTransitionBoost("draft", "launching")).toBe(false);
    expect(canTransitionBoost("draft", "active")).toBe(false);
    expect(canTransitionBoost("submitted", "active")).toBe(false);
    for (const end of ["ended", "failed", "cancelled"] as const)
      for (const s of BOOST_STATES) expect(canTransitionBoost(end, s)).toBe(false);
  });

  it("edits only a draft and counts launching as spending", () => {
    expect(BOOST_STATES.filter(boostEditable)).toEqual(["draft"]);
    expect(BOOST_STATES.filter(boostMaySpend)).toEqual(["launching", "active"]);
  });
});

describe("validateBoostDraft", () => {
  it("accepts a well-formed boost", () => {
    expect(validateBoostDraft(draft(), NOW)).toEqual([]);
    expect(validateBoostDraft(draft({ meta: null }), NOW)).toEqual([]);
    expect(validateBoostDraft(draft({ ownChannels: [] }), NOW)).toEqual([]);
  });

  it("needs Meta, own channels or both", () => {
    expect(validateBoostDraft(draft({ meta: null, ownChannels: [] }), NOW)).toContain(
      "Pick Meta, your own channels, or both",
    );
  });

  it("refuses dates in the past, backwards or over thirty days", () => {
    expect(validateBoostDraft(draft({ startsAt: "2026-11-30T00:00:00Z" }), NOW)).toContain(
      "The boost can't start in the past",
    );
    expect(
      validateBoostDraft(
        draft({ endsAt: "2026-12-01T00:00:00Z", startsAt: "2026-12-02T00:00:00Z" }),
        NOW,
      ),
    ).toContain("The boost ends after it starts");
    expect(validateBoostDraft(draft({ endsAt: "2027-01-15T00:00:00Z" }), NOW)).toContain(
      "A boost runs at most 30 days",
    );
    expect(validateBoostDraft(draft({ endsAt: "2026-12-02T06:00:00Z" }), NOW)).toContain(
      "An advert runs at least one day",
    );
  });

  it("refuses an unknown or repeated channel", () => {
    expect(validateBoostDraft(draft({ ownChannels: ["email", "email"] }), NOW)).toContain(
      "List each channel once",
    );
  });
});

describe("validateBoostMeta", () => {
  it("refuses personalisation fields in a public advert", () => {
    expect(validateBoostMeta(meta({ primaryText: "Hi {{first_name}}, join us" }))).toContain(
      "An advert is the same for everyone: remove the {{…}} fields",
    );
    expect(validateBoostMeta(meta({ headline: "{{team_name}} trials" }))).toContain(
      "An advert is the same for everyone: remove the {{…}} fields",
    );
  });

  it("needs an https public link without a sign-in", () => {
    expect(validateBoostMeta(meta({ link: "http://demo.academorix.com" }))).toContain(
      "The advert's link must start with https://",
    );
    expect(validateBoostMeta(meta({ link: "https://user:pw@demo.academorix.com" }))).toContain(
      "The advert's link can't carry a sign-in",
    );
    expect(validateBoostMeta(meta({ link: "https://localhost/x" }))).toContain(
      "The advert's link must be a public web address",
    );
    expect(validateBoostMeta(meta({ link: "not a link" }))).toContain(
      "The advert's link is not a web address",
    );
  });

  it("bounds the area and the daily budget in minor units", () => {
    expect(
      validateBoostMeta(meta({ area: { latitude: 25, longitude: 55, radiusKm: 0 } })),
    ).toContain("The area is 1 to 80 km around the venue");
    expect(
      validateBoostMeta(meta({ area: { latitude: 95, longitude: 55, radiusKm: 5 } })),
    ).toContain("Pick the area the advert is shown in");
    expect(validateBoostMeta(meta({ dailyBudgetMinor: 99 }))).toContain(
      "The daily budget is at least 1 AED",
    );
    expect(validateBoostMeta(meta({ dailyBudgetMinor: 1_000_001 }))).toContain(
      "The daily budget is at most 10,000 AED",
    );
    expect(validateBoostMeta(meta({ dailyBudgetMinor: 50.5 }))).toContain(
      "The daily budget is at least 1 AED",
    );
    expect(boostBudgetBounds("KWD")).toEqual({ min: 1_000, max: 10_000_000 });
  });

  it("needs the connected account's currency", () => {
    expect(validateBoostMeta(meta({ currency: "" }))).toContain("Connect the ad account first");
  });

  it("caps the text lengths", () => {
    expect(validateBoostMeta(meta({ headline: "x".repeat(41) }))).toContain(
      "The headline is longer than 40 characters",
    );
    expect(validateBoostMeta(meta({ primaryText: "x".repeat(501) }))).toContain(
      "The advert's text is longer than 500 characters",
    );
  });
});

describe("metaTargeting", () => {
  it("aims an advert at adults in the circle only", () => {
    const t = metaTargeting({ latitude: 25.2, longitude: 55.27, radiusKm: 10.4 });
    expect(t.age_min).toBe(META_AGE_MIN);
    expect(t.age_min).toBeGreaterThanOrEqual(18);
    expect(t.geo_locations.custom_locations).toEqual([
      { latitude: 25.2, longitude: 55.27, radius: 10, distance_unit: "kilometer" },
    ]);
    expect(Object.keys(t).sort()).toEqual(["age_max", "age_min", "geo_locations"]);
  });
});

describe("money helpers", () => {
  it("turns Meta's major-unit text into integer minor units without floats", () => {
    expect(metaAmountToMinor("12.34", "AED")).toBe(1_234);
    expect(metaAmountToMinor("0.1", "AED")).toBe(10);
    expect(metaAmountToMinor("7", "AED")).toBe(700);
    expect(metaAmountToMinor("1.0059", "AED")).toBe(100);
    expect(metaAmountToMinor("1.005", "KWD")).toBe(1_005);
    expect(metaAmountToMinor("-1", "AED")).toBeNull();
    expect(metaAmountToMinor("1e3", "AED")).toBeNull();
  });

  it("bounds the most a boost can spend by its days", () => {
    expect(boostDays("2026-12-02T00:00:00Z", "2026-12-09T00:00:00Z")).toBe(7);
    expect(boostDays("2026-12-02T00:00:00Z", "2026-12-02T12:00:00Z")).toBe(1);
    expect(boostMaxSpendMinor(5_000, "2026-12-02T00:00:00Z", "2026-12-09T00:00:00Z")).toBe(35_000);
  });

  it("shows only the last four digits of an ad account id", () => {
    expect(maskAdAccountId("act_100200300400")).toBe("•••• 0400");
    expect(maskAdAccountId("act_12")).toBe("••••");
  });
});

describe("what an advert promotes and its picture", () => {
  it("accepts the four kinds and a media picture, and refuses anything else", () => {
    for (const promote of BOOST_PROMOTES) expect(validateBoostMeta(meta({ promote }))).toEqual([]);
    expect(validateBoostMeta(meta({ imageKey: "img_0000000001" }))).toEqual([]);
    expect(validateBoostMeta(meta({ imageKey: null }))).toEqual([]);
    // A client sending a kind the flow doesn't have (what JSON from outside can carry).
    const unknownKind: BoostMetaPart = JSON.parse(
      JSON.stringify({ ...meta(), promote: "giveaway" }),
    );
    expect(validateBoostMeta(unknownKind)).toContain("Pick what the advert promotes");
    // A coach's official photo (`stf_`) or a link is never an advert's picture.
    for (const imageKey of ["stf_0000000001", "https://example.com/a.jpg", "img_x"])
      expect(validateBoostMeta(meta({ imageKey }))).toContain(
        "Pick a picture from your academy's media",
      );
  });
});

describe("the picture's photo consent check", () => {
  const yes = new Set(["ath_maya001", "ath_layla02"]);
  const covered = (id: string) => yes.has(id);

  it("passes only when every tagged athlete is covered", () => {
    expect(
      boostPictureCheck({ people: "athletes", athletes: ["ath_maya001", "ath_layla02"] }, covered),
    ).toEqual({
      ok: true,
      athletes: [
        { id: "ath_maya001", covered: true },
        { id: "ath_layla02", covered: true },
      ],
    });
    const one = boostPictureCheck(
      { people: "athletes", athletes: ["ath_maya001", "ath_layla02", "ath_hana003"] },
      covered,
    );
    expect(one.ok).toBe(false);
    expect(one.athletes.filter((a) => !a.covered).map((a) => a.id)).toEqual(["ath_hana003"]);
  });

  it("refuses an untagged picture of athletes and a missing declaration; nobody or staff pass", () => {
    expect(boostPictureCheck({ people: "athletes", athletes: [] }, covered).ok).toBe(false);
    expect(boostPictureCheck(null, covered).ok).toBe(false);
    expect(boostPictureCheck({ people: "none", athletes: [] }, covered).ok).toBe(true);
    expect(boostPictureCheck({ people: "staff", athletes: [] }, covered).ok).toBe(true);
    // A picture of "nobody" that tags someone is inconsistent: refused.
    expect(boostPictureCheck({ people: "none", athletes: ["ath_maya001"] }, covered).ok).toBe(
      false,
    );
  });
});

describe("how a boost is shown", () => {
  it("says the board's words for each state and Meta's review", () => {
    expect(boostShownStatus("draft", true, null)).toBe("draft");
    expect(boostShownStatus("submitted", true, null)).toBe("waiting_approval");
    expect(boostShownStatus("launching", true, null)).toBe("sending");
    expect(boostShownStatus("active", true, null)).toBe("in_review");
    expect(boostShownStatus("active", true, "in_review")).toBe("in_review");
    expect(boostShownStatus("active", true, "approved")).toBe("running");
    expect(boostShownStatus("active", true, "not_approved")).toBe("not_approved");
    // Own channels only: nothing for Meta to review.
    expect(boostShownStatus("active", false, null)).toBe("running");
    expect(boostShownStatus("paused", true, "approved")).toBe("paused");
    expect(boostShownStatus("ended", true, "approved")).toBe("finished");
    expect(boostShownStatus("failed", true, null)).toBe("stopped");
    expect(boostShownStatus("failed", true, "not_approved")).toBe("not_approved");
    expect(boostShownStatus("cancelled", false, null)).toBe("cancelled");
  });

  it("reads Meta's review from the ad's effective status", () => {
    expect(metaReviewOf("PENDING_REVIEW")).toBe("in_review");
    expect(metaReviewOf("IN_PROCESS")).toBe("in_review");
    expect(metaReviewOf("DISAPPROVED")).toBe("not_approved");
    expect(metaReviewOf("ACTIVE")).toBe("approved");
    expect(metaReviewOf("CAMPAIGN_PAUSED")).toBe("approved");
    expect(metaReviewOf("SOMETHING_NEW")).toBeNull();
  });
});

describe("a total budget", () => {
  it("is spread over the days, rounded down so the most spent never passes it", () => {
    expect(dailyFromTotal(60_000, "2026-12-01T00:00:00Z", "2026-12-13T00:00:00Z")).toBe(5_000);
    const daily = dailyFromTotal(10_000, "2026-12-01T00:00:00Z", "2026-12-04T00:00:00Z");
    expect(daily).toBe(3_333);
    expect(daily * 3).toBeLessThanOrEqual(10_000);
    expect(dailyFromTotal(10_000, "2026-12-04T00:00:00Z", "2026-12-01T00:00:00Z")).toBe(0);
    expect(dailyFromTotal(-5, "2026-12-01T00:00:00Z", "2026-12-04T00:00:00Z")).toBe(0);
  });
});
