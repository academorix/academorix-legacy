import { describe, expect, it } from "vitest";

import {
  WEB_DELETION_IDENTIFIER_PREFIX,
  WEB_DELETION_TOKEN,
  newWebDeletionToken,
  webDeletionIdentifier,
  webDeletionPageUrl,
} from "../actions/web-deletion-link";

/*
 * ACA-2557 (Legal v2.2 T10): the website's deletion link. The token is unguessable and only its
 * hash is stored; the link opens the confirm page in the language the request was made in.
 */

const SITE_LOCALES = ["en", "ar", "ru", "zh-hans", "pt-br"];

describe("web deletion link", () => {
  it("mints 43-character base64url tokens that differ every time", () => {
    const a = newWebDeletionToken();
    const b = newWebDeletionToken();
    expect(a).toMatch(WEB_DELETION_TOKEN);
    expect(b).toMatch(WEB_DELETION_TOKEN);
    expect(a).not.toBe(b);
  });

  it("stores the SHA-256 of the token, never the token", () => {
    const token = "A".repeat(43);
    const id = webDeletionIdentifier(token);
    expect(id.startsWith(WEB_DELETION_IDENTIFIER_PREFIX)).toBe(true);
    expect(id).not.toContain(token);
    expect(id.slice(WEB_DELETION_IDENTIFIER_PREFIX.length)).toMatch(/^[0-9a-f]{64}$/);
    expect(webDeletionIdentifier(token)).toBe(id);
    expect(webDeletionIdentifier("B".repeat(43))).not.toBe(id);
  });

  it("opens the page under the request's language prefix, English unprefixed", () => {
    const t = "x".repeat(43);
    expect(webDeletionPageUrl("https://academorix.com", t, "en", SITE_LOCALES)).toBe(
      `https://academorix.com/delete-account#token=${t}`,
    );
    expect(webDeletionPageUrl("https://academorix.com/", t, "ar", SITE_LOCALES)).toBe(
      `https://academorix.com/ar/delete-account#token=${t}`,
    );
    expect(webDeletionPageUrl("https://academorix.com", t, "zh-Hans", SITE_LOCALES)).toBe(
      `https://academorix.com/zh-hans/delete-account#token=${t}`,
    );
  });

  it("gives English for a missing or unknown language, never a caller-made path", () => {
    const t = "y".repeat(43);
    for (const l of [null, undefined, "", "xx", "../admin", "ar/../../x"])
      expect(webDeletionPageUrl("https://staging.academorix.com", t, l, SITE_LOCALES)).toBe(
        `https://staging.academorix.com/delete-account#token=${t}`,
      );
  });
});
