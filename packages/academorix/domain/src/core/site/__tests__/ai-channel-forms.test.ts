import { describe, expect, it } from "vitest";

import { formatMoney } from "../../billing/billing";

import {
  AI_CHANNEL_FORM_KINDS,
  APPLE_LIMITS,
  CHANNEL_COPY,
  CHANNEL_LOCALES,
  EMAIL_LIMITS,
  TELEGRAM_LIMITS,
  WHATSAPP_LIMITS,
  channelAnswerParts,
  channelForm,
  channelFormTexts,
  channelHeldAnswer,
  channelLocale,
  channelReplyId,
  fitChannelText,
  minimiseChannelItem,
  parseChannelReplyId,
  splitChannelText,
  type AppleMessage,
  type ChannelAnswer,
  type ChannelBlock,
  type ChannelForm,
  type TelegramMessage,
  type WhatsAppMessage,
} from "../ai-channel-forms";

/* The plain channel form of every answer part (ACA-2731; ui.md "Channel previews"). */

const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });
/** Intl's own spacing (a no-break space after the currency code). */
const money = (amountMinor: number) => formatMoney(aed(amountMinor), "en-u-nu-latn");
const PAY = `Pay ${money(45_000)}`;

const answer: ChannelAnswer = {
  text: "Three invoices are **overdue** this week.\n\nMaya's family has the largest amount due.",
  blocks: [
    { kind: "sample" },
    { kind: "processed_in", processedIn: "eu" },
    { kind: "kpi", label: "Overdue", money: aed(135_000), unit: "money" },
    { kind: "kpi", label: "Attendance", value: 88, unit: "percent", delta: -3 },
    {
      kind: "trend",
      label: "Sessions",
      series: [
        { x: "Sep", y: 12 },
        { x: "Oct", y: 15 },
        { x: "Nov", y: 18 },
      ],
    },
    {
      kind: "record_list",
      title: "Overdue invoices",
      items: [
        { kind: "invoice", id: "inv_1", label: "INV-0142", sub: "AED 450.00 · 12 days" },
        {
          kind: "athlete",
          id: "ath_1",
          label: "Maya Al Noor",
          sub: "Born 2014-03-02 · +971 50 123 4567",
          at: "2026-11-20T15:00:00Z",
        },
      ],
    },
    {
      kind: "timeline",
      title: "This week",
      items: [{ kind: "session", id: "ses_1", label: "U12 training", at: "2026-11-30T14:00:00Z" }],
    },
    {
      kind: "action",
      action: { kind: "pay_invoice", number: "INV-0142", amountDue: aed(45_000) },
    },
    {
      kind: "action",
      action: {
        kind: "open_record",
        record: { kind: "athlete", id: "ath_1", label: "Maya Al Noor" },
      },
    },
    { kind: "guide" },
    { kind: "message_draft" },
    {
      kind: "source",
      items: [
        { kind: "tool", id: "overdue_invoices", label: "overdue_invoices" },
        { kind: "tool", id: "attendance_summary", label: "attendance_summary" },
      ],
    },
  ],
};

const whatsapp = (a: ChannelAnswer, locale = "en"): WhatsAppMessage[] => {
  const f = channelForm("whatsapp", a, { locale, timeZone: "Asia/Dubai" });
  return f.channel === "whatsapp" ? f.messages : [];
};
const telegram = (a: ChannelAnswer, locale = "en"): TelegramMessage[] => {
  const f = channelForm("telegram", a, { locale, timeZone: "Asia/Dubai" });
  return f.channel === "telegram" ? f.messages : [];
};
const apple = (a: ChannelAnswer, locale = "en"): AppleMessage[] => {
  const f = channelForm("apple", a, { locale, timeZone: "Asia/Dubai" });
  return f.channel === "apple" ? f.messages : [];
};
const all = (a: ChannelAnswer, locale = "en"): ChannelForm[] =>
  AI_CHANNEL_FORM_KINDS.map((c) => channelForm(c, a, { locale, timeZone: "Asia/Dubai" }));

