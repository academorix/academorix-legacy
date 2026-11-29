import { describe, expect, it } from "vitest";

import {
  GOOGLE_VERIFICATION_PATTERN,
  googleVerificationProblem,
  readGoogleVerification,
} from "../site-google-verification";
import { emptySiteV2, publicSiteView, sitePublishProblems, type SiteDocumentV2 } from "../site-v2";

const CODE = "abcDEF123_-xyz0987654321";

describe("readGoogleVerification", () => {
  it("takes nothing as clearing the field", () => {
    expect(readGoogleVerification(undefined)).toEqual({ ok: true, code: null });
    expect(readGoogleVerification(null)).toEqual({ ok: true, code: null });
    expect(readGoogleVerification("   ")).toEqual({ ok: true, code: null });
  });

  it("takes the bare code, trimmed", () => {
    expect(readGoogleVerification(`  ${CODE}\n`)).toEqual({ ok: true, code: CODE });
  });

  it("takes the length bounds of 20 and 100", () => {
    expect(GOOGLE_VERIFICATION_PATTERN.test("a".repeat(19))).toBe(false);
    expect(GOOGLE_VERIFICATION_PATTERN.test("a".repeat(20))).toBe(true);
    expect(GOOGLE_VERIFICATION_PATTERN.test("a".repeat(100))).toBe(true);
    expect(GOOGLE_VERIFICATION_PATTERN.test("a".repeat(101))).toBe(false);
  });

  it("extracts the code from the whole tag, in either quote style and attribute order", () => {
    for (const tag of [
      `<meta name="google-site-verification" content="${CODE}" />`,
      `<meta name="google-site-verification" content="${CODE}">`,
      `  <META NAME='google-site-verification' CONTENT='${CODE}'/>  `,
      `<meta content="${CODE}" name="google-site-verification">`,
    ])
      expect(readGoogleVerification(tag)).toEqual({ ok: true, code: CODE });
  });

  it("refuses anything else with a plain reason", () => {
    for (const bad of [
      "short",
      "has spaces in it, not a code at all",
      `${CODE}!`,
      "a".repeat(101),
      `https://example.com/${CODE}`,
      `<meta name="description" content="${CODE}">`,
      `<meta name="google-site-verification" content="short">`,
      `<meta name="google-site-verification">`,
      `<script>alert(1)</script>`,
      `<meta name="google-site-verification" content="${CODE}"><meta name="x" content="y">`,
      42,
    ]) {
      const r = readGoogleVerification(bad);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).toMatch(/Google/);
    }
  });
});

describe("googleVerificationProblem", () => {
  it("accepts nothing or a bare code and refuses a pasted tag, so the editor must extract it", () => {
    expect(googleVerificationProblem(undefined)).toBeNull();
    expect(googleVerificationProblem("")).toBeNull();
    expect(googleVerificationProblem(CODE)).toBeNull();
    expect(
      googleVerificationProblem(`<meta name="google-site-verification" content="${CODE}">`),
    ).not.toBeNull();
    expect(googleVerificationProblem(7)).not.toBeNull();
  });
});

describe("the site document's Google verification code", () => {
  const site = (): SiteDocumentV2 => emptySiteV2("Falcons");

  it("is checked on the site and published; a wrong value is a problem the editor can show", () => {
    const d = site();
    d.seo = { googleVerification: CODE };
    expect(sitePublishProblems(d).filter((p) => /googleVerification/.test(p))).toEqual([]);
    d.seo = { googleVerification: "not a code!" };
    expect(sitePublishProblems(d).some((p) => p.startsWith("seo.googleVerification: "))).toBe(true);
  });

  it("belongs to the whole site: a page that sets one is refused", () => {
    const d = site();
    d.pages[0]!.seo = { googleVerification: CODE };
    expect(
      sitePublishProblems(d).some((p) => p.includes("googleVerification: only the whole site")),
    ).toBe(true);
  });

  it("reaches the public view only when well formed", () => {
    const d = site();
    d.seo = { googleVerification: CODE };
    expect(publicSiteView(d).seo.googleVerification).toBe(CODE);
    d.seo = { googleVerification: "<script>" };
    expect(publicSiteView(d).seo.googleVerification).toBeUndefined();
  });
});
