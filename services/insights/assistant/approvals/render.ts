import {
  APPLE_LIMITS,
  CHANNEL_COPY,
  channelLocale,
  fitChannelText,
  formatMoney,
  splitChannelText,
  TELEGRAM_LIMITS,
  WHATSAPP_LIMITS,
  type AppleListItem,
  type AppleMessage,
  type Money,
  type TelegramMessage,
  type WhatsAppMessage,
  type WhatsAppReplyButton,
} from "@academorix/domain";

import type { AssistantChannel } from "../security/channel-rules";
import { CONTROL_ACTIONS, type ControlAction, type ControlIds } from "./control-rule";
import { approvalWords, type ApprovalWords } from "./words";

/*
 * The approval controls as each chat app allows (ACA-2724), around the server-built preview of
 * the write (the approval card's title, lines and amount; never words the model wrote):
 *
 * - WhatsApp: one interactive message, the preview as its body and three reply buttons whose ids
 *   are the set's ids (Meta returns the pressed id as `button_reply.id`);
 * - Telegram: the preview as text with an inline keyboard, Approve on its own row, then Change and
 *   Cancel (Telegram returns the key's `callback_data` in a callback query);
 * - Apple Messages for Business: the preview as text, then a list picker with one section of
 *   three items whose identifiers are the set's ids;
 * - email: the preview and three links to the signed-in page (`/ai/approve?c=<id>&s=<signature>`),
 *   one per control; opening one changes nothing until the person presses on that page.
 *
 * Inside each provider's limits (the channel kit's own). Pure.
 */

/** The preview the controls stand under (agent/types.ts `ApprovalPreview`). */
export interface ControlPreview {
  title: string;
  lines: readonly string[];
  amount?: Money | null;
}

/** One email link: the control, its words and where it goes. */
export interface ApprovalEmailLink {
  action: ControlAction;
  label: string;
  url: string;
}

/** What the email adapter (ACA-2738) renders through the brand email kit. */
export interface ApprovalEmail {
  title: string;
  lines: string[];
  amount: string | null;
  intro: string;
  links: ApprovalEmailLink[];
}

export type ApprovalControlsForm =
  | { channel: "whatsapp"; messages: WhatsAppMessage[] }
  | { channel: "telegram"; messages: TelegramMessage[] }
  | { channel: "apple"; messages: AppleMessage[] }
  | { channel: "email"; email: ApprovalEmail };

/** The preview's words, one per line, then the ask line. */
export function previewText(preview: ControlPreview, words: ApprovalWords, locale: string): string {
  const tag = `${channelLocale(locale)}-u-nu-latn`;
  const amount = preview.amount ? words.amount(formatMoney(preview.amount, tag)) : null;
  return [preview.title.trim(), ...preview.lines.map((l) => l.trim()), amount, words.ask]
    .filter((l): l is string => typeof l === "string" && l !== "")
    .join("\n");
}

const label = (words: ApprovalWords, action: ControlAction): string => words[action];

function whatsappControls(text: string, ids: ControlIds, words: ApprovalWords, locale: string) {
  const L = WHATSAPP_LIMITS;
  const footer = fitChannelText(CHANNEL_COPY[channelLocale(locale)].footer, L.footer);
  // The body holds at most 1,024 characters: a longer preview goes first as text, and the
  // interactive message carries its last part.
  const parts = splitChannelText(text, L.body);
  const body = parts.pop() ?? "";
  const lead: WhatsAppMessage[] = parts.map((p) => ({ type: "text", text: { body: p } }));
  const buttons: WhatsAppReplyButton[] = CONTROL_ACTIONS.map((a) => ({
    type: "reply",
    reply: { id: ids[a], title: fitChannelText(label(words, a), L.buttonTitle) },
  }));
  const message: WhatsAppMessage = {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      footer: { text: footer },
      action: { buttons },
    },
  };
  return [...lead, message];
}

