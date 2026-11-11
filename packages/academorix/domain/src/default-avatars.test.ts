import { describe, expect, it } from "vitest";

import {
  AVATAR_FACE_IDS,
  AVATAR_KIT_BY_LAYOUT,
  AVATAR_TINTS,
  ROLE_AVATAR_FACE,
  avatarChoices,
  avatarFace,
  isAvatarFaceId,
  DEFAULT_AVATAR_GEOMETRY,
  ROLE_AVATAR_TINT,
  avatarHash,
  avatarTint,
  defaultAvatar,
  defaultAvatarSlash,
  isAvatarSeed,
} from "./default-avatars";
import { AVATAR_ROLES, ROLE_AVATARS, ROLE_AVATAR_BOX, type AvatarRole } from "./role-avatars";
import { SPORTS, sport } from "./sports";

const ROLES: readonly AvatarRole[] = AVATAR_ROLES;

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

describe("character avatars", () => {
  const ids = ["ath_000001", "usr_9f3c2a", "0190a3b2-7c4e-7d11-8a55-1f2e3d4c5b6a", "stf-12"];

  it("gives the same person the same face every time, whatever the sport", () => {
    for (const id of ids) {
      const first = defaultAvatar({ role: "coach", seed: id }).character;
      for (let i = 0; i < 5; i++)
        expect(defaultAvatar({ role: "coach", seed: id }).character).toEqual(first);
      expect(defaultAvatar({ role: "coach", seed: id, sportKey: "tennis" }).character.face).toBe(
        first.face,
      );
      // The face follows the person; the role only changes the outfit.
      expect(defaultAvatar({ role: "guardian", seed: id }).character.face).toBe(first.face);
      expect(first.id).toBe(`coach-${first.face}`);
    }
  });

  it("pins the face pick, so a refactor cannot silently change everyone's face", () => {
    expect(ids.map((id) => avatarFace(id, "athlete"))).toEqual(PINNED_FACES);
  });

  it("spreads faces evenly and independently of the tint", () => {
    const n = AVATAR_FACE_IDS.length;
    const total = 8000;
    const counts = new Map<string, number>();
    const pairs = new Set<string>();
    for (let i = 0; i < total; i++) {
      const id = `ath_${String(i).padStart(6, "0")}`;
      const face = avatarFace(id, "athlete");
      counts.set(face, (counts.get(face) ?? 0) + 1);
      pairs.add(`${face}/${avatarTint(id, "athlete").key}`);
    }
    expect(counts.size).toBe(n);
    for (const c of counts.values()) {
      expect(c).toBeGreaterThan((total / n) * 0.8);
      expect(c).toBeLessThan((total / n) * 1.2);
    }
    expect(pairs.size).toBe(n * AVATAR_TINTS.length);
  });

  it("offers at least eight faces for every role, each on the allow-list", () => {
    for (const role of ROLES) {
      const choices = avatarChoices(role);
      expect(choices.length, role).toBeGreaterThanOrEqual(8);
      expect(new Set(choices.map((c) => c.id)).size).toBe(choices.length);
      for (const c of choices) {
        expect(c.role).toBe(role);
        expect(c.id).toBe(`${role}-${c.face}`);
        expect(isAvatarFaceId(c.face)).toBe(true);
      }
      expect(isAvatarFaceId(ROLE_AVATAR_FACE[role])).toBe(true);
    }
  });

  it("honours a choice on the allow-list and ignores anything else", () => {
    const mine = defaultAvatar({ role: "coach", seed: "usr_9f3c2a" });
    for (const c of avatarChoices("coach")) {
      const a = defaultAvatar({ role: "coach", seed: "usr_9f3c2a", choice: c.face });
      expect(a.character).toMatchObject({ id: c.id, face: c.face, role: "coach" });
      // Choosing a face never moves the tint.
      expect(a.tint).toBe(mine.tint);
    }
    for (const bad of ["", "f00", "f99", "F01", " f01", "coach-f01", "f01;", "../f01", null])
      expect(defaultAvatar({ role: "coach", seed: "usr_9f3c2a", choice: bad }).character).toEqual(
        mine.character,
      );
    for (const bad of [1, {}, ["f01"], undefined]) expect(isAvatarFaceId(bad)).toBe(false);
  });

  it("never picks a face from personal data", () => {
    for (const personal of ["Reem Al Hashimi", "reem@example.com", "+971501234567", "", null])
      for (const role of ROLES)
        expect(avatarFace(personal, role), String(personal)).toBe(ROLE_AVATAR_FACE[role]);
  });

  it("dresses an athlete from the sport's card layout, and nobody else", () => {
    for (const key of Object.keys(SPORTS)) {
      expect(defaultAvatar({ role: "athlete", sportKey: key }).character.kit).toBe(
        AVATAR_KIT_BY_LAYOUT[sport(key).card.layout],
      );
      expect(defaultAvatar({ role: "coach", sportKey: key }).character.kit).toBeNull();
    }
    for (const unknown of [null, undefined, "quidditch", "__proto__"])
      expect(defaultAvatar({ role: "athlete", sportKey: unknown }).character.kit).toBe("plain");
  });
});

const PINNED_FACES = ["f03", "f03", "f07", "f15"];
