import {
  channelForm,
  channelHeldAnswer,
  channelLocale,
  parseChannelReplyId,
  type AiChannelFormKind,
  type AppleMessage,
  type ChannelAnswer,
  type ChannelBlock,
  type ChannelForm,
  type ChannelItem,
  type TelegramMessage,
  type WhatsAppMessage,
} from "@academorix/domain";
import {
  assistantAnswerPreview,
  emailLocale,
  renderEmail,
  SUBJECTS,
  type Academy,
  type AssistantAnswerEmailProps,
  type RenderedEmail,
} from "@academorix/emails";

import { specialTerms } from "../../../capabilities/functions/checks.function";
import { contactDetailsIn } from "../security/exfiltration-rules";

/*
 * Channel fallback (ACA-2731; apps/academorix/docs/src/internal/standards/ui.md "Channel previews"). Every part of an answer the
 * panel draws as a component has a plain form for a chat app that can't: the channel kit in
 * `@academorix/domain` (`ai-channel-forms.ts`) builds it inside each provider's limits, with
 * children by first name only; this module adds the server's checks and renders the email through
 * the brand email kit. The channel senders (ACA-2733 WhatsApp, ACA-2737 Telegram, ACA-2738 email,
 * ACA-2739 Apple) send what this returns, and map a pressed button, key, row or item back with
 * `replyTarget`, re-checking it as the person.
 *
 * The checks run over the words the model wrote (the text, block labels and titles, a Studio
 * instruction): a contact detail (threat EX: contact details never travel) or a special-category
 * term (safety lines: medical and safeguarding never go to a channel) holds the whole answer
 * back, and the channel gets `channelHeldAnswer` instead ("Open Academorix to read it"). The
 * values the server built (record labels, money, dates) were minimised by the kit and are not
 * the model's. Guides and message drafts never reach a channel (the kit leaves them in the app).
 * Pure but for the email render; no I/O, no clock.
 */

/** Why an answer was held back from a channel. */
export type HeldReason = "contact_details" | "special_category";

/** The checks over the model's own words in an answer; empty means it may go to a channel. */
export function heldReasons(answer: ChannelAnswer): HeldReason[] {
  const words = modelWords(answer);
  const out: HeldReason[] = [];
  if (contactDetailsIn(words).length) out.push("contact_details");
  if (specialTerms(words).length) out.push("special_category");
  return out;
}

/** What the model wrote in an answer: its text, block labels and titles, a Studio instruction. */
export function modelWords(answer: ChannelAnswer): string {
  return [answer.text, ...answer.blocks.flatMap(blockWords)].filter(Boolean).join("\n");
}

const blockWords = (b: ChannelBlock): string[] =>
  [b.label, b.title, b.action?.instruction].filter((x): x is string => typeof x === "string");

export interface FallbackOptions {
  /** The reader's language tag (the member's `appearance.language`). */
  locale?: string | null;
  /** The academy's IANA time zone. */
  timeZone?: string | null;
  /** Email only: the academy frame (read on the server, `tenancy.brandingFor`). */
  academy?: Academy | null;
  /** Email only: the conversation in Academorix. */
  openUrl?: string;
  /** Email only: the link a next step opens (it re-checks the person); null leaves it out. */
  replyUrl?: (replyId: string) => string | null;
  /** Email only: where "Manage notifications" goes. */
  preferencesUrl?: string | null;
}

export type ChannelFallback =
  | { channel: "whatsapp"; messages: WhatsAppMessage[]; omitted: number; held: HeldReason[] }
  | { channel: "telegram"; messages: TelegramMessage[]; omitted: number; held: HeldReason[] }
  | { channel: "apple"; messages: AppleMessage[]; omitted: number; held: HeldReason[] }
  | { channel: "email"; email: RenderedEmail; omitted: number; held: HeldReason[] };

/**
 * The answer in one channel's plain form, or the held line when the checks hold it back. `held`
 * names why (empty when the answer itself goes out).
 */
export async function channelFallback(
  channel: AiChannelFormKind,
  answer: ChannelAnswer,
  opts: FallbackOptions = {},
): Promise<ChannelFallback> {
  const held = heldReasons(answer);
  const sent = held.length ? channelHeldAnswer(opts.locale) : answer;
  const form = channelForm(channel, sent, { locale: opts.locale, timeZone: opts.timeZone });
  switch (form.channel) {
    case "whatsapp":
    case "telegram":
    case "apple":
      return { ...form, held };
    case "email":
      return {
        channel: "email",
        email: await renderAnswerEmail(form, opts),
        omitted: form.omitted,
        held,
      };
  }
}

/** The email form rendered through the brand email kit ("assistant-answer"). */
async function renderAnswerEmail(
  form: Extract<ChannelForm, { channel: "email" }>,
  opts: FallbackOptions,
): Promise<RenderedEmail> {
  const e = form.email;
  const actions = e.actions.flatMap((a) => {
    const url = opts.replyUrl?.(a.id) ?? null;
    return url ? [{ label: a.label, url }] : [];
  });
  return renderEmail("assistant-answer", {
    academy: opts.academy ?? { name: "Academorix" },
    notices: e.notices,
    paragraphs: e.paragraphs,
    facts: e.facts,
    lists: e.lists.map((l) => ({
      title: l.title,
      rows: l.rows.map((r) => ({ title: r.title, description: r.description })),
    })),
    actions,
    closing: e.closing,
    openUrl: opts.openUrl ?? "https://academorix.com",
    preferencesUrl: opts.preferencesUrl ?? null,
    locale: emailLocale(channelLocale(opts.locale)),
  });
}

/** The email's own subject and preheader in a language (never a name or any of the answer). */
export function emailLines(locale?: string | null): { subject: string; preheader: string } {
  const props: AssistantAnswerEmailProps = {
    academy: { name: "Academorix" },
    notices: [],
    paragraphs: [],
    facts: [],
    lists: [],
    actions: [],
    closing: [],
    openUrl: "https://academorix.com",
    locale: emailLocale(channelLocale(locale)),
  };
  return { subject: SUBJECTS["assistant-answer"](props), preheader: assistantAnswerPreview(props) };
}

/**
 * What a pressed reply button, key, row or list-picker item points at in the stored answer: the
 * block, and the record when it was a row. Null for anything that isn't one of the answer's own
 * reply ids (the sender then answers with the link-first or help line, never a guess).
 */
export function replyTarget(
  answer: ChannelAnswer,
  replyId: string,
): { block: ChannelBlock; item: ChannelItem | null } | null {
  const ref = parseChannelReplyId(replyId);
  const block = ref ? answer.blocks[ref.block] : undefined;
  if (!ref || !block) return null;
  if (ref.item === null)
    return block.kind === "action" && block.action ? { block, item: null } : null;
  const item = block.items?.[ref.item];
  return item && (block.kind === "record_list" || block.kind === "timeline")
    ? { block, item }
    : null;
}
