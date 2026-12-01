import { CHANNEL_COPY, CHANNEL_LOCALES, EMAIL_LIMITS, channelFormTexts } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { AssistantBlockWire } from "../../modules/chat/functions/blocks.function";
import {
  channelFallback,
  emailLines,
  heldReasons,
  modelWords,
  replyTarget,
} from "../../modules/ai_consent/functions/channels/fallback";

/*
 * Channel fallback (ACA-2731): the server's checks around the channel kit, the email through the
 * brand email kit, and reply ids back to the stored answer. Pure (no Encore): the email renders
 * in memory.
 */

const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });

// The wire blocks exactly as `resolveBlocks` sends them: the kit reads them with no mapping.
const blocks: AssistantBlockWire[] = [
  { kind: "kpi", label: "Overdue", money: aed(135_000), unit: "money" },
  {
    kind: "record_list",
    title: "Overdue invoices",
    items: [
      { kind: "invoice", id: "inv_1", label: "INV-0142", sub: "12 days" },
      { kind: "athlete", id: "ath_1", label: "Maya Al Noor", sub: "U12 Girls", at: "2014-03-02" },
    ],
  },
  {
    kind: "action",
    action: { kind: "pay_invoice", invoiceId: "inv_1", number: "INV-0142", amountDue: aed(45_000) },
  },
  {
    kind: "message_draft",
    draft: {
      title: "Rain today",
      body: "Training moves indoors at 5pm.",
      audience: ["guardian"],
      channels: ["push"],
    },
  },
  { kind: "source", items: [{ kind: "tool", id: "overdue_invoices", label: "overdue_invoices" }] },
];
const answer = { text: "Two invoices are overdue. Maya's is the oldest.", blocks };

describe("heldReasons", () => {
  it("lets an answer through when the model's words carry no contact detail or special term", () => {
    expect(heldReasons(answer)).toEqual([]);
  });

  it("holds an answer whose words carry a phone number or an email address", () => {
    expect(heldReasons({ text: "Call the coach on +971 50 123 4567.", blocks: [] })).toEqual([
      "contact_details",
    ]);
    expect(heldReasons({ text: "Write to coach@example.com", blocks: [] })).toEqual([
      "contact_details",
    ]);
  });

  it("holds an answer whose words carry a medical or safeguarding term, in a label too", () => {
    expect(heldReasons({ text: "Maya missed training after her concussion.", blocks: [] })).toEqual(
      ["special_category"],
    );
    expect(
      heldReasons({ text: "Here you go.", blocks: [{ kind: "kpi", label: "Injuries", value: 2 }] }),
    ).toEqual(["special_category"]);
  });

  it("checks only the model's words, never the server's values (an invoice number, a date)", () => {
    expect(modelWords(answer)).toBe(
      "Two invoices are overdue. Maya's is the oldest.\nOverdue\nOverdue invoices",
    );
    const dated = {
      text: "Here are the invoices.",
      blocks: [
        {
          kind: "record_list",
          title: "Invoices",
          items: [{ kind: "invoice", id: "inv_9", label: "INV-2026-000123", at: "2026-11-29" }],
        },
      ],
    };
    expect(heldReasons(dated)).toEqual([]);
  });
});

