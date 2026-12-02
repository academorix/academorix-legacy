import { deepLinkFor, shouldDeliver, defaultPreference, textRule } from "@academorix/domain";
import { accountRecoveryNotice } from "@academorix/emails";
import { describe, expect, it } from "vitest";

import {
  MEMBER_RECOVERY_DEVICE_CHANNELS,
  MEMBER_RECOVERY_LINK_GRACE_MS,
  memberRecoveryDeviceNotice,
} from "../actions/member-recovery-notice";

/*
 * ACA-2768 fix round 1 (D1): the notice a member's devices and verified number get. Threat: the
 * person holding the mailbox deletes the email; the member must be able to stop it from the notice
 * alone. Pure: it runs under plain vitest.
 */
const TOKEN = "c".repeat(43);
const LINK = `https://auth.academorix.com/recover/cancel#t=${TOKEN}`;
const UNTIL = new Date("2026-12-03T10:00:00Z");
const AT = new Date("2026-11-30T10:00:00Z");
const base = {
  requestId: "0193a0de-0000-7000-8000-000000000001",
  userId: "usr_member",
  link: LINK,
  until: UNTIL,
  locale: "en",
  at: AT,
};

describe("the member's recovery notice (devices and number)", () => {
  it("requested: carries the email's own link, the words to stop it without the email", () => {
    const n = memberRecoveryDeviceNotice({ ...base, stage: "requested" });
    expect(n.category).toBe("account");
    expect(n.kind).toBe("member_recovery_requested");
    expect(n.recipientUserId).toBe("usr_member");
    expect(n.data).toEqual({
      link: LINK,
      expiresAt: new Date(UNTIL.getTime() + MEMBER_RECOVERY_LINK_GRACE_MS).toISOString(),
    });
    expect(n.title).toBe(accountRecoveryNotice("requested", "en").title);
    expect(n.body).toMatch(/passkey or authenticator app/);
    expect(n.body).not.toMatch(/link in the email/i);
    // Opening it opens the cancel page, the token in the fragment.
    expect(deepLinkFor(n)).toEqual({
      mobile: `/recover/cancel#t=${TOKEN}`,
      console: `/recover/cancel#t=${TOKEN}`,
    });
  });

  it("completed: carries the close link and an 'if this wasn't you'", () => {
    const n = memberRecoveryDeviceNotice({ ...base, stage: "completed" });
    expect(n.kind).toBe("member_recovery_completed");
    expect(n.body).toMatch(/If this wasn't you/);
    expect(deepLinkFor(n)?.console).toBe(`/recover/cancel#t=${TOKEN}`);
  });

  it("goes to the inbox, push and the verified number, the number every time", () => {
    for (const stage of ["requested", "completed"] satisfies ("requested" | "completed")[]) {
      const n = memberRecoveryDeviceNotice({ ...base, stage });
      expect(n.channels).toEqual([...MEMBER_RECOVERY_DEVICE_CHANNELS]);
      expect(n.channels).not.toContain("email");
      expect(n.channels).not.toContain("whatsapp");
      expect(textRule(n, "sms")).toBe("always");
      const plan = shouldDeliver(n, defaultPreference("usr_member"), AT, {
        pushPermitted: true,
        channelAvailable: { sms: true },
      });
      const sms = plan.decisions.find((d) => d.channel === "sms");
      expect(sms?.action, stage).toBe("send");
    }
  });

  it("is written in the member's language, English for one we don't write", () => {
    expect(memberRecoveryDeviceNotice({ ...base, stage: "requested", locale: "ar" }).body).toBe(
      accountRecoveryNotice("requested", "ar").body,
    );
    expect(memberRecoveryDeviceNotice({ ...base, stage: "requested", locale: "pt" }).title).toBe(
      accountRecoveryNotice("requested", "pt-BR").title,
    );
    expect(memberRecoveryDeviceNotice({ ...base, stage: "completed", locale: null }).title).toBe(
      accountRecoveryNotice("completed", "en").title,
    );
  });

  it("one notice per request, stage and member (a retry never sends twice)", () => {
    const a = memberRecoveryDeviceNotice({ ...base, stage: "requested" });
    const b = memberRecoveryDeviceNotice({ ...base, stage: "requested", at: new Date() });
    const c = memberRecoveryDeviceNotice({ ...base, stage: "completed" });
    expect(a.dedupeKey).toBe(b.dedupeKey);
    expect(a.dedupeKey).not.toBe(c.dedupeKey);
    // The key carries ids only, never the link.
    expect(a.dedupeKey).not.toContain(TOKEN);
  });
});
