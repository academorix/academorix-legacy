// Academorix file contract:
// Purpose: Unit tests of the console's Studio-backed sign-in slides and "What's new" notes reader (ACA-757).
// Boundary: what console-content.service.test checks and nothing else.
// Runtime: node (vitest)
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  _resetConsoleContentCache,
  loadSlides,
  loadWhatsNew,
  slidesFor,
  whatsNewFor,
  type ConsoleSlide,
  type WhatsNewNote,
} from "../console-content.service";
import { TOPICS_TTL_MS } from "../help-topics.service";

const slide = (
  slug: string,
  contexts: ConsoleSlide["contexts"] = [],
  order: number | null = null,
): ConsoleSlide => ({
  slug,
  scene: "coach",
  title: slug,
  body: null,
  contexts,
  from: null,
  until: null,
  order,
});

const note = (
  slug: string,
  publishedAt: string,
  personas: WhatsNewNote["personas"] = [],
): WhatsNewNote => ({
  slug,
  title: slug,
  summary: "s",
  publishedAt,
  personas,
  href: null,
});

const answer = (result: unknown) => async () => new Response(JSON.stringify({ result }));

describe("console content from the Studio (ACA-757)", () => {
  beforeEach(() => _resetConsoleContentCache());

  it("a slide with no screen ticked shows on both; the rest by order then title", () => {
    const all = [
      slide("b-signin", ["signin"], 2),
      slide("a-signin", ["signin"], 2),
      slide("both"),
      slide("up", ["signup"], 1),
      slide("first", ["signin"], 0),
    ];
    expect(slidesFor(all, "signin").map((s) => s.slug)).toEqual([
      "first",
      "a-signin",
      "b-signin",
      "both",
    ]);
    expect(slidesFor(all, "signup").map((s) => s.slug)).toEqual(["up", "both"]);
  });

  it("What's new: newest first, only for the person's personas, capped", () => {
    const all = [
      note("old", "2026-10-01"),
      note("owners", "2026-11-10", ["owner"]),
      note("family", "2026-11-12", ["family"]),
      note("new", "2026-11-15"),
    ];
    expect(whatsNewFor(all, new Set(["owner"])).map((i) => i.slug)).toEqual([
      "new",
      "owners",
      "old",
    ]);
    expect(whatsNewFor(all, new Set(["family"]), 2).map((i) => i.slug)).toEqual(["new", "family"]);
    expect(whatsNewFor(all, new Set())).toHaveLength(2);
  });

  it("reads only well-formed documents: a title, a known scene, real dates, https links", async () => {
    const slides = await loadSlides(
      "en",
      1,
      answer([
        {
          slug: "a",
          title: " Track attendance ",
          body: "  ",
          scene: "coach",
          contexts: ["signin", "nonsense"],
          from: "2026-12-01",
          order: 3,
        },
        { slug: "unknown-scene", title: "T", scene: "stadium" },
        { slug: "bad-date", title: "T", scene: "owner", until: "next week" },
        { slug: "no-title", title: "", scene: "coach" },
        { title: "no slug", scene: "coach" },
      ]),
    );
    expect(slides).toEqual([
      {
        slug: "a",
        scene: "coach",
        title: "Track attendance",
        body: null,
        contexts: ["signin"],
        from: "2026-12-01",
        until: null,
        order: 3,
      },
    ]);
    const news = await loadWhatsNew(
      "en",
      1,
      answer([
        {
          slug: "ok",
          title: "T",
          summary: "S",
          publishedAt: "2026-11-15",
          personas: ["coach", "x"],
          href: "http://insecure.test",
        },
        { slug: "bad-date", title: "T", summary: "S", publishedAt: "15 Nov" },
        { slug: "no-summary", title: "T", summary: " ", publishedAt: "2026-11-15" },
      ]),
    );
    expect(news.map((n) => n.slug)).toEqual(["ok"]);
    expect(news[0]?.personas).toEqual(["coach"]);
    expect(news[0]?.href).toBeNull();
  });

  it("is cached per locale for the TTL, and the last good copy keeps serving when the CDN fails", async () => {
    const ok = vi.fn(answer([{ slug: "a", title: "A", scene: "family" }]));
    expect(await loadSlides("ar", 1000, ok)).toHaveLength(1);
    expect(await loadSlides("ar", 1000 + TOPICS_TTL_MS - 1, ok)).toHaveLength(1);
    expect(ok).toHaveBeenCalledTimes(1);
    const down = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await loadSlides("ar", 1000 + TOPICS_TTL_MS + 1, down)).toHaveLength(1);
    expect(down).toHaveBeenCalledTimes(1);
  });

  it("answers EMPTY (the built-in content) when nothing is cached and the CDN fails or answers an error", async () => {
    const down = async () => {
      throw new Error("offline");
    };
    expect(await loadSlides("ru", 1, down)).toEqual([]);
    expect(await loadWhatsNew("ru", 1, async () => new Response("{}", { status: 503 }))).toEqual(
      [],
    );
  });
});
