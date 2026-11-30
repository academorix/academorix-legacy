import type { AuthData } from "../../../lib/auth-data";
import { agentFlag, agentSession } from "../chat-agent";
import { pressConfirmation } from "../confirmations";
import { applyChannelControl, channelDelivery } from "../consent-channels";
import type { AssistantChannel } from "../security/channel-rules";
import type { ChannelPorts, LinkedCaller } from "./brain";
import { logTurn } from "./turn-log";

/*
 * ACA-2717 — the server's side of a chat channel for the brain (channels/brain.ts
 * `runChannelMessage`). Everything here reads from the session the link gave (the linked person's
 * AuthData for the link's academy) and nothing from the message:
 *
 * - `controlReply`  STOP / UNLINK, applied in every academy the sender is linked to (ACA-2755);
 * - `linkedCaller`  the same agent session the app uses, bound to the channel (approval cards wait
 *                   for the channel button's press; residency asked for the channel; the answer and
 *                   the conversation record the channel), THE gate, the agent switch and the press;
 * - `channelPorts`  both, with a sender → person resolver. The channel linking (ACA-2718) builds
 *                   the real ports on these (channels/link.ts `channelLinkPorts`: the live link, the
 *                   linking reply, the step-ups, the link's limits and the write session); the real
 *                   channel adapters (ACA-2735, ACA-2737 to ACA-2739) wire their webhook to those.
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** The one STOP / UNLINK reply for a sender's message, or null when it is neither. */
export async function controlReply(
  channel: AssistantChannel,
  senderId: string,
  text: string,
): Promise<string | null> {
  return (await applyChannelControl(channel, senderId, text))?.reply ?? null;
}

/** The brain's view of one linked person on one channel. */
export function linkedCaller(channel: AssistantChannel, a: Caller): LinkedCaller {
  return {
    session: (emit) => agentSession(a, emit, { channel }),
    agentOn: () => agentFlag(a).catch(() => false),
    gate: async () => {
      const v = await channelDelivery(a, channel);
      return v.allowed ? { allowed: true } : { allowed: false, code: v.code, message: v.message };
    },
    press: (token, source) => pressConfirmation(a, token, source),
  };
}

/** The live link's person for a sender (ACA-2718): their AuthData in the link's academy, or null. */
export type SenderResolver = (
  channel: AssistantChannel,
  senderId: string,
) => Promise<Caller | null>;

/** The brain's ports for chat channels, with the linking resolver. */
export function channelPorts(resolve: SenderResolver): ChannelPorts {
  return {
    control: controlReply,
    resolve: async (channel, senderId) => {
      const a = await resolve(channel, senderId);
      return a ? linkedCaller(channel, a) : null;
    },
    record: logTurn,
  };
}
