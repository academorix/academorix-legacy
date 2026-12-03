import { afterEach, describe, expect, it } from "vitest";

import {
  emailInboundDeps,
  emailMissing,
  pollAssistantEmail,
  setEmailForTests,
} from "../../modules/ai_consent/functions/channels/email";
import {
  fakeAssistantMailer,
  handleEmailInbound,
  type MailStore,
  type StoredEmail,
} from "../../modules/ai_consent/functions/channels/email-rule";

/*
 * ACA-2738 / ACA-3137 — the email channel's Encore side (Encore test: written, run by the suite on
 * ci-box, not by the builder). Under `encore test` `email.assistantInbound` is empty, so the poll
 * reads nothing until a test sets an address, a fake bucket and a fake sender; then the real dedupe
 * store (the cache) and the real linking ports (channels/link.ts) answer an unknown, authenticated
 * sender with the shared ACA-2718 linking reply, once per email, and never answer an
 * unauthenticated one. Mail Manager's own verdicts (SPF + DKIM, no DMARC) never authenticate, so the
 * poll deletes every stored email unanswered. The rules themselves are email-rule.test.ts.
 */

const ASSISTANT = "ai@mail.academorix.test";

const someone = () => `parent-${Math.floor(Math.random() * 1e9)}@family.example`;

const raw = (from: string) =>
  Buffer.from(
    `From: ${from}\r\nTo: ${ASSISTANT}\r\nSubject: Hello\r\nContent-Type: text/plain\r\n\r\nhello`,
  );

function stored(from: string, opts: { dmarc?: string; id?: string } = {}): StoredEmail {
  return {
    key: `inbound/${opts.id ?? `enc-${Math.random().toString(36).slice(2)}`}`,
    raw: raw(from),
    storedAt: Date.now(),
    recipients: [ASSISTANT],
    verdicts: {
      spf: "PASS",
      dkim: "PASS",
      dmarc: opts.dmarc ?? "PASS",
      spam: "PASS",
      virus: "PASS",
    },
  };
}

/** A fake inbound-mail bucket holding the given objects. */
function bucket(keys: string[], from: string): { store: MailStore; left: Set<string> } {
  const left = new Set(keys);
  return {
    left,
    store: {
      list: async (prefix) =>
        [...left]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key, size: 200, lastModified: Date.now() })),
      get: async (key) => (left.has(key) ? raw(from) : null),
      remove: async (key) => {
        left.delete(key);
      },
    },
  };
}

afterEach(() => setEmailForTests(undefined));

describe("assistant email (Encore)", () => {
  it("is off while the inbound address, prefix and bucket aren't set: names them, reads nothing", async () => {
    expect(emailMissing()).toEqual([
      "email.assistantInbound.address",
      "email.assistantInbound.prefix",
      "email.assistantInbound.bucket",
    ]);
    expect(await pollAssistantEmail()).toEqual({ read: 0, deleted: 0 });
  });

  it("the poll deletes every stored email after its parse and answers none (no DMARC verdict)", async () => {
    const mailer = fakeAssistantMailer();
    const b = bucket(["inbound/a", "inbound/b"], someone());
    setEmailForTests({ address: ASSISTANT, mailer, store: { prefix: "inbound", store: b.store } });
    expect(emailMissing()).toEqual([]);
    expect(await pollAssistantEmail()).toEqual({ read: 2, deleted: 2 });
    expect(b.left.size).toBe(0);
    expect(mailer.sent).toHaveLength(0);
  });

  it("an unknown sender gets one linking reply per email, to their own address", async () => {
    const mailer = fakeAssistantMailer();
    setEmailForTests({ address: ASSISTANT, mailer });
    const from = someone();
    const email = stored(from);
    const first = await handleEmailInbound(emailInboundDeps, { email });
    expect(first).toEqual({ outcome: "unlinked", sent: 1 });
    expect(mailer.sent[0]?.to).toBe(from);
    expect(mailer.sent[0]?.email.openUrl).toMatch(/#r=[A-Za-z0-9_-]{43}/);
    // The same object read twice: nothing more.
    expect(await handleEmailInbound(emailInboundDeps, { email })).toEqual({
      outcome: "duplicate",
      sent: 0,
    });
    expect(mailer.sent).toHaveLength(1);
  });

  it("never answers an email that fails DMARC", async () => {
    const mailer = fakeAssistantMailer();
    setEmailForTests({ address: ASSISTANT, mailer });
    const r = await handleEmailInbound(emailInboundDeps, {
      email: stored(someone(), { dmarc: "FAIL" }),
    });
    expect(r).toEqual({ outcome: "unauthenticated", sent: 0 });
    expect(mailer.sent).toHaveLength(0);
  });
});
