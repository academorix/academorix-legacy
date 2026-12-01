import type { IncomingMessage } from "node:http";

import type { TelegramMessage } from "@academorix/domain";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import {
  assertFakesAllowed,
  fakeProviders,
} from "../../../../../../../platform/service-kit/provider-mode";
import { presentSecret, readAppSecret } from "../../../../../../../platform/service-kit/secrets";
import { telegramUpdates } from "../../../../infra/cache";
import { runChannelMessage } from "./brain";
import { channelLinkPorts } from "./link";
import {
  fakeTelegramBot,
  handleTelegramWebhook,
  TELEGRAM_MAX_BODY,
  TELEGRAM_SECRET_HEADER,
  telegramAdapter,
  telegramMissingFrom,
  type TelegramBot,
  type TelegramWebhookDeps,
} from "./telegram-rule";

/*
 * ACA-2737 — the Telegram channel's Encore side; the rules are channels/telegram-rule.ts.
 *
 *   POST /assistant/channels/telegram/webhook   PUBLIC (Telegram → us). Refused (401) unless the
 *                                               `X-Telegram-Bot-Api-Secret-Token` header matches the
 *                                               webhook secret; then one update through the brain
 *                                               (channels/brain.ts `runChannelMessage`) with the shared
 *                                               linking ports (channels/link.ts `channelLinkPorts`), and
 *                                               the replies back to the same private chat. Always 200
 *                                               once authenticated, so Telegram never retries a turn.
 *
 * The bot token and the webhook secret are application secrets (`TelegramAssistantBotToken`,
 * `TelegramAssistantWebhookSecret`), read only through `readAppSecret()` and set by the owner per
 * environment (owner step ACA-2759; names only, never a value in the repo). Unset (empty, or the
 * reserved "unset" while the feature is off, ACA-2736): the webhook refuses every request (no
 * secret) or processes nothing (no token). Under `encore test` both are unset, so tests run the
 * rules with a fake bot (`setTelegramForTests`) and never call Telegram.
 *
 * The academy's switch is `ai.channels.telegram` (OFF in production), read by THE gate for the
 * linked person's academy; this file reads no tenant, no academy and no person: the link does.
 * Never logs a Telegram user id, a chat id, a message, a token or a URL with the token in it.
 */

const botToken = secret("TelegramAssistantBotToken");
const webhookSecret = secret("TelegramAssistantWebhookSecret");

/** The Bot API's base; the token is a path segment, so a request URL is never logged. */
const BOT_API = "https://api.telegram.org";
const BOT_API_TIMEOUT_MS = 10_000;

/** One Bot API call (JSON in, `ok` out); throws without the token, the URL or the body in it. */
async function botCall(token: string, method: string, body: unknown): Promise<void> {
  const res = await fetch(`${BOT_API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(BOT_API_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`telegram ${method} answered ${res.status}`);
}

/** The Bot API for this bot token. */
function liveBot(token: string): TelegramBot {
  return {
    sendMessage: (chatId, message: TelegramMessage) =>
      botCall(token, "sendMessage", { chat_id: chatId, ...message }),
    answerCallbackQuery: (callbackQueryId) =>
      botCall(token, "answerCallbackQuery", { callback_query_id: callbackQueryId }),
  };
}

interface TelegramTestSetup {
  secret: string | null;
  bot: TelegramBot | null;
}

let testSetup: TelegramTestSetup | undefined;
/** Tests only: the webhook secret and a fake bot (`fakeTelegramBot`), or undefined to restore. */
export function setTelegramForTests(s: TelegramTestSetup | undefined): void {
  if (s !== undefined) assertFakesAllowed("setTelegramForTests");
  testSetup = s;
}

/** A preview's bot sends nowhere (its webhook secret is still the environment's). */
const previewBot = fakeTelegramBot();

function webhookSecretValue(): string | null {
  if (testSetup) return presentSecret(testSetup.secret) ?? null;
  return readAppSecret(webhookSecret) ?? null;
}

function bot(): TelegramBot | null {
  if (testSetup) return testSetup.bot;
  if (fakeProviders()) return previewBot;
  const token = readAppSecret(botToken);
  return token ? liveBot(token) : null;
}

/** What an operator must set before the Telegram channel works here (names only). */
export function telegramMissing(): string[] {
  if (testSetup)
    return telegramMissingFrom({
      webhookSecret: testSetup.secret,
      botToken: null,
      fakeBot: testSetup.bot !== null,
    });
  return telegramMissingFrom({
    webhookSecret: readAppSecret(webhookSecret),
    botToken: readAppSecret(botToken),
    fakeBot: fakeProviders(),
  });
}

/** Record an update id once (ten minutes); false when it was already seen. */
async function firstSighting(updateId: string): Promise<boolean> {
  const n = await telegramUpdates.increment({ update: updateId }, 1);
  return n === 1;
}

/** The webhook's dependencies (exported for the Encore tests). */
export const telegramWebhookDeps: TelegramWebhookDeps = {
  secret: webhookSecretValue,
  bot,
  firstSighting,
  now: () => Date.now(),
  run: (update) => runChannelMessage(telegramAdapter, update, channelLinkPorts()),
};

/** The raw body, at most `TELEGRAM_MAX_BODY` bytes plus one (a longer one is refused by the rules). */
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
    size += b.length;
    chunks.push(b);
    if (size > TELEGRAM_MAX_BODY) break;
  }
  return Buffer.concat(chunks).toString("utf8");
}

const headerOf = (req: IncomingMessage, name: string): string | null => {
  const v = req.headers[name];
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
};

/** `POST /assistant/channels/telegram/webhook` — PUBLIC (Telegram → us), secret-token header. */
export const telegramWebhook = api.raw(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/assistant/channels/telegram/webhook",
    sensitive: true,
  },
  async (req, resp) => {
    let status = 200;
    let body: string | null = null;
    try {
      body = await readBody(req);
    } catch {
      status = 400;
    }
    try {
      if (body !== null)
        status = (
          await handleTelegramWebhook(telegramWebhookDeps, {
            secretHeader: headerOf(req, TELEGRAM_SECRET_HEADER),
            body,
          })
        ).status;
    } catch (e) {
      // Authenticated but failed part-way: answered 200 so Telegram does not resend the turn.
      warn("telegram webhook failed", { error: e instanceof Error ? e.name : "unknown" });
    }
    resp.statusCode = status;
    resp.setHeader("content-type", "application/json");
    resp.end(status === 200 ? '{"ok":true}' : '{"ok":false}');
  },
);
