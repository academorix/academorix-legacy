import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  avatarSource,
  CAST_IDS,
  castImageUrl,
  defaultCastId,
  isCastId,
  PERSON_SIZES,
  PersonAvatar,
  shippedCastOf,
} from "../index";

const css = readFileSync(
  new URL("../../../../assets/css/person-avatar.css", import.meta.url),
  "utf8",
);
const parts = readFileSync(new URL("../../../../assets/css/parts.css", import.meta.url), "utf8");

describe("the cast image address", () => {
  it("is the file stem as shipped: webp under the base", () => {
    expect(castImageUrl("char-zayd")).toBe("/cast/char-zayd.webp");
    expect(castImageUrl("char-lib-07", "lg", "https://cdn.example/cast/")).toBe(
      "https://cdn.example/cast/char-lib-07.webp",
    );
  });

  it("refuses anything that is not a cast id, so an id can never be a path", () => {
    for (const bad of [
      "",
      "../secret",
      "char/zayd",
      "Char-Zayd",
      "char zayd",
      "char-zayd.webp",
      "-a",
    ]) {
      expect(isCastId(bad), bad).toBe(false);
      expect(castImageUrl(bad)).toBeNull();
    }
  });
});

describe("the default cast character (CTO, 27 Nov)", () => {
  it("is one of the shipped heads, picked from the public id, the same every time", () => {
    for (const id of ["ath_000001", "usr_7f3a", "ath_welcome_3", ""]) {
      const c = defaultCastId(id);
      expect(CAST_IDS).toContain(c);
      expect(defaultCastId(id)).toBe(c);
    }
    // The cast's order is part of every default: append-only.
    expect(CAST_IDS).toEqual([
      "char-hana",
      "char-idris",
      "char-layla",
      "char-lina",
      "char-maya",
      "char-musa",
      "char-noura",
      "char-zayd",
    ]);
  });

  it("spreads people over the cast (no single face for a whole list)", () => {
    const seen = new Set(
      Array.from({ length: 200 }, (_, i) => defaultCastId(`ath_${String(i).padStart(6, "0")}`)),
    );
    expect(seen.size).toBe(CAST_IDS.length);
  });

  it("a library pick's head is used only when the cast ships it", () => {
    expect(shippedCastOf("zayd")).toBe("char-zayd");
    expect(shippedCastOf("omar")).toBeNull();
    expect(shippedCastOf(null)).toBeNull();
    expect(shippedCastOf("../x")).toBeNull();
  });
});

describe("what is drawn: always a picture, never initials", () => {
  const def = (id: string) => `/cast/${defaultCastId(id)}.webp`;

  it("no pick, no photo: the default cast head from the public id, for every kind", () => {
    for (const kind of ["athlete", "guardian", "staff"] as const)
      expect(avatarSource({ kind, publicId: "usr_1" })).toEqual({
        src: def("usr_1"),
        isPhoto: false,
        fallback: null,
      });
  });

  it("a pick: its head first, the default behind it", () => {
    expect(avatarSource({ kind: "athlete", publicId: "ath_1", castId: "char-noura" })).toEqual({
      src: "/cast/char-noura.webp",
      isPhoto: false,
      fallback: def("ath_1") === "/cast/char-noura.webp" ? null : def("ath_1"),
    });
    expect(
      avatarSource({ kind: "athlete", publicId: "ath_1", pictureUrl: "/assets/omar.webp" }).src,
    ).toBe("/assets/omar.webp");
    // Not a cast id: the default.
    expect(avatarSource({ kind: "athlete", publicId: "ath_1", castId: "../x" }).src).toBe(
      def("ath_1"),
    );
  });

  it("a consented photo wins for an athlete or staff, never for a guardian", () => {
    expect(avatarSource({ kind: "staff", publicId: "usr_1", photoUrl: "https://s/p.jpg" })).toEqual(
      { src: "https://s/p.jpg", isPhoto: true, fallback: def("usr_1") },
    );
    expect(
      avatarSource({
        kind: "athlete",
        publicId: "ath_1",
        castId: "char-zayd",
        photoUrl: "https://s/a.jpg",
      }).src,
    ).toBe("https://s/a.jpg");
    expect(
      avatarSource({ kind: "guardian", publicId: "usr_2", photoUrl: "https://s/g.jpg" }).src,
    ).toBe(def("usr_2"));
  });
});

