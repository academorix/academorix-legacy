import {
  cleanRefId,
  MAX_MESSAGES_PER_SEND,
  messageCostMicros,
  sentKindOf,
  type AiMessageChannel,
  type AiMessageKind,
} from "../../../../../../../platform/ai/src/modules/ai/functions/channel-metering-rule";

/*
 * ACA-2751 — what one chat-channel reply cost the platform, the pure part (the Encore call is
 * channels/metering.ts `recordChannelSend`; the price table is platform/ai/channel-metering-rule.ts
 * `CHANNEL_PRICES`).
 *
 * The send port: once the brain (channels/brain.ts `runChannelMessage`) has the sender's live link,
 * the reply it hands back carries `recordSend`, bound to the linked person's AuthData that the
 * server-side link record gave (channels/link.ts `resolveLinkedSender` → channels/ports.ts
 * `linkedCaller`). The Telegram, Apple and email webhooks call it through `meterReply` after their
 * own send, with the count actually sent and an id of their own making (the provider's update or
 * message id, which the webhook already saw once only; WhatsApp, ACA-2735, also passes whether it
 * went inside the window or as a template). Nothing in the inbound message names who
 * is billed: no field, no text, no header. A reply to a sender with no live link (the linking reply,
 * STOP, a refused message before the link is read) has no person and no academy, so nothing is
 * recorded for it.
 */

/** How one send went out, as the sender reported it. */
export interface ChannelSend {
  /** `session` inside the window, `template` outside it (WhatsApp), `none` when nothing was sent. */
  mode: "session" | "template" | "none";
  /** The provider's message id, or our own run id when the provider gives none. */
  refId: string | null;
  /** Whole messages in this send (an answer in parts, a list): default 1. */
  messages?: number;
}

/** Records one send, billed to the linked person's academy (bound server-side, never from a message). */
export type SendRecorder = (sent: ChannelSend) => Promise<boolean>;

/** Whole messages in one recorded send: 1 to `MAX_MESSAGES_PER_SEND` (absent or not a number: 1). */
export function sendMessages(n: number | undefined): number {
  if (n === undefined || !Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(MAX_MESSAGES_PER_SEND, Math.trunc(n)));
}

/** A reply's messages that actually went out → the send to record, or null when none went out. */
export function replySend(
  sent: number,
  refId: string,
  mode: "session" | "template" | "none" = "session",
): ChannelSend | null {
  if (mode === "none") return null;
  if (!Number.isFinite(sent) || Math.trunc(sent) < 1 || !cleanRefId(refId)) return null;
  return { mode, refId, messages: sendMessages(sent) };
}

/**
 * What the engine stores for one send (ai.recordChannelCost runs the same rule): the kind it is
 * billed as and its cost in micro-US$ at `CHANNEL_PRICES`, or null when nothing is recorded.
 */
export function sendCost(
  channel: AiMessageChannel,
  sent: ChannelSend,
): { kind: AiMessageKind; messages: number; costMicros: number } | null {
  const kind = sentKindOf(channel, sent.mode);
  if (!kind || !cleanRefId(sent.refId)) return null;
  const messages = sendMessages(sent.messages);
  return { kind, messages, costMicros: messageCostMicros(channel, kind, messages) };
}

/**
 * After a webhook sent a reply: record it through the reply's own recorder (the linked person's,
 * from the link) when one exists and something went out. Best effort: never throws, never stops
 * the webhook; false when nothing was recorded.
 */
export async function meterReply(
  reply: { recordSend?: SendRecorder | null },
  sent: number,
  refId: string,
  mode: "session" | "template" | "none" = "session",
): Promise<boolean> {
  const send = replySend(sent, refId, mode);
  if (!send || !reply.recordSend) return false;
  return reply.recordSend(send).catch(() => false);
}