/** Every limit a channel form must keep, as [what, length, max] when broken. */
function brokenLimits(form: ChannelForm): string[] {
  const out: string[] = [];
  const check = (what: string, s: string, max: number) => {
    if (s.length > max) out.push(`${what}: ${s.length} > ${max}`);
    if (!s.trim()) out.push(`${what}: empty`);
  };
  if (form.channel === "whatsapp") {
    const W = WHATSAPP_LIMITS;
    for (const m of form.messages) {
      if (m.type === "text") {
        check("text", m.text.body, W.text);
        continue;
      }
      const i = m.interactive;
      check("body", i.body.text, W.body);
      check("footer", i.footer.text, W.footer);
      if (i.type === "button") {
        if (i.action.buttons.length > W.buttons) out.push("too many buttons");
        for (const b of i.action.buttons) {
          check("button", b.reply.title, W.buttonTitle);
          check("button id", b.reply.id, W.replyId);
        }
      } else {
        check("list button", i.action.button, W.listButton);
        if (i.action.sections.length > W.sections) out.push("too many sections");
        const rows = i.action.sections.flatMap((s) => s.rows);
        if (rows.length > W.rows) out.push(`too many rows: ${rows.length}`);
        for (const s of i.action.sections) check("section", s.title, W.sectionTitle);
        for (const r of rows) {
          check("row", r.title, W.rowTitle);
          check("row id", r.id, W.replyId);
          if (r.description !== undefined)
            check("row description", r.description, W.rowDescription);
        }
      }
    }
  }
  if (form.channel === "telegram") {
    const T = TELEGRAM_LIMITS;
    for (const m of form.messages) {
      check("text", m.text, T.text);
      const keys = m.reply_markup?.inline_keyboard.flat() ?? [];
      if (keys.length > T.buttons) out.push("too many keys");
      for (const k of keys) {
        check("key", k.text, T.buttonText);
        if (new TextEncoder().encode(k.callback_data).length > T.callbackData)
          out.push(`callback_data over ${T.callbackData} bytes`);
      }
    }
  }
  if (form.channel === "apple") {
    const A = APPLE_LIMITS;
    for (const m of form.messages) {
      if (m.type === "text") {
        check("text", m.body, A.text);
        continue;
      }
      check("received title", m.receivedMessage.title, A.title);
      check("received subtitle", m.receivedMessage.subtitle, A.subtitle);
      check("reply title", m.replyMessage.title, A.title);
      if (m.listPicker.sections.length > A.sections) out.push("too many sections");
      for (const s of m.listPicker.sections) {
        check("section", s.title, A.title);
        if (s.items.length > A.items) out.push("too many items");
        for (const item of s.items) {
          check("item", item.title, A.itemTitle);
          if (item.subtitle !== undefined) check("item subtitle", item.subtitle, A.itemSubtitle);
        }
      }
    }
  }
  return out;
}

describe("channelLocale", () => {
  it("maps a tag to a language the kit writes in, English otherwise", () => {
    expect(channelLocale("ar-AE")).toBe("ar");
    expect(channelLocale("ru")).toBe("ru");
    expect(channelLocale("zh-CN")).toBe("zh-Hans");
    expect(channelLocale("pt-PT")).toBe("pt-BR");
    expect(channelLocale("tl")).toBe("fil");
    expect(channelLocale("fil-PH")).toBe("fil");
    expect(channelLocale("frx")).toBe("en");
    expect(channelLocale("xx")).toBe("en");
    expect(channelLocale(null)).toBe("en");
  });

  it("writes every word in all fifteen languages, none falling back to English", () => {
    for (const l of CHANNEL_LOCALES) {
      const c = CHANNEL_COPY[l];
      expect(c.footer.length, l).toBeGreaterThan(3);
      expect(channelHeldAnswer(l)).toEqual({ text: c.held, blocks: [] });
      expect(c.email.subject.length, l).toBeLessThanOrEqual(EMAIL_LIMITS.subject);
      expect(c.email.preheader.length, l).toBeLessThanOrEqual(EMAIL_LIMITS.preheader);
    }
    for (const l of CHANNEL_LOCALES.filter((x) => x !== "en")) {
      const c = CHANNEL_COPY[l];
      expect(c.openApp, l).not.toBe(CHANNEL_COPY.en.openApp);
      expect(c.held, l).not.toBe(CHANNEL_COPY.en.held);
      expect(c.nextSteps, l).not.toBe(CHANNEL_COPY.en.nextSteps);
      expect(c.email.subject, l).not.toBe(CHANNEL_COPY.en.email.subject);
    }
  });
});

