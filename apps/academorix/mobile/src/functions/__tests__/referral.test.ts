import { describe, expect, it, vi } from "vitest";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock("../site-url.function", () => ({
  siteUrl: (path: string) => new URL(path, "https://academorix.com").toString(),
}));

import { PENDING_REFERRAL_TTL_MS, pendingCodeOf, referralLink } from "../referral.function";

describe("referralLink", () => {
  it("puts the family's code on the academy's join address", () => {
    expect(referralLink("eagles", "ABCDEFGH")).toBe(
      "https://academorix.com/join/eagles?ref=ABCDEFGH",
    );
  });
});

describe("pendingCodeOf", () => {
  const at = 1_000_000;
  const raw = (code: unknown, when = at) => JSON.stringify({ code, at: when });

  it("returns a fresh, valid code", () => {
    expect(pendingCodeOf(raw("abcd-efgh"), at + 1000)).toBe("ABCDEFGH");
  });
  it("forgets a code older than a month or from the future", () => {
    expect(pendingCodeOf(raw("ABCDEFGH"), at + PENDING_REFERRAL_TTL_MS + 1)).toBeNull();
    expect(pendingCodeOf(raw("ABCDEFGH"), at - 1)).toBeNull();
  });
  it("ignores junk", () => {
    expect(pendingCodeOf(null, at)).toBeNull();
    expect(pendingCodeOf("{not json", at)).toBeNull();
    expect(pendingCodeOf(raw(42), at)).toBeNull();
    expect(pendingCodeOf(raw("O0I1L"), at)).toBeNull();
  });
});
