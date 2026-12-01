import {
  CHANNEL_COPY,
  channelForm,
  channelHeldAnswer,
  channelLocale as formLocale,
  splitChannelText,
  TELEGRAM_LIMITS,
  type ChannelBlock,
  type TelegramMessage,
} from "@academorix/domain";

import { presentSecret } from "../../../../../../../platform/service-kit/secret-sentinel";
import { isControlId } from "../approvals/control-rule";
import type { IssueResult } from "../approvals/redeem";
import { approvalWords } from "../approvals/words";
import { replayVerdict, secretTokenMatches } from "../security/channel-rules";
import {
  type ChannelAdapter,
  type InboundMessage,
  type ReplyPart,
  type UntrustedSource,
} from "./adapter";
import type { ChannelReply, TurnOutcomeWord } from "./brain";
import { heldReasons } from "./fallback";
import { meterReply } from "./send-rule";

/*
 * ACA-2737 — the Academorix Assistant on Telegram, through the Bot API. Pure: no Encore import (the
 * webhook, the bot token and the Bot API client are channels/telegram.ts).
 *
 * Inbound, one webhook update at a time (`handleTelegramWebhook`), in this order:
 *   1. the secret-token header (`X-Telegram-Bot-Api-Secret-Token`, set with `setWebhook`) must match
 *      the configured webhook secret, compared in constant time (security/channel-rules.ts
 *      `secretTokenMatches`); a missing secret, a missing header or a wrong one answers 401 and
 *      nothing is read (threat CS);
 *   2. the body is an update we read (`readTelegramUpdate`): a text message or a callback query in
 *      a private chat with the person, never a group, a channel, a bot, an edit or a member update;
 *   3. a message is processed only while fresh (five minutes, `replayVerdict`) and every update once
 *      (its `update_id`, recorded by the caller; a record that can't be made processes nothing)
 *      (threat RP);
 *   4. the brain (channels/brain.ts `runChannelMessage` with channels/link.ts `channelLinkPorts`):
 *      STOP / UNLINK first, the person and the academy from the live channel link only (the shared
 *      ACA-2718 linking flow answers anyone else), THE gate (`ai.channels.telegram` for the academy,
 *      the person's consent, residency), the one agent;
 *   5. the replies go back to the same private chat through the Bot API.
 *
 * The adapter (`telegramAdapter`) translates and nothing else: the sender is the Telegram user id
 * of a private chat (`from.id`, equal to the chat id there), never a name, a username or a phone; a
 * message carries only its text (a `/start <payload>` deep link carries its payload), its language
 * hint and whether it was forwarded (someone else's words: the turn gets no write, threat PI).
 * Approvals are the ACA-2724 controls drawn as an inline keyboard (approvals/render.ts: Approve on
 * its own row, then Change and Cancel), each key's `callback_data` a server-issued single-use id;
 * a pressed key comes back as a callback query and is the only thing that reaches the brain as a
 * press (`InboundPress`). Typed text never approves, even when its words are exactly an id. A
 * callback carrying anything that isn't shaped like a control id is not a press and is dropped.
 *
 * Outbound: plain text (no parse mode), inside the Bot API's limits (`TELEGRAM_LIMITS`). The
 * agent's answer goes through the channel kit (`channelForm`, ACA-2731: children by first name only,
 * guides and drafts stay in the app) after the fallback checks over the model's words (fallback.ts
 * `heldReasons`: a contact detail or a special-category term holds the whole answer back, "Open
 * Academorix to read it"). The server's own lines (the linking reply, STOP, a step-up, a refusal)
 * go as they are. The answer's own reply keys are left off until a pressed one can be mapped back
 * to the stored answer (ACA-2731 `replyTarget`); the answer's lists stay in its text.
 */

/** The header Telegram echoes with the secret token given to `setWebhook`. */
export const TELEGRAM_SECRET_HEADER = "x-telegram-bot-api-secret-token";

/** The largest webhook body read (an update is a few kilobytes). */
export const TELEGRAM_MAX_BODY = 256 * 1024;

/** A Telegram user (only what we read). */
export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  language_code?: string;
}

export interface TelegramChat {
  id: number;
  type: string;
}

/** A message the person sent (only what we read). */
export interface TelegramIncoming {
  message_id: number;
  /** Unix seconds. */
  date: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
  /** Set when the message was forwarded (someone else's words). */
  forwarded?: boolean;
}

/** A pressed inline-keyboard key (only what we read). */
export interface TelegramCallback {
  id: string;
  from: TelegramUser;
  /** The chat of the message the key was under (absent for an inline-mode message). */
  chat?: TelegramChat;
  data?: string;
}

