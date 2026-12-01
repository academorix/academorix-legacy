import { describe, expect, it } from "vitest";

import { portraitWithAvatar } from "../player-card";

describe("portraitWithAvatar (row 12.25)", () => {
  const photo = { kind: "photo", uri: "https://files.example/p.jpg" } as const;

  it("draws the signed avatar render over the photo", () => {
    expect(
      portraitWithAvatar({ portrait: photo, photoConsent: true }, "https://files.example/a.png"),
    ).toEqual({ kind: "avatar", uri: "https://files.example/a.png" });
  });

  it("keeps the server's portrait while the render is unsigned", () => {
    expect(portraitWithAvatar({ portrait: photo, photoConsent: true }, null)).toBe(photo);
    expect(portraitWithAvatar({ portrait: photo, photoConsent: true }, undefined)).toBe(photo);
  });

  it("never shows an avatar without photo consent", () => {
    const none = { kind: "silhouette", reason: "no_consent" } as const;
    expect(
      portraitWithAvatar({ portrait: none, photoConsent: false }, "https://files.example/a.png"),
    ).toBe(none);
  });
});
