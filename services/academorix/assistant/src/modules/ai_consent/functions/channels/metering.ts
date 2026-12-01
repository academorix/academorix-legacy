import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai } from "~encore/clients";

import {
  cleanRefId,
  sentKindOf,
  type AiMessageChannel,
} from "../../../../../../../platform/ai/src/modules/ai/functions/channel-metering-rule";
import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { sendMessages, type ChannelSend } from "./send-rule";

export type { ChannelSend } from "./send-rule";

/*
 * Metering on the assistant's side of a channel (ACA-2751). The engine meters every model call
 * itself (credits, caps and the platform budget check, as in the app); what the assistant adds:
 *
 *   recordChannelSend   after a reply or brief went out on a chat app or email: the send's cost to
 *                       the platform, once per provider message id (or run id), as the member it
 *                       went to (the academy comes from their AuthData, never from the message).
 *   countOutsideCall    one outside-assistant MCP call (ran or refused): counted, never charged.
 *
 * Both are best effort and never stop the person: the send already happened and the call is the
 * person's own plan's, so a failure here is logged (a code, never the text) and the work goes on.
 * The channel adapters (WhatsApp ACA-2735, Telegram ACA-2737, email ACA-2738, Apple ACA-2739) run
 * their model calls with `channel` set (ai.generate / remoteModel), which the wiring test checks.
 * Their replies are recorded through the send port (channels/send-rule.ts): the brain's reply
 * carries `recordSend`, which channels/ports.ts `linkedCaller` binds here to the linked person's
 * AuthData from the server-side link record (never from the inbound message), and the Telegram,
 * Apple and email webhooks call it after their own send (`meterReply`).
 */

const codeOf = (e: unknown): string => (e instanceof APIError ? e.code : "error");

/** Record one send's cost to the platform; nothing sent (or no id) records nothing. */
export async function recordChannelSend(
  a: AuthData,
  channel: AiMessageChannel,
  sent: ChannelSend,
): Promise<boolean> {
  const kind = sentKindOf(channel, sent.mode);
  const refId = cleanRefId(sent.refId);
  if (!kind || !refId) return false;
  try {
    const r = await ai.recordChannelCost(
      { channel, kind, refId, messages: sendMessages(sent.messages) },
      { authData: a },
    );
    return r.recorded;
  } catch (e) {
    warn("ai channel cost not recorded", { channel, kind, error: codeOf(e) });
    return false;
  }
}

/** Count one outside-assistant call for the member whose grant made it (never charged). */
export async function countOutsideCall(
  a: AuthData,
  client: { clientId: string | null; clientName: string | null },
  outcome: "ok" | "refused",
): Promise<void> {
  try {
    await ai.countOutsideCall(
      { clientId: client.clientId, clientName: client.clientName, outcome },
      { authData: a },
    );
  } catch (e) {
    warn("ai outside call not counted", { outcome, error: codeOf(e) });
  }
}
