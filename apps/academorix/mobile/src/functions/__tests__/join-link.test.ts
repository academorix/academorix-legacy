import { describe, expect, it } from "vitest";

import { inviteRouteOf, joinPathOf } from "../join-link.function";

describe("joinPathOf", () => {
  it("maps universal links in every locale to the join route", () => {
    expect(joinPathOf("https://academorix.com/join/abc_DEF-123")).toBe("/join/abc_DEF-123");
    expect(joinPathOf("/ar/join/abc")).toBe("/join/abc");
    expect(joinPathOf("/ru/join/abc/?x=1")).toBe("/join/abc");
  });
  it("keeps a valid referral code and drops a bad one", () => {
    expect(joinPathOf("https://academorix.com/join/my-academy?ref=abcd-efgh")).toBe(
      "/join/my-academy?ref=ABCDEFGH",
    );
    expect(joinPathOf("/ar/join/my-academy?utm=x&ref=ABCDEFGH#top")).toBe(
      "/join/my-academy?ref=ABCDEFGH",
    );
    expect(joinPathOf("/join/my-academy?ref=O0I1")).toBe("/join/my-academy");
  });
  it("leaves everything else alone", () => {
    expect(joinPathOf("/join")).toBeNull();
    expect(joinPathOf("/join/a/b")).toBeNull();
    expect(joinPathOf("/s/abc")).toBeNull();
  });
});

describe("inviteRouteOf", () => {
  it("accepts the pasted link or the code alone", () => {
    expect(inviteRouteOf(" https://academorix.com/ar/join/abc_DEF-123 ")).toBe("/join/abc_DEF-123");
    expect(inviteRouteOf("abc_DEF-123")).toBe("/join/abc_DEF-123");
  });
  it("refuses anything else", () => {
    expect(inviteRouteOf("")).toBeNull();
    expect(inviteRouteOf("short")).toBeNull();
    expect(inviteRouteOf("https://academorix.com/s/abcdefgh")).toBeNull();
  });

  it("reads the fragment form (ACA-2952), the app scheme's fallback button too", () => {
    expect(joinPathOf("https://academorix.com/join#token=abc_123-x")).toBe("/join/abc_123-x");
    expect(joinPathOf("/ar/join#token=abc12345")).toBe("/join/abc12345");
    expect(joinPathOf("academorix://join#token=abc12345&ref=FRIEND12")).toMatch(
      /^\/join\/abc12345/,
    );
    expect(joinPathOf("https://academorix.com/join#ref=X")).toBeNull();
  });
});
