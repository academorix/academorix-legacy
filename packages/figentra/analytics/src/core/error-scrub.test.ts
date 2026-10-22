import { describe, expect, it } from "vitest";

import { scrubBreadcrumb, scrubErrorEvent, scrubMessage, scrubUrl } from "./error-scrub";
import { REDACTED } from "./redact";

describe("scrubMessage", () => {
  it("redacts emails, person ids, dates and long digit runs", () => {
    const out = scrubMessage(
      "Failed for sam@example.com (ath_12ab, born 2014-03-09) phone +971 50 123 4567",
    );
    expect(out).not.toMatch(/sam@|ath_12ab|2014-03-09|123 4567/);
    expect(out).toContain(REDACTED);
  });

  it("keeps a plain message and short numbers", () => {
    expect(scrubMessage("Request failed with status 500")).toBe("Request failed with status 500");
  });

  it("caps the length", () => {
    expect(scrubMessage("x".repeat(1000)).length).toBe(300);
  });

  it("redacts a value that straddles the length cap", () => {
    const out = scrubMessage(`${"x".repeat(290)} sam@example.com`);
    expect(out).not.toMatch(/sam@/);
    expect(out.length).toBeLessThanOrEqual(300);
  });
});

describe("scrubUrl", () => {
  it("keeps the origin, normalises the path, drops query and fragment", () => {
    expect(scrubUrl("https://console.academorix.com/players/ath_1/edit?name=Sam#top")).toBe(
      "https://console.academorix.com/players/:id/edit",
    );
  });

  it("handles a bare path", () => {
    expect(scrubUrl("/players/ath_1?x=1")).toBe("/players/:id");
  });
});

describe("scrubBreadcrumb", () => {
  it("keeps navigation with normalised routes", () => {
    expect(
      scrubBreadcrumb({
        category: "navigation",
        message: "go",
        data: { from: "/home", to: "/players/ath_1?tab=medical", other: "x" },
      }),
    ).toEqual({
      category: "navigation",
      message: undefined,
      data: { from: "/home", to: "/players/:id" },
    });
  });

  it("drops console and network breadcrumbs", () => {
    expect(scrubBreadcrumb({ category: "console", message: "sam@example.com" })).toBeNull();
    expect(scrubBreadcrumb({ category: "fetch", data: { url: "https://x/y?z=1" } })).toBeNull();
  });
});

describe("scrubErrorEvent", () => {
  it("removes identity and reduces every route and message", () => {
    const e = scrubErrorEvent({
      user: { email: "a@b.c", ip_address: "1.2.3.4" },
      server_name: "host",
      extra: { name: "Sam" },
      message: "bad ath_77",
      transaction: "/players/ath_1",
      request: {
        url: "https://console.example/athletes/ath_1?name=Sam#x",
        cookies: { s: "1" },
        headers: { cookie: "s=1" },
        data: "{}",
        query_string: "name=Sam",
      },
      exception: { values: [{ value: "Cannot read a@b.co" }] },
      breadcrumbs: [
        { category: "console", message: "hello" },
        { category: "navigation", data: { to: "/athletes/ath_1" } },
      ],
    });
    expect(e.user).toBeUndefined();
    expect(e.server_name).toBeUndefined();
    expect(e.extra).toBeUndefined();
    expect(e.message).toBe(`bad ${REDACTED}`);
    expect(e.transaction).toBe("/players/:id");
    expect(e.request).toEqual({ url: "https://console.example/athletes/:id" });
    expect(e.exception?.values?.[0]?.value).toBe(`Cannot read ${REDACTED}`);
    expect(e.breadcrumbs).toEqual([
      { category: "navigation", message: undefined, data: { to: "/athletes/:id" } },
    ]);
  });
});
