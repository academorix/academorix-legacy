import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  overrideEmailSender,
  type EmailInput,
} from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import {
  sendDeletionConfirmMail,
  sendDeletionMail,
} from "../services/account-deletion-mail.service";

/*
 * The two account-deletion emails (request received, account erased): one mail to the member's
 * own address through the transactional door, deduped per user and kind, with no academy and no
 * personal detail beyond the first name; an anonymised or missing address is never mailed, and a
 * provider failure never fails the deletion.
 */

const sent: EmailInput[] = [];
beforeEach(() => {
  sent.length = 0;
  overrideEmailSender(async (i) => {
    sent.push(i);
    return { status: "sent", providerRef: "re_test" };
  });
});
afterEach(() => overrideEmailSender(null));

const member = { email: "dana.saleh@example.test", name: "Dana Saleh", locale: "en" };

describe("account deletion emails", () => {
  it("confirms the request to the member's own address, once per user and kind", async () => {
    await sendDeletionMail("account_deletion_requested", member, "usr_1:requested");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(member.email);
    expect(sent[0]!.subject).toBe("We received your request to delete your account");
    expect(sent[0]!.idempotencyKey).toBe("account-deletion:usr_1:requested");
    expect(sent[0]!.text).toContain("Hi Dana,");
    expect(sent[0]!.text).toContain("within 30 days");
    // The first name only, and nothing about an academy or a child.
    expect(sent[0]!.html + sent[0]!.text).not.toMatch(/Saleh|athlete|child|undefined/i);
  });

  it("says the account was erased, in the member's language", async () => {
    await sendDeletionMail("account_erased", member, "usr_1:erased");
    expect(sent[0]!.subject).toBe("Your account was erased");
    expect(sent[0]!.idempotencyKey).toBe("account-deletion:usr_1:erased");
    sent.length = 0;
    await sendDeletionMail("account_erased", { ...member, locale: "ar" }, "usr_2:erased");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).not.toBe("Your account was erased");
    expect(sent[0]!.html).toContain('dir="rtl"');
  });

  it("never mails a missing or an already-anonymised address", async () => {
    await sendDeletionMail("account_erased", null, "usr_3:erased");
    await sendDeletionMail("account_erased", { ...member, email: "" }, "usr_3:erased");
    await sendDeletionMail(
      "account_erased",
      { ...member, email: "deleted+abc@invalid.academorix.com" },
      "usr_3:erased",
    );
    expect(sent).toEqual([]);
  });

  it("a provider failure is swallowed: the deletion goes on", async () => {
    overrideEmailSender(async () => {
      throw new Error("provider down");
    });
    await expect(
      sendDeletionMail("account_deletion_requested", member, "usr_4:requested"),
    ).resolves.toBeUndefined();
    overrideEmailSender(async () => ({ status: "failed", error: "resend:validation_error" }));
    await expect(
      sendDeletionMail("account_deletion_requested", member, "usr_4:requested"),
    ).resolves.toBeUndefined();
  });
});

describe("the website's deletion link email (ACA-2557)", () => {
  const url = "https://academorix.com/delete-account/" + "t".repeat(43);

  it("sends the single-use link to the account's own address, deduped per link", async () => {
    await sendDeletionConfirmMail(member, url, null, "account-deletion-web:abc");
    expect(sent).toHaveLength(1);
    const mail = sent[0];
    expect(mail?.to).toBe(member.email);
    expect(mail?.subject).toBe("Confirm you want to delete your Academorix account");
    expect(mail?.idempotencyKey).toBe("account-deletion-confirm:account-deletion-web:abc");
    expect(mail?.html).toContain(url);
    expect(mail?.text).toContain("Hi Dana,");
    expect(mail?.text).toContain("60 minutes");
    expect((mail?.html ?? "") + (mail?.text ?? "")).not.toMatch(/Saleh|athlete|child|undefined/i);
  });

  it("is written in the language the request was made in", async () => {
    await sendDeletionConfirmMail(member, url, "ar", "account-deletion-web:def");
    expect(sent[0]?.subject).not.toBe("Confirm you want to delete your Academorix account");
    expect(sent[0]?.html).toContain('dir="rtl"');
  });

  it("never mails an anonymised address, and a provider failure is swallowed", async () => {
    await sendDeletionConfirmMail(
      { ...member, email: "deleted+abc@invalid.academorix.com" },
      url,
      null,
      "account-deletion-web:ghi",
    );
    expect(sent).toEqual([]);
    overrideEmailSender(async () => {
      throw new Error("provider down");
    });
    await expect(
      sendDeletionConfirmMail(member, url, null, "account-deletion-web:jkl"),
    ).resolves.toBeUndefined();
  });
});
