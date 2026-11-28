import { describe, expect, it } from "vitest";

import {
  AVATAR_BACKGROUNDS,
  AVATAR_DEFAULT_HAIRS,
  AVATAR_HEADS,
  AVATAR_KITS,
  AVATAR_SKINS,
  LEGACY_AVATAR_FACE_IDS,
  avatarConfigFromChoice,
} from "./avatar-config";
import {
  AVATAR_TINTS,
  DEFAULT_AVATAR_GEOMETRY,
  ROLE_AVATAR_TINT,
  avatarHash,
  avatarTint,
  defaultAvatar,
  defaultAvatarSlash,
  isAvatarSeed,
  athleteFace,
  avatarCharacter,
  type AvatarCharacter,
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
  const parts = (c: AvatarCharacter) => [c.head, c.skin, c.hair, c.tone, c.expression].join("/");

  it("gives the same person the same character every time, whatever the sport", () => {
    for (const id of ids) {
      const first = defaultAvatar({ role: "coach", seed: id }).character;
      for (let i = 0; i < 5; i++)
        expect(defaultAvatar({ role: "coach", seed: id }).character).toEqual(first);
      expect(defaultAvatar({ role: "coach", seed: id, sportKey: "tennis" }).character).toEqual(
        first,
      );
      // The face follows the person; the role only changes the outfit.
      const guardian = defaultAvatar({ role: "guardian", seed: id }).character;
      expect(parts(guardian)).toBe(parts(first));
      expect(first.outfit).toBe("coach");
      expect(guardian.outfit).toBe("guardian");
    }
  });

  it("pins the pick, so a refactor cannot silently change everyone's character", () => {
    expect(ids.map((id) => parts(avatarCharacter({ role: "coach", seed: id })))).toEqual(
      PINNED_PARTS,
    );
  });

  it("starts everyone in the soft 3D style, with no facial hair, glasses or opt-outs", () => {
    for (const role of ROLES) {
      const a = defaultAvatar({ role, seed: "usr_9f3c2a" });
      expect(a.character).toMatchObject({ style: "soft3d", beard: null, glasses: null });
      expect(a.seasonOff).toBe(false);
      expect(a.badgeOff).toBe(false);
    }
  });

  it("spreads every part evenly and never assigns headwear, a shaved head or grey to a child", () => {
    const total = 6000;
    const seen = { head: new Map(), skin: new Map(), hair: new Map(), background: new Map() };
    for (let i = 0; i < total; i++) {
      const c = avatarCharacter({ role: "athlete", seed: `ath_${String(i).padStart(6, "0")}` });
      for (const k of ["head", "skin", "hair", "background"] as const)
        seen[k].set(c[k], (seen[k].get(c[k]) ?? 0) + 1);
      expect(AVATAR_DEFAULT_HAIRS).toContain(c.hair);
      expect(c.tone).not.toBe("grey");
    }
    const lists = {
      head: AVATAR_HEADS,
      skin: AVATAR_SKINS,
      hair: AVATAR_DEFAULT_HAIRS,
      background: AVATAR_BACKGROUNDS,
    };
    for (const k of ["head", "skin", "hair", "background"] as const) {
      const n = lists[k].length;
      expect(seen[k].size, k).toBe(n);
      for (const count of seen[k].values()) {
        expect(count, k).toBeGreaterThan((total / n) * 0.8);
        expect(count, k).toBeLessThan((total / n) * 1.2);
      }
    }
    for (const never of ["bald", "cap", "hijab", "hijab-light", "headband", "swim-cap"])
      expect(AVATAR_DEFAULT_HAIRS).not.toContain(never);
  });

  it("wears what the person chose, on top of their own default", () => {
    const mine = defaultAvatar({ role: "coach", seed: "usr_9f3c2a" });
    const a = defaultAvatar({
      role: "coach",
      seed: "usr_9f3c2a",
      avatar: { style: "flat", hair: "hijab", extras: ["glasses-round", "season-off"] },
    });
    expect(a.character).toEqual({
      ...mine.character,
      style: "flat",
      hair: "hijab",
      glasses: "round",
    });
    expect(a.seasonOff).toBe(true);
    // Choosing never moves the initials tint.
    expect(a.tint).toBe(mine.tint);
  });

  it("ignores anything off the allow-lists instead of failing to draw", () => {
    const mine = defaultAvatar({ role: "coach", seed: "usr_9f3c2a" }).character;
    for (const bad of [
      "f01",
      7,
      [],
      { hair: "mohawk" },
      { style: "photoreal", skin: "s9", extras: ["tone-pink", 4, null] },
      { __proto__: { hair: "bald" } },
    ])
      expect(defaultAvatar({ role: "coach", seed: "usr_9f3c2a", avatar: bad }).character).toEqual(
        mine,
      );
  });

  it("keeps the outfit with the role: a member cannot wear a kit or pick a background", () => {
    const mine = avatarCharacter({ role: "guardian", seed: "usr_9f3c2a" });
    const tried = avatarCharacter({
      role: "guardian",
      seed: "usr_9f3c2a",
      avatar: { background: "coral", extras: ["wear-fitness", "kit-away", "belt-black"] },
    });
    expect(tried).toEqual(mine);
    expect(tried.outfit).toBe("guardian");
    expect(tried.colourway).toBeNull();
  });

  it("keeps facial hair and glasses off an athlete, whatever is stored", () => {
    const c = avatarCharacter({
      role: "athlete",
      seed: "ath_000001",
      avatar: { extras: ["beard-full", "glasses-square", "kit-away"] },
    });
    expect(c.beard).toBeNull();
    expect(c.glasses).toBeNull();
    expect(c.colourway).toBe("away");
  });

  it("reads a face id of the first set as the parts it was made of", () => {
    const c = avatarCharacter({ role: "coach", seed: "usr_9f3c2a", choice: "f04" });
    expect(c).toMatchObject({ head: "taper", hair: "hijab", skin: "s4" });
    // A stored config wins over the old id.
    expect(
      avatarCharacter({ role: "coach", seed: "usr_9f3c2a", choice: "f04", avatar: { hair: "bob" } })
        .hair,
    ).toBe("bob");
    for (const id of LEGACY_AVATAR_FACE_IDS) expect(avatarConfigFromChoice(id)).not.toBeNull();
    for (const bad of ["", "f00", "f99", "F01", " f01", "coach-f01", "../f01", null, 1, {}])
      expect(avatarConfigFromChoice(bad)).toBeNull();
  });

  it("never picks a part from personal data", () => {
    for (const personal of ["Reem Al Hashimi", "reem@example.com", "+971501234567", "", null])
      for (const role of ROLES)
        expect(avatarCharacter({ role, seed: personal }), String(personal)).toEqual(
          avatarCharacter({ role }),
        );
  });

  it("dresses an athlete from the sport's card config, and nobody else", () => {
    const kits = new Set<string>();
    for (const key of Object.keys(SPORTS)) {
      const kit = defaultAvatar({ role: "athlete", sportKey: key }).character.outfit;
      expect(kit).toBe(sport(key).card.avatarKit);
      expect(AVATAR_KITS).toContain(kit);
      kits.add(kit);
      expect(defaultAvatar({ role: "coach", sportKey: key }).character.outfit).toBe("coach");
    }
    // One kit per sport family, the generic top for the generic sport.
    expect(kits.size).toBe(Object.keys(SPORTS).length);
    expect(sport("generic").card.avatarKit).toBe("training");
    for (const unknown of [null, undefined, "quidditch", "__proto__"])
      expect(defaultAvatar({ role: "athlete", sportKey: unknown }).character.outfit).toBe(
        "training",
      );
    expect(
      avatarCharacter({
        role: "athlete",
        sportKey: "football",
        avatar: { extras: ["wear-fitness"] },
      }).outfit,
    ).toBe("fitness");
  });

  it("gives the belt only to the gi", () => {
    const belt = { extras: ["belt-blue"] };
    expect(avatarCharacter({ role: "athlete", sportKey: "karate", avatar: belt }).belt).toBe(
      "blue",
    );
    expect(avatarCharacter({ role: "athlete", sportKey: "karate" }).belt).toBe("white");
    expect(
      avatarCharacter({ role: "athlete", sportKey: "football", avatar: belt }).belt,
    ).toBeNull();
  });
});

