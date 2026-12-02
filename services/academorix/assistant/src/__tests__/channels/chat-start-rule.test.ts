import { describe, expect, it } from "vitest";

import { senderHash, senderHint } from "../../modules/ai_consent/functions/consent-channels-rule";
import {
  CHAT_START_CHANNELS,
  CHAT_START_CLAIMED,
  CHAT_START_MINUTES,
  CHAT_START_MISSED,
  chatStartConfigured,
  chatStartOptions,
  chatStartUrl,
  claimStart,
  isChatStartChannel,
  issueStart,
  newStartToken,
  startOpen,
  startPayload,
  startState,
  startTokenIn,
  telegramBotOk,
  whatsappNumberOk,
  type ChatStartConfig,
  type ChatStartFacts,
} from "../../modules/ai_consent/functions/channels/chat-start-rule";
import { tokenHash } from "../../modules/ai_consent/functions/channels/link-rule";

/*
 * ACA-2748 — the WhatsApp and Telegram connect buttons (app → chat → app): the deeplinks, the start
 * code in a message, the claim (once, in time, the right channel, WhatsApp's verified phone only)
 * and the policy-filtered list. Pure: no Encore, no cache.
 */

const T0 = Date.UTC(2026, 10, 30, 12, 0, 0);
const MIN = 60_000;
const CFG: ChatStartConfig = {
  telegramBot: "AcademorixAssistantBot",
  whatsappNumber: "971500000001",
};
const TOKEN = "A".repeat(20) + "b_-" + "9".repeat(20); // 43 base64url characters

const start = (over: Partial<Parameters<typeof issueStart>[0]> = {}) =>
  issueStart({
    channel: "telegram",
    tenantId: "ten_a",
    userId: "usr_a",
    tokenHash: tokenHash(TOKEN),
    phoneHash: null,
    steppedUp: false,
    now: T0,
    newId: () => "req1",
    ...over,
  });

describe("channels", () => {
  it("only WhatsApp and Telegram start from the app", () => {
    expect(CHAT_START_CHANNELS).toEqual(["whatsapp", "telegram"]);
    expect(isChatStartChannel("telegram")).toBe(true);
    expect(isChatStartChannel("email")).toBe(false);
    expect(isChatStartChannel("apple")).toBe(false);
    expect(isChatStartChannel(undefined)).toBe(false);
  });
});

describe("the start code", () => {
  it("is 43 base64url characters and fits Telegram's 64-character start parameter", () => {
    const t = newStartToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(startPayload(t)).toHaveLength(46);
    expect(startPayload(t)).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(newStartToken()).not.toBe(t);
  });

  it("is read from Telegram's payload and from WhatsApp's prefilled sentence", () => {
    expect(startTokenIn(`lk_${TOKEN}`)).toBe(TOKEN);
    expect(startTokenIn(`Link my Academorix account: lk_${TOKEN}`)).toBe(TOKEN);
    expect(startTokenIn(`اربط حسابي في أكاديموريكس: lk_${TOKEN}`)).toBe(TOKEN);
    expect(startTokenIn(`  lk_${TOKEN}\n`)).toBe(TOKEN);
  });

  it("is not read from anything else", () => {
    expect(startTokenIn(null)).toBeNull();
    expect(startTokenIn("")).toBeNull();
    expect(startTokenIn("hello")).toBeNull();
    expect(startTokenIn("123456")).toBeNull();
    expect(startTokenIn(`lk_${TOKEN.slice(1)}`)).toBeNull(); // too short
    expect(startTokenIn(`lk_${TOKEN}x`)).toBeNull(); // too long
    expect(startTokenIn(`xlk_${TOKEN}`)).toBeNull(); // glued to a word
    expect(startTokenIn(`lk_${TOKEN} lk_${TOKEN}`)).toBeNull(); // two codes: neither
    expect(startTokenIn(`${"a ".repeat(200)}lk_${TOKEN}`)).toBeNull(); // over 300 characters
  });
});