/** A webhook update as we read it: exactly one of a message or a callback query. */
export interface TelegramUpdate {
  update_id: number;
  message?: TelegramIncoming;
  callback?: TelegramCallback;
}

// --- reading an update ----------------------------------------------------------------------------

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? { ...v } : null;

const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) ? v : null;

function userOf(v: unknown): TelegramUser | null {
  const u = record(v);
  const id = u ? int(u.id) : null;
  if (!u || id === null) return null;
  return {
    id,
    is_bot: u.is_bot === true,
    ...(typeof u.language_code === "string" ? { language_code: u.language_code } : {}),
  };
}

function chatOf(v: unknown): TelegramChat | null {
  const c = record(v);
  const id = c ? int(c.id) : null;
  if (!c || id === null || typeof c.type !== "string") return null;
  return { id, type: c.type };
}

/** Telegram's forward fields (Bot API 7: `forward_origin`; older: `forward_from` and friends). */
const FORWARD_KEYS = [
  "forward_origin",
  "forward_from",
  "forward_from_chat",
  "forward_sender_name",
  "forward_date",
  "is_automatic_forward",
] as const;

/**
 * The update as we read it, or null for anything else: an edited message, a channel post, a
 * member update, a poll, a message without text (a photo, a sticker, a file: never downloaded).
 */
export function readTelegramUpdate(body: unknown): TelegramUpdate | null {
  const u = record(body);
  const updateId = u ? int(u.update_id) : null;
  if (!u || updateId === null) return null;
  const m = record(u.message);
  if (m) {
    const messageId = int(m.message_id);
    const date = int(m.date);
    const chat = chatOf(m.chat);
    const from = m.from === undefined ? undefined : userOf(m.from);
    if (messageId === null || date === null || !chat || from === null) return null;
    if (typeof m.text !== "string") return null;
    return {
      update_id: updateId,
      message: {
        message_id: messageId,
        date,
        chat,
        ...(from ? { from } : {}),
        text: m.text,
        forwarded: FORWARD_KEYS.some((k) => m[k] !== undefined && m[k] !== null && m[k] !== false),
      },
    };
  }
  const q = record(u.callback_query);
  if (q) {
    const from = userOf(q.from);
    if (typeof q.id !== "string" || !q.id || !from) return null;
    const chat = chatOf(record(q.message)?.chat);
    return {
      update_id: updateId,
      callback: {
        id: q.id,
        from,
        ...(chat ? { chat } : {}),
        ...(typeof q.data === "string" ? { data: q.data } : {}),
      },
    };
  }
  return null;
}

/**
 * The private chat an update came from, as the sender id and the chat to answer in, or null: a
 * group, a supergroup, a channel, a bot, or a chat that isn't the person's own (in a private chat
 * the chat id is the user id).
 */
export function privateChatOf(u: TelegramUpdate): { senderId: string; chatId: string } | null {
  const from = u.message ? u.message.from : u.callback?.from;
  const chat = u.message ? u.message.chat : u.callback?.chat;
  if (!from || !chat || from.is_bot) return null;
  if (chat.type !== "private" || chat.id !== from.id) return null;
  return { senderId: String(from.id), chatId: String(chat.id) };
}

/** The text a person typed, with a `/start <payload>` deep link reduced to its payload. */
export function typedText(text: string): string {
  const start = /^\/start(?:@\w+)?(?:\s+(.+))?$/s.exec(text.trim());
  if (start) return (start[1] ?? "").trim() || "/start";
  return text;
}

/** The language the person's Telegram app reports, for the replies. */
export const telegramLocale = (u: TelegramUpdate): string | undefined =>
  (u.message ? u.message.from : u.callback?.from)?.language_code;

// --- the adapter ----------------------------------------------------------------------------------

/**
 * What the adapter renders, in order. Joined into Bot API messages by `telegramMessages`: the
 * agent's text and blocks become one answer through the channel kit; a server line goes as it is;
 * a drawn control set goes as the kit drew it.
 */
export type TelegramPiece =
  | { kind: "text"; text: string }
  | { kind: "blocks"; blocks: readonly ChannelBlock[] }
  | { kind: "line"; text: string }
  | { kind: "message"; message: TelegramMessage };

const askLines = (part: ReplyPart): string =>
  [part.question ?? "", ...(part.options ?? []).map((o) => `- ${o.label}`)]
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

