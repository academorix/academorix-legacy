import { describe, expect, it } from "vitest";

import { joinLink } from "../actions/join-link";

describe("the family invite link (ACA-2952)", () => {
  it("carries the token in the fragment while identity.appLinksInFragment is on", () => {
    const link = joinLink("https://academorix.com/", "tok_ABC-123", true);
    expect(link).toBe("https://academorix.com/join#token=tok_ABC-123");
    expect(new URL(link).pathname).toBe("/join");
    expect(new URL(link).search).toBe("");
  });

  it("keeps the path form every installed app opens while it is off", () => {
    expect(joinLink("https://academorix.com", "tok_ABC-123", false)).toBe(
      "https://academorix.com/join/tok_ABC-123",
    );
  });
});
