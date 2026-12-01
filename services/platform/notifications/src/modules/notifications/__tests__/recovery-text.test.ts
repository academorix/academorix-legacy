import { accountRecoveryNotice } from "@academorix/emails";
import { describe, expect, it } from "vitest";

import {
  isMemberRecoveryNotice,
  memberRecoveryTextLink,
  textNotice,
} from "../functions/text-copy.function";

/*
 * ACA-2768 fix round 1 (D1): a member's recovery text, to their verified number. Its words say how
 * to stop it without the email, in the member's language (fifteen, not the three of other texts),
 * and its link is the request's own "This wasn't me" page on this environment's sign-in host only.
 */
const AUTH = "https://auth.academorix.com";
const TOKEN = "b".repeat(43);
const LINK = `${AUTH}/recover/cancel#t=${TOKEN}`;
const NOW = new Date("2026-11-30T10:00:00Z");
const REQUESTED = { category: "account", kind: "member_recovery_requested" };
const COMPLETED = { category: "account", kind: "member_recovery_completed" };

describe("a member's recovery text: the words", () => {
  it("are the devices' notice words for that stage, in the member's own language", () => {
    expect(textNotice(REQUESTED, "en")).toBe(accountRecoveryNotice("requested", "en").text);
    expect(textNotice(COMPLETED, "ar")).toBe(accountRecoveryNotice("completed", "ar").text);
    // Beyond the three languages other texts are written in.
    expect(textNotice(REQUESTED, "fr")).toBe(accountRecoveryNotice("requested", "fr").text);
    expect(textNotice(REQUESTED, "zh-CN")).toBe(accountRecoveryNotice("requested", "zh-Hans").text);
    expect(textNotice(REQUESTED, null)).toBe(accountRecoveryNotice("requested", "en").text);
  });

  it("say how to stop it without the email; the completion says what to do if it wasn't them", () => {
    expect(textNotice(REQUESTED, "en")).toMatch(/passkey or authenticator app/);
    expect(textNotice(COMPLETED, "en")).toMatch(/If this wasn't you/);
    expect(textNotice({ category: "account", kind: "access_changed" }, "en")).toBe(
      "Your access changed. Open the app for details.",
    );
  });

  it("only the two recovery kinds are recovery notices", () => {
    expect(isMemberRecoveryNotice(REQUESTED)).toBe(true);
    expect(isMemberRecoveryNotice(COMPLETED)).toBe(true);
    expect(isMemberRecoveryNotice({ category: "account", kind: "access_changed" })).toBe(false);
    expect(isMemberRecoveryNotice({ category: "staff", kind: "member_recovery_requested" })).toBe(
      false,
    );
  });
});

describe("a member's recovery text: the link", () => {
  const later = new Date(NOW.getTime() + 96 * 3_600_000).toISOString();

  it("is the recovery page on the sign-in host, lapsing with the notice", () => {
    expect(memberRecoveryTextLink({ link: LINK, expiresAt: later }, AUTH, NOW)).toEqual({
      target: LINK,
      expiresAt: new Date(later),
    });
  });

  it("never outlives 32 days", () => {
    const far = new Date(NOW.getTime() + 90 * 86_400_000).toISOString();
    const r = memberRecoveryTextLink({ link: LINK, expiresAt: far }, AUTH, NOW);
    expect(r?.expiresAt.getTime()).toBe(NOW.getTime() + 32 * 86_400_000);
  });

  it("refuses another host, another page, a bad token, a lapsed or missing expiry", () => {
    const refused = [
      null,
      "x",
      {},
      { link: LINK },
      { link: LINK, expiresAt: "not a date" },
      { link: LINK, expiresAt: new Date(NOW.getTime() - 1).toISOString() },
      {
        link: `https://auth.academorix.com.evil.example/recover/cancel#t=${TOKEN}`,
        expiresAt: later,
      },
      { link: `https://evil.example/recover/cancel#t=${TOKEN}`, expiresAt: later },
      { link: `${AUTH}/sign-in#t=${TOKEN}`, expiresAt: later },
      { link: `${AUTH}/recover/cancel?t=${TOKEN}`, expiresAt: later },
      { link: `${AUTH}/recover/cancel#t=${TOKEN}&next=/x`, expiresAt: later },
      { link: `${AUTH}/recover/cancel#t=short`, expiresAt: later },
    ];
    for (const data of refused)
      expect(memberRecoveryTextLink(data, AUTH, NOW), JSON.stringify(data)).toBeNull();
    expect(memberRecoveryTextLink({ link: LINK, expiresAt: later }, "not a url", NOW)).toBeNull();
  });
});
