// Every redirect of the Help Centre, in the order Next.js tries them (next.config.mjs returns this
// list; scripts/redirects.test.mjs follows it for every old address in en, ar and ru).
//   1. in-app help ids: `/<lang>/articles/<id>` (lib/article-ids.mjs)
//   2. the URL move (lib/url-map.mjs): `/<lang>/<old path>` and `/<old path>` →
//      `/<lang>/<new path>`, in one hop (before 4, so a link without a language skips the detour)
//   3. the home: `/` → `/en`
//   4. any other path without a language → the same path in English
import { articleRedirects } from "./article-ids.function.mjs";
import { MOVED } from "./url-map.mjs";

/** The languages of the site, with the one a path without a language goes to. */
const PREFIXES = [
  ["", "/en"],
  ["/en", "/en"],
  ["/ar", "/ar"],
  ["/ru", "/ru"],
];

/** `/<lang>/<old>` and `/<old>` → `/<lang>/<new>`, permanent, for every row of the URL move. */
export function movedRedirects() {
  return Object.entries(MOVED).flatMap(([from, to]) =>
    PREFIXES.map(([prefix, lang]) => ({
      source: `${prefix}${from}`,
      destination: `${lang}${to}`,
      permanent: true,
    })),
  );
}

/** A path without a language, matched by the last rule (not the three, assets or the API). */
export const UNPREFIXED =
  "/:path((?!ar(?:/|$)|ru(?:/|$)|en(?:/|$)|api/|_next/|\\.well-known/|brand/|og/)[^.]+)";

/** The whole list, in order. */
export function helpRedirects() {
  return [
    // In-app help links (`<helpCentreUrl>/<lang>/articles/<id>`, lib/article-ids.mjs).
    ...articleRedirects(),
    // Articles and section pages that moved to `/<product>/<section>/<page>` (lib/url-map.mjs).
    ...movedRedirects(),
    // The home and any path without a language: English. Temporary, so a later language
    // negotiation can change it without browsers having cached the answer.
    { source: "/", destination: "/en", permanent: false },
    { source: UNPREFIXED, destination: "/en/:path", permanent: true },
  ];
}