describe("config", () => {
  it("accepts a bot username and an international number only", () => {
    expect(telegramBotOk("AcademorixAssistantBot")).toBe(true);
    expect(telegramBotOk("academorix_bot")).toBe(true);
    expect(telegramBotOk("")).toBe(false);
    expect(telegramBotOk("@academorix_bot")).toBe(false);
    expect(telegramBotOk("academorix")).toBe(false); // a bot's name ends in "bot"
    expect(telegramBotOk("1academorixbot")).toBe(false);
    expect(telegramBotOk(`a${"b".repeat(29)}bot`)).toBe(false); // 33 characters
    expect(whatsappNumberOk("971500000001")).toBe(true);
    expect(whatsappNumberOk("")).toBe(false);
    expect(whatsappNumberOk("+971500000001")).toBe(false);
    expect(whatsappNumberOk("0501234567")).toBe(false);
    expect(whatsappNumberOk("971 50 000 0001")).toBe(false);
  });

  it("a channel without its id makes no button", () => {
    expect(chatStartConfigured("telegram", CFG)).toBe(true);
    expect(chatStartConfigured("whatsapp", CFG)).toBe(true);
    expect(chatStartConfigured("telegram", { ...CFG, telegramBot: "" })).toBe(false);
    expect(chatStartConfigured("whatsapp", { ...CFG, whatsappNumber: "" })).toBe(false);
  });
});

describe("the deeplinks", () => {
  it("Telegram opens the bot with the start code as its start parameter", () => {
    expect(chatStartUrl("telegram", CFG, TOKEN)).toBe(
      `https://t.me/AcademorixAssistantBot?start=lk_${TOKEN}`,
    );
  });

  it("WhatsApp opens the assistant's number with the sentence and the code prefilled", () => {
    const url = chatStartUrl("whatsapp", CFG, TOKEN, "en");
    expect(url).toBe(
      `https://wa.me/971500000001?text=${encodeURIComponent(`Link my Academorix account: lk_${TOKEN}`)}`,
    );
    const ar = chatStartUrl("whatsapp", CFG, TOKEN, "ar") ?? "";
    expect(startTokenIn(decodeURIComponent(new URL(ar).searchParams.get("text") ?? ""))).toBe(
      TOKEN,
    );
  });

  it("carries only the start code: no academy, person, key or second parameter", () => {
    for (const c of CHAT_START_CHANNELS) {
      const u = new URL(chatStartUrl(c, CFG, TOKEN) ?? "");
      expect(u.protocol).toBe("https:");
      expect([...u.searchParams.keys()]).toHaveLength(1);
      expect(u.href).not.toMatch(/ten_|usr_|key|secret/i);
      expect(u.hash).toBe("");
    }
  });

  it("none without config or with a malformed code", () => {
    expect(chatStartUrl("telegram", { ...CFG, telegramBot: "" }, TOKEN)).toBeNull();
    expect(chatStartUrl("whatsapp", { ...CFG, whatsappNumber: "" }, TOKEN)).toBeNull();
    expect(chatStartUrl("telegram", CFG, "short")).toBeNull();
    expect(chatStartUrl("telegram", CFG, `${TOKEN.slice(1)}&`)).toBeNull();
  });
});

