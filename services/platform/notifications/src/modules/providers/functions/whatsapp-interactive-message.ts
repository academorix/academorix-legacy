import {
  WHATSAPP_LIMITS,
  type WhatsAppButtons,
  type WhatsAppList,
  type WhatsAppMessage as ChannelWhatsAppMessage,
} from "@academorix/domain";

/*
 * WhatsApp interactive messages and replies (ACA-2734), the pure half of the provider: no I/O, no
 * clock, no Encore runtime, so it is unit-tested on its own.
 *
 *   send     an interactive reply-button message (1 to 3 buttons) or a list message (up to 10 rows
 *            in up to 10 sections). The body is the Cloud API's own shape: the channel kit
 *            (`@academorix/domain` ai-channel-forms.ts, ACA-2731) builds it inside Meta's limits;
 *            `interactiveProblems` checks it again here, so nothing over a limit is ever sent.
 *   receive  a pressed reply button (`button_reply`), a picked list row (`list_reply`) and a
 *            template's quick-reply button (`button` with a payload). Only those message types
 *            carry a reply: a typed text never does, whatever it says (an approval or a choice is
 *            never read from typed text, AI safety lines).
 *
 * Every id the assistant sends is a reply id (`ax.b<block>` or `ax.b<block>.<item>`, or a template's
 * `ax.…` payload), never a record id: the adapter maps it back to the stored answer and re-checks it
 * as the person (services/academorix/assistant/src/modules/ai_consent/functions/channels/fallback.ts `replyTarget`).
 */

/** An interactive body: reply buttons or a list (the Cloud API's `interactive` object). */
export type WhatsAppInteractive = WhatsAppButtons | WhatsAppList;

/** The provider message for an interactive body (session only: inside the 24-hour window). */
export interface WhatsAppInteractiveMessage {
  kind: "interactive";
  interactive: WhatsAppInteractive;
}

/** A template's quick-reply button and the payload Meta echoes back when it is pressed. */
export interface WhatsAppQuickReply {
  /** The button's position in the approved template, from 0. */
  index: number;
  payload: string;
}

/** What a person pressed or picked, read from an inbound message (never from typed text). */
export interface WhatsAppReply {
  kind: "button_reply" | "list_reply" | "quick_reply";
  /** The reply id we sent (`ax.b0`, `ax.b1.2`, a template payload); at most 256 characters. */
  id: string;
  /** The words on the button or row the person saw. */
  title: string;
}

/** Meta's cap on a reply button id (256) and on a list row id and a quick-reply payload (200 / 256). */
export const REPLY_ID_MAX = 256;

/** Why an interactive body can't be sent (none: it fits every Cloud API rule). */
export type InteractiveProblem =
  | "body_empty"
  | "body_too_long"
  | "footer_too_long"
  | "buttons_count"
  | "button_id"
  | "button_title"
  | "button_duplicate"
  | "list_button"
  | "sections_count"
  | "section_title"
  | "rows_count"
  | "row_id"
  | "row_title"
  | "row_description"
  | "row_duplicate";

const within = (s: string | undefined, max: number, min = 1) =>
  typeof s === "string" && s.trim().length >= min && s.length <= max;

/**
 * Every Cloud API rule an interactive body breaks, counted in UTF-16 code units as Meta counts:
 * body 1–1024, footer up to 60; 1–3 reply buttons, each id 1–256 and title 1–20, ids and titles
 * unique; a list's button 1–20, 1–10 sections, 1–10 rows in all, row ids unique across sections,
 * row id 1–200, title 1–24, description up to 72, and a title on every section when there are two
 * or more. Empty means it may be sent.
 */
export function interactiveProblems(i: WhatsAppInteractive): InteractiveProblem[] {
  const L = WHATSAPP_LIMITS;
  const out = new Set<InteractiveProblem>();
  const body = i.body.text;
  if (body.trim().length === 0) out.add("body_empty");
  if (body.length > L.body) out.add("body_too_long");
  if (i.footer.text.length > L.footer) out.add("footer_too_long");
  if (i.type === "button") {
    const buttons = i.action.buttons;
    if (buttons.length < 1 || buttons.length > L.buttons) out.add("buttons_count");
    for (const b of buttons) {
      if (b.type !== "reply" || !within(b.reply.id, REPLY_ID_MAX)) out.add("button_id");
      if (!within(b.reply.title, L.buttonTitle)) out.add("button_title");
    }
    const ids = buttons.map((b) => b.reply.id);
    const titles = buttons.map((b) => b.reply.title.trim().toLowerCase());
    if (new Set(ids).size !== ids.length || new Set(titles).size !== titles.length)
      out.add("button_duplicate");
    return [...out];
  }
  if (!within(i.action.button, L.listButton)) out.add("list_button");
  const sections = i.action.sections;
  if (sections.length < 1 || sections.length > L.sections) out.add("sections_count");
  const rows = sections.flatMap((s) => s.rows);
  if (rows.length < 1 || rows.length > L.rows) out.add("rows_count");
  for (const s of sections) {
    if (s.title.length > L.sectionTitle) out.add("section_title");
    if (sections.length > 1 && s.title.trim().length === 0) out.add("section_title");
    if (s.rows.length === 0) out.add("rows_count");
  }
  for (const r of rows) {
    if (!within(r.id, L.replyId)) out.add("row_id");
    if (!within(r.title, L.rowTitle)) out.add("row_title");
    if (r.description !== undefined && r.description.length > L.rowDescription)
      out.add("row_description");
  }
  const ids = rows.map((r) => r.id);
  if (new Set(ids).size !== ids.length) out.add("row_duplicate");
  return [...out];
}

