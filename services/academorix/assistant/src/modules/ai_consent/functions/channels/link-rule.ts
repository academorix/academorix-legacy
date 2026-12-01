import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { CHANNEL_LINK_DAYS, senderHash } from "../consent-channels-rule";
import type { AssistantChannel } from "../security/channel-rules";

/*
 * ACA-2718 — linking a chat channel sender to an Academorix person: the pure part. The I/O side is
 * channels/link.ts; the brain (channels/brain.ts) asks it through its ports and never keeps a copy
 * of these rules. Threats CS, TI and CN in apps/academorix/docs/src/internal/security/threat-model-ai-surface.md.
 *
 *   1. An unknown sender writes to the Assistant. The one reply is fixed: a sign-in link on the
 *      sign-in host (auth.<apex>/link/chat#r=<token>) and "type the 6-digit code back here".
 *      Nothing about any account, academy or person is in it, linked or not.
 *   2. The person opens the link and signs in. The page shows the academy the link will be made in:
 *      the session's (AGENTS.md rule 10; another of their academies is picked with the academy
 *      switcher, which checks the membership). For a phone channel (WhatsApp) the sender's number
 *      must be the member's VERIFIED phone (identity `user.phoneNumber`): only the hashes are
 *      compared. Confirming shows a 6-digit code.
 *   3. The person types the code back in the chat. The right code, from that same sender, inside
 *      ten minutes, links the chat for 90 days. A wrong, expired, burned or replayed code gets the
 *      same reply as an unknown sender: a fresh link, nothing else.
 *
 * Proving it both ways (chat → page → chat) means neither the link nor the code alone is enough:
 * the link shows nothing without the person's own sign-in, and the code works only from the chat
 * that asked. The token travels in the URL fragment (never sent to a server, a log or a referrer);
 * only its SHA-256 is kept. The code is kept as the SHA-256 of the request id and the code, is
 * single use, lasts ten minutes and survives five wrong tries; a sender gets at most ten tries and
 * five new links an hour (a policy can tighten, never loosen). A link carries messages within the
 * ACA-2746 defaults (60 a minute, 2,000 a day).
 *
 * Step-up: a link idle for 12 hours carries nothing until the person signs in again through a fresh
 * link (a step-up request), and a write (an approval pressed on a channel) needs a step-up in the
 * last ten minutes, proved on the page with a fresh second factor (lib/step-up.ts, same window).
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Digits in a link code. */
export const LINK_CODE_DIGITS = 6;
/** How long the sign-in link in the reply works. */
export const LINK_REQUEST_MINUTES = 10;
/** How long the code the page shows works. */
export const LINK_CODE_MINUTES = 10;
/** Wrong codes one request survives; the next miss burns it. */
export const LINK_CODE_ATTEMPTS = 5;
/** New sign-in links one sender gets an hour (then one fixed "wait" reply). */
export const LINK_REPLIES_PER_HOUR = 5;
/** Codes one sender may try an hour (counted atomically; a store error refuses). */
export const LINK_CODE_TRIES_PER_HOUR = 10;
/** Page confirmations (each shows a new code) one member may make in 15 minutes. */
export const LINK_CONFIRMS_PER_QUARTER = 10;
/** A link unused this long carries nothing until the person steps up. */
export const IDLE_STEP_UP_HOURS = 12;
/** A write on a channel needs a step-up this recent (lib/step-up.ts `STEP_UP_MAX_AGE_MS`). */
export const WRITE_STEP_UP_MINUTES = 10;
/** How long a step-up link works. */
export const STEP_UP_REQUEST_MINUTES = 10;
/** Step-up links one link gets an hour. */
export const STEP_UP_LINKS_PER_HOUR = 5;

/** Channels whose sender id is a phone number: it must be the member's verified phone. */
export const PHONE_CHANNELS: readonly AssistantChannel[] = ["whatsapp"];

export const isPhoneChannel = (c: AssistantChannel): boolean => PHONE_CHANNELS.includes(c);

// --- tokens and codes -----------------------------------------------------------------------------

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** A new link token: 32 random bytes, base64url (43 characters). Only its hash is ever stored. */
export function newLinkToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Whether a string can be a link token (anything else is answered as an unknown token). */
export const tokenShaped = (v: unknown): v is string =>
  typeof v === "string" && TOKEN_SHAPE.test(v);

