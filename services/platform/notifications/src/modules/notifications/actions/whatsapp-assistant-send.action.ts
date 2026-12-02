import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { sendAssistantReply } from "./whatsapp-interactive";
import {
  assistantRecipientOk,
  messagesFromWire,
  type AssistantWhatsAppFallbackWire,
  type AssistantWhatsAppMessageWire,
} from "./whatsapp-assistant-wire";

/*
 * ACA-2735 — the assistant channel adapter's one door to the Academorix Assistant's own WhatsApp
 * number (services/academorix/assistant/src/modules/ai_consent/functions/channels/whatsapp.ts).
 *
 *   POST /internal/notifications/assistant/whatsapp/send   INTERNAL. One reply (an answer's channel
 *                                                          form, a server line, approval controls)
 *                                                          to one number, through `sendAssistantReply`
 *                                                          (whatsapp-interactive.ts): only from the
 *                                                          assistant number, never to a phone that
 *                                                          stopped it, free-form only inside the
 *                                                          24-hour window the phone opened, and
 *                                                          outside it only the assistant's own template
 *                                                          Meta approved as UTILITY in that language.
 *
 * The caller (the adapter) names the number from the inbound message it answers, or the brief from
 * the member's verified phone matched to their live link; this endpoint never reads an academy or a
 * person and keeps nothing. Answers counts and the first Meta message id only. Never logs a number,
 * a body or a reply id.
 */

export interface SendAssistantWhatsAppRequest {
  /** The recipient, E.164. */
  to: string;
  messages: AssistantWhatsAppMessageWire[];
  fallback: AssistantWhatsAppFallbackWire;
}

export interface SendAssistantWhatsAppResult {
  /**
   * `session`: the messages went out (all, or until one failed); `template`: the window was closed,
   * the approved template went instead; `none`: nothing went out.
   */
  mode: "session" | "template" | "none";
  /** Messages that went out (the template counts as one). */
  sent: number;
  /** The answer's messages that did not go (they wait for the person's reply). */
  pending: number;
  /** The first Meta message id that went out (the metering reference), or null. */
  providerRef: string | null;
}

/** `POST /internal/notifications/assistant/whatsapp/send` — INTERNAL (the assistant's adapter). */
export const sendAssistantWhatsApp = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/notifications/assistant/whatsapp/send",
    sensitive: true,
  },
  async (req: SendAssistantWhatsAppRequest): Promise<SendAssistantWhatsAppResult> => {
    const none = (pending: number): SendAssistantWhatsAppResult => ({
      mode: "none",
      sent: 0,
      pending,
      providerRef: null,
    });
    const messages = messagesFromWire(req.messages ?? []);
    if (!assistantRecipientOk(req.to) || !messages) {
      warn("whatsapp assistant reply refused: malformed request");
      return none(Array.isArray(req.messages) ? req.messages.length : 0);
    }
    const r = await sendAssistantReply(req.to, messages, {
      key: req.fallback.template,
      locale: req.fallback.locale ?? null,
      params: req.fallback.params ?? [],
      replyId: req.fallback.replyId ?? null,
    });
    const sentOutcomes = r.outcomes.filter((o) => o.status === "sent");
    const first = sentOutcomes[0];
    const failed = r.outcomes.find((o) => o.status !== "sent");
    // The provider code only (e.g. "whatsapp:131047"), never the number or the body.
    if (failed)
      warn("whatsapp assistant reply not fully sent", { mode: r.mode, error: failed.error });
    return {
      mode: r.mode,
      sent: sentOutcomes.length,
      pending: r.pending,
      providerRef: first ? first.providerRef : null,
    };
  },
);
