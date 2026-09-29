import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const as = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};

describe("player card settings", () => {
  it("is readable by members and changed only by admins, validated", async () => {
    const sara = await as("sara@elite.academy");
    const s = await sara.playerCardSettings();
    expect(s.canManage).toBe(false);
    expect(s.settings.hideNumbersUnderAge).toBe(10);
    expect(
      await code(
        sara.savePlayerCardSettings({
          idempotencyKey: key(),
          settings: { hideNumbersUnderAge: 8 },
        }),
      ),
    ).toBe("permission_denied");

    const reem = await as("reem@elite.academy");
    expect((await reem.playerCardSettings()).canManage).toBe(true);
    expect(
      await code(
        reem.savePlayerCardSettings({
          idempotencyKey: key(),
          settings: { hideNumbersUnderAge: 2 },
        }),
      ),
    ).toBe("invalid_argument");
    const saved = await reem.savePlayerCardSettings({
      idempotencyKey: key(),
      settings: { hideNumbersUnderAge: null },
    });
    expect(saved.settings.hideNumbersUnderAge).toBeNull();
  });

  it("hides a junior's numbers for every viewer, decided by the server", async () => {
    // Adam is 9; the seeded limit is 10.
    for (const email of ["sara@elite.academy", "omar@elite.academy", "reem@elite.academy"]) {
      const c = await as(email);
      const x = await c.playerCardExtras("ath_adam");
      expect(x.numbersHidden).toBe(true);
      expect(x.hideNumbersUnderAge).toBe(10);
    }
    // Zain is 15.
    const zain = await as("zain@student.elite.academy");
    expect((await zain.playerCardExtras("ath_zain")).numbersHidden).toBe(false);
  });

  it("does not leak another family's athlete", async () => {
    const zain = await as("zain@student.elite.academy");
    expect(await code(zain.playerCardExtras("ath_adam"))).toBe("not_found");
  });
});

describe("special cards", () => {
  it("seeds one of each kind and lets the athlete's coach award more", async () => {
    const omar = await as("omar@elite.academy");
    const adam = await omar.playerCardExtras("ath_adam");
    expect(adam.specials[0]?.label).toBe("Player of the Match");
    expect(adam.can.awardSpecial).toBe(true);
    const s = await omar.awardSpecialCard({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      sportKey: "football",
      kind: "tournament",
      title: "Autumn Cup",
    });
    expect(s.label).toBe("Tournament");
    expect((await omar.playerCardExtras("ath_adam")).specials).toHaveLength(2);
    expect(
      await code(
        omar.awardSpecialCard({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          sportKey: "football",
          kind: "player_of_match",
          title: " ",
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("families can't award", async () => {
    const sara = await as("sara@elite.academy");
    expect(
      await code(
        sara.awardSpecialCard({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          sportKey: "football",
          kind: "most_improved",
          title: null,
        }),
      ),
    ).toBe("permission_denied");
  });
});

describe("card photo and consent", () => {
  it("guardians set a photo while consent is granted; the cut-out wins", async () => {
    const sara = await as("sara@elite.academy");
    const x = await sara.setCardPhoto({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      photoUri: "file:///p.jpg",
      cutoutUri: "file:///c.png",
    });
    expect(x.portrait).toEqual({ kind: "cutout", uri: "file:///c.png" });
  });

  it("without photo consent: no upload, silhouette only", async () => {
    // Layla's guardians have not given photo consent.
    const sara = await as("sara@elite.academy");
    const x = await sara.playerCardExtras("ath_layla");
    expect(x.photoConsent).toBe(false);
    expect(x.can.setPhoto).toBe(false);
    expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_consent" });
    expect(
      await code(
        sara.setCardPhoto({
          idempotencyKey: key(),
          athleteId: "ath_layla",
          photoUri: "file:///p.jpg",
          cutoutUri: null,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("withdrawing consent hides a stored photo", async () => {
    const sara = await as("sara@elite.academy");
    await sara.setCardPhoto({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      photoUri: "file:///p.jpg",
      cutoutUri: null,
    });
    // The latest guardian decision wins: Sara withdraws photo consent.
    await sara.setConsents({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      consents: { photo: false },
    });
    const x = await sara.playerCardExtras("ath_adam");
    expect(x.photoConsent).toBe(false);
    expect(x.portrait).toEqual({ kind: "silhouette", reason: "no_consent" });
    expect(x.can.setPhoto).toBe(false);
  });

  it("an athlete can't change their own card photo", async () => {
    const zain = await as("zain@student.elite.academy");
    expect(
      await code(
        zain.setCardPhoto({
          idempotencyKey: key(),
          athleteId: "ath_zain",
          photoUri: "file:///p.jpg",
          cutoutUri: null,
        }),
      ),
    ).toBe("permission_denied");
  });
});
