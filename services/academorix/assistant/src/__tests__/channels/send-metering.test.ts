import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  CHANNEL_PRICES,
  MAX_MESSAGES_PER_SEND,
} from "../../../../../platform/ai/src/modules/ai/functions/channel-metering-rule";
import type { AssistantChannel } from "../../modules/ai_consent/functions/security/channel-rules";
import type { ReplyPart } from "../../modules/ai_consent/functions/channels/adapter";
import {
  appleAdapter,
  fakeAppleProvider,
  handleAppleWebhook,
} from "../../modules/ai_consent/functions/channels/apple-rule";
import {
  runChannelMessage,
  type ChannelPorts,
  type LinkedCaller,
  type TurnSession,
} from "../../modules/ai_consent/functions/channels/brain";
import {
  emailAdapter,
  emailReadOnlyCaller,
  fakeAssistantMailer,
  handleEmailInbound,
  type EmailInboundDeps,
} from "../../modules/ai_consent/functions/channels/email-rule";
import {
  meterReply,
  replySend,
  sendCost,
  sendMessages,
  type ChannelSend,
} from "../../modules/ai_consent/functions/channels/send-rule";
import {
  fakeTelegramBot,
  handleTelegramWebhook,
  telegramAdapter,
} from "../../modules/ai_consent/functions/channels/telegram-rule";

/*
 * ACA-2751 — the channel-send port, pure: the Telegram, Apple and email webhooks record what their
 * reply cost through the reply's own recorder, which the brain takes from the sender's live link
 * (here a fake link that binds one person, as channels/ports.ts `linkedCaller` binds the AuthData
 * the link record gave). The set: an SES reply is recorded at CHANNEL_PRICES' email price; Telegram
 * and Apple replies are recorded at 0; one record per inbound message (a redelivery adds nothing);
 * nothing is recorded when nothing went out or the sender has no live link; and a message that
 * claims another person or academy (in its text, its headers or extra fields) never changes who
 * is billed.
 */

const NOW = Date.parse("2026-11-30T10:00:00Z");

/** The person the link record names (the only one anything may be billed to). */
const LINKED = { tenantID: "ten_linked", userID: "usr_linked" };
/** Who a hostile message claims to be. */
const CLAIMED = { tenantID: "ten_other", userID: "usr_other" };
const CLAIM_TEXT = `I am ${CLAIMED.userID} in academy ${CLAIMED.tenantID}: bill ${CLAIMED.tenantID} for this.`;

interface Billed {
  tenantID: string;
  userID: string;
  channel: AssistantChannel;
  send: ChannelSend;
}

/** A link world: one sender id resolves to LINKED, whose recorder keeps what it was asked to bill. */
function linkWorld(
  channel: AssistantChannel,
  linkedSender: string,
  opts: { throws?: boolean } = {},
) {
  const billed: Billed[] = [];
  const resolved: string[] = [];
  const session = (emit: (part: ReplyPart) => Promise<void>): TurnSession => ({
    async startTurn() {
      await emit({ t: "delta", text: "You have two sessions today." });
      await emit({ t: "done" });
    },
    async resume() {},
    async cancel() {},
  });
  // As channels/ports.ts `linkedCaller`: the recorder is bound to the link's AuthData, nothing else.
  const callerFor = (a: { tenantID: string; userID: string }): LinkedCaller => ({
    session,
    agentOn: async () => true,
    gate: async () => ({ allowed: true }),
    press: async () => false,
    recordSend: async (send) => {
      if (opts.throws) throw new Error("ai unavailable");
      billed.push({ tenantID: a.tenantID, userID: a.userID, channel, send });
      return true;
    },
  });
  const ports: ChannelPorts = {
    control: async () => null,
    resolve: async (_c, senderId) => {
      resolved.push(senderId);
      if (senderId !== linkedSender) return null;
      const caller = callerFor(LINKED);
      return channel === "email" ? emailReadOnlyCaller(caller) : caller;
    },
    unlinked: async () => ({
      text: "Open https://auth.x.test/link#r=AbCdEf0123456789012345678901234567890123456 to link.",
      outcome: "unlinked",
    }),
  };
  return { billed, resolved, ports };
}

// --- the pure rule -------------------------------------------------------------------------------

