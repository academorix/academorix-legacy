import { describe, expect, it } from "vitest";

import {
  AVATAR_TINTS,
  DEFAULT_AVATAR_GEOMETRY,
  ROLE_AVATAR_TINT,
  avatarHash,
  avatarTint,
  defaultAvatar,
  defaultAvatarSlash,
  isAvatarSeed,
} from "./default-avatars";
import { ROLE_AVATARS, ROLE_AVATAR_BOX, type AvatarRole } from "./role-avatars";
import { SPORTS, sport } from "./sports";

const ROLES: readonly AvatarRole[] = ["admin", "coach", "guardian", "athlete"];

/** WCAG 2 relative luminance and contrast ratio of two sRGB hex colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("default avatar picker", () => {
  it("is stable: the same id always gets the same tint", () => {
    expect(avatarHash("ath_000001")).toBe(avatarHash("ath_000001"));
    for (const id of ["ath_000001", "usr_9f3c2a", "0190a3b2-7c4e-7d11-8a55-1f2e3d4c5b6a"]) {
      const first = defaultAvatar({ role: "athlete", seed: id });
      for (let i = 0; i < 5; i++)
        expect(defaultAvatar({ role: "athlete", seed: id })).toEqual(first);
      // The tint follows the person, not the role or the sport they are shown under.
      expect(defaultAvatar({ role: "guardian", seed: id }).tint).toBe(first.tint);
      expect(defaultAvatar({ role: "athlete", seed: id, sportKey: "tennis" }).tint).toBe(
        first.tint,
      );
    }
  });

  it("pins the hash, so a refactor cannot silently reshuffle everyone", () => {
    expect(avatarHash("ath_000001")).toBe(PINNED.ath_000001);
    expect(avatarHash("usr_9f3c2a")).toBe(PINNED.usr_9f3c2a);
  });

  it("spreads sequential and random-looking ids evenly over the palette", () => {
    const n = AVATAR_TINTS.length;
    const families: ((i: number) => string)[] = [
      (i) => `ath_${String(i).padStart(6, "0")}`,
      (i) => `usr_${(i * 2654435761).toString(16)}`,
      (i) => `0190a3b2-7c4e-7d11-8a55-${String(i).padStart(12, "0")}`,
    ];
    for (const make of families) {
      const counts = new Map<string, number>();
      const total = 6000;
      for (let i = 0; i < total; i++) {
        const key = avatarTint(make(i), "athlete").key;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      expect(counts.size).toBe(n);
      for (const c of counts.values()) {
        expect(c).toBeGreaterThan((total / n) * 0.85);
        expect(c).toBeLessThan((total / n) * 1.15);
      }
    }
    // A short roster does not come out one colour either.
    const roster = new Set(
      Array.from(
        { length: 12 },
        (_, i) => avatarTint(`ath_${String(i + 1).padStart(6, "0")}`, "athlete").key,
      ),
    );
    expect(roster.size).toBeGreaterThanOrEqual(4);
  });

  it("never hashes personal data: names, emails and phone numbers are refused", () => {
    for (const personal of [
      "Reem Al Hashimi",
      "Reem",
      "reem@example.com",
      "+971 50 123 4567",
      "+971501234567",
      "",
      "ab",
      null,
      undefined,
    ]) {
      expect(isAvatarSeed(personal), String(personal)).toBe(false);
      for (const role of ROLES) expect(avatarTint(personal, role).key).toBe(ROLE_AVATAR_TINT[role]);
    }
    for (const id of ["ath_000001", "usr_9f3c2a", "0190a3b2-7c4e-7d11-8a55-1f2e3d4c5b6a", "stf-12"])
      expect(isAvatarSeed(id), id).toBe(true);
  });

  it("reads nothing but role, seed, sport and initials", () => {
    const base = defaultAvatar({ role: "athlete", seed: "ath_000001", sportKey: "football" });
    const withExtras = defaultAvatar({
      role: "athlete",
      seed: "ath_000001",
      sportKey: "football",
      name: "Reem Al Hashimi",
      dateOfBirth: "2016-01-01",
    } as Parameters<typeof defaultAvatar>[0]);
    expect(withExtras).toEqual(base);
    // Initials are drawn, never hashed.
    expect(defaultAvatar({ role: "athlete", seed: "ath_000001", initials: "RH" }).tint).toBe(
      base.tint,
    );
  });

  it("keeps the role colours when there is no seed", () => {
    for (const role of ROLES) {
      const t = defaultAvatar({ role }).tint;
      expect(t.key).toBe(ROLE_AVATAR_TINT[role]);
      expect(t.ground.hex).toBe(ROLE_AVATARS[role].background);
      expect(t.ink.hex).toBe(ROLE_AVATARS[role].stroke);
      expect(t.slash.hex).toBe(ROLE_AVATARS[role].slash);
    }
  });
});

describe("default avatar art", () => {
  it("takes an athlete's art from the sport's own card data", () => {
    for (const key of Object.keys(SPORTS)) {
      const a = defaultAvatar({ role: "athlete", sportKey: key });
      expect(a.pictogram).toBe(sport(key).card.pictogram);
      expect(a.pattern).toBe(sport(key).card.pattern);
    }
  });

  it("keeps the role figure for everyone else, on the sport's surface", () => {
    for (const role of ["admin", "coach", "guardian"] as const) {
      const a = defaultAvatar({ role, sportKey: "swimming" });
      expect(a.pictogram).toBe(ROLE_AVATARS[role].pictogram);
      expect(a.pattern).toBe(sport("swimming").card.pattern);
    }
  });

  it("falls back to the neutral avatar without a sport or for an unknown one", () => {
    for (const sportKey of [undefined, null, "", "quidditch", "toString"]) {
      const a = defaultAvatar({ role: "athlete", sportKey });
      expect(a.pictogram).toBe("athlete");
      expect(a.pattern).toBe("grid");
    }
  });

  it("shows at most two characters of initials, else the pictogram", () => {
    expect(defaultAvatar({ role: "guardian", initials: " RHX " }).initials).toBe("RH");
    expect(defaultAvatar({ role: "guardian", initials: "م" }).initials).toBe("م");
    expect(defaultAvatar({ role: "guardian", initials: "  " }).initials).toBeNull();
    expect(defaultAvatar({ role: "guardian" }).initials).toBeNull();
  });
});

describe("default avatar palette", () => {
  it("has unique tints whose ink passes 4.5:1 on the ground", () => {
    expect(new Set(AVATAR_TINTS.map((t) => t.key)).size).toBe(AVATAR_TINTS.length);
    expect(new Set(AVATAR_TINTS.map((t) => t.ground.hex)).size).toBe(AVATAR_TINTS.length);
    for (const t of AVATAR_TINTS) {
      expect(contrast(t.ink.hex, t.ground.hex), t.key).toBeGreaterThanOrEqual(4.5);
      // The slash is a graphic, not text: 3:1.
      expect(contrast(t.slash.hex, t.ground.hex), t.key).toBeGreaterThanOrEqual(3);
      // The surface lines stay quieter than the ink.
      expect(contrast(t.pattern.hex, t.ground.hex), t.key).toBeLessThan(
        contrast(t.ink.hex, t.ground.hex),
      );
    }
  });

  it("names a brand token for every colour", () => {
    for (const t of AVATAR_TINTS)
      for (const c of [t.ground, t.ink, t.pattern, t.slash]) {
        expect(c.token).toMatch(/^--(volt(-\d00)?|night|chalk)$/);
        expect(c.hex).toMatch(/^#[0-9A-F]{6}$/);
      }
  });

  it("keeps the slash and the pictogram inside the circle mask", () => {
    const r = ROLE_AVATAR_BOX / 2;
    const inside = (x: number, y: number) => Math.hypot(x - r, y - r) <= r - 4;
    for (const [x, y] of DEFAULT_AVATAR_GEOMETRY.circle.slash) expect(inside(x, y)).toBe(true);
    const g = DEFAULT_AVATAR_GEOMETRY.circle.glyph;
    // The pictogram's 20-unit live area (2 to 22 on the 24 grid).
    for (const [u, v] of [
      [2, 2],
      [22, 2],
      [2, 22],
      [22, 22],
    ] as const)
      expect(inside(g.x + u * g.scale, g.y + v * g.scale)).toBe(true);
  });

  it("mirrors the slash for RTL", () => {
    expect(defaultAvatarSlash("squircle", false)).toBe("100,122 110,122 116,92 106,92");
    expect(defaultAvatarSlash("squircle", true)).toBe("32,122 22,122 16,92 26,92");
  });
});

const PINNED = { ath_000001: 1827204967, usr_9f3c2a: 688475995 };