/** The Cloud API `interactive` object for a body (a copy: only the fields Meta reads). */
export function interactivePayload(i: WhatsAppInteractive): Record<string, unknown> {
  const head = { body: { text: i.body.text }, ...(i.footer.text ? { footer: i.footer } : {}) };
  if (i.type === "button")
    return {
      type: "button",
      ...head,
      action: {
        buttons: i.action.buttons.map((b) => ({
          type: "reply",
          reply: { id: b.reply.id, title: b.reply.title },
        })),
      },
    };
  return {
    type: "list",
    ...head,
    action: {
      button: i.action.button,
      sections: i.action.sections.map((s) => ({
        ...(s.title ? { title: s.title } : {}),
        rows: s.rows.map((r) => ({
          id: r.id,
          title: r.title,
          ...(r.description ? { description: r.description } : {}),
        })),
      })),
    },
  };
}

/** A message from the channel kit (`channelForm("whatsapp", …)`) as the provider sends it. */
export function fromChannelMessage(
  m: ChannelWhatsAppMessage,
): { kind: "text"; body: string } | WhatsAppInteractiveMessage {
  return m.type === "text"
    ? { kind: "text", body: m.text.body }
    : { kind: "interactive", interactive: m.interactive };
}

/** The reply ids an interactive body offers (its buttons' or its rows'). */
export function interactiveReplyIds(i: WhatsAppInteractive): string[] {
  return i.type === "button"
    ? i.action.buttons.map((b) => b.reply.id)
    : i.action.sections.flatMap((s) => s.rows.map((r) => r.id));
}

/** The words of an interactive body as one plain text (preview inbox, the fake's `contains`). */
export function interactiveText(i: WhatsAppInteractive): string {
  const options =
    i.type === "button"
      ? i.action.buttons.map((b) => `[${b.reply.title}]`)
      : i.action.sections.flatMap((s) => s.rows.map((r) => `• ${r.title}`));
  return [i.body.text, ...options].join("\n");
}

/** The inbound message fields a reply is read from (Meta's webhook `messages[]` entry). */
export interface MetaInboundMessage {
  type?: string;
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
  };
  button?: { text?: string; payload?: string };
  context?: { id?: string; forwarded?: boolean; frequently_forwarded?: boolean };
}

const replyId = (id: string | undefined): id is string =>
  typeof id === "string" && id.length > 0 && id.length <= REPLY_ID_MAX;

/**
 * What the person pressed or picked, or null. Only Meta's interactive reply types and a template
 * quick-reply button with a payload count; a text message never carries a reply, even one that
 * reads like a reply id.
 */
export function replyOf(m: MetaInboundMessage): WhatsAppReply | null {
  if (m.type === "interactive") {
    const kind = m.interactive?.type;
    const picked =
      kind === "button_reply"
        ? m.interactive?.button_reply
        : kind === "list_reply"
          ? m.interactive?.list_reply
          : undefined;
    if ((kind === "button_reply" || kind === "list_reply") && picked && replyId(picked.id))
      return { kind, id: picked.id, title: picked.title ?? "" };
    return null;
  }
  const button = m.button;
  if (m.type === "button" && button && replyId(button.payload))
    return { kind: "quick_reply", id: button.payload, title: button.text ?? "" };
  return null;
}

/**
 * ACA-2735: whether Meta marked the message forwarded (`context.forwarded`, or
 * `frequently_forwarded`): someone else's words, so the assistant offers that turn no write.
 */
export function forwardedOf(m: MetaInboundMessage): boolean {
  return m.context?.forwarded === true || m.context?.frequently_forwarded === true;
}

/** The id of the message a reply answers (Meta's `context.id`), when it names one. */
export function contextOf(m: MetaInboundMessage): string | null {
  const id = m.context?.id;
  return typeof id === "string" && id.length > 0 && id.length <= REPLY_ID_MAX ? id : null;
}

/**
 * Template parameters can't hold new lines, tabs or more than four spaces in a row, and are
 * capped near 1024 characters: fold the text into one line.
 */
export const templateText = (s: string) =>
  s
    .replace(/\s*[\r\n\t]+\s*/g, " · ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 1000);