describe("PersonAvatar", () => {
  it("an athlete with no pick: the default head, named by the person, never letters", () => {
    const html = renderToStaticMarkup(
      <PersonAvatar kind="athlete" name="Rami Hassan" publicId="ath_000001" size="sm" />,
    );
    expect(html).toContain('alt="Rami Hassan"');
    expect(html).toContain(`src="/cast/${defaultCastId("ath_000001")}.webp"`);
    expect(html).toContain(`width="${PERSON_SIZES.sm}"`);
    expect(html).not.toMatch(/>RH<|>R<|person-avatar__chip/);
  });

  it("a guardian: a cast head too (no initials chip)", () => {
    const html = renderToStaticMarkup(
      <PersonAvatar kind="guardian" name="Salem Al Ketbi" publicId="usr_9" />,
    );
    expect(html).toContain("<img");
    expect(html).toContain('alt="Salem Al Ketbi"');
    expect(html).not.toContain(">SK<");
  });

  it("a size in px sets the box; decorative hides it from assistive tech", () => {
    const html = renderToStaticMarkup(
      <PersonAvatar decorative kind="staff" name="Maya" publicId="usr_3" size={36} />,
    );
    expect(html).toContain('width="36"');
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("data-size");
  });

  it("the verified mark needs its words, and shows only on the photo", () => {
    const withWords = renderToStaticMarkup(
      <PersonAvatar
        kind="staff"
        name="Coach Maya"
        photoUrl="https://s/p.jpg"
        publicId="usr_4"
        verified
        verifiedLabel="Official photo, approved"
      />,
    );
    expect(withWords).toContain('aria-label="Official photo, approved"');
    const without = renderToStaticMarkup(
      <PersonAvatar
        kind="staff"
        name="Coach Maya"
        photoUrl="https://s/p.jpg"
        publicId="usr_4"
        verified
      />,
    );
    expect(without).not.toContain("person-avatar__verified");
    const noPhoto = renderToStaticMarkup(
      <PersonAvatar
        kind="staff"
        name="Coach Maya"
        publicId="usr_4"
        verified
        verifiedLabel="Official photo, approved"
      />,
    );
    expect(noPhoto).not.toContain("person-avatar__verified");
  });

  it("sizes are 24 / 32 / 40 / 56 / 80", () => {
    expect(PERSON_SIZES).toEqual({ xs: 24, sm: 32, md: 40, lg: 56, xl: 80 });
  });

  it("css: round, one edge, a neutral ground (no colour per person), the mark on logical insets", () => {
    const at = css.indexOf(".person-avatar {");
    const base = css.slice(at, css.indexOf("}", at));
    expect(base).toContain("border-radius: var(--radius-pill, 9999px)");
    expect(base).toContain("border: 1px solid var(--border)");
    expect(base).toContain("background-color: var(--surface-secondary)");
    const mark = css.slice(
      css.indexOf(".person-avatar__verified {"),
      css.indexOf("}", css.indexOf(".person-avatar__verified {")),
    );
    expect(mark).toContain("inset-inline-end");
    expect(mark).not.toMatch(/\b(left|right):/);
    expect(css).not.toMatch(/\.person-avatar[^{]*\{[^}]*(hsl|#[0-9a-f]{3,6}|oklch\()/i);
    // No letters to style any more.
    expect(css).not.toContain("__chip");
    // The landing keeps it through parts.css.
    expect(parts).toContain('@import "./person-avatar.css";');
  });
});
