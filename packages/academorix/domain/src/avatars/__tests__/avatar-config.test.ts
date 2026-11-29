import { describe, expect, it } from "vitest";

import {
  AVATAR_CHARACTERS,
  AVATAR_BACKGROUNDS,
  AVATAR_EDITABLE,
  AVATAR_EXPRESSIONS,
  AVATAR_EXTRAS,
  AVATAR_EXTRA_GROUPS,
  AVATAR_HAIRS,
  AVATAR_HEADS,
  AVATAR_KITS,
  AVATAR_SKINS,
  AVATAR_STYLES,
  avatarConfigWire,
  avatarExtra,
  avatarExtraGroup,
  avatarOptions,
  parseAvatarConfig,
  randomAvatarConfig,
  readAvatarConfig,
  storedAvatar,
  withAvatarExtra,
} from "../avatar-config";

const ok = (value: unknown, audience: "member" | "athlete") => {
  const r = parseAvatarConfig(value, audience);
  if (!r.ok) throw new Error(r.reason);
  return r.config;
};
const refused = (value: unknown, audience: "member" | "athlete") =>
  parseAvatarConfig(value, audience).ok === false;

describe("the parts library", () => {
  it("has the parts the owner approved", () => {
    expect(AVATAR_STYLES).toEqual(["soft3d", "flat"]);
    expect(AVATAR_HEADS).toHaveLength(4);
    expect(AVATAR_SKINS).toHaveLength(6);
    expect(AVATAR_EXPRESSIONS).toEqual(["smile", "grin", "calm", "wink"]);
    expect(AVATAR_HAIRS.length).toBeGreaterThanOrEqual(16);
    for (const hair of ["afro", "braids", "bald", "cap", "hijab", "hijab-light", "swim-cap"])
      expect(AVATAR_HAIRS).toContain(hair);
    expect(AVATAR_KITS).toHaveLength(12);
  });

  it("names every extra by its group, once", () => {
    const all = AVATAR_EXTRA_GROUPS.flatMap((g) => AVATAR_EXTRAS[g]);
    expect(new Set(all).size).toBe(all.length);
    for (const g of AVATAR_EXTRA_GROUPS)
      for (const id of AVATAR_EXTRAS[g]) {
        expect(id.startsWith(`${g}-`)).toBe(true);
        expect(avatarExtraGroup(id)).toBe(g);
      }
    expect(avatarExtraGroup("tone-pink")).toBeNull();
  });
});

