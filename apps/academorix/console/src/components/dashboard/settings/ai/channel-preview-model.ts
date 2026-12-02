import {
  AI_CHANNEL_FORM_KINDS,
  CHANNEL_COPY,
  channelForm,
  channelLocale,
  type AiChannelFormKind,
  type ChannelAnswer,
  type ChannelEmail,
} from "@academorix/domain";

/*
 * Settings → AI, the channel preview (ACA-2731; apps/academorix/docs/src/internal/standards/ui.md "Channel previews"): how an
 * Assistant answer reads in each chat app the academy has switched on. Built from the same kit the
 * server sends with (`@academorix/domain` `ai-channel-forms.ts`), so what is drawn is what goes
 * out: a fixed sample answer with the fictional cast, in the console's language, never a real
 * person's answer. Pure: the card only draws what this returns.
 */

/** The channels whose `ai.channels.*` flag is on, in the kit's order. */
export function previewChannels(
  on: Readonly<Record<AiChannelFormKind, boolean>>,
): AiChannelFormKind[] {
  return AI_CHANNEL_FORM_KINDS.filter((c) => on[c]);
}

/**
 * The sample's words in the console's language: the answer, its labels and the fictional cast's
 * names (a child, two teams), from the catalogue.
 */
export interface SampleWords {
  text: string;
  overdue: string;
  attendance: string;
  listTitle: string;
  child: string;
  team: string;
  squad: string;
}

/** The sample's invoice numbers and tools: data the server would send as they are, not copy. */
const SAMPLE_INVOICES = ["INV-0142", "INV-0139"] as const;
const SAMPLE_TOOLS = ["overdue_invoices", "attendance_summary"] as const;

const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });

/**
 * The fixed sample answer: two figures, a list with a child in it (so the preview shows the first
 * name only), two next steps, a message draft (it stays in the app) and two sources.
 */
export function sampleAnswer(w: SampleWords): ChannelAnswer {
  const [first, second] = SAMPLE_INVOICES;
  return {
    text: w.text,
    blocks: [
      { kind: "kpi", label: w.overdue, money: aed(135_000), unit: "money" },
      { kind: "kpi", label: w.attendance, value: 88, unit: "percent", delta: -3 },
      {
        kind: "record_list",
        title: w.listTitle,
        items: [
          { kind: "invoice", id: "inv_sample_1", label: first, sub: w.team },
          { kind: "invoice", id: "inv_sample_2", label: second, sub: w.squad },
          { kind: "athlete", id: "ath_sample_1", label: w.child, sub: w.team },
        ],
      },
      {
        kind: "action",
        action: { kind: "pay_invoice", number: first, amountDue: aed(45_000) },
      },
      {
        kind: "action",
        action: { kind: "open_record", record: { kind: "team", id: "tm_sample_1", label: w.team } },
      },
      { kind: "message_draft" },
      {
        kind: "source",
        items: SAMPLE_TOOLS.map((tool) => ({ kind: "tool", id: tool, label: tool })),
      },
    ],
  };
}

/** One drawn entry: a reply button, a keyboard key, a list row or a list-picker item. */
export interface PreviewEntry {
  title: string;
  description: string | null;
}

/** A group of entries under a message, with the words that name it for a screen reader. */
export interface PreviewGroup {
  kind: "buttons" | "rows" | "keys" | "items";
  title: string | null;
  /** Rows of entries (a keyboard row holds up to two keys; every other row holds one). */
  rows: PreviewEntry[][];
}

/** One message as the chat app shows it. */
export interface PreviewBubble {
  text: string;
  footer: string | null;
  groups: PreviewGroup[];
}

export type ChannelPreview =
  | { channel: Exclude<AiChannelFormKind, "email">; bubbles: PreviewBubble[]; omitted: number }
  | {
      channel: "email";
      subject: string;
      preheader: string;
      email: ChannelEmail;
      omitted: number;
    };

const single = (entries: PreviewEntry[]): PreviewEntry[][] => entries.map((e) => [e]);

/** The sample answer as one channel draws it, in the console's language. */
export function channelPreview(
  channel: AiChannelFormKind,
  answer: ChannelAnswer,
  locale: string,
): ChannelPreview {
  const form = channelForm(channel, answer, { locale, timeZone: "Asia/Dubai" });
  switch (form.channel) {
    case "whatsapp":
      return {
        channel: "whatsapp",
        omitted: form.omitted,
        bubbles: form.messages.map((m) => {
          if (m.type === "text") return { text: m.text.body, footer: null, groups: [] };
          const i = m.interactive;
          if (i.type === "button")
            return {
              text: i.body.text,
              footer: i.footer.text,
              groups: [
                {
                  kind: "buttons",
                  title: null,
                  rows: single(
                    i.action.buttons.map((b) => ({ title: b.reply.title, description: null })),
                  ),
                },
              ],
            };
          return {
            text: i.body.text,
            footer: i.footer.text,
            groups: [
              {
                kind: "buttons",
                title: null,
                rows: [[{ title: i.action.button, description: null }]],
              },
              ...i.action.sections.map((s) => ({
                kind: "rows" as const,
                title: s.title,
                rows: single(
                  s.rows.map((r) => ({ title: r.title, description: r.description ?? null })),
                ),
              })),
            ],
          };
        }),
      };
    case "telegram":
      return {
        channel: "telegram",
        omitted: form.omitted,
        bubbles: form.messages.map((m) => ({
          text: m.text,
          footer: null,
          groups: m.reply_markup
            ? [
                {
                  kind: "keys",
                  title: null,
                  rows: m.reply_markup.inline_keyboard.map((row) =>
                    row.map((k) => ({ title: k.text, description: null })),
                  ),
                },
              ]
            : [],
        })),
      };
    case "apple":
      return {
        channel: "apple",
        omitted: form.omitted,
        bubbles: form.messages.map((m) =>
          m.type === "text"
            ? { text: m.body, footer: null, groups: [] }
            : {
                text: m.receivedMessage.title,
                footer: m.receivedMessage.subtitle,
                groups: m.listPicker.sections.map((s) => ({
                  kind: "items" as const,
                  title: s.title,
                  rows: single(
                    s.items.map((it) => ({ title: it.title, description: it.subtitle ?? null })),
                  ),
                })),
              },
        ),
      };
    case "email": {
      const words = CHANNEL_COPY[channelLocale(locale)].email;
      return {
        channel: "email",
        subject: words.subject,
        preheader: words.preheader,
        email: form.email,
        omitted: form.omitted,
      };
    }
  }
}