describe("each part has a channel form", () => {
  it("WhatsApp: the text, a list message with the records, then up to 3 reply buttons", () => {
    const m = whatsapp(answer);
    expect(m.map((x) => (x.type === "text" ? "text" : x.interactive.type))).toEqual([
      "list",
      "button",
    ]);
    const [list, buttons] = m;
    if (list?.type !== "interactive" || list.interactive.type !== "list") throw new Error("list");
    expect(list.interactive.body.text).toContain("Sample result");
    expect(list.interactive.body.text).toContain("Analysed on secure servers in the EU");
    expect(list.interactive.body.text).toContain("Three invoices are *overdue* this week.");
    expect(list.interactive.body.text).toContain(`Overdue: ${money(135_000)}`);
    expect(list.interactive.body.text).toContain("Attendance: 88% (−3%)");
    expect(list.interactive.body.text).toContain("Sessions: 12 (Sep) to 18 (Nov)");
    expect(list.interactive.body.text).toContain("Open Academorix to see the rest of this answer.");
    expect(list.interactive.body.text).toContain("Sources: 2");
    expect(list.interactive.action.sections.map((s) => s.title)).toEqual([
      "Overdue invoices",
      "This week",
    ]);
    expect(list.interactive.action.sections[0]?.rows[0]).toEqual({
      id: "ax.b5.0",
      title: "INV-0142",
      description: "AED 450.00 · 12 days",
    });
    if (buttons?.type !== "interactive" || buttons.interactive.type !== "button")
      throw new Error("buttons");
    expect(buttons.interactive.action.buttons).toEqual([
      { type: "reply", reply: { id: "ax.b7", title: PAY } },
      { type: "reply", reply: { id: "ax.b8", title: "Open Maya" } },
    ]);
    expect(buttons.interactive.footer.text).toBe("Written by Academorix AI");
  });

  it("WhatsApp: a text-only answer is a text message, buttons alone carry the text", () => {
    expect(whatsapp({ text: "Two sessions today.", blocks: [] })).toEqual([
      { type: "text", text: { body: "Two sessions today." } },
    ]);
    const only = whatsapp({
      text: "One invoice is due.",
      blocks: [answer.blocks[7] ?? { kind: "x" }],
    });
    expect(only).toHaveLength(1);
    const [b] = only;
    if (b?.type !== "interactive" || b.interactive.type !== "button") throw new Error("button");
    expect(b.interactive.body.text).toBe("One invoice is due.");
  });

  it("WhatsApp: more than 3 next steps become a list section, never a fourth button", () => {
    const open = (n: number): ChannelBlock => ({
      kind: "action",
      action: { kind: "open_record", record: { kind: "team", id: `tm_${n}`, label: `Team ${n}` } },
    });
    const m = whatsapp({ text: "Your teams.", blocks: [open(1), open(2), open(3), open(4)] });
    expect(m).toHaveLength(1);
    const [list] = m;
    if (list?.type !== "interactive" || list.interactive.type !== "list") throw new Error("list");
    expect(list.interactive.action.sections).toEqual([
      {
        title: "Next steps",
        rows: [
          { id: "ax.b0", title: "Open Team 1" },
          { id: "ax.b1", title: "Open Team 2" },
          { id: "ax.b2", title: "Open Team 3" },
          { id: "ax.b3", title: "Open Team 4" },
        ],
      },
    ]);
  });

  it("WhatsApp: a list holds at most 10 rows in all; the rest is counted in the text", () => {
    const list = (n: number): ChannelBlock => ({
      kind: "record_list",
      title: `List ${n}`,
      items: Array.from({ length: 8 }, (_, j) => ({
        kind: "team",
        id: `tm_${n}_${j}`,
        label: `Team ${n}.${j}`,
      })),
    });
    const m = whatsapp({ text: "Teams.", blocks: [list(1), list(2), list(3)] });
    const [msg] = m;
    if (msg?.type !== "interactive" || msg.interactive.type !== "list") throw new Error("list");
    expect(msg.interactive.action.sections.flatMap((s) => s.rows)).toHaveLength(10);
    expect(msg.interactive.body.text).toContain("More in Academorix: 14");
  });

  it("Telegram: the text with the records, an inline keyboard of next steps and records", () => {
    const [msg, ...rest] = telegram(answer);
    expect(rest).toEqual([]);
    expect(msg?.text).toContain("Three invoices are overdue this week.");
    expect(msg?.text).not.toContain("**");
    expect(msg?.text).toContain("Overdue invoices\n1. INV-0142 · AED 450.00 · 12 days\n2. Maya");
    expect(msg?.text.endsWith("Written by Academorix AI")).toBe(true);
    expect(msg?.reply_markup?.inline_keyboard).toEqual([
      [{ text: PAY, callback_data: "ax.b7" }],
      [{ text: "Open Maya", callback_data: "ax.b8" }],
      [
        { text: "INV-0142", callback_data: "ax.b5.0" },
        { text: "Maya", callback_data: "ax.b5.1" },
      ],
      [{ text: "U12 training", callback_data: "ax.b6.0" }],
    ]);
  });

  it("Apple: the text, then a list picker with the records and the next steps", () => {
    const m = apple(answer);
    expect(m.map((x) => x.type)).toEqual(["text", "listPicker"]);
    const picker = m[1];
    if (picker?.type !== "listPicker") throw new Error("picker");
    expect(picker.receivedMessage).toEqual({
      title: "Overdue invoices",
      subtitle: "Choose one",
      style: "icon",
    });
    expect(picker.replyMessage).toEqual({ title: "Your choice", style: "icon" });
    expect(picker.listPicker.sections.map((s) => [s.title, s.order, s.items.length])).toEqual([
      ["Overdue invoices", 0, 2],
      ["This week", 1, 1],
      ["Next steps", 2, 2],
    ]);
    expect(picker.listPicker.sections[2]?.items[0]).toEqual({
      identifier: "ax.b7",
      title: PAY,
      order: 0,
      style: "icon",
    });
  });

  it("email: the model the brand email kit renders, in paragraphs, facts, lists and steps", () => {
    const f = channelForm("email", answer, { locale: "en", timeZone: "Asia/Dubai" });
    if (f.channel !== "email") throw new Error("email");
    expect(f.email.paragraphs).toEqual([
      "Three invoices are overdue this week.",
      "Maya's family has the largest amount due.",
    ]);
    expect(f.email.notices).toEqual(["Sample result", "Analysed on secure servers in the EU"]);
    expect(f.email.facts.map((x) => x.label)).toEqual(["Overdue", "Attendance", "Sessions"]);
    expect(f.email.lists.map((l) => l.title)).toEqual(["Overdue invoices", "This week"]);
    expect(f.email.lists[1]?.rows[0]?.description).toMatch(/^Nov 30, 2026, 6:00\sPM$/u);
    expect(f.email.actions).toEqual([
      { id: "ax.b7", label: PAY },
      { id: "ax.b8", label: "Open Maya" },
    ]);
    expect(f.email.closing).toEqual([
      "Open Academorix to see the rest of this answer.",
      "Sources: 2",
      "Written by Academorix AI",
    ]);
    expect(f.omitted).toBe(2);
  });
});

