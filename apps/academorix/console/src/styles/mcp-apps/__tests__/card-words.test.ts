import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { McpCardFigure } from "@academorix/domain/ai-mcp-cards";

import { cardI18n, changeText, formatCell, labelText } from "../card-words";

/* ACA-2727: the card's words in the host's language, numbers and dates in its conventions. */

const CATALOGUES = {
  en: {
    "ai.mcpCard.label.arrears": "Arrears",
    "ai.mcpCard.reason.possible_duplicate": "Possible duplicate",
    "ai.mcpCard.reason.differs_from_plan_price": "Differs from the plan price",
    "ai.mcpCard.changeUp": "Up {count, plural, one {# point} other {# points}}",
    "ai.mcpCard.changeDown": "Down {count, plural, one {# point} other {# points}}",
    "ai.mcpCard.changeFlat": "No change",
  },
  ar: { "ai.mcpCard.label.arrears": "المتأخرات" },
};

describe("the card's language", () => {
  it("matches the host's locale to ours, right-to-left for Arabic, English otherwise", () => {
    const ar = cardI18n("ar-AE", null, CATALOGUES);
    assert.equal(ar.locale, "ar");
    assert.equal(ar.dir, "rtl");
    assert.equal(labelText(ar, "arrears"), "المتأخرات");
    const xx = cardI18n("xx-YY", null, CATALOGUES);
    assert.equal(xx.locale, "en");
    assert.equal(xx.dir, "ltr");
    assert.equal(cardI18n(null, null, CATALOGUES).locale, "en");
  });

  it("falls back to the English words for a key a language lacks", () => {
    const ar = cardI18n("ar", null, CATALOGUES);
    assert.equal(ar.t("ai.mcpCard.changeFlat"), "No change");
  });
});

describe("values", () => {
  const en = cardI18n("en", "UTC", CATALOGUES);

  it("writes preformatted text as it came, and numbers and percents in the locale", () => {
    assert.equal(formatCell(en, "AED 1,250.00", "text"), "AED 1,250.00");
    assert.equal(formatCell(en, 1250, "number"), "1,250");
    assert.equal(formatCell(en, 87, "percent"), "87%");
    assert.equal(formatCell(en, null, "number"), "");
  });

  it("writes a calendar day on that day whatever the time zone", () => {
    const la = cardI18n("en", "America/Los_Angeles", CATALOGUES);
    assert.match(formatCell(la, "2026-11-20", "date"), /20/);
  });

  it("writes the reasons in words", () => {
    assert.equal(
      formatCell(en, "differs_from_plan_price,possible_duplicate", "reasons"),
      "Differs from the plan price and Possible duplicate",
    );
  });

  it("says a change in points with its direction", () => {
    const f: McpCardFigure = { label: "attendanceRate", value: 87, format: "percent" };
    assert.equal(changeText(en, { ...f, changePoints: 3 }), "Up 3 points");
    assert.equal(changeText(en, { ...f, changePoints: -1 }), "Down 1 point");
    assert.equal(changeText(en, { ...f, changePoints: 0 }), "No change");
    assert.equal(changeText(en, f), null);
  });
});