describe("channelFallback", () => {
  it("sends each channel its plain form, a child by first name, no draft", async () => {
    for (const channel of ["whatsapp", "telegram", "apple"] as const) {
      const f = await channelFallback(channel, answer, { locale: "en", timeZone: "Asia/Dubai" });
      expect(f.channel).toBe(channel);
      expect(f.held).toEqual([]);
      expect(f.omitted).toBe(1);
      if (f.channel === "email") throw new Error("not email");
      const text = channelFormTexts(f).join("\n");
      expect(text, channel).toContain("Maya");
      expect(text, channel).not.toContain("Al Noor");
      expect(text, channel).not.toContain("U12 Girls");
      expect(text, channel).not.toContain("indoors");
      expect(text, channel).toContain("Open Academorix to see the rest of this answer.");
      expect(JSON.stringify(f), channel).not.toMatch(/inv_1|ath_1/);
    }
  });

  it("sends the held line instead, whatever the channel, when the checks hold the answer", async () => {
    const risky = { text: "Text Maya's mum on 050 123 4567.", blocks };
    for (const channel of ["whatsapp", "telegram", "apple"] as const) {
      const f = await channelFallback(channel, risky, { locale: "ar" });
      expect(f.held).toEqual(["contact_details"]);
      if (f.channel === "email") throw new Error("not email");
      const text = channelFormTexts(f).join("\n");
      expect(text, channel).toContain(CHANNEL_COPY.ar.held);
      expect(text, channel).not.toContain("123");
      expect(text, channel).not.toContain("Maya");
    }
    const mail = await channelFallback("email", risky, {
      locale: "ar",
      openUrl: "https://x.example/a",
    });
    if (mail.channel !== "email") throw new Error("email");
    expect(mail.email.html).toContain(CHANNEL_COPY.ar.held);
    expect(mail.email.html).not.toContain("123 4567");
    expect(mail.email.text).not.toContain("Maya");
  });

  it("renders the email through the brand email kit, in the reader's language", async () => {
    const f = await channelFallback("email", answer, {
      locale: "ar-AE",
      timeZone: "Asia/Dubai",
      academy: { name: "Elite Sports Academy" },
      openUrl: "https://console.academorix.example/assistant?thread=t1",
      replyUrl: (id) => `https://console.academorix.example/assistant/reply?r=${id}`,
      preferencesUrl: "https://console.academorix.example/settings/notifications",
    });
    if (f.channel !== "email") throw new Error("email");
    expect(f.email.subject).toBe(emailLines("ar").subject);
    expect(f.email.html).toContain('lang="ar"');
    expect(f.email.html).toContain('dir="rtl"');
    expect(f.email.html).toContain("Elite Sports Academy");
    expect(f.email.html).toContain("Maya");
    expect(f.email.html).not.toContain("Al Noor");
    expect(f.email.html).not.toContain("Training moves indoors");
    expect(f.email.html).toContain("assistant/reply?r=ax.b2");
    expect(f.email.html).toContain("assistant?thread=t1");
    expect(f.email.text).toContain(CHANNEL_COPY.ar.footer);
  });

  it("leaves a next step out of the email when it has no link", async () => {
    const f = await channelFallback("email", answer, { locale: "en", replyUrl: () => null });
    if (f.channel !== "email") throw new Error("email");
    expect(f.email.html).not.toContain("assistant/reply");
    expect(f.email.html).not.toContain(">Pay ");
  });

  it("keeps the email's subject and preheader inside the limits, never naming anyone", () => {
    for (const l of CHANNEL_LOCALES) {
      const { subject, preheader } = emailLines(l);
      // The console previews the email with the kit's words: they are the template's, word for word.
      expect({ subject, preheader }, l).toEqual(CHANNEL_COPY[l].email);
      expect(subject.length, l).toBeLessThanOrEqual(EMAIL_LIMITS.subject);
      expect(preheader.length, l).toBeLessThanOrEqual(EMAIL_LIMITS.preheader);
      expect(`${subject} ${preheader}`, l).not.toContain("Maya");
    }
  });
});

describe("replyTarget", () => {
  it("maps a reply id back to the stored answer's block and record", () => {
    expect(replyTarget(answer, "ax.b2")).toEqual({ block: blocks[2], item: null });
    expect(replyTarget(answer, "ax.b1.1")).toEqual({
      block: blocks[1],
      item: {
        kind: "athlete",
        id: "ath_1",
        label: "Maya Al Noor",
        sub: "U12 Girls",
        at: "2014-03-02",
      },
    });
  });

  it("answers null for anything that isn't one of the answer's own reply ids", () => {
    for (const id of ["ax.b9", "ax.b1.7", "ax.b1", "ax.b2.0", "ax.b0", "inv_1", "", "ax.b1.1x"])
      expect(replyTarget(answer, id), id).toBeNull();
  });
});
