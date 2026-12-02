/**
 * @file short-link-forms.test.ts
 * @description Purpose: the CTO's short-link policy (ACA-2952 trace leak f2): a public code is a
 * NAME (its route answers only a bare redirect: no body data, no cookie), a secure code is a
 * capability that never rides a URL path (fragment link; path only inside its dated window).
 * Boundary: pure; fake clock; no Encore runtime. Runtime: vitest.
 */
import { describe, expect, it } from "vitest";

import {
  pathServesCode,
  secureLinkPage,
  secureShortUrl,
  writeResolution,
  type ResolutionResponse,
} from "../actions/short-link-forms";

const PUBLIC_CODE = "AbCdEfGh12";
const SECURE_CODE = "AbCdEfGhIjKlMnOpQrSt12";

/** A response that records everything written to it. */
function recorder() {
  const headers: Record<string, string> = {};
  let body: string | undefined;
  const resp: ResolutionResponse & { statusCode: number } = {
    statusCode: 0,
    setHeader: (name, value) => {
      headers[name.toLowerCase()] = value;
    },
    end: (b?: string) => {
      body = b;
    },
  };
  return { resp, headers, body: () => body };
}

describe("a public short code is a name: the route answers only a redirect", () => {
  it("302 with a Location, no body, no cookie, no Referer", () => {
    const r = recorder();
    writeResolution(r.resp, { status: 302, location: "https://academorix.com/open-day" });
    expect(r.resp.statusCode).toBe(302);
    expect(r.headers.location).toBe("https://academorix.com/open-day");
    expect(r.headers["set-cookie"]).toBeUndefined();
    expect(r.headers["referrer-policy"]).toBe("no-referrer");
    expect(r.body()).toBeUndefined();
  });

  it("a gone or unknown code answers fixed words only (no data, no cookie)", () => {
    for (const status of [404, 410] as const) {
      const r = recorder();
      writeResolution(r.resp, { status, location: null });
      expect(r.resp.statusCode).toBe(status);
      expect(r.headers.location).toBeUndefined();
      expect(r.headers["set-cookie"]).toBeUndefined();
      expect(r.body()).toMatch(/This link (doesn't exist|has expired)/);
    }
  });
});

describe("a secure short code is a capability: never in a URL path", () => {
  it("its link carries the code in the fragment of the short origin, or of /go on the API host", () => {
    const viaOrigin = secureShortUrl(
      { shortLinkOrigin: "https://go.academorix.com", apiBaseUrl: "https://api.academorix.com" },
      SECURE_CODE,
    );
    expect(viaOrigin).toBe(`https://go.academorix.com/#c=${SECURE_CODE}`);
    const viaApi = secureShortUrl(
      { shortLinkOrigin: "", apiBaseUrl: "https://api.academorix.com" },
      SECURE_CODE,
    );
    expect(viaApi).toBe(`https://api.academorix.com/go#c=${SECURE_CODE}`);
    for (const url of [viaOrigin, viaApi]) {
      const u = new URL(url);
      for (const segment of u.pathname.split("/")) expect(segment).not.toContain(SECURE_CODE);
      expect(u.search).toBe("");
    }
  });

  it("the path form serves a public code always, a secure code only through 2026-12-31", () => {
    const inWindow = new Date("2026-12-31T23:00:00Z");
    const after = new Date("2027-01-01T00:00:00Z");
    expect(pathServesCode(PUBLIC_CODE, after)).toBe(true);
    expect(pathServesCode(SECURE_CODE, inWindow)).toBe(true);
    expect(pathServesCode(SECURE_CODE, after)).toBe(false);
  });

  it("the secure page carries no code; its script reads the fragment and POSTs it", () => {
    const html = secureLinkPage("n0nce");
    expect(html).not.toContain(SECURE_CODE);
    expect(html).toContain('<script nonce="n0nce">');
    expect(html).toContain('fetch("/go/exchange",{method:"POST"');
    expect(html).toContain('credentials:"omit"');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
  });
});
