import { describe, expect, it } from "vitest";

import { CARD_TIER_THRESHOLDS, RATING_TIER_BANDS, TIER_LABEL, tierHasSheen } from "../card-config";
import {
  cardNumbersHidden,
  DEFAULT_CARD_SETTINGS,
  HIDE_NUMBERS_AGE_MAX,
  HIDE_NUMBERS_AGE_MIN,
  validateCardSettings,
} from "../card-settings";
import {
  latestSpecials,
  SPECIAL_CARD_KINDS,
  SPECIAL_CARD_LABEL,
  specialBadge,
  validateSpecialCard,
} from "../card-specials";
import {
  applyCardSettings,
  buildPlayerCard,
  cardPortrait,
  cardShareDecision,
  hideCardNumbers,
  shareableCard,
  tierFor,
  withSpecial,
  type PlayerCardView,
} from "../player-card";
import { ratingTier, SPORTS } from "#core/sports/sports";

const kid = { firstName: "Omar", lastName: "Haddad" };

describe("tiers by overall", () => {
  it.each([
    [0, "bronze", "Bronze"],
    [64, "bronze", "Bronze"],
    [65, "silver", "Silver"],
    [74, "silver", "Silver"],
    [75, "gold", "Gold"],
    [84, "gold", "Gold"],
    [85, "diamond", "Elite"],
    [99, "diamond", "Elite"],
  ] as const)("%i → %s (%s)", (overall, tier, label) => {
    expect(ratingTier(overall)).toBe(tier);
    expect(tierFor(SPORTS.football.card.tiers, overall)).toBe(tier);
    expect(TIER_LABEL[tier]).toBe(label);
  });

  it("the bands come from the one threshold table", () => {
    expect(CARD_TIER_THRESHOLDS).toEqual({ silver: 65, gold: 75, elite: 85 });
    expect(RATING_TIER_BANDS.map((b) => b.min)).toEqual([85, 75, 65, 0]);
  });

  it("only Elite has the sheen", () => {
    expect(tierHasSheen("diamond")).toBe(true);
    for (const t of ["bronze", "silver", "gold", null] as const)
      expect(tierHasSheen(t)).toBe(false);
  });
});

describe("relative rating for juniors", () => {
  it("names the age group a junior's overall is relative to", () => {
    const c = buildPlayerCard({
      sportKey: "football",
      values: { pac: 80, sho: 76 },
      athlete: kid,
      ageGroup: "u10",
    });
    expect(c.ratedAgainst).toBe("U10");
  });

  it("is null for open groups and untiered layouts", () => {
    expect(
      buildPlayerCard({ sportKey: "football", values: {}, athlete: kid, ageGroup: "Open" })
        .ratedAgainst,
    ).toBeNull();
    expect(
      buildPlayerCard({ sportKey: "swimming", values: {}, athlete: kid, ageGroup: "U12" })
        .ratedAgainst,
    ).toBeNull();
  });
});

