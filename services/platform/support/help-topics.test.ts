import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  _resetTopicsCache,
  helpFor,
  type HelpTopic,
  loadTopics,
  matchTopics,
  TOPICS_TTL_MS,
} from "./help-topics";

const topic = (slug: string, routes: string[], order: number | null = null): HelpTopic => ({
  slug,
  title: slug,
  order,
  href: null,
  routes,
});

describe("help topics (row 12.38)", () => {
  beforeEach(() => _resetTopicsCache());

  it("longest matching prefix wins, ordered by `order` then title; '/' is home only", () => {
    const topics = [
      topic("people", ["/people"]),
      topic("athletes-b", ["/people/athletes"], 2),
      topic("athletes-a", ["/people/athletes/"], 1),
      topic("home", ["/"]),
    ];
    expect(matchTopics(topics, "/people/athletes/ath_1?tab=x").map((t) => t.slug)).toEqual([
      "athletes-a",
      "athletes-b",
    ]);
    expect(matchTopics(topics, "/people/staff").map((t) => t.slug)).toEqual(["people"]);
    expect(matchTopics(topics, "/").map((t) => t.slug)).toEqual(["home"]);
    expect(matchTopics(topics, "/nowhere")).toEqual([]);
  });

  it("caches per locale for the TTL and keeps the last good copy when the CDN fails", async () => {
    const ok = vi.fn(async () =>
      Response.json({
        result: [
          { slug: "a", title: "A", order: 1, href: "javascript:x", routes: ["/x"] },
          { title: "no slug" },
        ],
      }),
    );
    const first = await loadTopics("en", 0, ok);
    expect(first).toEqual([{ slug: "a", title: "A", order: 1, href: null, routes: ["/x"] }]);
    expect(String((ok.mock.calls[0] as unknown[])[0])).toContain("%24lang=%22en%22");
    await loadTopics("en", TOPICS_TTL_MS - 1, ok);
    expect(ok).toHaveBeenCalledTimes(1);

    const down = vi.fn(async () => new Response("", { status: 503 }));
    expect(await loadTopics("en", TOPICS_TTL_MS, down)).toEqual(first);
    expect(await loadTopics("ar", 0, down)).toBeNull();
  });

  it("a route with no topic and no built-in entry gets the getting-started help, never nothing", async () => {
    // The CDN is unreachable in tests: the built-in map answers, and "/" is its home entry.
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    try {
      const help = await helpFor("/nowhere/at/all", "en");
      expect(help.map((h) => h.id)).toContain("getting-started");
      expect((await helpFor("/settings/security", "en")).map((h) => h.id)).toEqual(["two-factor"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
