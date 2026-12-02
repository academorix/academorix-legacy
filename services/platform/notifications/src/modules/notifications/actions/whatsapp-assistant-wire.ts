import type { WhatsAppMessage as ChannelWhatsAppMessage } from "@academorix/domain";

import { ASSISTANT_TEMPLATE_KEYS, type AssistantTemplateKey } from "./whatsapp-assistant-templates";

/*
 * ACA-2735 — the wire between the assistant channel adapter and the assistant's WhatsApp number.
 * Pure: no I/O, no Encore runtime (the endpoint is whatsapp-assistant-send.action.ts).
 *
 * The channel kit (`@academorix/domain` ai-channel-forms.ts) builds a WhatsApp message as the Cloud
 * API's own nested union. An Encore request is a written-out interface (never a computed type or an
 * object union), so the adapter flattens each message into `AssistantWhatsAppMessageWire` here
 * (`toAssistantWire`) and this service builds the kit's shape back (`fromAssistantWire`) before
 * `sendAssistantReply` checks it against Meta's limits. A wire message that is not one of the three
 * shapes is refused whole (null), never guessed.
 */

/** One of the assistant's own approved templates (whatsapp-assistant-templates.ts), written out. */
export type AssistantWhatsAppTemplateWire = "answer_ready" | "approval_waiting" | "morning_brief";

// The wire union and the template keys stay the same set, in both directions.
const KEYS_ARE_WIRE: readonly AssistantWhatsAppTemplateWire[] = ASSISTANT_TEMPLATE_KEYS;
const WIRE_IS_KEY = (k: AssistantWhatsAppTemplateWire): AssistantTemplateKey => k;
void KEYS_ARE_WIRE;
void WIRE_IS_KEY;

/** A reply button (its id is a server-issued control id or an `ax.` reply id, never a record id). */
export interface AssistantWhatsAppButtonWire {
  id: string;
  title: string;
}

export interface AssistantWhatsAppListRowWire {
  id: string;
  title: string;
  description?: string;
}

export interface AssistantWhatsAppListSectionWire {
  title: string;
  rows: AssistantWhatsAppListRowWire[];
}

/**
 * One message, flattened. `text`: `text` is the body. `buttons`: `body`, `footer` and 1 to 3
 * `buttons`. `list`: `body`, `footer`, `listButton` and `sections`.
 */
export interface AssistantWhatsAppMessageWire {
  kind: "text" | "buttons" | "list";
  text?: string;
  body?: string;
  footer?: string;
  buttons?: AssistantWhatsAppButtonWire[];
  listButton?: string;
  sections?: AssistantWhatsAppListSectionWire[];
}

/** The approved template that goes instead when the 24-hour window is closed. */
export interface AssistantWhatsAppFallbackWire {
  template: AssistantWhatsAppTemplateWire;
  /** The reader's language tag (en, ar, ru …); English when the template isn't approved in it. */
  locale: string | null;
  /** The template's parameters (the morning brief's date); never a name or a record. */
  params?: string[];
  /** The quick-reply payload (`ax.…`), or null for none. */
  replyId?: string | null;
}

/** At most this many messages in one reply (an answer in parts, then its controls). */
export const ASSISTANT_WIRE_MAX_MESSAGES = 10;

/** The kit's message as it goes on the wire. */
export function toAssistantWire(m: ChannelWhatsAppMessage): AssistantWhatsAppMessageWire {
  if (m.type === "text") return { kind: "text", text: m.text.body };
  const i = m.interactive;
  if (i.type === "button")
    return {
      kind: "buttons",
      body: i.body.text,
      footer: i.footer.text,
      buttons: i.action.buttons.map((b) => ({ id: b.reply.id, title: b.reply.title })),
    };
  return {
    kind: "list",
    body: i.body.text,
    footer: i.footer.text,
    listButton: i.action.button,
    sections: i.action.sections.map((s) => ({
      title: s.title,
      rows: s.rows.map((r) => ({
        id: r.id,
        title: r.title,
        ...(typeof r.description === "string" ? { description: r.description } : {}),
      })),
    })),
  };
}

const text = (v: unknown): v is string => typeof v === "string";

/** The kit's message back from the wire, or null for anything that isn't one of the three shapes. */
export function fromAssistantWire(w: AssistantWhatsAppMessageWire): ChannelWhatsAppMessage | null {
  if (w.kind === "text")
    return text(w.text) && w.text ? { type: "text", text: { body: w.text } } : null;
  if (!text(w.body) || !text(w.footer)) return null;
  if (w.kind === "buttons") {
    if (!Array.isArray(w.buttons) || !w.buttons.every((b) => text(b.id) && text(b.title)))
      return null;
    return {
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: w.body },
        footer: { text: w.footer },
        action: {
          buttons: w.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })),
        },
      },
    };
  }
  if (w.kind !== "list" || !text(w.listButton) || !Array.isArray(w.sections)) return null;
  const ok = w.sections.every(
    (s) =>
      text(s.title) &&
      Array.isArray(s.rows) &&
      s.rows.every(
        (r) => text(r.id) && text(r.title) && (r.description === undefined || text(r.description)),
      ),
  );
  if (!ok) return null;
  return {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: w.body },
      footer: { text: w.footer },
      action: {
        button: w.listButton,
        sections: w.sections.map((s) => ({
          title: s.title,
          rows: s.rows.map((r) => ({
            id: r.id,
            title: r.title,
            ...(r.description !== undefined ? { description: r.description } : {}),
          })),
        })),
      },
    },
  };
}

/** Every wire message back, or null when any one is malformed or there are too many. */
export function messagesFromWire(
  ws: readonly AssistantWhatsAppMessageWire[],
): ChannelWhatsAppMessage[] | null {
  if (!Array.isArray(ws) || ws.length > ASSISTANT_WIRE_MAX_MESSAGES) return null;
  const out: ChannelWhatsAppMessage[] = [];
  for (const w of ws) {
    const m = fromAssistantWire(w);
    if (!m) return null;
    out.push(m);
  }
  return out;
}

/** A recipient as the assistant sends it: E.164, a plus and 8 to 15 digits. */
export const assistantRecipientOk = (to: unknown): to is string =>
  typeof to === "string" && /^\+[1-9]\d{7,14}$/.test(to);
