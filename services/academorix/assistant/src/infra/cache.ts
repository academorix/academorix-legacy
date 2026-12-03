import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "#lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "#lib/idempotency";
import type { RateLimitKey } from "#lib/rate-limit";
import type { AiLimitKey } from "../modules/ai_consent/functions/policy/limits-rule";
import type { ChatStart } from "../modules/ai_consent/functions/channels/chat-start-rule";
import type {
  LinkRequest,
  ReplyLocale,
  StepUpRequest,
} from "../modules/ai_consent/functions/channels/link-rule";
import type { WriteGrant } from "../modules/ai_consent/functions/channels/write-grant-rule";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "assistant/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * A write the assistant previewed (MCP billing tools, spec 058 E.42; the chat agent's approval
 * card), waiting for the person's yes (confirmations.ts). Single use (deleted when used), the
 * person's own (keyed by tenant + user), bound to its channel, tool and arguments, and it expires.
 *
 * On the no-eviction `strictCluster` (ACA-2893): a token the person was shown is never evicted
 * between the preview and their yes. A full cluster refuses the new token instead, and the write
 * answers a retryable error with no preview (confirmations.ts).
 */
export interface ConfirmKey {
  tenant: string;
  user: string;
  token: string;
}
export interface Confirmation {
  /** mcp | chat */
  channel: string;
  tool: string;
  /** The exact arguments that were previewed (canonical JSON). */
  args: string;
  /** The resolved write (record ids, canonical JSON), re-checked inside the write. */
  subject: string;
  /** chat only: the question and the model's tool call. */
  turnId: string | null;
  toolCallId: string | null;
  /** Epoch ms after which the yes no longer counts. */
  expiresAt: number;
  /**
   * mcp (and any channel whose pending id the model sees): the control the person approved with
   * (security/approval-source.ts), set by `pressConfirmation`; absent / null = not approved yet.
   */
  pressedBy?: string | null;
}
export const confirmations = new StructKeyspace<ConfirmKey, Confirmation>(strictCluster, {
  keyPattern: "assistant/confirm/:tenant/:user/:token",
  defaultExpiry: expireInMinutes(15),
});

/**
 * A chat agent question paused on the person (an `ask_user` question or an approval card),
 * cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.3: the conversation so far as the model saw
 * it (allow-listed tool results, never special-category content), the record handles and the
 * pending question, so the answer can arrive on the same socket or a new one. The person's own;
 * deleted when the question ends.
 */
export interface TurnKey {
  tenant: string;
  user: string;
  turn: string;
}
export const agentTurns = new StructKeyspace<TurnKey, { state: string }>(cluster, {
  keyPattern: "assistant/turn/:tenant/:user/:turn",
  defaultExpiry: expireInMinutes(15),
});

/**
 * Fingerprints (sha-256) of the person's recent web answers (plan item 11), never the text: a
 * later question drops a matching answer from its client-kept history (agent/web-turn.ts
 * `dropWebAnswers`), so a web page's words never reach a records question. 24 hours, at most 20.
 */
export interface WebAnswersKey {
  tenant: string;
  user: string;
}
export const webAnswers = new StructKeyspace<WebAnswersKey, { hashes: string[] }>(cluster, {
  keyPattern: "assistant/web-answers/:tenant/:user",
  defaultExpiry: expireInHours(24),
});

/**
 * The public help chat's per-visitor counter (public-help.ts): keyed by a salted, day-scoped hash
 * of the visitor's address (public-help-rule.ts `visitorKey`), never the address itself.
 */
export const publicHelpCounter = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "assistant/public-help/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(70),
});

/*
 * The AI call counters (ACA-2746, `limits.ts`): one per grant or link, academy and client, per UTC
 * minute and per UTC day. Keys hold a hash of the subject (never a grant, link or client id); the
 * minute counters outlive their minute by two, the day counters their day by one hour.
 */
export const aiLimitMinute = new IntKeyspace<AiLimitKey>(cluster, {
  keyPattern: "assistant/ai-limit-m/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(3),
});
export const aiLimitDay = new IntKeyspace<AiLimitKey>(cluster, {
  keyPattern: "assistant/ai-limit-d/:bucket/:key/:window",
  defaultExpiry: expireInHours(25),
});

/*
 * Channel linking (ACA-2718, channels/link.ts). Pending links and step-ups live here, never in a
 * table: they are short (ten minutes), single use, and hold no number, address or code (only the
 * sender's SHA-256 and four-character hint, the token's SHA-256 and the code's SHA-256 over the
 * request id). The person and academy a pending link is bound to are the page session's.
 */

/** One sender's pending link, by channel and sender hash (at most one). */
export interface LinkRequestKey {
  channel: string;
  sender: string;
}
export const linkRequests = new StructKeyspace<LinkRequestKey, LinkRequest>(cluster, {
  keyPattern: "assistant/link-request/:channel/:sender",
  defaultExpiry: expireInMinutes(15),
});

/** A sign-in link's token hash → its sender's pending link (the page knows only the token). */
export interface LinkTokenKey {
  token: string;
}
export const linkTokens = new StructKeyspace<LinkTokenKey, LinkRequestKey>(cluster, {
  keyPattern: "assistant/link-token/:token",
  defaultExpiry: expireInMinutes(15),
});

