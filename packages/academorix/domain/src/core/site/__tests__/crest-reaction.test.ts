import { describe, expect, it, vi } from "vitest";

import {
  CREST_REACTION,
  CREST_REACTION_UNAVAILABLE,
  crestFileRef,
  crestReactionView,
  crestShownReactions,
  isCrestReaction,
  reactionAddError,
  resolveAcademyCrest,
  type AcademyCrestImage,
} from "../crest-reaction";

const crest = (fileId: string): AcademyCrestImage => ({
  fileId,
  url: `https://storage.example.test/care-files/${fileId}/v/256?sig=x`,
  expiresAt: "2026-11-29T10:05:00.000Z",
});

describe("the crest token", () => {
  it("is recognised with or without surrounding spaces, and nothing else is", () => {
    expect(isCrestReaction(CREST_REACTION)).toBe(true);
    expect(isCrestReaction(` ${CREST_REACTION} `)).toBe(true);
    for (const v of ["crest", ":Crest:", "::crest::", "❤️", "", null, 3, {}])
      expect(isCrestReaction(v)).toBe(false);
  });
});

describe("crestFileRef", () => {
  it("takes the light logo, else the dark one, when it is an uploaded file", () => {
    expect(crestFileRef({ logo: { light: "fil_light", dark: "fil_dark" } })).toBe("fil_light");
    expect(crestFileRef({ logo: { light: null, dark: "fil_dark" } })).toBe("fil_dark");
    expect(crestFileRef({ logo: { light: "", dark: "fil_dark" } })).toBe("fil_dark");
  });

  it("never answers an outside address, a malformed ref or a missing theme", () => {
    expect(crestFileRef({ logo: { light: "https://cdn.example.test/logo.png" } })).toBeNull();
    // A light https logo is the crest the shell shows: the dark upload doesn't stand in for it.
    expect(
      crestFileRef({ logo: { light: "https://cdn.example.test/logo.png", dark: "fil_dark" } }),
    ).toBeNull();
    for (const theme of [
      null,
      undefined,
      "fil_x",
      [],
      {},
      { logo: null },
      { logo: "fil_x" },
      { logo: { light: "fil_ bad" } },
      { logo: { light: "ten_x" } },
    ])
      expect(crestFileRef(theme)).toBeNull();
  });
});

describe("reactionAddError", () => {
  it("accepts the crest only while the academy's crest is available", () => {
    expect(reactionAddError(CREST_REACTION, true)).toBeNull();
    expect(reactionAddError(CREST_REACTION, false)).toBe(CREST_REACTION_UNAVAILABLE);
  });

  it("checks anything else as one emoji, as before", () => {
    expect(reactionAddError("🔥", false)).toBeNull();
    expect(reactionAddError("🔥", true)).toBeNull();
    expect(reactionAddError("hello", true)).toBe("Choose one emoji");
    expect(reactionAddError(":fire:", true)).toBe("Choose one emoji");
  });
});

describe("crestReactionView", () => {
  it("names the token and says whether the crest is there", () => {
    expect(crestReactionView("community", crest("fil_a"))).toEqual({
      surface: "community",
      token: CREST_REACTION,
      available: true,
      crest: crest("fil_a"),
    });
    expect(crestReactionView("messaging", null)).toEqual({
      surface: "messaging",
      token: CREST_REACTION,
      available: false,
      crest: null,
    });
  });
});

describe("crestShownReactions", () => {
  const rows = [
    { emoji: "❤️", count: 2, mine: false },
    { emoji: CREST_REACTION, count: 3, mine: true },
    { emoji: "👏", count: 1, mine: false },
  ];

  it("keeps the crest summary only while the crest can be drawn", () => {
    expect(crestShownReactions(rows, true)).toEqual(rows);
    expect(crestShownReactions(rows, false).map((r) => r.emoji)).toEqual(["❤️", "👏"]);
  });
});

describe("resolveAcademyCrest", () => {
  it("signs the theme's uploaded logo and answers it", async () => {
    const sign = vi.fn(async (fileId: string) => crest(fileId));
    const out = await resolveAcademyCrest({
      themeOf: async () => ({ logo: { light: "fil_a", dark: null } }),
      sign,
    });
    expect(out).toEqual(crest("fil_a"));
    expect(sign).toHaveBeenCalledWith("fil_a");
  });

  it("asks nothing of files when the theme has no uploaded logo", async () => {
    const sign = vi.fn(async (fileId: string) => crest(fileId));
    expect(
      await resolveAcademyCrest({
        themeOf: async () => ({ logo: { light: "https://cdn.example.test/l.png" } }),
        sign,
      }),
    ).toBeNull();
    expect(await resolveAcademyCrest({ themeOf: async () => null, sign })).toBeNull();
    expect(sign).not.toHaveBeenCalled();
  });

  it("is null when files won't sign it (not the academy's own clean logo)", async () => {
    expect(
      await resolveAcademyCrest({
        themeOf: async () => ({ logo: { light: "fil_a" } }),
        sign: async () => null,
      }),
    ).toBeNull();
  });

  it("drops an answer for any other file than the theme's crest", async () => {
    expect(
      await resolveAcademyCrest({
        themeOf: async () => ({ logo: { light: "fil_a" } }),
        sign: async () => crest("fil_other"),
      }),
    ).toBeNull();
  });
});