describe("a start", () => {
  it("lives ten minutes and is bound to the session's academy and person", () => {
    const s = start();
    expect(s).toMatchObject({ tenantId: "ten_a", userId: "usr_a", claim: null, id: "req1" });
    expect(s.expiresAt - s.createdAt).toBe(CHAT_START_MINUTES * MIN);
    expect(CHAT_START_MINUTES).toBe(10);
    expect(startOpen(s, T0 + 10 * MIN - 1)).toBe(true);
    expect(startOpen(s, T0 + 10 * MIN)).toBe(false);
  });

  it("is claimed once, by the first chat that sends its code in time", () => {
    const h = senderHash("telegram", "4242") ?? "";
    const claimed = claimStart(start(), {
      channel: "telegram",
      senderHash: h,
      senderHint: senderHint("telegram", "4242"),
      now: T0 + MIN,
    });
    expect(claimed?.claim).toEqual({ senderHash: h, senderHint: "•••4242", at: T0 + MIN });
    // Again, by any chat (this one too): a miss.
    expect(
      claimStart(claimed, {
        channel: "telegram",
        senderHash: h,
        senderHint: "x",
        now: T0 + 2 * MIN,
      }),
    ).toBeNull();
    const other = senderHash("telegram", "777") ?? "";
    expect(
      claimStart(claimed, {
        channel: "telegram",
        senderHash: other,
        senderHint: "x",
        now: T0 + 2 * MIN,
      }),
    ).toBeNull();
  });

  it("a missing, expired or other-channel start is a miss", () => {
    const h = senderHash("telegram", "4242") ?? "";
    const x = { channel: "telegram" as const, senderHash: h, senderHint: "•••4242" };
    expect(claimStart(null, { ...x, now: T0 })).toBeNull();
    expect(claimStart(start(), { ...x, now: T0 + 10 * MIN })).toBeNull();
    expect(claimStart(start(), { ...x, channel: "whatsapp", now: T0 })).toBeNull();
    expect(claimStart(start({ channel: "whatsapp" }), { ...x, now: T0 })).toBeNull();
  });

  it("WhatsApp: only the member's verified phone claims it", () => {
    const mine = senderHash("whatsapp", "+971500000123") ?? "";
    const theirs = senderHash("whatsapp", "+971500000999") ?? "";
    const s = start({ channel: "whatsapp", phoneHash: mine });
    const at = { channel: "whatsapp" as const, senderHint: "•••0123", now: T0 + MIN };
    expect(claimStart(s, { ...at, senderHash: theirs })).toBeNull();
    expect(claimStart(s, { ...at, senderHash: mine })?.claim?.senderHash).toBe(mine);
    // No verified phone bound: nobody claims it.
    expect(
      claimStart(start({ channel: "whatsapp", phoneHash: null }), { ...at, senderHash: mine }),
    ).toBeNull();
  });

  it("states for the app", () => {
    const s = start();
    expect(startState(null, T0)).toBe("none");
    expect(startState(s, T0)).toBe("waiting");
    const c = claimStart(s, { channel: "telegram", senderHash: "ab", senderHint: "•••1", now: T0 });
    expect(startState(c, T0)).toBe("claimed");
    expect(startState(c, T0 + 10 * MIN)).toBe("none");
  });
});

describe("the chat buttons in the connect list", () => {
  const ok = (
    channel: "whatsapp" | "telegram",
    over: Partial<ChatStartFacts> = {},
  ): ChatStartFacts => ({
    channel,
    configured: true,
    mayLink: true,
    policyOpen: true,
    phoneVerified: true,
    linked: false,
    ...over,
  });

  it("both, in order, when every gate says yes", () => {
    expect(chatStartOptions([ok("telegram"), ok("whatsapp")])).toEqual([
      { channel: "whatsapp", state: "ready", linked: false },
      { channel: "telegram", state: "ready", linked: false },
    ]);
  });

  it("hides a channel the person can't use: no config, closed by flag or person, or by the policy", () => {
    expect(chatStartOptions([ok("whatsapp", { configured: false }), ok("telegram")])).toEqual([
      { channel: "telegram", state: "ready", linked: false },
    ]);
    expect(chatStartOptions([ok("whatsapp"), ok("telegram", { mayLink: false })])).toEqual([
      { channel: "whatsapp", state: "ready", linked: false },
    ]);
    expect(
      chatStartOptions([
        ok("whatsapp", { policyOpen: false }),
        ok("telegram", { policyOpen: false }),
      ]),
    ).toEqual([]);
    expect(chatStartOptions([])).toEqual([]);
  });

  it("WhatsApp waits on a verified phone; Telegram never does; a live link shows as linked", () => {
    expect(
      chatStartOptions([
        ok("whatsapp", { phoneVerified: false }),
        ok("telegram", { phoneVerified: false, linked: true }),
      ]),
    ).toEqual([
      { channel: "whatsapp", state: "verify_phone", linked: false },
      { channel: "telegram", state: "ready", linked: true },
    ]);
  });
});

describe("the chat's replies", () => {
  it("name no academy, person or number, in every reply language", () => {
    for (const lines of [CHAT_START_CLAIMED, CHAT_START_MISSED])
      for (const l of Object.values(lines)) {
        expect(l).not.toMatch(/ten_|usr_|•••|\{/);
        expect(l.length).toBeGreaterThan(20);
      }
    expect(Object.keys(CHAT_START_CLAIMED).sort()).toEqual(["ar", "en", "ru"]);
    expect(Object.keys(CHAT_START_MISSED).sort()).toEqual(["ar", "en", "ru"]);
  });
});
