import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// The staff member's consent screen follows the saved profile without an effect that sets state:
// each field is replaced while rendering, only when its own saved value changed (so a bio draft
// being typed survives a save of the surname switch). Source pin, as the screen needs the app runtime.
const src = readFileSync(join(__dirname, "..", "website-profile-screen.tsx"), "utf8");

describe("the website profile screen follows the saved profile while rendering", () => {
  it("uses no effect to copy the saved values into state", () => {
    expect(src).not.toMatch(/\buseEffect\b/);
  });

  it("keeps one saved-value marker per field and replaces the draft when only that field changed", () => {
    expect(src).toMatch(
      /if \(savedSurname !== profile\.showSurname\) \{\s*setSavedSurname\(profile\.showSurname\);\s*setShowSurname\(profile\.showSurname\);\s*\}/,
    );
    expect(src).toMatch(
      /if \(savedBio !== profile\.bio\) \{\s*setSavedBio\(profile\.bio\);\s*setBio\(profile\.bio\);\s*\}/,
    );
  });
});
