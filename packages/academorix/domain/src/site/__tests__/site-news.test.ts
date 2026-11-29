import { describe, expect, it } from "vitest";

import {
  isSiteNewsTopic,
  isSportTopic,
  newsBodyImageKeys,
  newsBold,
  newsBlockText,
  newsBulletList,
  newsExcerpt,
  newsHeading,
  newsItalic,
  newsNumberedList,
  newsQuote,
  newsConsentOf,
  newsLink,
  newsPicture,
  newsReadMinutes,
  newsSlug,
  newsTopicCounts,
  parseNewsBody,
  publicNewsPost,
  publicNewsSummary,
  siteNewsLive,
  siteNewsProblems,
  type SiteNewsPostInput,
} from "../site-news";

const post = (over: Partial<SiteNewsPostInput> = {}): SiteNewsPostInput => ({
  title: { en: "Winter camp: four days of football, swimming and tennis" },
  topic: "camps",
  body: {
    en: "Our winter camp is back for four days.\n\n## What it costs\n\nAED 750.00 for the four days. **Lunch included.** [Book](/trial)\n\n![Afternoons are at the Marina pool.](img_abcdefgh12)",
  },
  cover: null,
  images: [{ key: "img_abcdefgh12", alt: { en: "Swimmers practising starts" }, people: "none" }],
  author: null,
  links: [{ label: { en: "Book the winter camp" }, href: "/trial" }],
  ...over,
});

describe("news topics", () => {
  it("knows the words and the registry's sports, nothing else", () => {
    expect(isSiteNewsTopic("camps")).toBe(true);
    expect(isSiteNewsTopic("swimming")).toBe(true);
    expect(isSiteNewsTopic("lacrosse-ish")).toBe(false);
    expect(isSportTopic("swimming")).toBe(true);
    expect(isSportTopic("academy")).toBe(false);
  });

  it("counts topics by count, then key", () => {
    expect(newsTopicCounts(["camps", "results", "camps", "nope", "academy"])).toEqual([
      { topic: "camps", count: 2 },
      { topic: "academy", count: 1 },
      { topic: "results", count: 1 },
    ]);
  });
});

describe("the post's markup", () => {
  it("parses paragraphs, a heading, bold, a link and a picture line", () => {
    const blocks = parseNewsBody(post().body.en);
    expect(blocks.map((b) => b.t)).toEqual(["p", "h", "p", "img"]);
    const p = blocks[2]!;
    expect(p.t === "p" && p.parts.map((x) => x.t)).toEqual(["text", "bold", "text", "link"]);
    expect(blocks[3]).toEqual({
      t: "img",
      key: "img_abcdefgh12",
      caption: "Afternoons are at the Marina pool.",
    });
  });

  it("keeps a link it does not allow as plain words", () => {
    const [b] = parseNewsBody("See [this](javascript:alert(1)) now");
    expect(b!.t === "p" && b!.parts.every((x) => x.t === "text")).toBe(true);
  });

  it("cuts an excerpt at a word and counts reading minutes", () => {
    expect(newsExcerpt("One two three four five six", 12)).toBe("One two…");
    expect(newsReadMinutes("word ".repeat(450))).toBe(3);
    expect(newsReadMinutes("")).toBe(1);
  });

  it("makes a latin slug and names the pictures a post uses", () => {
    expect(newsSlug("Winter camp: four days!")).toBe("winter-camp-four-days");
    expect(newsSlug("أخبار المدرسة")).toBe("");
    expect(newsBodyImageKeys(post().body)).toEqual(["img_abcdefgh12"]);
  });
});

describe("checks", () => {
  const opts = { complete: true, defaultLocale: "en" as const };

  it("accepts a complete post", () => {
    expect(siteNewsProblems(post(), opts)).toEqual([]);
  });

  it("asks for the title in the site's language before publishing, not before saving", () => {
    const p = post({ title: { ar: "عنوان" } });
    expect(siteNewsProblems(p, opts)).toContain("title: write it in en");
    expect(siteNewsProblems(p, { ...opts, complete: false })).toEqual([]);
  });

  it("refuses a picture line for a picture the post does not have, a bad topic and bad links", () => {
    const out = siteNewsProblems(
      post({
        images: [],
        topic: "gossip",
        links: [{ label: { en: "x" }, href: "javascript:alert(1)" }],
      }),
      opts,
    );
    expect(out).toContain("body: the picture img_abcdefgh12 is not in this post");
    expect(out).toContain("topic: choose a topic");
    expect(out).toContain("links[0]: a page of the site, https, mailto or tel");
  });

  it("refuses an author who is not staff", () => {
    const out = siteNewsProblems(
      post({ author: { ref: "ath_1234567", label: { en: "A child" } } }),
      opts,
    );
    expect(out).toContain("author: choose a member of staff");
  });
});

