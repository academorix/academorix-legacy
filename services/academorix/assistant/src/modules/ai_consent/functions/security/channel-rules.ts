import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * Threats CS (channel spoofing) and RP (replay), apps/academorix/docs/src/internal/security/threat-model-ai-surface.md. Pure
 * rules every assistant channel adapter (ACA-2717, channels/adapter.ts; WhatsApp ACA-2735,
 * Telegram ACA-2737, email ACA-2738, Apple ACA-2739) runs before a message reaches the agent:
 *
 * - the webhook is signed: an HMAC-SHA256 over the raw body with the channel's app secret
 *   (WhatsApp `X-Hub-Signature-256: sha256=<hex>`, Apple's provider signature), or the secret
 *   token header Telegram echoes; compared in constant time; anything missing or malformed fails;
 * - a message is processed once and only while fresh (provider message id, five-minute window);
 * - only a linked sender reaches the agent: a live, verified link for exactly that channel and
 *   sender id. An unknown sender gets the linking reply, never a guess (today's "the person we last
 *   messaged on this number" routing is never used for the assistant). The link, not the message,
 *   names the person and the academy.
 */

/** A message older (or further in the future) than this is refused. */
export const REPLAY_WINDOW_MS = 5 * 60_000;

const HEX_SHA256 = /^[0-9a-f]{64}$/;

/**
 * Whether `header` is a valid HMAC-SHA256 of the raw body under `secret`, as `<prefix><hex>`
 * (default prefix `sha256=`, Meta's form; pass "" for a bare hex digest). Lower-case hex only; an
 * empty secret, a missing header, another algorithm prefix or a digest of the wrong length fails.
 */
export function verifyHmacSha256(
  secret: string,
  rawBody: string | Uint8Array,
  header: string | undefined | null,
  prefix = "sha256=",
): boolean {
  if (!secret || typeof header !== "string" || !header.startsWith(prefix)) return false;
  const presented = header.slice(prefix.length);
  if (!HEX_SHA256.test(presented)) return false;
  const want = createHmac("sha256", secret).update(rawBody).digest();
  const got = Buffer.from(presented, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Whether a shared secret token header (Telegram's `X-Telegram-Bot-Api-Secret-Token`) matches,
 * in constant time whatever the lengths (both sides are hashed first).
 */
export function secretTokenMatches(
  expected: string,
  presented: string | undefined | null,
): boolean {
  if (!expected || typeof presented !== "string" || !presented) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(presented).digest();
  return timingSafeEqual(a, b);
}

export type ReplayVerdict = "accept" | "duplicate" | "stale";

/**
 * Whether to process an inbound message: once per provider message id, and only inside the
 * replay window around now (a clock skew of the same size either way).
 */
export function replayVerdict(
  messageId: string,
  sentAtMs: number,
  seen: ReadonlySet<string>,
  now: number,
): ReplayVerdict {
  if (!messageId || !Number.isFinite(sentAtMs)) return "stale";
  if (seen.has(messageId)) return "duplicate";
  return Math.abs(now - sentAtMs) > REPLAY_WINDOW_MS ? "stale" : "accept";
}

export type AssistantChannel = "whatsapp" | "telegram" | "email" | "apple";

/** A person's link between a channel sender id and their Academorix account in one academy. */
export interface ChannelLink {
  channel: AssistantChannel;
  /** The provider's sender id (WhatsApp wa_id, Telegram user id, email address, Apple opaque id). */
  senderId: string;
  userId: string;
  tenantId: string;
  /** The person proved the sender id is theirs (verified phone match + code, or a signed link). */
  verified: boolean;
  expiresAt: number;
  revokedAt: number | null;
}

/**
 * The one live link for this channel and sender, or null: unknown, unverified, expired, revoked,
 * another channel's link with the same id, or more than one live link (ambiguous: fail closed and
 * ask the person to pick their academy again).
 */
export function linkedSender(
  links: readonly ChannelLink[],
  channel: AssistantChannel,
  senderId: string,
  now: number,
): ChannelLink | null {
  if (!senderId) return null;
  const live = links.filter(
    (l) =>
      l.channel === channel &&
      l.senderId === senderId &&
      l.verified &&
      l.revokedAt === null &&
      l.expiresAt > now,
  );
  return live.length === 1 ? (live[0] ?? null) : null;
}

/** The reply to a sender with no live link: how to link, nothing about any account. */
export const LINK_FIRST =
  "To use the Academorix Assistant here, link this chat to your account first: open the link we send you and type the 6-digit code back here.";

/**
 * Which of Academorix's two WhatsApp senders a webhook event belongs to (ACA-2733, threat CS).
 * Both numbers sit on one Meta app and share one signed webhook; Meta names the receiving number
 * in each change (`value.metadata.phone_number_id`).
 *
 * - `messaging`: the academy messaging number. Its inbound replies may join a staff-family thread
 *   (safeguarding evidence), through the "last messaged on this number" relay.
 * - `assistant`: the Academorix Assistant's own number. Its inbound goes to the assistant channel
 *   adapter only, never to a messaging thread.
 * - `unknown`: refused. Neither handler sees it.
 *
 * Until an assistant number is configured (a non-empty id that differs from the messaging id),
 * an event belongs to messaging only when it names the messaging number, names no number, or the
 * messaging id is not known either; an event that names any other number is refused. The assistant
 * number joins the shared Meta app (and starts receiving) before its id can be configured here, so
 * "not configured" must never mean "everything is messaging's": that would hand the assistant
 * number's traffic to the relay into staff-family threads, and its STOP to every academy (F-AI-08).
 * Meta always names the receiving number, so messaging's own traffic is unchanged. Once an
 * assistant number is configured, an event must name a number to be routed: an event that names
 * neither number, or names none, is refused rather than guessed. An assistant id equal to the
 * messaging id is never an assistant sender (one number can't be both): it counts as not
 * configured.
 */
export type WhatsAppSender = "messaging" | "assistant" | "unknown";

export interface WhatsAppSenderIds {
  /** The academy messaging number's Phone Number ID ("" when not configured). */
  messaging: string;
  /** The assistant number's Phone Number ID ("" or null when not configured). */
  assistant: string | null;
}

/** Whether a distinct assistant sender is configured. */
export const assistantSenderConfigured = (ids: WhatsAppSenderIds): boolean =>
  typeof ids.assistant === "string" && ids.assistant !== "" && ids.assistant !== ids.messaging;

export function whatsappSenderFor(
  phoneNumberId: string | null | undefined,
  ids: WhatsAppSenderIds,
): WhatsAppSender {
  if (!assistantSenderConfigured(ids)) {
    if (!phoneNumberId || ids.messaging === "" || phoneNumberId === ids.messaging)
      return "messaging";
    return "unknown";
  }
  if (!phoneNumberId) return "unknown";
  if (phoneNumberId === ids.assistant) return "assistant";
  if (ids.messaging !== "" && phoneNumberId === ids.messaging) return "messaging";
  return "unknown";
}