/** The stored form of a token: SHA-256 hex. */
export function tokenHash(token: string): string {
  return createHash("sha256").update(`assistant-link:${token}`, "utf8").digest("hex");
}

/** A request's own id (internal, never shown): 16 random bytes, hex. */
export function newRequestId(): string {
  return randomBytes(16).toString("hex");
}

/** A new 6-digit code, zero-padded (uniform over 000000 to 999999). */
export function newLinkCode(rand: (min: number, max: number) => number = randomInt): string {
  return String(rand(0, 10 ** LINK_CODE_DIGITS)).padStart(LINK_CODE_DIGITS, "0");
}

/** The stored form of a code: SHA-256 hex over the request id and the code. Never the code. */
export function codeHash(requestId: string, code: string): string {
  return createHash("sha256").update(`${requestId}:${code}`, "utf8").digest("hex");
}

/** Whether a typed code is the request's code, in constant time. */
export function codeMatches(requestId: string, code: string, stored: string): boolean {
  const want = Buffer.from(stored, "hex");
  const got = Buffer.from(codeHash(requestId, code), "hex");
  return want.length === got.length && timingSafeEqual(want, got);
}

// Arabic-Indic (U+0660..) and extended Arabic-Indic (U+06F0..) digits read as 0 to 9.
const EASTERN_DIGITS = /[٠-٩۰-۹]/g;
const easternDigit = (d: string): string => {
  const c = d.charCodeAt(0);
  return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660);
};

/**
 * The code in a typed message, or null when the message is not a code: the whole message must be
 * six digits (Western, Arabic-Indic or Persian), spaces, dashes and dots between them allowed.
 */
export function typedLinkCode(text: string | null | undefined): string | null {
  if (typeof text !== "string" || text.length === 0 || text.length > 32) return null;
  const t = text
    .normalize("NFKC")
    .replace(EASTERN_DIGITS, easternDigit)
    .replace(/[\s.\-‐-―]/g, "");
  return /^\d{6}$/.test(t) ? t : null;
}

// --- the request ----------------------------------------------------------------------------------

/** What the person's confirmation on the page bound the request to (the session's, never input). */
export interface LinkConfirm {
  /** ten_… the session's academy when the page confirmed. */
  tenantId: string;
  /** usr_… the signed-in person. */
  userId: string;
  codeHash: string;
  /** Epoch ms. */
  codeExpiresAt: number;
  /** Wrong codes so far. */
  attempts: number;
  /** The page session had a fresh second factor: the link starts stepped up. */
  steppedUp: boolean;
}

/** One sender's pending link (kept in the cache, never in a table; at most one per sender). */
export interface LinkRequest {
  id: string;
  channel: AssistantChannel;
  senderHash: string;
  senderHint: string;
  /** The live sign-in link's token hash (a new reply replaces it). */
  tokenHash: string;
  /** Epoch ms. */
  createdAt: number;
  /** Epoch ms: the sign-in link stops working. */
  expiresAt: number;
  confirm: LinkConfirm | null;
}

/** Whether the request's sign-in link still works. */
export const requestOpen = (r: LinkRequest, now: number): boolean => r.expiresAt > now;

/** Whether a confirmation's code may still be tried. */
export const confirmLive = (c: LinkConfirm, now: number): boolean =>
  c.codeExpiresAt > now && c.attempts < LINK_CODE_ATTEMPTS;

/**
 * A fresh sign-in link for a sender: a new token (the old link stops working). A code the person
 * already has keeps working until it expires or is burned, so a second message never undoes it.
 */
export function issueRequest(
  prev: LinkRequest | null,
  x: {
    channel: AssistantChannel;
    senderHash: string;
    senderHint: string;
    tokenHash: string;
    now: number;
    newId?: () => string;
  },
): LinkRequest {
  const same = prev && prev.channel === x.channel && prev.senderHash === x.senderHash ? prev : null;
  return {
    id: same?.id ?? (x.newId ?? newRequestId)(),
    channel: x.channel,
    senderHash: x.senderHash,
    senderHint: x.senderHint,
    tokenHash: x.tokenHash,
    createdAt: x.now,
    expiresAt: x.now + LINK_REQUEST_MINUTES * MINUTE,
    confirm: same?.confirm && confirmLive(same.confirm, x.now) ? same.confirm : null,
  };
}