function telegramControls(text: string, ids: ControlIds, words: ApprovalWords): TelegramMessage[] {
  const L = TELEGRAM_LIMITS;
  const parts = splitChannelText(text, L.text);
  const last = parts.pop() ?? "";
  const key = (a: ControlAction) => ({
    text: fitChannelText(label(words, a), L.buttonText),
    callback_data: ids[a],
  });
  return [
    ...parts.map((p) => ({ text: p })),
    {
      text: last,
      reply_markup: { inline_keyboard: [[key("approve")], [key("change"), key("cancel")]] },
    },
  ];
}

function appleControls(text: string, ids: ControlIds, words: ApprovalWords): AppleMessage[] {
  const L = APPLE_LIMITS;
  const lead: AppleMessage[] = splitChannelText(text, L.text).map((body) => ({
    type: "text",
    body,
  }));
  const items: AppleListItem[] = CONTROL_ACTIONS.map((a, order) => ({
    identifier: ids[a],
    title: fitChannelText(label(words, a), L.itemTitle),
    order,
    style: "icon",
  }));
  return [
    ...lead,
    {
      type: "listPicker",
      receivedMessage: {
        title: fitChannelText(words.pickerTitle, L.title),
        subtitle: fitChannelText(words.ask, L.subtitle),
        style: "icon",
      },
      replyMessage: { title: fitChannelText(words.picked, L.title), style: "icon" },
      listPicker: {
        sections: [
          {
            title: fitChannelText(words.pickerTitle, L.title),
            order: 0,
            multipleSelection: false,
            items,
          },
        ],
      },
    },
  ];
}

/**
 * The signed-in page an email control opens. `base` is the academy's own origin (its host sends
 * the academy hint, ADR 0014); only https (or http on localhost) is accepted.
 */
export function approvalLinkUrl(base: string, id: string, signature: string): string | null {
  let origin: URL;
  try {
    origin = new URL(base);
  } catch {
    return null;
  }
  const local =
    origin.protocol === "http:" &&
    (origin.hostname === "localhost" || origin.hostname === "127.0.0.1");
  if (origin.protocol !== "https:" && !local) return null;
  if (origin.username || origin.password) return null;
  const url = new URL("/ai/approve", origin.origin);
  url.searchParams.set("c", id);
  // ACA-2952: the signature is the credential: it rides in the fragment, never the query.
  url.hash = new URLSearchParams({ s: signature }).toString();
  return url.toString();
}

export interface RenderOptions {
  locale?: string | null;
  /** email only: the academy's origin and the signature of each control's link. */
  email?: { base: string; signatures: Readonly<Record<ControlAction, string>> } | null;
}

/**
 * The controls form for one channel, or null when an email form can't be built (no origin, an
 * origin that isn't https, or no signatures): the caller then sends `inApp` instead.
 */
export function approvalControlsForm(
  channel: AssistantChannel,
  preview: ControlPreview,
  ids: ControlIds,
  opts: RenderOptions = {},
): ApprovalControlsForm | null {
  const locale = opts.locale ?? "en";
  const words = approvalWords(locale);
  const text = previewText(preview, words, locale);
  if (channel === "whatsapp")
    return { channel, messages: whatsappControls(text, ids, words, locale) };
  if (channel === "telegram") return { channel, messages: telegramControls(text, ids, words) };
  if (channel === "apple") return { channel, messages: appleControls(text, ids, words) };
  const email = opts.email;
  if (!email) return null;
  const links: ApprovalEmailLink[] = [];
  for (const a of CONTROL_ACTIONS) {
    const url = approvalLinkUrl(email.base, ids[a], email.signatures[a]);
    if (!url) return null;
    links.push({ action: a, label: label(words, a), url });
  }
  const tag = `${channelLocale(locale)}-u-nu-latn`;
  return {
    channel,
    email: {
      title: preview.title.trim(),
      lines: preview.lines.map((l) => l.trim()).filter(Boolean),
      amount: preview.amount ? words.amount(formatMoney(preview.amount, tag)) : null,
      intro: words.emailIntro,
      links,
    },
  };
}
