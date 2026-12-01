import { timingSafeEqual } from "node:crypto";

import type { AssistantChannel } from "../security/channel-rules";
import { LINK_REQUEST_MINUTES, newLinkToken, newRequestId, type ReplyLocale } from "./link-rule";

/*
 * ACA-2748 — the WhatsApp and Telegram connect buttons: linking a chat started from the app, the
 * pure part (the I/O side is channels/link.ts; the cache is channels/link-pending.ts). ACA-2718's
 * own flow starts in the chat (chat → sign-in page → code typed back); this one starts signed in:
 *
 *   1. The member, signed in, presses "WhatsApp" or "Telegram" (Settings → AI → Connected apps).
 *      The server checks the academy (the session's, rule 10), its AI switch, the channel's flag,
 *      the academy's AI policy (ACA-2744) and the person, then answers a deeplink that opens the
 *      assistant's chat with a start code in it: Telegram `https://t.me/<bot>?start=lk_<code>`,
 *      WhatsApp `https://wa.me/<number>?text=<"Link my Academorix account: lk_<code>">`.
 *   2. The person sends it (Telegram's Start button; WhatsApp's prefilled message). The first chat
 *      to send a live start code claims it; the chat is told to go back to the app and confirm.
 *      The reply names no account, academy or person.
 *   3. In the app the person sees the claiming chat's last four characters and confirms. Only then
 *      is the chat linked, in the academy the start was made in (the session's still), for 90 days.
 *
 * So, as in ACA-2718, proving it both ways (app → chat → app) means the start code alone is never
 * enough: a code someone else sends from their own chat is claimed by a chat the person does not
 * recognise, and nothing links without the person's confirmation. For WhatsApp the start is bound
 * to the member's VERIFIED phone (its sender hash) when it is made, so only that number can claim
 * it. The code is 32 random bytes (base64url, 43 characters; Telegram's start parameter allows 64
 * of A-Z a-z 0-9 _ -), lives ten minutes, is claimed once and confirmed once; only its SHA-256 is
 * kept (`tokenHash`). A new start replaces the person's previous one for that channel.
 *
 * The bot's username and the assistant's WhatsApp number are public, per environment
 * (lib/env-config.ts `telegram.assistantBotUsername`, `whatsapp.assistantNumber`); "" = no button
 * for that channel there. Neither is a secret, and no button carries a key, a token or an academy.
 */

/** The channels with an app-started link (the others link from the chat only). */
export type ChatStartChannel = "whatsapp" | "telegram";

export const CHAT_START_CHANNELS: readonly ChatStartChannel[] = ["whatsapp", "telegram"];

export const isChatStartChannel = (c: unknown): c is ChatStartChannel =>
  typeof c === "string" && CHAT_START_CHANNELS.some((x) => x === c);

/** How long a start code works (claimed and confirmed inside it), as the chat's sign-in link. */
export const CHAT_START_MINUTES = LINK_REQUEST_MINUTES;

/** The start code's prefix in a message (`lk_` + 43 characters = 46, within Telegram's 64). */
export const CHAT_START_PREFIX = "lk_";

const START_IN_TEXT = /(?:^|\s)lk_([A-Za-z0-9_-]{43})(?=\s|$)/;

/** A new start code (only its hash is ever stored: `tokenHash`). */
export const newStartToken = (): string => newLinkToken();

/** The start code as it travels in a deeplink and a message. */
export const startPayload = (token: string): string => `${CHAT_START_PREFIX}${token}`;

/**
 * The start code in a typed message, or null. The message must carry exactly one `lk_<code>` word
 * (Telegram's `/start lk_<code>` arrives as its payload; WhatsApp's prefilled sentence around it).
 */
export function startTokenIn(text: string | null | undefined): string | null {
  if (typeof text !== "string" || text.length === 0 || text.length > 300) return null;
  const t = text.normalize("NFKC");
  const m = START_IN_TEXT.exec(t);
  if (!m?.[1]) return null;
  // A second code in the same message is a message nobody's button wrote: read neither.
  const rest = t.slice((m.index ?? 0) + m[0].length);
  return START_IN_TEXT.test(rest) ? null : m[1];
}

