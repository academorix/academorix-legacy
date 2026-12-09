import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import en from "../../../../assets/lang/en.json";
import fa from "../../../../assets/lang/fa.json";
import { T, I18nProvider } from "../../react/context";
import { markFallbackWeb } from "../fallback";

/*
 * Persian is machine-translated (review "machine"), so a consent text shows the approved English
 * (CTO ruling of 29 Nov 2026). Inside the right-to-left page that English is marked as English,
 * laid out left-to-right and isolated from the Persian around it.
 */

const CONSENT = "familyConsent.point.storage.body";
const enWords: Record<string, string> = en;
const faWords: Record<string, string> = fa;
/** A key Persian translates (plain text, no ICU argument or HTML-escaped character), for the unmarked case. */
const translated =
  Object.keys(faWords).find((k) => {
    const v = faWords[k] ?? "";
    return v !== enWords[k] && !/[{}&<>"']/.test(v);
  }) ?? "";

const page = (withMark: boolean) =>
  renderToStaticMarkup(
    <I18nProvider
      catalogs={{ en, fa }}
      locale="fa"
      locales={ACADEMORIX_LOCALES}
      renderFallback={withMark ? markFallbackWeb : undefined}
    >
      <p>
        <T k={CONSENT} />
      </p>
      <p>
        <T k={translated} />
      </p>
    </I18nProvider>,
  );

describe("an English fallback inside a Persian page (web)", () => {
  it("the consent point is an English fallback in Persian, and the page is right-to-left", () => {
    expect(ACADEMORIX_LOCALES.get("fa").dir).toBe("rtl");
    expect(ACADEMORIX_LOCALES.get("fa").review).toBe("machine");
    expect(CONSENT in faWords).toBe(false);
    expect(translated).not.toBe("");
  });

  it("renders with lang=en dir=ltr, isolated in a bdi, and only the fallback is marked", () => {
    const html = page(true);
    const english = enWords[CONSENT] ?? "";
    expect(english).toContain("Helsinki");
    expect(html).toContain(`<p><bdi lang="en" dir="ltr">${english}</bdi></p>`);
    // The element isolates it: no plain-text isolate inside.
    expect(html).not.toMatch(/[\u2066-\u2069]/);
    expect(html).toContain(`<p>${faWords[translated]}</p>`);
    expect(html.match(/<bdi/g)?.length).toBe(1);
  });

  it("without a renderer, the text comes back plain: no bidi control character in the string", () => {
    const html = page(false);
    expect(html).toContain(`<p>${enWords[CONSENT]}</p>`);
    expect(html).not.toMatch(/[\u2066-\u2069]/);
  });
});