describe("what the public sees", () => {
  const stored = {
    ...post(),
    slug: "winter-camp",
    publishedAt: "2026-11-12T08:00:00.000Z",
  };

  it("is live when published, or scheduled and due", () => {
    const now = new Date("2026-11-15T10:00:00Z");
    expect(siteNewsLive({ status: "draft", publishAt: null }, now)).toBe(false);
    expect(siteNewsLive({ status: "scheduled", publishAt: "2026-11-16T08:00:00Z" }, now)).toBe(
      false,
    );
    expect(siteNewsLive({ status: "scheduled", publishAt: "2026-11-15T08:00:00Z" }, now)).toBe(
      true,
    );
  });

  it("drops picture lines and pictures that may not be public now", () => {
    const p = publicNewsPost(stored, () => null, null)!;
    expect(p.images).toEqual([]);
    expect(p.body.en).not.toContain("img_abcdefgh12");
    expect(p.links).toEqual([{ label: { en: "Book the winter camp" }, href: "/trial" }]);
    const q = publicNewsPost(stored, () => ({ width: 1600, height: 900 }), null)!;
    expect(q.images.map((i) => i.key)).toEqual(["img_abcdefgh12"]);
    expect(q.body.en).toContain("img_abcdefgh12");
    // Never the people declaration or a tagged athlete.
    expect(JSON.stringify(q)).not.toContain("people");
  });

  it("gives no summary without a date or a title", () => {
    expect(publicNewsSummary({ ...stored, publishedAt: null }, () => null)).toBeNull();
    expect(publicNewsSummary({ ...stored, title: {} }, () => null)).toBeNull();
    expect(publicNewsSummary(stored, () => null)!.excerpt.en).toBe(
      "Our winter camp is back for four days.",
    );
  });
});

describe("the small markup: italic, lists and a quote", () => {
  it("reads *italic* apart from **bold** and from stray asterisks", () => {
    const [b] = parseNewsBody("A *very* **big** day, 2*3 and 4*5, *not closed");
    expect(
      b!.t === "p" && b!.parts.filter((x) => x.t !== "text").map((x) => [x.t, x.text]),
    ).toEqual([
      ["italic", "very"],
      ["bold", "big"],
    ]);
    expect(newsExcerpt("A *very* **big** day")).toBe("A very big day");
  });

  it("a block of `- ` lines is a bulleted list, `1. ` lines a numbered one, `> ` lines a quote", () => {
    const blocks = parseNewsBody(
      "Bring:\n\n- A water bottle\n- Shin pads, *clean*\n\n1. Arrive at nine\n2. Warm up\n\n> Best camp yet.\n> We will be back.",
    );
    expect(blocks.map((b) => b.t)).toEqual(["p", "ul", "ol", "quote"]);
    const ul = blocks[1]!;
    expect(ul.t === "ul" && ul.items.map((i) => i.map((x) => x.text).join(""))).toEqual([
      "A water bottle",
      "Shin pads, clean",
    ]);
    expect(ul.t === "ul" && ul.items[1]!.some((x) => x.t === "italic")).toBe(true);
    const ol = blocks[2]!;
    expect(ol.t === "ol" && ol.items).toHaveLength(2);
    expect(blocks[3]).toEqual({
      t: "quote",
      parts: [{ t: "text", text: "Best camp yet. We will be back." }],
    });
    expect(newsBlockText(blocks[1]!)).toBe("A water bottle Shin pads, clean");
    expect(newsReadMinutes("- one\n- two")).toBe(1);
  });

  it("a mixed block, an empty item or a lone marker stays a paragraph", () => {
    expect(parseNewsBody("- one\ntwo")[0]!.t).toBe("p");
    expect(parseNewsBody("- \n- x")[0]!.t).toBe("p");
    expect(parseNewsBody("-no space")[0]!.t).toBe("p");
    expect(parseNewsBody("2026. A year")[0]!.t).toBe("p");
  });

  it("the toolbar steps toggle italic, lists and the quote on the lines selected", () => {
    const i = newsItalic("Bring the white gi", 10, 18);
    expect(i).toEqual({ text: "Bring the *white gi*", start: 11, end: 19 });
    expect(newsItalic(i.text, i.start, i.end).text).toBe("Bring the white gi");
    const bold = newsBold("a b", 2, 3);
    expect(newsItalic(bold.text, 4, 5).text).toBe("a **b**".replace("b", "*b*"));
    const bullets = newsBulletList("One\nTwo", 0, 7);
    expect(bullets.text).toBe("- One\n- Two");
    expect(newsBulletList(bullets.text, bullets.start, bullets.end).text).toBe("One\nTwo");
    const numbers = newsNumberedList("One\nTwo\nThree", 0, 13);
    expect(numbers.text).toBe("1. One\n2. Two\n3. Three");
    expect(newsNumberedList(numbers.text, numbers.start, numbers.end).text).toBe("One\nTwo\nThree");
    expect(newsQuote("Wise words", 0, 0).text).toBe("> Wise words");
    // Switching a bulleted line to a numbered one replaces the marker.
    expect(newsNumberedList("- One", 0, 0).text).toBe("1. One");
    expect(newsBulletList("## Head", 0, 0).text).toBe("- Head");
  });
});