/** The pending link a person confirmed (so their account's erasure drops it too). */
export interface LinkOwnerKey {
  user: string;
}
export const linkOwners = new StructKeyspace<LinkOwnerKey, LinkRequestKey>(cluster, {
  keyPattern: "assistant/link-owner/:user",
  defaultExpiry: expireInMinutes(15),
});

/** A pending step-up, by its token hash (single use). */
export const stepUpRequests = new StructKeyspace<LinkTokenKey, StepUpRequest>(cluster, {
  keyPattern: "assistant/link-step-up/:token",
  defaultExpiry: expireInMinutes(15),
});

/*
 * App-started links (ACA-2748, channels/chat-start-rule.ts): the WhatsApp and Telegram connect
 * buttons. One start per person and channel (a new one replaces it), found from the chat by its
 * code's SHA-256 only. Like the pending links above: ten minutes, single use, no number, address or
 * code (the start code's SHA-256, the claiming chat's sender SHA-256 and four-character hint).
 */

/** A person's start for one channel (at most one). */
export interface ChatStartKey {
  user: string;
  channel: string;
}
export const chatStarts = new StructKeyspace<ChatStartKey, ChatStart>(cluster, {
  keyPattern: "assistant/chat-start/:user/:channel",
  defaultExpiry: expireInMinutes(15),
});

/** A start code's SHA-256 → its person's start (the chat knows only the code). */
export const chatStartTokens = new StructKeyspace<LinkTokenKey, ChatStartKey>(cluster, {
  keyPattern: "assistant/chat-start-token/:token",
  defaultExpiry: expireInMinutes(15),
});

/** The one claim a start code gets (atomic: the first chat to send it in time wins). */
export const chatStartClaims = new IntKeyspace<LinkTokenKey>(cluster, {
  keyPattern: "assistant/chat-start-claim/:token",
  defaultExpiry: expireInMinutes(15),
});

/**
 * Counters for linking: new links and code tries per sender, page confirmations per member,
 * step-up links per link (lib/rate-limit.ts keys: a salted hash of the value, never the value).
 */
export const linkCounter = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "assistant/link-rate/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

/** A link's messages per minute and per day (ACA-2746 defaults, `rateVerdict`). */
export interface LinkUseKey {
  link: string;
  window: string;
}
export const linkUse = new IntKeyspace<LinkUseKey>(cluster, {
  keyPattern: "assistant/link-use/:link/:window",
  defaultExpiry: expireInHours(26),
});

/**
 * A linked chat's one-use write grant (channels/write-grant.ts, verify D2), by its id's SHA-256:
 * made after the person's press and step-up, taken once by identity's redeem within a minute.
 */
export interface WriteGrantKey {
  grant: string;
}
export const channelWriteGrants = new StructKeyspace<WriteGrantKey, WriteGrant>(cluster, {
  keyPattern: "assistant/link-write-grant/:grant",
  defaultExpiry: expireInMinutes(2),
});

/**
 * ACA-2737: the Telegram webhook's updates seen in the last ten minutes, by `update_id` (a number
 * Telegram assigns; no user, chat or text), so a resent update runs no second turn.
 */
export interface TelegramUpdateKey {
  update: string;
}
export const telegramUpdates = new IntKeyspace<TelegramUpdateKey>(cluster, {
  keyPattern: "assistant/telegram-update/:update",
  defaultExpiry: expireInMinutes(10),
});

/**
 * ACA-2735: the WhatsApp messages the assistant answered in the last ten minutes, by Meta's message
 * id (no number, no text): the inbound topic is at-least-once, so a redelivered message runs no
 * second turn.
 */
interface WhatsAppInboundKey {
  message: string;
}
export const whatsappInbound = new IntKeyspace<WhatsAppInboundKey>(cluster, {
  keyPattern: "assistant/whatsapp-inbound/:message",
  defaultExpiry: expireInMinutes(10),
});

/**
 * ACA-2739: the Apple Messages for Business messages seen in the last ten minutes, by the MSP's
 * message id (an id the provider assigns; no opaque id, conversation or text), so a resent message
 * runs no second turn.
 */
export interface AppleMessageKey {
  message: string;
}
export const appleMessageIds = new IntKeyspace<AppleMessageKey>(cluster, {
  keyPattern: "assistant/apple-message/:message",
  defaultExpiry: expireInMinutes(10),
});

/**
 * ACA-2738 / ACA-3137: the inbound emails seen in the last two hours, by the stored object's id
 * (Mail Manager's key, or its hash; no address, subject or text), so an object read twice runs no
 * second turn.
 */
export interface EmailInboundKey {
  message: string;
}
export const emailInbound = new IntKeyspace<EmailInboundKey>(cluster, {
  keyPattern: "assistant/email-inbound/:message",
  defaultExpiry: expireInHours(2),
});

/**
 * ACA-2738: where to mail the outcome of an approval sent by email: the address the signed links
 * went to and the reader's language, kept only while the paused question waits (its 15 minutes),
 * by academy, person and question, and taken once when the signed-in page is pressed
 * (channels/email.ts). The only place the email channel holds an address.
 */
export interface EmailReplyKey {
  tenant: string;
  user: string;
  turn: string;
}
export interface EmailReplyTo {
  address: string;
  locale: ReplyLocale;
}
export const emailReplies = new StructKeyspace<EmailReplyKey, EmailReplyTo>(cluster, {
  keyPattern: "assistant/email-reply/:tenant/:user/:turn",
  defaultExpiry: expireInMinutes(15),
});