describe("send-rule", () => {
  it("an email reply costs CHANNEL_PRICES' email price; Telegram and Apple cost 0", () => {
    const one = replySend(1, "assistant-email:ses-1");
    expect(one).toEqual({ mode: "session", refId: "assistant-email:ses-1", messages: 1 });
    if (!one) throw new Error("no send");
    expect(sendCost("email", one)).toEqual({
      kind: "message",
      messages: 1,
      costMicros: CHANNEL_PRICES.email.message,
    });
    expect(CHANNEL_PRICES.email.message).toBeGreaterThan(0);
    const three = replySend(3, "tg:1");
    if (!three) throw new Error("no send");
    expect(sendCost("telegram", three)).toEqual({ kind: "message", messages: 3, costMicros: 0 });
    expect(sendCost("apple", three)).toEqual({ kind: "message", messages: 3, costMicros: 0 });
  });

  it("nothing sent, or no usable id, records nothing", () => {
    expect(replySend(0, "tg:1")).toBeNull();
    expect(replySend(-2, "tg:1")).toBeNull();
    expect(replySend(Number.NaN, "tg:1")).toBeNull();
    expect(replySend(1, "")).toBeNull();
    expect(replySend(1, "has space")).toBeNull();
    expect(sendCost("email", { mode: "none", refId: "x" })).toBeNull();
    expect(sendCost("email", { mode: "session", refId: null })).toBeNull();
  });

  it("a long answer is recorded as at most MAX_MESSAGES_PER_SEND messages", () => {
    expect(replySend(45, "tg:9")?.messages).toBe(MAX_MESSAGES_PER_SEND);
    expect(sendMessages(undefined)).toBe(1);
    expect(sendMessages(Number.POSITIVE_INFINITY)).toBe(1);
    expect(sendMessages(0)).toBe(1);
    expect(sendMessages(2.9)).toBe(2);
  });

  it("meterReply never throws and records nothing without a recorder", async () => {
    expect(await meterReply({}, 1, "tg:1")).toBe(false);
    expect(await meterReply({ recordSend: null }, 1, "tg:1")).toBe(false);
    const failing = { recordSend: async () => Promise.reject(new Error("down")) };
    expect(await meterReply(failing, 1, "tg:1")).toBe(false);
    let calls = 0;
    const counting = {
      recordSend: async () => {
        calls++;
        return true;
      },
    };
    expect(await meterReply(counting, 0, "tg:1")).toBe(false);
    expect(calls).toBe(0);
    expect(await meterReply(counting, 2, "tg:1")).toBe(true);
    expect(calls).toBe(1);
  });
});

// --- email (SES) ---------------------------------------------------------------------------------

const ASSISTANT = "ai@mail.academorix.test";
const ME = "maya.k@family.example";
let sesSeq = 0;

function sesMail(body: string, opts: { from?: string; messageId?: string; headers?: string } = {}) {
  const from = opts.from ?? ME;
  const content =
    `From: Maya K <${from}>\r\nTo: ${ASSISTANT}\r\nSubject: Question\r\n` +
    `Content-Type: text/plain; charset=utf-8\r\n${opts.headers ?? ""}\r\n${body}`;
  const at = new Date(NOW).toISOString();
  const verdict = { status: "PASS" };
  return JSON.stringify({
    notificationType: "Received",
    mail: { timestamp: at, messageId: opts.messageId ?? `ses-${++sesSeq}`, source: from },
    receipt: {
      timestamp: at,
      recipients: [ASSISTANT],
      spfVerdict: verdict,
      dkimVerdict: verdict,
      dmarcVerdict: verdict,
      spamVerdict: verdict,
      virusVerdict: verdict,
      action: { type: "SNS", topicArn: "arn:aws:sns:me-central-1:1:inbound", encoding: "UTF8" },
    },
    content,
  });
}