describe("the editor's toolbar on the markup", () => {
  it("bold wraps the selection and unwraps it again", () => {
    const on = newsBold("Bring the white gi", 10, 18);
    expect(on).toEqual({ text: "Bring the **white gi**", start: 12, end: 20 });
    expect(newsBold(on.text, on.start, on.end)).toEqual({
      text: "Bring the white gi",
      start: 10,
      end: 18,
    });
    expect(newsBold("ab", 1, 1)).toEqual({ text: "a****b", start: 3, end: 3 });
  });

  it("heading toggles the paragraph the cursor is in", () => {
    const on = newsHeading("First.\n\nWhat it costs", 12, 12);
    expect(on.text).toBe("First.\n\n## What it costs");
    expect(newsHeading(on.text, on.start, on.end).text).toBe("First.\n\nWhat it costs");
    expect(parseNewsBody(on.text)[1]).toEqual({ t: "h", text: "What it costs" });
  });

  it("link takes allowed addresses only", () => {
    expect(newsLink("Book a trial", 0, 12, "/trial")!.text).toBe("[Book a trial](/trial)");
    expect(newsLink("", 0, 0, "https://example.com/camp")!.text).toBe(
      "[https://example.com/camp](https://example.com/camp)",
    );
    expect(newsLink("x", 0, 1, "javascript:alert(1)")).toBeNull();
  });

  it("a picture becomes its own paragraph after the cursor's", () => {
    const r = newsPicture("One.\n\nTwo.", 2, "img_abcdefgh12", "Swimmers at the pool");
    expect(r.text).toBe("One.\n\n![Swimmers at the pool](img_abcdefgh12)\n\nTwo.");
    expect(parseNewsBody(r.text)[1]).toEqual({
      t: "img",
      key: "img_abcdefgh12",
      caption: "Swimmers at the pool",
    });
    expect(newsPicture("", 0, "img_abcdefgh12", "").text).toBe("![](img_abcdefgh12)");
  });
});

describe("newsConsentOf", () => {
  const yes = new Map([["ath_aaaaaa", true]]);
  it("is cleared only when every tagged athlete consents now", () => {
    expect(newsConsentOf(null, yes)).toBeNull();
    expect(newsConsentOf({ people: "none" }, yes)).toEqual({ state: "none", tagged: 0, shown: 0 });
    expect(newsConsentOf({ people: "staff" }, yes)).toEqual({
      state: "staff",
      tagged: 0,
      shown: 0,
    });
    expect(newsConsentOf({ people: "athletes", athletes: ["ath_aaaaaa"] }, yes)).toEqual({
      state: "cleared",
      tagged: 1,
      shown: 1,
    });
    expect(
      newsConsentOf({ people: "athletes", athletes: ["ath_aaaaaa", "ath_bbbbbb"] }, yes),
    ).toEqual({ state: "blocked", tagged: 2, shown: 1 });
    // An answer we do not have, and a picture of athletes with nobody tagged, fail closed.
    expect(newsConsentOf({ people: "athletes", athletes: ["ath_cccccc"] }, new Map())?.state).toBe(
      "blocked",
    );
    expect(newsConsentOf({ people: "athletes", athletes: [] }, yes)?.state).toBe("blocked");
  });
});