describe("minimised names", () => {
  it("a person is named by first name only, with no detail line or time, in every channel", () => {
    for (const form of all(answer)) {
      const text = channelFormTexts(form).join("\n");
      expect(text, form.channel).toContain("Maya");
      expect(text, form.channel).not.toContain("Al Noor");
      expect(text, form.channel).not.toContain("2014");
      expect(text, form.channel).not.toContain("+971");
      expect(text, form.channel).not.toContain("Nov 20");
    }
  });

  it("minimiseChannelItem keeps other records whole", () => {
    expect(
      minimiseChannelItem({ kind: "child", id: "c", label: " Zayd  Haddad ", sub: "9" }),
    ).toEqual({ kind: "child", id: "c", label: "Zayd" });
    const team = { kind: "team", id: "t", label: "U12 Girls", sub: "Football" };
    expect(minimiseChannelItem(team)).toBe(team);
  });

  it("a guide or a message draft never reaches a channel", () => {
    const draft: ChannelAnswer = {
      text: "Here is a draft.",
      blocks: [
        {
          kind: "message_draft",
          title: "Rain today",
          label: "Training moves indoors at 5pm",
        },
        { kind: "guide", title: "How to add a team" },
      ],
    };
    for (const form of all(draft)) {
      const text = channelFormTexts(form).join("\n");
      expect(text, form.channel).not.toContain("Rain today");
      expect(text, form.channel).not.toContain("indoors");
      expect(text, form.channel).not.toContain("add a team");
      expect(text, form.channel).toContain("Open Academorix to see the rest of this answer.");
    }
  });
});

