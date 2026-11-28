import shipped from "../outage/words.json" with { type: "json" };

import { landingOrigin } from "./app-links.ts";
import { isRtl } from "./locales.ts";
import { outageLocale, type OutageLocale } from "./outage.ts";
import { statePageHtml } from "./state-page.ts";

/*
 * "We couldn't find that academy" on the sites Worker: a host no academy answers to (an unknown
 * `<slug>` under the sites apex, a custom domain that is not live). The app has no site and no layout
 * to draw it with, so Next alone would send its bare 404; the Worker answers its own state page
 * (lib/state-page.ts) with the brand set's `academy` drawing instead (docs/standards/ui.md,
 * "Full-page states always carry a brand illustration"). Still a 404, never cached, never indexed.
 *
 * The words are the console's own "academy not found" sentences (`console.configGate.notFound*` in
 * @figentra/i18n), shipped in outage/words.json for the languages the catalogue has them in
 * (scripts/site-state-pages.test.mjs keeps them in step); any other language reads them in English.
 */

type Shipped = typeof shipped.academyTitle;
type AcademyLocale = keyof Shipped;

/** True when the "academy not found" sentences ship in this language (own keys only, never "toString"). */
export function isAcademyLocale(locale: string): locale is AcademyLocale {
  return Object.hasOwn(shipped.academyTitle, locale);
}

/** The words of the page in the visit's language, and the language they are really in. */
export function unknownHostText(locale: OutageLocale) {
  const lang: AcademyLocale = isAcademyLocale(locale) ? locale : "en";
  return {
    lang,
    title: shipped.academyTitle[lang],
    body: shipped.academyBody[lang],
    signIn: shipped.academySignIn[lang],
    home: shipped.academyHome[lang],
  };
}

/** The console's sign-in for this deployment (= the console host the sites preview trusts). */
export const consoleSignIn = (appEnv: string | null | undefined): string =>
  String(appEnv ?? "")
    .trim()
    .toLowerCase() === "production"
    ? "https://console.academorix.com/sign-in"
    : "https://staging.console.academorix.com/sign-in";

/** The answer for a page visit to a host no academy answers to. */
export function unknownHostResponse(request: Request, appEnv: string | null | undefined): Response {
  const url = new URL(request.url);
  const w = unknownHostText(outageLocale(url.pathname, request.headers.get("accept-language")));
  const html = statePageHtml({
    lang: w.lang,
    dir: isRtl(w.lang) ? "rtl" : "ltr",
    art: "academy",
    title: w.title,
    body: w.body.replace("{host}", url.hostname),
    actions: [
      { href: `${landingOrigin(appEnv)}/`, label: w.home },
      { href: consoleSignIn(appEnv), label: w.signIn },
    ],
  });
  return new Response(request.method === "HEAD" ? null : html, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
