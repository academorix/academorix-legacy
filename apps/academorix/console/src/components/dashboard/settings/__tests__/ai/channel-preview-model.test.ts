import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHANNEL_COPY, WHATSAPP_LIMITS } from "@academorix/domain";

import {
  channelPreview,
  previewChannels,
  sampleAnswer,
  type ChannelPreview,
} from "../../ai/channel-preview-model";

/* Settings → AI, the channel preview (ACA-2731): drawn from the same kit the server sends with. */

const words = {
  text: "Three invoices are overdue this week. The oldest is **12 days** late.",
  overdue: "Overdue",
  attendance: "Attendance",
  listTitle: "Overdue invoices",
  child: "Maya Al Noor",
  team: "U12 Girls",
  squad: "Swim Squad",
};
const answer = sampleAnswer(words);

/** Every line the preview draws. */
function drawn(p: ChannelPreview): string {
  if (p.channel === "email") {
    const e = p.email;
    return [
      p.subject,
      p.preheader,
      ...e.notices,
      ...e.paragraphs,
      ...e.facts.flatMap((f) => [f.label, f.value]),
      ...e.lists.flatMap((l) => [
        l.title,
        ...l.rows.flatMap((r) => [r.title, r.description ?? ""]),
      ]),
      ...e.actions.map((a) => a.label),
      ...e.closing,
    ].join("\n");
  }
  return p.bubbles
    .flatMap((b) => [
      b.text,
      b.footer ?? "",
      ...b.groups.flatMap((g) => [
        g.title ?? "",
        ...g.rows.flat().flatMap((e) => [e.title, e.description ?? ""]),
      ]),
    ])
    .join("\n");
}

describe("previewChannels", () => {
  it("lists only the channels whose flag is on, in the kit's order", () => {
    assert.deepEqual(
      previewChannels({ whatsapp: false, telegram: true, apple: false, email: true }),
      ["telegram", "email"],
    );
    assert.deepEqual(
      previewChannels({ whatsapp: true, telegram: true, apple: true, email: true }),
      ["whatsapp", "telegram", "apple", "email"],
    );
    assert.deepEqual(
      previewChannels({ whatsapp: false, telegram: false, apple: false, email: false }),
      [],
    );
  });
});

describe("channelPreview", () => {
  it("WhatsApp: the text with a list message, then up to 3 reply buttons", () => {
    const p = channelPreview("whatsapp", answer, "en");
    if (p.channel === "email") return assert.fail("whatsapp");
    assert.equal(p.bubbles.length, 2);
    const [list, buttons] = p.bubbles;
    assert.ok(list?.text.includes("The oldest is *12 days* late."));
    assert.equal(list?.footer, CHANNEL_COPY.en.footer);
    assert.deepEqual(
      list?.groups.map((g) => [g.kind, g.title]),
      [
        ["buttons", null],
        ["rows", "Overdue invoices"],
      ],
    );
    const pressable = buttons?.groups[0]?.rows.flat() ?? [];
    assert.ok(pressable.length <= WHATSAPP_LIMITS.buttons);
    assert.equal(pressable.length, 2);
    assert.ok(pressable[0]?.title.startsWith("Pay AED"));
    assert.equal(pressable[1]?.title, "Open U12 Girls");
    assert.equal(p.omitted, 1);
  });

  it("Telegram: one message with a keyboard; Apple: the text and a list picker", () => {
    const tg = channelPreview("telegram", answer, "en");
    if (tg.channel === "email") return assert.fail("telegram");
    assert.equal(tg.bubbles.length, 1);
    assert.equal(tg.bubbles[0]?.groups[0]?.kind, "keys");
    assert.ok((tg.bubbles[0]?.groups[0]?.rows ?? []).every((row) => row.length <= 2));

    const ap = channelPreview("apple", answer, "en");
    if (ap.channel === "email") return assert.fail("apple");
    assert.equal(ap.bubbles.length, 2);
    assert.equal(ap.bubbles[1]?.text, "Overdue invoices");
    assert.equal(ap.bubbles[1]?.footer, CHANNEL_COPY.en.choose);
    assert.deepEqual(
      ap.bubbles[1]?.groups.map((g) => g.title),
      ["Overdue invoices", CHANNEL_COPY.en.nextSteps],
    );
  });

  it("email: the kit's subject and preheader above the message", () => {
    const p = channelPreview("email", answer, "ar");
    if (p.channel !== "email") return assert.fail("email");
    assert.equal(p.subject, CHANNEL_COPY.ar.email.subject);
    assert.equal(p.preheader, CHANNEL_COPY.ar.email.preheader);
    assert.deepEqual(p.email.closing, [
      CHANNEL_COPY.ar.openApp,
      CHANNEL_COPY.ar.sources(2),
      CHANNEL_COPY.ar.footer,
    ]);
  });

  it("names the sample's child by first name only and never shows the draft, in every channel", () => {
    for (const channel of ["whatsapp", "telegram", "apple", "email"] as const) {
      const text = drawn(channelPreview(channel, answer, "en"));
      assert.ok(text.includes("Maya"), channel);
      assert.ok(!text.includes("Al Noor"), channel);
      assert.ok(text.includes(CHANNEL_COPY.en.openApp), channel);
    }
  });

  it("speaks the console's language with Latin digits", () => {
    const text = drawn(channelPreview("whatsapp", answer, "ar-AE"));
    assert.ok(text.includes(CHANNEL_COPY.ar.footer));
    assert.ok(!/[٠-٩]/.test(text));
  });
});
