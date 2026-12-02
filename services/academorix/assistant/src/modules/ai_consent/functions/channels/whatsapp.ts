import type { WhatsAppMessage } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications } from "~encore/clients";

import { assistantWhatsAppInbound } from "../../../../../../../platform/notifications/src/infra/topics";
import { toAssistantWire } from "../../../../../../../platform/notifications/src/modules/notifications/actions/whatsapp-assistant-wire";
import { assertFakesAllowed } from "../../../../../../../platform/service-kit/provider-mode";
import { whatsappInbound } from "../../../../infra/cache";
import { stopBriefFor } from "../brief/api";
import { BRIEF_READ_REPLY, briefWords } from "../brief/rules";
import { runChannelMessage } from "./brain";
import { channelLinkPorts, resolveLinkedSender } from "./link";
import {
  briefWhatsAppMessages,
  handleWhatsAppInbound,
  whatsappAdapter,
  type WhatsAppFallbackTemplate,
  type WhatsAppInboundDeps,
  type WhatsAppSendResult,
} from "./whatsapp-rule";

/*
 * ACA-2735 — the WhatsApp channel's Encore side; the rules are channels/whatsapp-rule.ts.
 *
 *   subscription `assistant-whatsapp-inbound`   one message a person wrote to the Academorix
 *                                               Assistant's own WhatsApp number, already verified
 *                                               by notifications (Meta signature, the receiving
 *                                               number, once, fresh, the number's STOP), through the
 *                                               rules and the brain (`runChannelMessage`) with the
 *                                               shared linking ports, and the replies back through
 *                                               notifications `sendAssistantWhatsApp`.
 *
 * Nothing here reads a tenant, an academy or a person: the live channel link does (ACA-2718; a
 * WhatsApp link is made only for the member's VERIFIED phone). The academy's switch is
 * `ai.channels.whatsapp` (OFF in production), read by THE gate (`channelDelivery`) for the linked
 * person's academy on every message, with the academy's AI policy, the person's own WhatsApp
 * switch, the children rule and residency. The number's token and id are notifications'
 * (`WhatsAppAssistantAccessToken`, `whatsapp.assistantPhoneNumberId`, set by the owner per
 * environment); unset there, nothing is published here and nothing can be sent. Under `encore test`
 * the sender is a fake (`setWhatsAppForTests`) and never calls Meta.
 *
 * Never logs a number, a message, a reply id or a Meta message id.
 */

/** Sends one reply (live: notifications; tests: `fakeWhatsAppSender`). */
export type WhatsAppSend = WhatsAppInboundDeps["send"];

let testSend: WhatsAppSend | undefined;
/** Tests only: a fake sender (`fakeWhatsAppSender().send`), or undefined to restore. */
export function setWhatsAppForTests(send: WhatsAppSend | undefined): void {
  if (send !== undefined) assertFakesAllowed("setWhatsAppForTests");
  testSend = send;
}

/** One reply through the assistant's own number (notifications keeps the window and templates). */
async function liveSend(
  to: string,
  messages: WhatsAppMessage[],
  fallback: { template: WhatsAppFallbackTemplate; locale: string },
): Promise<WhatsAppSendResult> {
  const r = await notifications.sendAssistantWhatsApp({
    to,
    messages: messages.map(toAssistantWire),
    fallback: { template: fallback.template, locale: fallback.locale, replyId: null },
  });
  return { mode: r.mode, sent: r.sent, providerRef: r.providerRef };
}

/** Record a Meta message id once (ten minutes); false when it was already seen. */
async function firstSighting(providerMessageId: string): Promise<boolean> {
  return (await whatsappInbound.increment({ message: providerMessageId }, 1)) === 1;
}

/**
 * A pressed brief button, as the sender's linked person: `stop` turns their brief off in the link's
 * academy (a no is never refused) and says so; `read` points to the app, where the brief always is.
 */
const brief: WhatsAppInboundDeps["brief"] = async (senderId, kind, locale) => {
  const p = await resolveLinkedSender("whatsapp", senderId);
  if (!p) return null;
  const words = briefWords(locale);
  if (kind === "stop") await stopBriefFor(p.auth, "whatsapp");
  return {
    lines: [kind === "stop" ? words.stopped : words.pushBody],
    reply: { recordSend: p.caller.recordSend ?? null },
  };
};

/** The handler's dependencies (exported for the Encore tests). */
export const whatsappInboundDeps: WhatsAppInboundDeps = {
  firstSighting,
  now: () => Date.now(),
  run: (m) => runChannelMessage(whatsappAdapter, m, channelLinkPorts()),
  brief,
  send: (to, messages, fallback) => (testSend ?? liveSend)(to, messages, fallback),
};

/** ACA-2735: every message to the assistant's WhatsApp number, answered by the one brain. */
export const _whatsappInbound = new Subscription(
  assistantWhatsAppInbound,
  "assistant-whatsapp-channel",
  {
    handler: async (event) => {
      try {
        await handleWhatsAppInbound(whatsappInboundDeps, event);
      } catch (e) {
        // Recorded once already: a retry would run no second turn, so the failure is only logged.
        warn("assistant whatsapp message failed", {
          error: e instanceof Error ? e.name : "unknown",
        });
      }
    },
  },
);

/**
 * The brief on WhatsApp (ACA-2735 item 6) to the member's verified phone, which the runner has
 * matched to their live WhatsApp link: inside the 24-hour window the text with a "Stop these
 * briefs" button (`briefWhatsAppMessages`), outside it only the approved Utility template carrying
 * the date, whose button replies `ax.brief.read` (brief/rules.ts `briefWhatsAppPlan`). The runner
 * calls this only when WhatsApp is in `BRIEF_SENDABLE_CHANNELS`, after the gate, never for a minor.
 * Answers how it went out (the runner records the cost).
 */
export async function sendBriefOnWhatsApp(
  to: string,
  o: { text: string; templateDate: string; locale: string },
): Promise<WhatsAppSendResult> {
  const messages = briefWhatsAppMessages(o.text, o.locale);
  if (testSend) return testSend(to, messages, { template: "answer_ready", locale: o.locale });
  const r = await notifications.sendAssistantWhatsApp({
    to,
    messages: messages.map(toAssistantWire),
    fallback: {
      template: "morning_brief",
      locale: o.locale,
      params: [o.templateDate],
      replyId: BRIEF_READ_REPLY,
    },
  });
  return { mode: r.mode, sent: r.sent, providerRef: r.providerRef };
}