/** The person confirmed on the page: bind the request to the session and hold the code's hash. */
export function confirmRequest(
  r: LinkRequest,
  x: { tenantId: string; userId: string; code: string; steppedUp: boolean; now: number },
): LinkRequest {
  return {
    ...r,
    confirm: {
      tenantId: x.tenantId,
      userId: x.userId,
      codeHash: codeHash(r.id, x.code),
      codeExpiresAt: x.now + LINK_CODE_MINUTES * MINUTE,
      attempts: 0,
      steppedUp: x.steppedUp,
    },
  };
}

export type CodeCheck =
  /** The right code: link `confirm` (and drop the request: single use). */
  | { ok: true; confirm: LinkConfirm }
  /** Anything else: store `next` (null = drop the request). The sender is told nothing more. */
  | { ok: false; next: LinkRequest | null };

/**
 * A code typed by the request's own sender. No request, no confirmation yet, an expired or burned
 * code and a wrong code are all the same miss; a wrong code counts, and the fifth burns the code.
 */
export function checkCode(r: LinkRequest | null, code: string, now: number): CodeCheck {
  if (!r) return { ok: false, next: null };
  const c = r.confirm;
  if (!c || !confirmLive(c, now)) return { ok: false, next: { ...r, confirm: null } };
  if (codeMatches(r.id, code, c.codeHash)) return { ok: true, confirm: c };
  const attempts = c.attempts + 1;
  return {
    ok: false,
    next: { ...r, confirm: attempts >= LINK_CODE_ATTEMPTS ? null : { ...c, attempts } },
  };
}

// --- the phone check ------------------------------------------------------------------------------

export type PhoneCheck = "not_needed" | "match" | "mismatch" | "unverified";

/**
 * For a phone channel, whether the sender is the member's VERIFIED phone: only the hashes are
 * compared (the request never held the number). `verifiedPhone` is null unless identity says the
 * member's phone is verified. Other channels need no phone.
 */
