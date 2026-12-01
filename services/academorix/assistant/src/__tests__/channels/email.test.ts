import { afterEach, describe, expect, it } from "vitest";

import {
  emailInboundDeps,
  emailMissing,
  receiveAssistantEmail,
  setEmailForTests,
} from "../../modules/ai_consent/functions/channels/email";
import {
  fakeAssistantMailer,
  handleEmailInbound,
} from "../../modules/ai_consent/functions/channels/email-rule";

/*
 * ACA-2738 — the email channel's Encore side (Encore test: written, run by the suite on ci-box, not
 * by the builder). Under `encore test` `email.assistantInbound` is empty, so the channel answers
 * nothing until a test sets an address and a fake sender; then the real dedupe store (the cache) and
 * the real linking ports (channels/link.ts) answer an unknown, authenticated sender with the shared
 * ACA-2718 linking reply, once per email, and never answer an unauthenticated one. The rules
 * themselves (verdicts, MIME, quoting, approvals, decisions) are email-rule.test.ts.
 */

const ASSISTANT = "ai@mail.academorix.test";

const someone = () => `parent-${Math.floor(Math.random() * 1e9)}@family.example`;

function notification(from: string, opts: { dmarc?: string; messageId?: string } = {}): string {
  const at = new Date().toISOString();
  return JSON.stringify({
    notificationType: "Received",
    mail: {
      timestamp: at,
      messageId: opts.messageId ?? `enc-${Math.random().toString(36).slice(2)}`,
    },
    receipt: {
      timestamp: at,
      recipients: [ASSISTANT],
      spfVerdict: { status: "PASS" },
      dkimVerdict: { status: "PASS" },
      dmarcVerdict: { status: opts.dmarc ?? "PASS" },
      spamVerdict: { status: "PASS" },
      virusVerdict: { status: "PASS" },
      action: { type: "SNS", encoding: "UTF8" },
    },
    content: `From: ${from}\r\nTo: ${ASSISTANT}\r\nSubject: Hello\r\nContent-Type: text/plain\r\n\r\nhello`,
  });
}

afterEach(() => setEmailForTests(undefined));

describe("assistant email (Encore)", () => {
  it("is off while the inbound address isn't set: names it, answers nothing", async () => {
    expect(emailMissing()).toEqual(["email.assistantInbound.address"]);
    const r = await receiveAssistantEmail({ message: notification(someone()) });
    expect(r.outcome).toBe("not_configured");
  });

  it("an unknown sender gets one linking reply per email, to their own address", async () => {
    const mailer = fakeAssistantMailer();
    setEmailForTests({ address: ASSISTANT, mailer });
    const from = someone();
    const message = notification(from);
    const first = await handleEmailInbound(emailInboundDeps, { message });
    expect(first).toEqual({ outcome: "unlinked", sent: 1 });
    expect(mailer.sent[0]?.to).toBe(from);
    expect(mailer.sent[0]?.email.openUrl).toMatch(/#r=[A-Za-z0-9_-]{43}/);
    // SNS redelivers the same notification: nothing more.
    expect(await handleEmailInbound(emailInboundDeps, { message })).toEqual({
      outcome: "duplicate",
      sent: 0,
    });
    expect(mailer.sent).toHaveLength(1);
  });

  it("never answers an email that fails DMARC", async () => {
    const mailer = fakeAssistantMailer();
    setEmailForTests({ address: ASSISTANT, mailer });
    const r = await handleEmailInbound(emailInboundDeps, {
      message: notification(someone(), { dmarc: "FAIL" }),
    });
    expect(r).toEqual({ outcome: "unauthenticated", sent: 0 });
    expect(mailer.sent).toHaveLength(0);
  });
});
