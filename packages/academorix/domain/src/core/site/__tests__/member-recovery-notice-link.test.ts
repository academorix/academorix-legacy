import { describe, expect, it } from "vitest";

import { isBillingExemptNotice, memberRecoveryNoticeLink } from "../../comms/notifications";

/*
 * ACA-2768 fix round 1 (D1): a member's recovery notice opens the email's own "This wasn't me" page
 * (the token stays in the fragment), and nothing else: any other value opens Sign-in and security.
 */
const TOKEN = "A".repeat(43);

describe("memberRecoveryNoticeLink", () => {
  it("opens the cancel page with the token in the fragment, on mobile and in the console", () => {
    const link = `https://auth.academorix.com/recover/cancel#t=${TOKEN}`;
    expect(memberRecoveryNoticeLink(link)).toEqual({
      mobile: `/recover/cancel#t=${TOKEN}`,
      console: `/recover/cancel#t=${TOKEN}`,
    });
    expect(
      memberRecoveryNoticeLink(`http://localhost:3200/recover/cancel#t=${TOKEN}`).console,
    ).toBe(`/recover/cancel#t=${TOKEN}`);
  });

  it("anything else opens Sign-in and security, never another page or host", () => {
    const safe = { mobile: "/settings", console: "/settings/security" };
    for (const bad of [
      undefined,
      null,
      42,
      "",
      `/recover/cancel#t=${TOKEN}`,
      `https://auth.academorix.com/recover/cancel?t=${TOKEN}`,
      `https://auth.academorix.com/recover/cancel#t=${TOKEN}x`,
      `https://auth.academorix.com/recover/cancel#t=short`,
      `https://auth.academorix.com/sign-in#t=${TOKEN}`,
      `https://auth.academorix.com//evil.example/recover/cancel#t=${TOKEN}`,
      `javascript:alert(1)//recover/cancel#t=${TOKEN}`,
    ])
      expect(memberRecoveryNoticeLink(bad), String(bad)).toEqual(safe);
  });

  it("the two recovery notices are account security notices: never metered or blocked", () => {
    expect(isBillingExemptNotice({ category: "account", kind: "member_recovery_requested" })).toBe(
      true,
    );
    expect(isBillingExemptNotice({ category: "account", kind: "member_recovery_completed" })).toBe(
      true,
    );
  });
});
