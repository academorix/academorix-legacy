import { describe, expect, it } from "vitest";

import {
  setSiteText,
  siteDraftField,
  siteTextAt,
  siteTextsOf,
  siteWordDiff,
  unapprovedAiSections,
  withoutUnapprovedAiDrafts,
} from "../site-assistant";
import type { SiteDocumentV2, SiteSectionV2 } from "../site-v2";

const text: SiteSectionV2 = {
  id: "intro",
  kind: "text",
  title: { en: "Learn to swim" },
  body: { en: "Groups of six." },
};
const faq: SiteSectionV2 = {
  id: "faq",
  kind: "faq",
  items: [{ question: { en: "When?" }, answer: { en: "Daily" } }],
};
const doc = (sections: SiteSectionV2[]): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections }],
  seo: {},
});

describe("site assistant (pure)", () => {
  it("drafts only kinds with a prose field", () => {
    expect(siteDraftField("text")).toBe("body");
    expect(siteDraftField("hero")).toBe("subtitle");
    expect(siteDraftField("faq")).toBeNull();
  });

  it("lists a section's texts in reading order, items included", () => {
    expect(siteTextsOf(faq).map((t) => t.path)).toEqual(["items.0.question", "items.0.answer"]);
    expect(siteTextsOf(text).map((t) => t.path)).toEqual(["title", "body"]);
  });

  it("sets one language of one text and never adds structure", () => {
    const s = setSiteText(faq, "items.0.answer", "ar", "يوميًا");
    expect(siteTextAt(s, "items.0.answer", "ar")).toBe("يوميًا");
    expect(siteTextAt(s, "items.0.answer", "en")).toBe("Daily");
    expect(setSiteText(faq, "items.5.answer", "ar", "x")).toEqual(faq);
    expect(setSiteText(text, "image.alt", "ar", "x")).toEqual(text);
  });

  it("leaves out a section that still holds the AI's words, until someone edits them", () => {
    const placed = [
      { sectionId: "intro", field: "body", locale: "en" as const, text: "Groups of six." },
    ];
    const d = doc([text, faq]);
    expect(unapprovedAiSections(d, placed)).toEqual([{ pageId: "home", sectionId: "intro" }]);
    expect(withoutUnapprovedAiDrafts(d, placed).pages[0]!.sections.map((s) => s.id)).toEqual([
      "faq",
    ]);
    const edited = doc([setSiteText(text, "body", "en", "Groups of six, always."), faq]);
    expect(withoutUnapprovedAiDrafts(edited, placed).pages[0]!.sections).toHaveLength(2);
  });

  it("diffs words for the redrafted rows", () => {
    const before = "with a coach beside the pool.";
    const after = "with a coach in the water.";
    const parts = siteWordDiff(before, after);
    const join = (k: string) =>
      parts
        .filter((p) => p.kind !== k)
        .map((p) => p.text)
        .join("");
    expect(join("new")).toBe(before);
    expect(join("old")).toBe(after);
    expect(parts[0]).toEqual({ kind: "same", text: "with a coach " });
    expect(parts.filter((p) => p.kind === "new").map((p) => p.text.trim())).toEqual([
      "in",
      "water.",
    ]);
  });
});
