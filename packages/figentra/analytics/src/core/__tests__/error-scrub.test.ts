import { describe, expect, it } from "vitest";

import { scrubBreadcrumb, scrubErrorEvent, scrubMessage, scrubUrl } from "../error-scrub";
import { normalizePath, REDACTED } from "../redact";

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

describe("ACA-2144: invite links and tokens", () => {
  it("redacts an invite token and an invite link's code from a message", () => {
    const token = "ten_fakefakefakefakefakefakefa.fake-invite-token";
    const out = scrubMessage(`accept failed for ${token} after /i/K7QM-4XPA`);
    expect(out).not.toContain("fake-invite-token");
    expect(out).not.toContain("K7QM");
    expect(out).toContain(REDACTED);
  });

  it("drops the token from a URL and the code from an invite link", () => {
    expect(
      scrubUrl(
        "https://console.academorix.com/invite/accept?token=ten_fakefakefakefakefakefakefa.x",
      ),
    ).toBe("https://console.academorix.com/invite/accept");
    expect(scrubUrl("https://console.academorix.com/i/K7QM-4XPA")).toBe(
      "https://console.academorix.com/i/:id",
    );
  });

  it("navigation breadcrumbs keep neither", () => {
    const crumb = scrubBreadcrumb({
      category: "navigation",
      data: { from: "/i/K7QM-4XPA", to: "/sign-in?next=%2Finvite%2Faccept%3Ftoken%3Dten_a.b" },
    });
    expect(JSON.stringify(crumb)).not.toContain("K7QM");
    expect(JSON.stringify(crumb)).not.toContain("token");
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

  it("keeps a passkey failure as its three plain facts only (ACA-2765)", () => {
    expect(
      scrubBreadcrumb({
        category: "passkey",
        message: "sam@example.com could not sign in",
        data: {
          ceremony: "sign_in",
          name: "SecurityError",
          app: "console",
          credentialId: "Y3JlZC0x",
          email: "sam@example.com",
        },
      }),
    ).toEqual({
      category: "passkey",
      message: "passkey.client_failed",
      data: { ceremony: "sign_in", name: "SecurityError", app: "console" },
    });
    // A fact that is not a plain word (an address, an id with digits, a URL) is dropped.
    const crumb = scrubBreadcrumb({
      category: "passkey",
      data: { ceremony: "https://x/y", name: "ath_12ab", app: "sam@example.com" },
    });
    expect(crumb?.data).toEqual({});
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

describe("ACA-2952: no link credential reaches analytics or error reports", () => {
  const TOKEN = "fake-link-token-0123456789abcdef";

  it("drops the fragment and the query of every credential link", () => {
    for (const link of [
      `/reset-password#token=${TOKEN}`,
      `/reset-password?token=${TOKEN}`,
      `/invite/accept#code=K7QM-4XPA`,
      `/ai/approve?c=ap.1#s=${TOKEN}`,
      `/ai/brief/stop#t=bs.${TOKEN}`,
      `/security/wasnt-me#token=wm1.${TOKEN}`,
      `/connect/wordpress#code=${TOKEN}`,
      `/auth/magic#token=${TOKEN}`,
      `/magic-link?token=${TOKEN}`,
      `/support/enter?token=${TOKEN}`,
    ])
      expect(normalizePath(link), link).not.toContain(TOKEN.slice(0, 12));
  });

  it("turns a token in a path segment into :id, through a language prefix too (gap G1)", () => {
    expect(normalizePath(`/join/${TOKEN}`)).toBe("/join/:id");
    expect(normalizePath(`/ar/join/${TOKEN}`)).toBe("/ar/join/:id");
    expect(normalizePath(`/s/${TOKEN}`)).toBe("/s/:id");
    expect(normalizePath(`/pay/${TOKEN}`)).toBe("/pay/:id");
    expect(normalizePath(`/ru/c/${TOKEN}`)).toBe("/ru/c/:id");
    expect(normalizePath(`/live/${TOKEN}`)).toBe("/live/:id");
    expect(normalizePath(`/delete-account/${TOKEN}`)).toBe("/delete-account/:id");
    expect(normalizePath(`/invitation/${TOKEN}`)).toBe("/invitation/:id");
    expect(normalizePath(`/~preview/${TOKEN}`)).toBe("/~preview/:id");
    expect(normalizePath("/i/K7QM-4XPA")).toBe("/i/:id");
    // An ordinary page is left as it is.
    expect(normalizePath("/ai/approve")).toBe("/ai/approve");
    expect(normalizePath("/teams/roster")).toBe("/teams/roster");
  });

  it("navigation breadcrumbs carry routes only, never a token (gap G2: the app's crumbs go through this)", () => {
    const crumb = scrubBreadcrumb({
      category: "navigation",
      message: `join/${TOKEN}`,
      data: { from: `/magic-link?token=${TOKEN}`, to: `/join/${TOKEN}`, params: { token: TOKEN } },
    });
    expect(JSON.stringify(crumb)).not.toContain(TOKEN.slice(0, 12));
    expect(crumb?.data).toEqual({ from: "/magic-link", to: "/join/:id" });
  });

  it("a credential that reached a message, a URL or an event is redacted", () => {
    expect(scrubMessage(`failed GET /reset-password?token=${TOKEN}&x=1`)).not.toContain(
      TOKEN.slice(0, 12),
    );
    expect(scrubMessage(`at https://x.test/a#code=${TOKEN}`)).not.toContain(TOKEN.slice(0, 12));
    expect(scrubUrl(`https://console.test/ai/approve?c=ap.1#s=${TOKEN}`)).toBe(
      "https://console.test/ai/approve",
    );
    const event = scrubErrorEvent({
      request: { url: `https://site.test/join/${TOKEN}?ref=x`, query_string: `token=${TOKEN}` },
      exception: { values: [{ value: `no invite for /pay/${TOKEN}` }] },
      breadcrumbs: [{ category: "navigation", data: { to: `/s/${TOKEN}` } }],
    });
    expect(JSON.stringify(event)).not.toContain(TOKEN.slice(0, 12));
  });
});
