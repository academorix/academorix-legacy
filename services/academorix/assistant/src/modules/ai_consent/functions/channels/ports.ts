import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import {
  issueApprovalControls,
  peekApprovalControl,
  redeemApprovalControl,
} from "../approvals/store";
import { approvalWords } from "../approvals/words";
import {
  agentFlag,
  agentSession,
  pendingApprovalOf,
} from "../../../chat/services/chat-agent.service";
import { pressConfirmation } from "../../../chat/services/confirmations.service";
import { applyChannelControl, channelDelivery } from "../consent-channels";
import type { AssistantChannel } from "../security/channel-rules";
import type { ChannelPorts, ControlPorts, LinkedCaller } from "./brain";
import { recordChannelSend } from "./metering";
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
 *                   channel adapters (ACA-2735, ACA-2737 to ACA-2739) wire their webhook to those;
 * - `recordSend`    ACA-2751: a reply's send cost recorded as the linked person (`a`, the AuthData
 *                   the link record gave), so it is billed to the link's academy and never to anyone
 *                   an inbound message names;
 * - `linkedControls` ACA-2737: the ACA-2724 approval controls as the linked person (approvals/
 *                   store.ts): issued only for the person's own paused question and its pending
 *                   confirmation (the request's token must be the one the question waits on; the
 *                   tool call id comes from the question, never the reply part), peeked and redeemed
 *                   with the provider's sender id. Each answers nothing while the channel is off.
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
    controls: linkedControls(channel, a),
    recordSend: (sent) => recordChannelSend(a, channel, sent),
  };
}

/**
 * ACA-2737: the ACA-2724 approval controls for one linked person on one channel. ACA-2738: email's
 * controls are links to the signed-in page on `emailBase` (the console's origin); without one an
 * email approval says to approve in the app.
 */
export function linkedControls(
  channel: AssistantChannel,
  a: Caller,
  opts: { emailBase?: string | null } = {},
): ControlPorts {
  return {
    issue: async (req, senderId, locale) => {
      const pending = await pendingApprovalOf(a, req.turnId).catch(() => null);
      if (!pending || pending.token !== req.token)
        return { kind: "in_app", text: approvalWords(locale).inApp, reason: "expired" };
      const expiresAt = Date.parse(req.expiresAt);
      return issueApprovalControls(a, {
        channel,
        senderId,
        turnId: req.turnId,
        toolCallId: pending.toolCallId,
        tool: req.tool,
        confirmationToken: pending.token,
        confirmationExpiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
        preview: {
          title: req.preview.title,
          lines: req.preview.lines,
          amount: req.preview.amount ?? null,
        },
        locale,
        ...(channel === "email" ? { emailBase: opts.emailBase ?? null } : {}),
      });
    },
    peek: (controlId, senderId) =>
      peekApprovalControl(a, { channel, kind: "button", presentedId: controlId, senderId }).catch(
        () => null,
      ),
    redeem: (controlId, senderId, locale) =>
      redeemApprovalControl(a, {
        channel,
        kind: "button",
        presentedId: controlId,
        senderId,
        locale,
      }),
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
