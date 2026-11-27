import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  avatarSource,
  castImageUrl,
  initialsOf,
  isCastId,
  PERSON_SIZES,
  PersonAvatar,
} from "./index";

const css = readFileSync(new URL("../../css/parts.css", import.meta.url), "utf8");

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

describe("initials", () => {
  it("is the one shared rule (names.ts), re-exported for the web", async () => {
    expect(initialsOf).toBe((await import("../names")).initialsOf);
    expect(initialsOf("Zayd Al Marri")).toBe("ZM");
    expect(initialsOf("نورة المري")).toBe("نم");
    // No letter: "?" (the shared rule), so the chip never draws empty.
    expect(initialsOf("")).toBe("?");
  });
});

describe("what is drawn", () => {
  it("an athlete is the cast head, a guardian never gets a picture, staff the official photo or the chip", () => {
    expect(avatarSource({ kind: "athlete", castId: "char-zayd" })).toEqual({
      type: "image",
      src: "/cast/char-zayd.webp",
    });
    expect(avatarSource({ kind: "athlete" })).toEqual({ type: "initials" });
    expect(avatarSource({ kind: "athlete", castId: "../x" })).toEqual({ type: "initials" });
    expect(
      avatarSource({ kind: "guardian", castId: "char-zayd", photoUrl: "https://x/y.jpg" }),
    ).toEqual({
      type: "initials",
    });
    expect(avatarSource({ kind: "staff", photoUrl: "https://signed/p.jpg" })).toEqual({
      type: "image",
      src: "https://signed/p.jpg",
    });
    expect(avatarSource({ kind: "staff" })).toEqual({ type: "initials" });
    // A staff member never takes a cast head, an athlete never a photo URL.
    expect(avatarSource({ kind: "staff", castId: "char-zayd" })).toEqual({ type: "initials" });
    expect(avatarSource({ kind: "athlete", photoUrl: "https://x/y.jpg" })).toEqual({
      type: "initials",
    });
  });
});

describe("PersonAvatar", () => {
  it("an athlete: an image whose alt is the name, at the size step", () => {
    const html = renderToStaticMarkup(
      <PersonAvatar castId="char-zayd" kind="athlete" name="Zayd" size="lg" />,
    );
    expect(html).toContain('alt="Zayd"');
    expect(html).toContain('src="/cast/char-zayd.webp"');
    expect(html).toContain(`width="${PERSON_SIZES.lg}"`);
    expect(html).toContain('data-size="lg"');
  });

  it("a guardian: a chip that is one image to a screen reader, named by the person", () => {
    const html = renderToStaticMarkup(<PersonAvatar kind="guardian" name="Salem Al Ketbi" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Salem Al Ketbi"');
    expect(html).toContain(">SK<");
    expect(html).not.toContain("<img");
  });

  it("the verified mark needs its words and is hidden without them", () => {
    const withWords = renderToStaticMarkup(
      <PersonAvatar
        kind="staff"
        name="Coach Maya"
        photoUrl="https://s/p.jpg"
        verified
        verifiedLabel="Official photo, approved"
      />,
    );
    expect(withWords).toContain('aria-label="Official photo, approved"');
    const without = renderToStaticMarkup(
      <PersonAvatar kind="staff" name="Coach Maya" photoUrl="https://s/p.jpg" verified />,
    );
    expect(without).not.toContain("person-avatar__verified");
  });

  it("sizes are 24 / 32 / 40 / 56 / 80", () => {
    expect(PERSON_SIZES).toEqual({ xs: 24, sm: 32, md: 40, lg: 56, xl: 80 });
  });

  it("css: round, one edge, a neutral chip (no colour per person), the mark on logical insets", () => {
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
    expect(css.slice(at)).not.toMatch(/\.person-avatar[^{]*\{[^}]*(hsl|#[0-9a-f]{3,6}|oklch\()/i);
  });
});