// --- config ---------------------------------------------------------------------------------------

/** The public ids the deeplinks need, per environment ("" = no button for that channel here). */
export interface ChatStartConfig {
  /** The assistant bot's username, without "@". */
  telegramBot: string;
  /** The assistant's WhatsApp number, international digits only (no "+", no spaces). */
  whatsappNumber: string;
}

/** A Telegram bot username: 5 to 32 of a-z, 0-9 and _, starting with a letter, ending in "bot". */
export const telegramBotOk = (u: string): boolean =>
  /^[A-Za-z][A-Za-z0-9_]{1,28}[Bb][Oo][Tt]$/.test(u);

/** A wa.me number: E.164 digits without "+" (8 to 15 digits, no leading 0). */
export const whatsappNumberOk = (n: string): boolean => /^[1-9]\d{7,14}$/.test(n);

/** Whether this environment can make a deeplink for the channel. */
export function chatStartConfigured(channel: ChatStartChannel, cfg: ChatStartConfig): boolean {
  return channel === "telegram"
    ? telegramBotOk(cfg.telegramBot)
    : whatsappNumberOk(cfg.whatsappNumber);
}

/** The prefilled WhatsApp message (the person sends it as is; the code is its last word). */
const WHATSAPP_PREFILL: Readonly<Record<ReplyLocale, string>> = {
  en: "Link my Academorix account:",
  ar: "اربط حسابي في أكاديموريكس:",
  ru: "Связать мой аккаунт Academorix:",
};

