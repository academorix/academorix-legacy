/**
 * The automatic reply's words (ACA-2908): written in all fifteen languages, so none reads English by
 * fallback; generic (no name, number or link); a regional tag reads its language. Pure (no Encore).
 */
import { EMAIL_LOCALES } from "@academorix/emails";
import { describe, expect, it } from "vitest";

import { inboundAutoReplyText } from "../functions/text-copy.function";

const english = inboundAutoReplyText("en");

describe("inboundAutoReplyText", () => {
  it("every one of the fifteen languages has its own non-empty line", () => {
    for (const locale of EMAIL_LOCALES) expect(inboundAutoReplyText(locale).trim()).not.toBe("");
    for (const locale of EMAIL_LOCALES.filter((l) => l !== "en"))
      expect(inboundAutoReplyText(locale), locale).not.toBe(english);
  });

  it("no two languages share a line", () => {
    const lines = EMAIL_LOCALES.map((l) => inboundAutoReplyText(l));
    expect(new Set(lines).size).toBe(EMAIL_LOCALES.length);
  });

  it("the approved English, Arabic and Russian lines are unchanged", () => {
    expect(english).toBe(
      "This academy isn't receiving messages here right now. Please contact them directly.",
    );
    expect(inboundAutoReplyText("ar")).toBe(
      "هذه الأكاديمية لا تستقبل الرسائل هنا حاليًا. يُرجى التواصل معها مباشرةً.",
    );
    expect(inboundAutoReplyText("ru")).toBe(
      "Сейчас академия не принимает здесь сообщения. Пожалуйста, свяжитесь с ней напрямую.",
    );
  });

  it("is generic: no digits, links, @ or placeholders in any language", () => {
    for (const locale of EMAIL_LOCALES)
      expect(inboundAutoReplyText(locale), locale).not.toMatch(/[0-9{}@]|https?:|www\./);
  });

  it("a regional tag reads its language; unknown or missing reads English", () => {
    expect(inboundAutoReplyText("ar-SA")).toBe(inboundAutoReplyText("ar"));
    expect(inboundAutoReplyText("zh-CN")).toBe(inboundAutoReplyText("zh-Hans"));
    expect(inboundAutoReplyText("pt_BR")).toBe(inboundAutoReplyText("pt-BR"));
    expect(inboundAutoReplyText("tl")).toBe(inboundAutoReplyText("fil"));
    expect(inboundAutoReplyText("xx")).toBe(english);
    expect(inboundAutoReplyText(null)).toBe(english);
    expect(inboundAutoReplyText(undefined)).toBe(english);
  });
});
