/**
 * The `club` kit colourway (ACA-1481): the recolour, the contrast fallback and the academy
 * setting. The resolver is `colourwayColours` in @academorix/brand (no test runner of its own);
 * the theme read is this app's `avatarClubTheme`.
 */
import {
  AVATAR_BACKGROUNDS,
  AVATAR_CLUB_MIN_CONTRAST,
  AVATAR_COLOURWAY_NAMES,
  avatarPageDefs,
  avatarSvg,
  colourwayColours,
  hexContrast,
  type AvatarCharacter,
} from "@academorix/brand/avatars";
import { AVATAR_EXTRAS, avatarCharacter, parseAvatarConfig } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { KITS_IN_OUR_COLOURS, avatarClubTheme, kitsInOurColours } from "../avatar-club.function";

const NAVY = "#1f3a93";
const GOLD = "#f2c230";
const THEME = { primary: NAVY, accent: GOLD };

const kid = (over: Partial<AvatarCharacter> = {}): AvatarCharacter => ({
  style: "flat",
  head: "round",
  skin: "s3",
  hair: "short",
  tone: "black",
  expression: "smile",
  background: "sky",
  outfit: "football",
  colourway: "club",
  ...over,
});

describe("the club colourway", () => {
  it("is the last colourway, and the server accepts it on the kit extra", () => {
    expect(AVATAR_COLOURWAY_NAMES).toEqual(["home", "away", "third", "club"]);
    expect(AVATAR_EXTRAS.kit).toContain("kit-club");
    expect(parseAvatarConfig({ extras: ["kit-club"] }, "athlete")).toEqual({
      ok: true,
      config: { extras: ["kit-club"] },
    });
    const c = avatarCharacter({
      role: "athlete",
      sportKey: "football",
      avatar: { extras: ["kit-club"] },
    });
    expect(c.colourway).toBe("club");
  });

  it("keeps the fixed pairs of home, away and third", () => {
    expect(colourwayColours("home", THEME).parts).toEqual(["kit", "trim"]);
    expect(colourwayColours("away", THEME).parts).toEqual(["light", "kit"]);
    expect(colourwayColours("third", THEME).parts).toEqual(["ink", "kit"]);
    expect(colourwayColours(null, THEME).colourway).toBe("home");
    for (const w of ["home", "away", "third"] as const)
      expect(colourwayColours(w, THEME).colours).toBeNull();
  });

  it("recolours the kit in the academy's primary and accent", () => {
    const got = colourwayColours("club", THEME, AVATAR_BACKGROUNDS.sky.base);
    expect(got).toEqual({ colourway: "club", parts: ["club", "clubTrim"], colours: [NAVY, GOLD] });
    const svg = avatarSvg(kid(), { club: THEME });
    expect(svg).toContain(NAVY);
    expect(svg).toContain(GOLD);
    // The academy's brand colour (`kitColour`) is not what a club kit wears.
    expect(avatarSvg(kid(), { club: THEME, kitColour: "#c0392b" })).not.toContain("#c0392b");
    // Soft 3D shades it through its own gradients, defined once per page too.
    expect(avatarSvg(kid({ style: "soft3d" }), { club: THEME, id: "x" })).toContain("url(#x-club)");
    const page = avatarPageDefs(null, THEME).map((n) => String(n.attrs.id));
    expect(page).toEqual(expect.arrayContaining(["acx-av-club", "acx-av-clubTrim"]));
    expect(avatarPageDefs(null, null).map((n) => String(n.attrs.id))).not.toContain("acx-av-club");
  });

  it("falls back to home below 3:1, body against trim or against the ground", () => {
    const home = avatarSvg(kid({ colourway: "home" }));
    // Body and trim too close.
    expect(hexContrast(NAVY, "#2b4ba8")).toBeLessThan(AVATAR_CLUB_MIN_CONTRAST);
    expect(colourwayColours("club", { primary: NAVY, accent: "#2b4ba8" }).colourway).toBe("home");
    expect(avatarSvg(kid(), { club: { primary: NAVY, accent: "#2b4ba8" } })).toBe(home);
    // Body too close to the avatar's ground (a pale kit on the pale sky background).
    const pale = { primary: "#cfe6fb", accent: "#1a2213" };
    expect(hexContrast(pale.primary, pale.accent)).toBeGreaterThan(AVATAR_CLUB_MIN_CONTRAST);
    expect(colourwayColours("club", pale, AVATAR_BACKGROUNDS.sky.base).colourway).toBe("home");
    expect(avatarSvg(kid(), { club: pale })).toBe(home);
    // The same pale kit reads on a darker ground (no ground known: only body against trim).
    expect(colourwayColours("club", pale).colourway).toBe("club");
  });

  it("falls back to home with no theme, or colours that are not hex", () => {
    const home = avatarSvg(kid({ colourway: "home" }));
    expect(avatarSvg(kid())).toBe(home);
    expect(avatarSvg(kid(), { club: null })).toBe(home);
    for (const bad of [null, "", "red", "url(#x)", '"><script>', "#12"]) {
      expect(colourwayColours("club", { primary: bad, accent: GOLD }).colourway).toBe("home");
      expect(colourwayColours("club", { primary: NAVY, accent: bad }).colourway).toBe("home");
    }
  });

  it("draws home when the academy setting is off", () => {
    expect(KITS_IN_OUR_COLOURS).toBe("avatars.kitsInOurColours");
    expect(kitsInOurColours(undefined)).toBe(true);
    expect(kitsInOurColours(true)).toBe(true);
    expect(kitsInOurColours(false)).toBe(false);
    const off = avatarClubTheme({ primary: NAVY, accent: GOLD }, false);
    expect(off).toEqual({ primary: NAVY, accent: GOLD, enabled: false });
    expect(colourwayColours("club", off).colourway).toBe("home");
    expect(avatarSvg(kid(), { club: off })).toBe(avatarSvg(kid({ colourway: "home" })));
  });

  it("reads the colours from the academy's theme, as hex", () => {
    expect(avatarClubTheme(null, true)).toBeNull();
    expect(avatarClubTheme({ primary: null, accent: GOLD }, true)).toBeNull();
    expect(avatarClubTheme({ primary: "not a colour" }, true)).toBeNull();
    const fromOklch = avatarClubTheme(
      { primary: "oklch(0.35 0.15 265)", accent: "oklch(0.85 0.16 90)" },
      true,
    )!;
    expect(fromOklch.primary).toMatch(/^#[0-9a-f]{6}$/);
    expect(fromOklch.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(colourwayColours("club", fromOklch, AVATAR_BACKGROUNDS.mint.base).colourway).toBe(
      "club",
    );
    // An accent the academy left unset is derived from the primary, like the app theme's.
    const derived = avatarClubTheme({ primary: NAVY }, true)!;
    expect(derived.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(derived.accent).not.toBe(derived.primary);
  });
});