const PINNED_PARTS = [
  "round/s4/crop/auburn/grin",
  "oval/s4/long-wavy/black/grin",
  "round/s6/afro/black/grin",
  "oval/s2/side-part/espresso/grin",
];

describe("athleteFace (AC-8)", () => {
  it("shows initials for an athlete, whatever the id, the sport or a stored pick", () => {
    for (const seed of ["ath_aaaaaaaaaaaaaaaaaaaaaaaaaa", "ath_bbbbbbbbbbbbbbbbbbbbbbbbbb", null])
      expect(athleteFace({ role: "athlete", seed, sportKey: "football" })).toEqual({
        kind: "initials",
      });
    expect(athleteFace({ role: "athlete", avatar: {}, choice: "f99" })).toEqual({
      kind: "initials",
    });
  });

  it("ignores a stored builder config or first-set face id: it is kept, never drawn", () => {
    const seed = "ath_aaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(athleteFace({ role: "athlete", seed, avatar: { hair: "bob" } })).toEqual({
      kind: "initials",
    });
    expect(athleteFace({ role: "athlete", seed, choice: "f02" })).toEqual({ kind: "initials" });
  });

  it("answers a library pick (AC-1) from the profile's avatar object, and only a listed id", () => {
    const seed = "ath_aaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(athleteFace({ role: "athlete", seed, avatar: { character: "omar" } })).toEqual({
      kind: "library",
      id: "omar",
    });
    expect(
      athleteFace({ role: "athlete", seed, avatar: { character: "omar", hair: "bob" } }),
    ).toEqual({ kind: "library", id: "omar" });
    expect(athleteFace({ role: "athlete", seed, avatar: { character: "nobody" } })).toEqual({
      kind: "initials",
    });
    expect(athleteFace({ role: "athlete", seed, choice: "omar" })).toEqual({ kind: "initials" });
  });

  it("never draws a library pick for another role", () => {
    expect(
      athleteFace({
        role: "coach",
        seed: "usr_aaaaaaaaaaaaaaaaaaaaaaaaaa",
        avatar: { character: "omar" },
      }).kind,
    ).toBe("character");
  });

  it("keeps the character for every other role, picked or not, and leaves avatarCharacter as it is", () => {
    for (const role of ROLES.filter((r) => r !== "athlete"))
      expect(athleteFace({ role, seed: "usr_aaaaaaaaaaaaaaaaaaaaaaaaaa" })).toEqual({
        kind: "character",
        character: avatarCharacter({ role, seed: "usr_aaaaaaaaaaaaaaaaaaaaaaaaaa" }),
      });
    // A preview of a stored athlete config still reads a full character (nothing deleted).
    expect(avatarCharacter({ role: "athlete", seed: "ath_aaaaaaaaaaaaaaaaaaaaaaaaaa" }).role).toBe(
      "athlete",
    );
  });
});