describe("hideNumbersUnderAge", () => {
  it("hides under the age, not at it", () => {
    const s = { hideNumbersUnderAge: 10 };
    expect(cardNumbersHidden(s, 9)).toBe(true);
    expect(cardNumbersHidden(s, 10)).toBe(false);
    expect(cardNumbersHidden(DEFAULT_CARD_SETTINGS, 6)).toBe(false);
  });

  it("validates the age", () => {
    expect(validateCardSettings({ hideNumbersUnderAge: null })).toEqual({});
    expect(validateCardSettings({ hideNumbersUnderAge: 10 })).toEqual({});
    expect(validateCardSettings({ hideNumbersUnderAge: HIDE_NUMBERS_AGE_MIN - 1 })).toHaveProperty(
      "hideNumbersUnderAge",
    );
    expect(validateCardSettings({ hideNumbersUnderAge: HIDE_NUMBERS_AGE_MAX + 1 })).toHaveProperty(
      "hideNumbersUnderAge",
    );
    expect(validateCardSettings({ hideNumbersUnderAge: 9.5 })).toHaveProperty(
      "hideNumbersUnderAge",
    );
    expect(validateCardSettings({ hideNumbersUnderAge: "9" })).toHaveProperty(
      "hideNumbersUnderAge",
    );
  });

  const cards: PlayerCardView[] = [
    buildPlayerCard({
      sportKey: "football",
      values: { pac: 81, sho: 77, pas: 70, position: "ST" },
      previous: { pac: 70 },
      athlete: kid,
    }),
    buildPlayerCard({ sportKey: "swimming", values: { free50: 31.42 }, athlete: kid }),
    buildPlayerCard({
      sportKey: "tennis",
      values: { serve: 70, forehand: 72 },
      athlete: kid,
      externals: { ladder: { rank: 3, of: 12 }, recent: ["W", "L"] },
    }),
    buildPlayerCard({
      sportKey: "basketball",
      values: { shooting: 70 },
      athlete: kid,
      externals: { statLine: { pts: 12, reb: 4, ast: 3, fgPct: 44 } },
    }),
    buildPlayerCard({ sportKey: "karate", values: { belt: "Yellow", kata: 60 }, athlete: kid }),
    buildPlayerCard({ sportKey: "gymnastics", values: { level: 4, floor: 5 }, athlete: kid }),
    buildPlayerCard({ sportKey: "athletics", values: { m100: 13.2 }, athlete: kid }),
  ];

  it.each(cards.map((c) => [c.layout, c] as const))(
    "%s: no number survives, tier and name do",
    (_, card) => {
      const h = hideCardNumbers(card);
      expect(h.numbersHidden).toBe(true);
      expect(h.tier).toBe(card.tier);
      expect(h.athleteName).toBe(card.athleteName);
      const numeric = JSON.stringify({ ...h, summary: undefined, meta: undefined }).match(
        /"(overall|value|level|display|rank|delta|overallDelta)":\s*(-?\d|"\d)/,
      );
      expect(numeric).toBeNull();
      expect(h.summary).not.toMatch(/\d/);
    },
  );

  it("applyCardSettings uses the athlete's age", () => {
    const card = cards[0]!;
    expect(applyCardSettings(card, { hideNumbersUnderAge: 12 }, 9).numbersHidden).toBe(true);
    expect(applyCardSettings(card, { hideNumbersUnderAge: 12 }, 13)).toBe(card);
  });

  it("a hidden card stays hidden when shared", () => {
    const hidden = hideCardNumbers(cards[0]!);
    const shared = shareableCard(hidden, kid, cardShareDecision({ age: 8, guardianConsent: true }));
    expect(shared.numbersHidden).toBe(true);
    expect(shared.layout === "rating" && shared.overall).toBeNull();
  });
});

describe("special cards", () => {
  it("has the four kinds with labels", () => {
    expect(SPECIAL_CARD_KINDS.map((k) => SPECIAL_CARD_LABEL[k])).toEqual([
      "Player of the Match",
      "Most Improved",
      "Tournament",
      "Academy Graduate",
    ]);
  });

  it("requires a match or tournament name", () => {
    expect(validateSpecialCard({ kind: "player_of_match", title: " " })).toHaveProperty("title");
    expect(validateSpecialCard({ kind: "tournament", title: null })).toHaveProperty("title");
    expect(validateSpecialCard({ kind: "most_improved", title: null })).toEqual({});
    expect(validateSpecialCard({ kind: "graduate", title: "Class of 2026" })).toEqual({});
    expect(validateSpecialCard({ kind: "mvp", title: null })).toHaveProperty("kind");
  });

  it("is independent of the rating", () => {
    const bronze = buildPlayerCard({ sportKey: "football", values: { pac: 50 }, athlete: kid });
    const s = withSpecial(bronze, specialBadge({ kind: "player_of_match", title: "vs Al Riffa" }));
    expect(s.tier).toBe("bronze");
    expect(s.special?.label).toBe("Player of the Match");
    expect(s.summary).toContain("Player of the Match, vs Al Riffa");
  });

  it("keeps the latest card per kind", () => {
    const list = latestSpecials([
      { kind: "player_of_match", awardedOn: "2026-09-01" },
      { kind: "player_of_match", awardedOn: "2026-09-20" },
      { kind: "tournament", awardedOn: "2026-05-01" },
    ] as const);
    expect(list).toEqual([
      { kind: "player_of_match", awardedOn: "2026-09-20" },
      { kind: "tournament", awardedOn: "2026-05-01" },
    ]);
  });
});

describe("portrait and sharing as an image", () => {
  it("shows the silhouette without consent, even with a stored photo", () => {
    expect(
      cardPortrait({ photoConsent: false, photoUri: "file://p.jpg", cutoutUri: "file://c.png" }),
    ).toEqual({ kind: "silhouette", reason: "no_consent" });
  });

  it("prefers the cut-out, then the photo", () => {
    expect(
      cardPortrait({ photoConsent: true, photoUri: "file://p.jpg", cutoutUri: "file://c.png" }),
    ).toEqual({ kind: "cutout", uri: "file://c.png" });
    expect(cardPortrait({ photoConsent: true, photoUri: "file://p.jpg", cutoutUri: null })).toEqual(
      { kind: "photo", uri: "file://p.jpg" },
    );
    expect(cardPortrait({ photoConsent: true, photoUri: null, cutoutUri: null })).toEqual({
      kind: "silhouette",
      reason: "no_photo",
    });
  });

  it("shares a picture only with photo consent", () => {
    expect(cardShareDecision({ age: 30, guardianConsent: false })).toMatchObject({
      allowed: true,
      image: false,
    });
    expect(cardShareDecision({ age: 30, guardianConsent: true })).toMatchObject({ image: true });
    expect(cardShareDecision({ age: 12, guardianConsent: true })).toMatchObject({ image: true });
    expect(cardShareDecision({ age: 12, guardianConsent: false }).allowed).toBe(false);
  });
});