export const telegramAdapter: ChannelAdapter<TelegramUpdate, TelegramPiece> = {
  channel: "telegram",
  sender: (u) => privateChatOf(u)?.senderId ?? null,
  parse(u): InboundMessage | null {
    if (!privateChatOf(u)) return null;
    const locale = telegramLocale(u);
    if (u.message) {
      const untrusted: UntrustedSource[] = u.message.forwarded ? ["inbound_forwarded"] : [];
      return {
        kind: "ask",
        protocol: 2,
        text: typedText(u.message.text ?? ""),
        ...(locale ? { locale } : {}),
        ...(untrusted.length ? { untrusted } : {}),
      };
    }
    // Only a key's callback data shaped exactly like a control id is a press (threat SA).
    const data = u.callback?.data;
    if (!isControlId(data)) return null;
    return {
      kind: "press",
      controlId: data,
      via: "channel_button",
      ...(locale ? { locale } : {}),
    };
  },
  render(part, raw) {
    const locale = raw ? telegramLocale(raw) : undefined;
    switch (part.t) {
      case "delta":
        return part.text ? [{ kind: "text", text: part.text }] : [];
      case "blocks":
        return part.blocks?.length ? [{ kind: "blocks", blocks: part.blocks }] : [];
      case "ask": {
        const text = askLines(part);
        return text ? [{ kind: "line", text }] : [];
      }
      case "approval":
        // Without drawn controls the write is approved in the app, never by a key here.
        return [{ kind: "line", text: approvalWords(locale).inApp }];
      case "ui":
        return [{ kind: "line", text: CHANNEL_COPY[formLocale(locale)].openApp }];
      case "error":
        return part.message ? [{ kind: "line", text: part.message }] : [];
      default:
        return [];
    }
  },
  renderControls(issued: IssueResult, raw) {
    if (issued.kind === "controls" && issued.form.channel === "telegram")
      return issued.form.messages.map((message) => ({ kind: "message", message }));
    if (issued.kind === "in_app") return [{ kind: "line", text: issued.text }];
    return [{ kind: "line", text: approvalWords(raw ? telegramLocale(raw) : undefined).inApp }];
  },
};

// --- the messages ---------------------------------------------------------------------------------

/**
 * Outcomes whose text is only the brain's own line (STOP / UNLINK, the linking reply with its
 * sign-in link, "linked"): no agent ran, so there are no model words to check. Every other text is
 * the agent's (a refusal or a step-up is an error part, drawn as a line).
 */
const SERVER_LINES: ReadonlySet<TurnOutcomeWord> = new Set(["control", "unlinked", "linked"]);

/**
 * The Bot API messages (`sendMessage` bodies, without `chat_id`) for one reply. The agent's text and
 * blocks between two server lines are one answer: checked over the model's words, then drawn by the
 * channel kit without its reply keys. On an outcome whose text is the server's own, it goes as is.
 */
export function telegramMessages(
  reply: Pick<ChannelReply<TelegramPiece>, "outcome" | "out">,
  locale?: string | null,
): TelegramMessage[] {
  const server = SERVER_LINES.has(reply.outcome);
  const out: TelegramMessage[] = [];
  let text = "";
  let blocks: ChannelBlock[] = [];
  const lines = (t: string) => {
    for (const p of splitChannelText(t, TELEGRAM_LIMITS.text)) out.push({ text: p });
  };
  const flush = () => {
    if (!text.trim() && !blocks.length) return;
    if (server) lines(text);
    else {
      const answer = { text, blocks };
      const sent = heldReasons(answer).length ? channelHeldAnswer(locale) : answer;
      const form = channelForm("telegram", sent, { locale });
      if (form.channel === "telegram")
        for (const m of form.messages) if (m.text) out.push({ text: m.text });
    }
    text = "";
    blocks = [];
  };
  for (const p of reply.out) {
    if (p.kind === "text") text += p.text;
    else if (p.kind === "blocks") blocks = [...blocks, ...p.blocks];
    else {
      flush();
      if (p.kind === "line") lines(p.text);
      else out.push(p.message);
    }
  }
  flush();
  return out;
}

// --- the webhook ----------------------------------------------------------------------------------

/** The Bot API calls the webhook makes (channels/telegram.ts; a fake in tests). */
export interface TelegramBot {
  sendMessage(chatId: string, message: TelegramMessage): Promise<void>;
  /** Stops the pressed key's spinner (no text: nothing about the press is shown there). */
  answerCallbackQuery(callbackQueryId: string): Promise<void>;
}