describe("parseAvatarConfig (what a client may store)", () => {
  it("accepts every allow-listed value for the audience that may set it", () => {
    for (const audience of ["member", "athlete"] as const) {
      const o = avatarOptions(audience);
      for (const [field, values] of Object.entries(o.fields))
        for (const v of values) expect(ok({ [field]: v }, audience)).toEqual({ [field]: v });
      for (const values of Object.values(o.extras))
        for (const v of values) expect(ok({ extras: [v] }, audience)).toEqual({ extras: [v] });
    }
  });

  it("treats null, nothing chosen and all-null fields as 'my default'", () => {
    for (const empty of [null, undefined, {}, { extras: [] }, { style: null, extras: null }])
      expect(ok(empty, "member")).toBeNull();
  });

  it("refuses unknown values, unknown keys and anything that is not a preset id", () => {
    for (const bad of [
      "f01",
      7,
      [],
      { hair: "mohawk" },
      { style: "photoreal" },
      { skin: "s7" },
      { skin: 3 },
      { hair: ["short"] },
      { head: "Round" },
      { photo: "https://example.com/me.png" },
      { name: "Reem" },
      { extras: "tone-brown" },
      { extras: ["tone-pink"] },
      { extras: [{ id: "tone-brown" }] },
      { extras: ["tone-brown", "tone-black"] },
      { extras: Array.from({ length: 40 }, () => "tone-brown") },
      { hair: "short", upload: "x" },
    ]) {
      expect(refused(bad, "member"), JSON.stringify(bad)).toBe(true);
      expect(refused(bad, "athlete"), JSON.stringify(bad)).toBe(true);
    }
  });

  it("never echoes the refused value in the reason", () => {
    const r = parseAvatarConfig({ hair: "<script>alert(1)</script>" }, "member");
    expect(r).toEqual({ ok: false, reason: expect.not.stringContaining("script") });
  });

  it("keeps adult parts off athletes and athlete parts off members", () => {
    for (const adult of ["beard-full", "beard-stubble", "beard-moustache", "glasses-round"])
      expect(refused({ extras: [adult] }, "athlete"), adult).toBe(true);
    for (const kit of ["kit-away", "wear-fitness", "belt-blue", "badge-off"])
      expect(refused({ extras: [kit] }, "member"), kit).toBe(true);
    // The outfit follows the role: a member cannot choose a background either.
    expect(refused({ background: "coral" }, "member")).toBe(true);
    expect(ok({ background: "coral" }, "athlete")).toEqual({ background: "coral" });
    // Both may switch seasonal themes off for themself.
    expect(ok({ extras: ["season-off"] }, "member")).toEqual({ extras: ["season-off"] });
    expect(ok({ extras: ["season-off"] }, "athlete")).toEqual({ extras: ["season-off"] });
  });

  it("has no outfit field: nobody can store what they wear", () => {
    for (const audience of ["member", "athlete"] as const) {
      expect(refused({ outfit: "owner" }, audience)).toBe(true);
      expect(refused({ role: "owner" }, audience)).toBe(true);
      expect(AVATAR_EDITABLE[audience].fields).not.toContain("outfit");
    }
  });

  it("stores extras in one order, so the same choices are the same object", () => {
    expect(ok({ extras: ["season-off", "glasses-round", "tone-brown"] }, "member")).toEqual({
      extras: ["tone-brown", "glasses-round", "season-off"],
    });
  });
});

describe("reading a stored avatar", () => {
  it("keeps what is on the allow-lists and drops the rest, without throwing", () => {
    expect(
      readAvatarConfig({ style: "flat", hair: "mohawk", extras: ["tone-brown", "x", 4] }),
    ).toEqual({ style: "flat", extras: ["tone-brown"] });
    for (const junk of [null, undefined, "f01", 3, [], { hair: 1 }])
      expect(readAvatarConfig(junk)).toBeNull();
  });

  it("round-trips through the wire shape", () => {
    const config = ok(
      { style: "flat", skin: "s4", extras: ["tone-auburn", "kit-away"] },
      "athlete",
    );
    const wire = avatarConfigWire(config);
    expect(wire).toEqual({
      style: "flat",
      head: null,
      skin: "s4",
      hair: null,
      expression: null,
      background: null,
      extras: ["tone-auburn", "kit-away"],
    });
    expect(readAvatarConfig(wire)).toEqual(config);
    expect(avatarConfigWire(null)).toBeNull();
  });

  it("migrates an old face id, and prefers the new object", () => {
    expect(storedAvatar(null, "f02")).toEqual({
      head: "oval",
      hair: "long-straight",
      skin: "s2",
      extras: ["tone-brown"],
    });
    expect(storedAvatar({ hair: "bob" }, "f02")).toEqual({ hair: "bob" });
    expect(storedAvatar(null, "f99")).toBeNull();
    expect(storedAvatar(null, null)).toBeNull();
    // Every migrated face is something a member could have stored themself.
    for (let i = 1; i <= 16; i++)
      expect(
        parseAvatarConfig(storedAvatar(null, `f${String(i).padStart(2, "0")}`), "member").ok,
      ).toBe(true);
  });

  it("reads and replaces one extra per group", () => {
    const c = withAvatarExtra({ hair: "bob" }, "tone", "tone-brown");
    expect(avatarExtra(c, "tone")).toBe("brown");
    expect(avatarExtra(withAvatarExtra(c, "tone", "tone-grey"), "tone")).toBe("grey");
    expect(withAvatarExtra(c, "tone", null)).toEqual({ hair: "bob" });
    expect(avatarExtra(null, "tone")).toBeNull();
  });
});

