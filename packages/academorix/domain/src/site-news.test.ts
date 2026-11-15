import { describe, expect, it } from "vitest";

import {
  isSiteNewsTopic,
  isSportTopic,
  newsBodyImageKeys,
  newsExcerpt,
  newsReadMinutes,
  newsSlug,
  newsTopicCounts,
  parseNewsBody,
  publicNewsPost,
  publicNewsSummary,
  siteNewsLive,
  siteNewsProblems,
  type SiteNewsPostInput,
} from "./site-news";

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