export interface TelegramWebhookDeps {
  /** The webhook's secret token, or null when it isn't set (every request is then refused). */
  secret(): string | null;
  /** The bot, or null when its token isn't set (nothing is processed: nothing could be sent). */
  bot(): TelegramBot | null;
  /** Record an update id once; false when it was already seen. Throwing processes nothing. */
  firstSighting(updateId: string): Promise<boolean>;
  now(): number;
  /** The brain (channels/brain.ts `runChannelMessage` with the adapter and the linking ports). */
  run(update: TelegramUpdate): Promise<ChannelReply<TelegramPiece>>;
}

export type TelegramWebhookOutcome =
  | "unauthorized"
  | "too_large"
  | "not_an_update"
  | "not_private"
  | "stale"
  | "duplicate"
  | "not_configured"
  | TurnOutcomeWord;

export interface TelegramWebhookResult {
  status: number;
  outcome: TelegramWebhookOutcome;
  /** Messages sent back to the chat. */
  sent: number;
}

/** One webhook request (the header and the raw body), answered as the rules above say. */
export async function handleTelegramWebhook(
  deps: TelegramWebhookDeps,
  req: { secretHeader: string | null | undefined; body: string },
): Promise<TelegramWebhookResult> {
  const done = (status: number, outcome: TelegramWebhookOutcome, sent = 0) => ({
    status,
    outcome,
    sent,
  });
  // ACA-2736: a secret reading the reserved "unset" is no secret, from whatever source it came.
  if (!secretTokenMatches(presentSecret(deps.secret()) ?? "", req.secretHeader))
    return done(401, "unauthorized");
  if (req.body.length > TELEGRAM_MAX_BODY) return done(413, "too_large");
  let body: unknown;
  try {
    body = JSON.parse(req.body);
  } catch {
    return done(200, "not_an_update");
  }
  const update = readTelegramUpdate(body);
  if (!update) return done(200, "not_an_update");
  const chat = privateChatOf(update);
  if (!chat) return done(200, "not_private");
  const now = deps.now();
  // A callback carries no time of its own; its control set has its own expiry and is single use.
  if (
    update.message &&
    replayVerdict(`tg:${update.update_id}`, update.message.date * 1000, new Set(), now) !== "accept"
  )
    return done(200, "stale");
  const bot = deps.bot();
  if (!bot) return done(200, "not_configured");
  const first = await deps.firstSighting(String(update.update_id)).catch(() => false);
  if (!first) return done(200, "duplicate");
  if (update.callback) await bot.answerCallbackQuery(update.callback.id).catch(() => undefined);
  const reply = await deps.run(update);
  let sent = 0;
  for (const m of telegramMessages(reply, telegramLocale(update))) {
    try {
      await bot.sendMessage(chat.chatId, m);
      sent++;
    } catch {
      break;
    }
  }
  // ACA-2751: what went out, recorded as the linked person (priced 0: the Bot API is free).
  await meterReply(reply, sent, `tg:${update.update_id}`);
  return done(200, reply.outcome, sent);
}

// --- readiness ------------------------------------------------------------------------------------

/** The two Telegram secrets as read (raw: before the sentinel), and whether a fake bot stands in. */
export interface TelegramSecretsRead {
  webhookSecret: string | null | undefined;
  botToken: string | null | undefined;
  /** A test's or a preview's fake bot stands in for the token (never in production). */
  fakeBot?: boolean;
}

/**
 * What an operator must set before the Telegram channel works here (names only, never a value).
 * No value, an empty one or the reserved `"unset"` (ACA-2736, lib/secret-sentinel.ts) is missing.
 * The academies' `ai.channels.telegram` is not an input: a flag that is on never stands in for a
 * secret, so a channel switched on with its secrets still "unset" reports them missing.
 */
export function telegramMissingFrom(read: TelegramSecretsRead): string[] {
  return [
    ...(presentSecret(read.webhookSecret) ? [] : ["TelegramAssistantWebhookSecret"]),
    ...(read.fakeBot || presentSecret(read.botToken) ? [] : ["TelegramAssistantBotToken"]),
  ];
}

// --- a fake bot for tests -------------------------------------------------------------------------

/** A Bot API that sends nowhere and keeps what it was asked to send (tests and local runs). */
export function fakeTelegramBot(): TelegramBot & {
  sent: { chatId: string; message: TelegramMessage }[];
  answered: string[];
} {
  const sent: { chatId: string; message: TelegramMessage }[] = [];
  const answered: string[] = [];
  return {
    sent,
    answered,
    async sendMessage(chatId, message) {
      sent.push({ chatId, message });
    },
    async answerCallbackQuery(id) {
      answered.push(id);
    },
  };
}