/** The deeplink that opens the assistant's chat with the start code in it; null when not configured. */
export function chatStartUrl(
  channel: ChatStartChannel,
  cfg: ChatStartConfig,
  token: string,
  locale: ReplyLocale = "en",
): string | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !chatStartConfigured(channel, cfg)) return null;
  const payload = startPayload(token);
  if (channel === "telegram") return `https://t.me/${cfg.telegramBot}?start=${payload}`;
  const text = `${WHATSAPP_PREFILL[locale]} ${payload}`;
  return `https://wa.me/${cfg.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

// --- the start ------------------------------------------------------------------------------------

/** The chat that claimed a start (its sender's SHA-256 and four-character hint, never the id). */
export interface ChatStartClaim {
  senderHash: string;
  senderHint: string;
  /** Epoch ms. */
  at: number;
}

/** One person's app-started link for one channel (kept in the cache, never in a table). */
export interface ChatStart {
  /** Internal, never shown. */
  id: string;
  channel: ChatStartChannel;
  /** ten_… the session's academy when the start was made. */
  tenantId: string;
  /** usr_… the signed-in person. */
  userId: string;
  /** The start code's SHA-256 (`tokenHash`). */
  tokenHash: string;
  /** WhatsApp: the member's verified phone as this channel's sender hash; null for Telegram. */
  phoneHash: string | null;
  /** The session had a fresh second factor: the link starts stepped up. */
  steppedUp: boolean;
  /** Epoch ms. */
  createdAt: number;
  /** Epoch ms: claim and confirm before this. */
  expiresAt: number;
  claim: ChatStartClaim | null;
}

export function issueStart(x: {
  channel: ChatStartChannel;
  tenantId: string;
  userId: string;
  tokenHash: string;
  phoneHash: string | null;
  steppedUp: boolean;
  now: number;
  newId?: () => string;
}): ChatStart {
  return {
    id: (x.newId ?? newRequestId)(),
    channel: x.channel,
    tenantId: x.tenantId,
    userId: x.userId,
    tokenHash: x.tokenHash,
    phoneHash: x.phoneHash,
    steppedUp: x.steppedUp,
    createdAt: x.now,
    expiresAt: x.now + CHAT_START_MINUTES * 60_000,
    claim: null,
  };
}

/** Whether a start may still be claimed or confirmed. */
export const startOpen = (s: ChatStart, now: number): boolean => s.expiresAt > now;

const sameHash = (a: string, b: string): boolean => {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
};

/**
 * A chat sends a start code: the claimed start, or null (a miss, answered like any unknown text).
 * Missing, expired, another channel's, already claimed (by any chat, this one too: a claim is made
 * once) and, for WhatsApp, a sender that is not the member's verified phone are all the same miss.
 */
export function claimStart(
  s: ChatStart | null,
  x: { channel: AssistantChannel; senderHash: string; senderHint: string; now: number },
): ChatStart | null {
  if (!s || !startOpen(s, x.now) || s.channel !== x.channel || s.claim) return null;
  if (s.channel === "whatsapp" && !(s.phoneHash && sameHash(s.phoneHash, x.senderHash)))
    return null;
  return { ...s, claim: { senderHash: x.senderHash, senderHint: x.senderHint, at: x.now } };
}

/** Where a person's start stands, for the app ("send it in the chat", "confirm •••4567"). */
export type ChatStartState = "none" | "waiting" | "claimed";

export const startState = (s: ChatStart | null, now: number): ChatStartState =>
  !s || !startOpen(s, now) ? "none" : s.claim ? "claimed" : "waiting";

// --- the connect list -----------------------------------------------------------------------------

/** One chat button the person may use now (`ready`), or one waiting on their verified phone. */
export type ChatStartOptionState = "ready" | "verify_phone";

/** A chat button in the connect list (`aiConnectOptions.chats`). */
export interface AiChatStartOption {
  channel: ChatStartChannel;
  state: ChatStartOptionState;
  /** The person already has a live link for this channel here (a new one replaces it). */
  linked: boolean;
}

/** What the server read for one channel, one person, one academy. */
export interface ChatStartFacts {
  channel: ChatStartChannel;
  /** This environment has the bot username or the number. */
  configured: boolean;
  /** consent-channels-rule.ts `mayGrant` said yes (platform and academy AI, the channel's flag, the person). */
  mayLink: boolean;
  /** The academy's AI policy (ACA-2744) lets the channel and a role of the caller through. */
  policyOpen: boolean;
  /** WhatsApp: the member has a verified phone (ignored for Telegram). */
  phoneVerified: boolean;
  linked: boolean;
}

/**
 * The chat buttons, in the fixed order (WhatsApp, Telegram): a channel the person can't use here is
 * left out (rule: hide what the person can't use); a WhatsApp button waits on a verified phone.
 */
export function chatStartOptions(facts: readonly ChatStartFacts[]): AiChatStartOption[] {
  const out: AiChatStartOption[] = [];
  for (const channel of CHAT_START_CHANNELS) {
    const f = facts.find((x) => x.channel === channel);
    if (!f || !f.configured || !f.mayLink || !f.policyOpen) continue;
    const state: ChatStartOptionState =
      channel === "whatsapp" && !f.phoneVerified ? "verify_phone" : "ready";
    out.push({ channel, state, linked: f.linked });
  }
  return out;
}

// --- the replies ----------------------------------------------------------------------------------

/** The chat's reply to a start code it claimed. Names no academy, no person and no number. */
export const CHAT_START_CLAIMED: Readonly<Record<ReplyLocale, string>> = {
  en: "Almost done: go back to the Academorix app and press Confirm to link this chat. This works for 10 minutes.",
  ar: "اقتربنا: عُد إلى تطبيق أكاديموريكس واضغط «تأكيد» لربط هذه المحادثة. يعمل هذا لمدة 10 دقائق.",
  ru: "Почти готово: вернитесь в приложение Academorix и нажмите «Подтвердить», чтобы связать этот чат. Это действует 10 минут.",
};

/**
 * The chat's reply to any other start code (unknown, expired, used, another number's): the same
 * fixed line for every miss, so it tells nothing about any account. Caught before the brain, so a
 * start code never reaches the model, linked chat or not.
 */
export const CHAT_START_MISSED: Readonly<Record<ReplyLocale, string>> = {
  en: "This link has expired or was already used. Start again from the Academorix app: Settings → AI → Connected apps.",
  ar: "انتهت صلاحية هذا الرابط أو سبق استخدامه. ابدأ من جديد من تطبيق أكاديموريكس: الإعدادات ← الذكاء الاصطناعي ← التطبيقات المتصلة.",
  ru: "Срок действия этой ссылки истёк, или она уже использована. Начните заново в приложении Academorix: Настройки → ИИ → Подключённые приложения.",
};