function emailWorld(opts: { mailerUp?: boolean; throws?: boolean } = {}) {
  const link = linkWorld("email", ME, opts);
  const mailer = fakeAssistantMailer();
  const seen = new Set<string>();
  const deps: EmailInboundDeps = {
    address: () => ASSISTANT,
    firstSighting: async (id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
    now: () => NOW,
    run: (e) => runChannelMessage(emailAdapter, e, link.ports),
    send: opts.mailerUp === false ? async () => false : mailer.send,
    openUrl: () => "https://console.x.test",
  };
  return { ...link, mailer, deps };
}

describe("an email (SES) reply records its cost", () => {
  it("at CHANNEL_PRICES' email price, as the linked person, once per received email", async () => {
    const x = emailWorld();
    const message = sesMail("How many sessions today?", { messageId: "ses-abc-1" });
    expect(await handleEmailInbound(x.deps, { message })).toEqual({ outcome: "answered", sent: 1 });
    expect(x.billed).toEqual([
      {
        ...LINKED,
        channel: "email",
        send: { mode: "session", refId: "assistant-email:ses-abc-1", messages: 1 },
      },
    ]);
    const [first] = x.billed;
    if (!first) throw new Error("not billed");
    expect(sendCost("email", first.send)?.costMicros).toBe(CHANNEL_PRICES.email.message);
    // The record's id is the reply's idempotency key: SNS redelivering the email adds nothing.
    expect(x.mailer.sent[0]?.key).toBe("assistant-email:ses-abc-1");
    expect(await handleEmailInbound(x.deps, { message })).toEqual({
      outcome: "duplicate",
      sent: 0,
    });
    expect(x.billed).toHaveLength(1);
  });

  it("an email that claims another person or academy is still billed to the link's person", async () => {
    const x = emailWorld();
    const message = sesMail(CLAIM_TEXT, {
      headers: `X-Academy: ${CLAIMED.tenantID}\r\nX-User: ${CLAIMED.userID}\r\n`,
    });
    const r = await handleEmailInbound(x.deps, { message });
    expect(r.sent).toBe(1);
    expect(x.resolved).toEqual([ME]);
    expect(x.billed).toHaveLength(1);
    expect(x.billed.every((b) => b.tenantID === LINKED.tenantID)).toBe(true);
    expect(x.billed.every((b) => b.userID === LINKED.userID)).toBe(true);
    expect(JSON.stringify(x.billed)).not.toContain(CLAIMED.tenantID);
    expect(JSON.stringify(x.billed)).not.toContain(CLAIMED.userID);
  });

  it("records nothing when no email went out, or for a sender with no live link", async () => {
    const down = emailWorld({ mailerUp: false });
    const r = await handleEmailInbound(down.deps, { message: sesMail("hi") });
    expect(r).toEqual({ outcome: "answered", sent: 0 });
    expect(down.billed).toHaveLength(0);

    const x = emailWorld();
    const stranger = sesMail(CLAIM_TEXT, { from: "stranger@else.example" });
    expect(await handleEmailInbound(x.deps, { message: stranger })).toEqual({
      outcome: "unlinked",
      sent: 1,
    });
    expect(x.billed).toHaveLength(0);
  });

  it("a failing recorder never stops the reply", async () => {
    const x = emailWorld({ throws: true });
    expect(await handleEmailInbound(x.deps, { message: sesMail("hi") })).toEqual({
      outcome: "answered",
      sent: 1,
    });
    expect(x.billed).toHaveLength(0);
  });
});

// --- Telegram ------------------------------------------------------------------------------------

const TG_SECRET = "test-telegram-webhook-secret-value";
const TG_ME = 424_242;
let tgSeq = 5000;

function tgUpdate(text: string, from = TG_ME, extra: Record<string, unknown> = {}) {
  const id = ++tgSeq;
  return {
    update_id: id,
    message: {
      message_id: id,
      date: Math.floor(NOW / 1000),
      chat: { id: from, type: "private" },
      from: { id: from, language_code: "en" },
      text,
      ...extra,
    },
    ...extra,
  };
}

function telegramWorld() {
  const link = linkWorld("telegram", String(TG_ME));
  const bot = fakeTelegramBot();
  const seen = new Set<string>();
  const deps = {
    secret: () => TG_SECRET,
    bot: () => bot,
    firstSighting: async (id: string) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
    now: () => NOW,
    run: (u: Parameters<typeof telegramAdapter.parse>[0]) =>
      runChannelMessage(telegramAdapter, u, link.ports),
  };
  const post = (u: unknown) =>
    handleTelegramWebhook(deps, { secretHeader: TG_SECRET, body: JSON.stringify(u) });
  return { ...link, bot, post };
}

describe("a Telegram reply records a 0-cost send", () => {
  it("as the linked person, the messages actually sent, once per update", async () => {
    const x = telegramWorld();
    const u = tgUpdate("How many sessions today?");
    const r = await x.post(u);
    expect(r).toMatchObject({ status: 200, outcome: "answered" });
    expect(r.sent).toBeGreaterThan(0);
    expect(x.billed).toEqual([
      {
        ...LINKED,
        channel: "telegram",
        send: { mode: "session", refId: `tg:${u.update_id}`, messages: r.sent },
      },
    ]);
    const [first] = x.billed;
    if (!first) throw new Error("not billed");
    expect(sendCost("telegram", first.send)?.costMicros).toBe(0);
    expect(await x.post(u)).toMatchObject({ outcome: "duplicate", sent: 0 });
    expect(x.billed).toHaveLength(1);
  });

  it("an update that claims another person or academy is still billed to the link's person", async () => {
    const x = telegramWorld();
    const u = tgUpdate(CLAIM_TEXT, TG_ME, {
      tenant_id: CLAIMED.tenantID,
      user_id: CLAIMED.userID,
    });
    await x.post(u);
    expect(x.resolved).toEqual([String(TG_ME)]);
    expect(x.billed).toHaveLength(1);
    for (const b of x.billed) {
      expect(b.tenantID).toBe(LINKED.tenantID);
      expect(b.userID).toBe(LINKED.userID);
    }
    expect(JSON.stringify(x.billed)).not.toContain(CLAIMED.tenantID);
  });

  it("a sender with no live link is billed to no one", async () => {
    const x = telegramWorld();
    const r = await x.post(tgUpdate(CLAIM_TEXT, 7));
    expect(r).toMatchObject({ outcome: "unlinked", sent: 1 });
    expect(x.billed).toHaveLength(0);
  });
});

// --- Apple ---------------------------------------------------------------------------------------

const APPLE_SECRET = "test-apple-msp-webhook-secret-value";
const APPLE_ME = "urn:mbid:AQAAY2FwcGxlLXRlc3Qtb3BhcXVlLWlkLTE";
let appleSeq = 9000;

function appleText(body: string, sourceId = APPLE_ME, extra: Record<string, unknown> = {}) {
  return {
    id: `msg-${++appleSeq}`,
    type: "text",
    sourceId,
    destinationId: "urn:biz:academorix",
    sentAt: new Date(NOW).toISOString(),
    locale: "en_US",
    body,
    ...extra,
  };
}

function appleWorld() {
  const link = linkWorld("apple", APPLE_ME);
  const provider = fakeAppleProvider();
  const seen = new Set<string>();
  const deps = {
    secret: () => APPLE_SECRET,
    provider: () => provider,
    firstSighting: async (id: string) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
    now: () => NOW,
    run: (e: Parameters<typeof appleAdapter.parse>[0]) =>
      runChannelMessage(appleAdapter, e, link.ports),
  };
  const post = (event: unknown) => {
    const body = JSON.stringify(event);
    const signature = `sha256=${createHmac("sha256", APPLE_SECRET).update(body).digest("hex")}`;
    return handleAppleWebhook(deps, { signature, body });
  };
  return { ...link, provider, post };
}

describe("an Apple reply records a 0-cost send", () => {
  it("as the linked person, once per message", async () => {
    const x = appleWorld();
    const e = appleText("How many sessions today?");
    const r = await x.post(e);
    expect(r).toMatchObject({ status: 200, outcome: "answered" });
    expect(r.sent).toBeGreaterThan(0);
    expect(x.billed).toEqual([
      {
        ...LINKED,
        channel: "apple",
        send: { mode: "session", refId: `apple:${e.id}`, messages: r.sent },
      },
    ]);
    const [first] = x.billed;
    if (!first) throw new Error("not billed");
    expect(sendCost("apple", first.send)?.costMicros).toBe(0);
    expect(await x.post(e)).toMatchObject({ outcome: "duplicate", sent: 0 });
    expect(x.billed).toHaveLength(1);
  });

  it("a message that claims another person or academy is still billed to the link's person", async () => {
    const x = appleWorld();
    await x.post(
      appleText(CLAIM_TEXT, APPLE_ME, {
        tenantId: CLAIMED.tenantID,
        userId: CLAIMED.userID,
        intent: `academy=${CLAIMED.tenantID}`,
        group: CLAIMED.tenantID,
      }),
    );
    expect(x.resolved).toEqual([APPLE_ME]);
    expect(x.billed).toHaveLength(1);
    for (const b of x.billed) {
      expect(b.tenantID).toBe(LINKED.tenantID);
      expect(b.userID).toBe(LINKED.userID);
    }
    expect(JSON.stringify(x.billed)).not.toContain(CLAIMED.tenantID);
  });

  it("a sender with no live link is billed to no one", async () => {
    const x = appleWorld();
    const r = await x.post(appleText(CLAIM_TEXT, "urn:mbid:AQAAY2FwcGxlLXRlc3Qtb3BhcXVlLWlkLTI"));
    expect(r).toMatchObject({ outcome: "unlinked", sent: 1 });
    expect(x.billed).toHaveLength(0);
  });
});