describe("character limits", () => {
  const long = (n: number, unit = "word ") => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
  const huge: ChannelAnswer = {
    text: `${long(5000)}\n\n${long(4000, "مرحبا ")}\n\n${long(3000, "⚽️👍🏽 ")}`,
    blocks: [
      { kind: "kpi", label: long(40), value: 123456.789, unit: "count" },
      {
        kind: "record_list",
        title: long(60),
        items: Array.from({ length: 8 }, (_, j) => ({
          kind: "team",
          id: `tm_${j}`,
          label: `${long(80, "Ж")}${j}`,
          sub: long(200, "sub "),
          at: "2026-11-29",
        })),
      },
      {
        kind: "action",
        action: { kind: "open_record", record: { kind: "team", id: "tm_x", label: long(90) } },
      },
      {
        kind: "action",
        action: { kind: "pay_invoice", number: "INV-1", amountDue: aed(999_999_999) },
      },
    ],
  };

  for (const locale of CHANNEL_LOCALES)
    it(`every form stays inside its provider's limits (${locale})`, () => {
      for (const form of all(huge, locale)) expect(brokenLimits(form), form.channel).toEqual([]);
      for (const form of all(answer, locale)) expect(brokenLimits(form), form.channel).toEqual([]);
    });

  it("a long text is split into more messages, never cut", () => {
    const wa = whatsapp(huge);
    const textParts = wa.flatMap((m) => (m.type === "text" ? [m.text.body] : []));
    expect(textParts.length).toBeGreaterThan(2);
    expect(textParts.join(" ").replace(/\s+/g, " ")).toContain(long(5000).trim().slice(-30));
    const tg = telegram(huge);
    expect(tg.length).toBeGreaterThan(2);
    expect(tg.slice(0, -1).every((m) => m.reply_markup === undefined)).toBe(true);
    expect(tg.at(-1)?.reply_markup?.inline_keyboard.length).toBeGreaterThan(0);
  });

  it("fitChannelText cuts on a whole character with an ellipsis", () => {
    expect(fitChannelText("  Pay   now ", 20)).toBe("Pay now");
    expect(fitChannelText("Open the U12 Girls football team", 20)).toBe("Open the U12 Girls…");
    const emoji = fitChannelText("👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽", 9);
    expect(emoji).toBe("👍🏽👍🏽…");
    expect(emoji.length).toBeLessThanOrEqual(9);
    expect(fitChannelText("مرحبا بكم في الأكاديمية", 10)).toBe("مرحبا بكم…");
  });

  it("splitChannelText splits at blank lines, then lines, then spaces, then characters", () => {
    expect(splitChannelText("aaaa\n\nbbbb", 6)).toEqual(["aaaa", "bbbb"]);
    expect(splitChannelText("aaaa\nbbbb", 6)).toEqual(["aaaa", "bbbb"]);
    expect(splitChannelText("aaaa bbbb", 6)).toEqual(["aaaa", "bbbb"]);
    expect(splitChannelText("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
    expect(splitChannelText("👍🏽👍🏽👍🏽", 5)).toEqual(["👍🏽", "👍🏽", "👍🏽"]);
    expect(splitChannelText("short", 4096)).toEqual(["short"]);
  });
});

describe("numbers and reply ids", () => {
  it("money and numbers keep Latin digits in every language", () => {
    for (const locale of CHANNEL_LOCALES)
      for (const form of all(answer, locale)) {
        const text = channelFormTexts(form).join("\n");
        expect(text, `${locale} ${form.channel}`).not.toMatch(/[٠-٩۰-۹०-९০-৯]/);
      }
    const ar = channelAnswerParts(answer, { locale: "ar" });
    expect(ar.facts[0]?.value).toMatch(/1,350\.00/);
    expect(ar.notices).toEqual(["نتيجة تجريبية", "تم التحليل على خوادم آمنة في الاتحاد الأوروبي"]);
  });

  it("a reply id names a block and a record, never a record id, and reads back", () => {
    expect(channelReplyId(7)).toBe("ax.b7");
    expect(channelReplyId(5, 1)).toBe("ax.b5.1");
    expect(parseChannelReplyId("ax.b5.1")).toEqual({ block: 5, item: 1 });
    expect(parseChannelReplyId("ax.b7")).toEqual({ block: 7, item: null });
    expect(parseChannelReplyId("inv_1")).toBeNull();
    expect(parseChannelReplyId("ax.b5.1; drop")).toBeNull();
    for (const form of all(answer))
      expect(JSON.stringify(form), form.channel).not.toMatch(/"(inv_1|ath_1|ses_1)"/);
  });

  it("a kpi without a value, an action it can't build or an empty list stays in the app", () => {
    const p = channelAnswerParts({
      text: "",
      blocks: [
        { kind: "kpi", label: "Nothing" },
        { kind: "action", action: { kind: "pay_invoice" } },
        { kind: "record_list", title: "Empty", items: [] },
        { kind: "trend", label: "Flat", series: [] },
      ],
    });
    expect(p).toMatchObject({ facts: [], actions: [], lists: [], omitted: 4 });
  });
});