export function phoneCheck(
  channel: AssistantChannel,
  requestSenderHash: string,
  verifiedPhone: string | null,
): PhoneCheck {
  if (!isPhoneChannel(channel)) return "not_needed";
  if (!verifiedPhone) return "unverified";
  const mine = senderHash(channel, verifiedPhone);
  if (!mine) return "unverified";
  const a = Buffer.from(mine, "hex");
  const b = Buffer.from(requestSenderHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? "match" : "mismatch";
}

// --- the link -------------------------------------------------------------------------------------

/** When a link made now stops carrying messages (90 days, consent-channels-rule.ts). */
export const linkExpiresAt = (now: number): number => now + CHANNEL_LINK_DAYS * DAY;

/** What the step-up rule reads of a link (epoch ms). */
export interface LinkActivity {
  verifiedAt: number;
  lastUsedAt: number | null;
  steppedUpAt: number | null;
}

export type StepUpNeed = "none" | "idle" | "write";

/**
 * Whether a message on a live link must wait for a step-up: after 12 idle hours, anything
 * (`idle`); before a write, a step-up older than ten minutes (`write`). A time in the future (more
 * than a minute of skew) is not trusted.
 */
export function stepUpNeed(l: LinkActivity, purpose: "read" | "write", now: number): StepUpNeed {
  const trusted = (t: number | null) => (t !== null && t <= now + MINUTE ? t : 0);
  const last = Math.max(trusted(l.verifiedAt), trusted(l.lastUsedAt), trusted(l.steppedUpAt));
  if (now - last > IDLE_STEP_UP_HOURS * HOUR) return "idle";
  if (purpose === "write") {
    const up = trusted(l.steppedUpAt);
    if (!up || now - up > WRITE_STEP_UP_MINUTES * MINUTE) return "write";
  }
  return "none";
}

/** A pending step-up (kept in the cache under its token's hash). */
export interface StepUpRequest {
  tenantId: string;
  userId: string;
  linkId: string;
  channel: AssistantChannel;
  /** Epoch ms. */
  expiresAt: number;
}

// --- URLs -----------------------------------------------------------------------------------------

const trim = (u: string) => u.replace(/\/+$/, "");

/** The sign-in link in the reply: the token in the fragment, never in the path or query. */
export const linkUrl = (authUrl: string, token: string): string =>
  `${trim(authUrl)}/link/chat#r=${token}`;

/** A step-up link: the same page, a step-up token. */
export const stepUpUrl = (authUrl: string, token: string): string =>
  `${trim(authUrl)}/link/chat#s=${token}`;

// --- the replies ----------------------------------------------------------------------------------

export type ReplyLocale = "en" | "ar" | "ru";

type Lines = Readonly<Record<ReplyLocale, string>>;

const fill = (s: string, url: string) => s.replace("{url}", url);

/** The one reply to an unknown sender (and to a wrong, expired or replayed code): the link. */
const LINK: Lines = {
  en: "To use the Academorix Assistant here, link this chat to your account. Open {url}, sign in, then type the 6-digit code you see back here. The link works for 10 minutes.",
  ar: "لاستخدام مساعد أكاديموريكس هنا، اربط هذه المحادثة بحسابك. افتح {url} وسجّل الدخول، ثم اكتب هنا الرمز المكوّن من 6 أرقام الذي يظهر لك. يعمل الرابط لمدة 10 دقائق.",
  ru: "Чтобы пользоваться ассистентом Academorix здесь, свяжите этот чат со своим аккаунтом. Откройте {url}, войдите и отправьте сюда 6-значный код, который увидите. Ссылка действует 10 минут.",
};

/** The one reply once a sender used up their links or code tries for the hour. */
export const LINK_WAIT: Lines = {
  en: "Too many tries for now. Wait an hour, then send any message here for a new link.",
  ar: "محاولات كثيرة حتى الآن. انتظر ساعة، ثم أرسل أي رسالة هنا لتحصل على رابط جديد.",
  ru: "Слишком много попыток. Подождите час, затем отправьте сюда любое сообщение, чтобы получить новую ссылку.",
};

/** The reply to the right code. Names no academy and no person. */
export const LINKED: Lines = {
  en: "Done: this chat is linked to your Academorix account for 90 days. If the Assistant is off for this chat, switch it on in the app under Settings → AI. Send UNLINK to undo the link.",
  ar: "تم: رُبطت هذه المحادثة بحسابك في أكاديموريكس لمدة 90 يومًا. إذا كان المساعد متوقفًا لهذه المحادثة فشغّله من التطبيق في الإعدادات ← الذكاء الاصطناعي. أرسل «فك الربط» لإلغاء الربط.",
  ru: "Готово: этот чат связан с вашим аккаунтом Academorix на 90 дней. Если ассистент для этого чата выключен, включите его в приложении: Настройки → ИИ. Чтобы отвязать чат, отправьте «отвязать».",
};

const STEP_UP_IDLE: Lines = {
  en: "It's been a while. To keep your account safe, confirm it's you: open {url} and sign in. Then send your message again.",
  ar: "مرّ وقت منذ آخر استخدام. لحماية حسابك، أكّد هويتك: افتح {url} وسجّل الدخول، ثم أرسل رسالتك مرة أخرى.",
  ru: "Прошло много времени. Чтобы защитить аккаунт, подтвердите, что это вы: откройте {url} и войдите. Затем отправьте сообщение ещё раз.",
};

const STEP_UP_WRITE: Lines = {
  en: "Before I make this change, confirm it's you: open {url} and sign in. Then press Approve again.",
  ar: "قبل أن أُجري هذا التغيير، أكّد هويتك: افتح {url} وسجّل الدخول، ثم اضغط «موافقة» مرة أخرى.",
  ru: "Прежде чем я внесу это изменение, подтвердите, что это вы: откройте {url} и войдите. Затем снова нажмите «Подтвердить».",
};

/** A link over its message limits (ACA-2746 defaults) or step-up links for the hour. */
export const LINK_BUSY: Lines = {
  en: "You've sent a lot of messages. Try again a little later.",
  ar: "أرسلت رسائل كثيرة. حاول مرة أخرى بعد قليل.",
  ru: "Вы отправили много сообщений. Попробуйте чуть позже.",
};

export const linkReplyText = (locale: ReplyLocale, url: string): string => fill(LINK[locale], url);

export const stepUpReplyText = (
  locale: ReplyLocale,
  need: Exclude<StepUpNeed, "none">,
  url: string,
): string => fill((need === "idle" ? STEP_UP_IDLE : STEP_UP_WRITE)[locale], url);

/** The codes the brain's reply parts carry for these outcomes (never an account fact). */
export const STEP_UP_REQUIRED_CODE = "assistant_channel_step_up_required";
export const LINK_BUSY_CODE = "assistant_channel_rate_limited";
