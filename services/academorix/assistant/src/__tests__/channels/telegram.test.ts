import { afterEach, describe, expect, it } from "vitest";

import {
  setTelegramForTests,
  telegramMissing,
  telegramWebhookDeps,
} from "../../modules/ai_consent/functions/channels/telegram";
import {
  fakeTelegramBot,
  handleTelegramWebhook,
} from "../../modules/ai_consent/functions/channels/telegram-rule";

/*
 * ACA-2737 — the Telegram webhook's Encore side (Encore test: written, run by the suite on ci-box,
 * not by the builder). Under `encore test` the bot token and the webhook secret are never read
 * (lib/secrets.ts), so the webhook refuses everything until a test sets a secret and a fake bot;
 * then the real dedupe store (the cache) and the real linking ports (channels/link.ts) answer an
 * unknown sender with the shared ACA-2718 linking reply, once per update, and never in a group.
 * The rules themselves (the header, replay, keys, approvals) are telegram-rule.test.ts.
 */

const SECRET = "encore-test-telegram-webhook-secret";
let nextUpdate = Math.floor(Math.random() * 1e9);

const body = (from: number, text: string, chatType = "private") => {
  const id = ++nextUpdate;
  return JSON.stringify({
    update_id: id,
    message: {
      message_id: id,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatType === "private" ? from : -from, type: chatType },
      from: { id: from, language_code: "en" },
      text,
    },
  });
};

const someone = () => 1_000_000 + Math.floor(Math.random() * 1e9);

afterEach(() => setTelegramForTests(undefined));

describe("telegram webhook (Encore)", () => {
  it("names both secrets as missing and refuses every request while none is set", async () => {
    expect(telegramMissing()).toEqual([
      "TelegramAssistantWebhookSecret",
      "TelegramAssistantBotToken",
    ]);
    const r = await handleTelegramWebhook(telegramWebhookDeps, {
      secretHeader: "",
      body: body(someone(), "hi"),
    });
    expect(r.status).toBe(401);
  });

  it("an unknown sender gets one linking reply per update, in their own chat", async () => {
    const bot = fakeTelegramBot();
    setTelegramForTests({ secret: SECRET, bot });
    const from = someone();
    const b = body(from, "hello");
    const first = await handleTelegramWebhook(telegramWebhookDeps, {
      secretHeader: SECRET,
      body: b,
    });
    expect(first).toMatchObject({ status: 200, outcome: "unlinked", sent: 1 });
    expect(bot.sent[0]?.chatId).toBe(String(from));
    expect(bot.sent[0]?.message.text).toMatch(/#r=[A-Za-z0-9_-]{43}/);
    // The same update again (Telegram resends): nothing more.
    const again = await handleTelegramWebhook(telegramWebhookDeps, {
      secretHeader: SECRET,
      body: b,
    });
    expect(again).toMatchObject({ status: 200, outcome: "duplicate", sent: 0 });
    expect(bot.sent).toHaveLength(1);
  });

  it("a wrong secret or a group chat sends nothing", async () => {
    const bot = fakeTelegramBot();
    setTelegramForTests({ secret: SECRET, bot });
    const wrong = await handleTelegramWebhook(telegramWebhookDeps, {
      secretHeader: `${SECRET}-forged`,
      body: body(someone(), "hello"),
    });
    expect(wrong.status).toBe(401);
    const group = await handleTelegramWebhook(telegramWebhookDeps, {
      secretHeader: SECRET,
      body: body(someone(), "hello", "group"),
    });
    expect(group).toMatchObject({ status: 200, outcome: "not_private" });
    expect(bot.sent).toHaveLength(0);
  });
});