describe("surprise me", () => {
  it("always produces something the audience may store, from an injected random source", () => {
    let n = 0;
    const random = () => ((n = (n * 9301 + 49297) % 233280), n / 233280);
    for (let i = 0; i < 300; i++)
      for (const audience of ["member", "athlete"] as const) {
        const c = randomAvatarConfig(audience, random);
        expect(parseAvatarConfig(c, audience)).toEqual({ ok: true, config: c });
        expect(avatarExtra(c, "beard")).toBeNull();
        expect(c.background === undefined).toBe(audience === "member");
        expect(AVATAR_BACKGROUNDS).toContain(c.background ?? "volt");
      }
  });

  it("is the same for the same random source, and keeps the style and the opt-outs", () => {
    const fixed = () => 0.42;
    const keep = { style: "flat", extras: ["glasses-round", "season-off"] } as const;
    const c = randomAvatarConfig("member", fixed, keep);
    expect(randomAvatarConfig("member", fixed, keep)).toEqual(c);
    expect(c.style).toBe("flat");
    expect(c.extras).toContain("season-off");
    expect(c.extras).not.toContain("glasses-round");
  });
});

describe("ready-made characters (AC-1, athletes only)", () => {
  it("are the 32 cast ids: short unique slugs, append-only", () => {
    expect(AVATAR_CHARACTERS).toHaveLength(32);
    expect(new Set(AVATAR_CHARACTERS).size).toBe(32);
    for (const id of AVATAR_CHARACTERS) expect(id).toMatch(/^[a-z]{2,10}$/);
    // the first and the last never move: a stored choice and the drawn files are keyed by the id
    expect(AVATAR_CHARACTERS[0]).toBe("omar");
    expect(AVATAR_CHARACTERS[31]).toBe("layla");
  });

  it("an athlete may pick any of them, alone or beside builder parts; a member may not", () => {
    for (const id of AVATAR_CHARACTERS)
      expect(ok({ character: id }, "athlete")).toEqual({ character: id });
    expect(ok({ character: "salma", skin: "s3", extras: ["tone-brown"] }, "athlete")).toEqual({
      character: "salma",
      skin: "s3",
      extras: ["tone-brown"],
    });
    expect(refused({ character: "omar" }, "member")).toBe(true);
    expect(ok({ character: null }, "member")).toBeNull();
    expect(ok({ character: null }, "athlete")).toBeNull();
  });

  it("refuses an id off the list, a non-string and the old character-less shapes stay valid", () => {
    for (const bad of ["Omar", "omar ", "char-lib-omar", "", "nobody", 3, ["omar"], {}])
      expect(refused({ character: bad }, "athlete"), String(bad)).toBe(true);
    expect(ok({ style: "flat", skin: "s2" }, "athlete")).toEqual({ style: "flat", skin: "s2" });
  });

  it("is offered only to athletes, read tolerantly, and travels on the wire only when picked", () => {
    expect(avatarOptions("athlete").characters).toEqual(AVATAR_CHARACTERS);
    expect(avatarOptions("member").characters).toBeUndefined();
    expect(readAvatarConfig({ character: "kofi", skin: "s4" })).toEqual({
      character: "kofi",
      skin: "s4",
    });
    // an id that was never on the list is dropped, the rest is kept
    expect(readAvatarConfig({ character: "nobody", skin: "s4" })).toEqual({ skin: "s4" });
    const wire = avatarConfigWire(ok({ character: "mei", hair: "bun" }, "athlete"));
    expect(wire).toMatchObject({ character: "mei", hair: "bun", style: null });
    expect(readAvatarConfig(wire)).toEqual({ character: "mei", hair: "bun" });
    // no character picked: the wire is exactly the old shape
    expect(Object.keys(avatarConfigWire({ skin: "s4" })!)).not.toContain("character");
  });

  it("is kept when an extra is replaced", () => {
    expect(withAvatarExtra({ character: "zara", extras: ["kit-away"] }, "kit", null)).toEqual({
      character: "zara",
    });
  });
});
