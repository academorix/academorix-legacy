import type { ACADEMORIX_CATALOGS } from "@academorix/i18n/definitions";
import en from "@academorix/i18n/locales/en.json";

/*
 * The phone's catalogues, one language at a time (ACA-2070). `@academorix/i18n/definitions` imports
 * all fifteen catalogues at once; on the phone that would build every one of them in memory at start-up
 * for a member who reads one. Here English (the source, and every language's fallback) is built at
 * start-up and each other catalogue only when it is first read: Metro runs a module the first time it is
 * required, so the `require` inside each loader keeps an unread language's JSON unbuilt. The core
 * (`createI18n`) reads `catalogs[<catalog>]` and `catalogs.en` only, never the whole set.
 *
 * Screens never import a catalogue: they read the language list from
 * `@academorix/i18n/definitions/locales` and text through `useT` / `useI18n` (src/components/i18n/i18n.tsx).
 */

// The public namespaces (`errors`, `common`; ACA-3070) come back under their old dotted keys from the shared
// package, which imports no flat catalogue: each language below is its flat catalogue plus those words.
import { withPublicWords } from "@academorix/i18n/definitions/public";

// The phone's own module namespaces (`community.phone` ACA-3163, `medical` ACA-3195, `medical.access`
// ACA-3500, `card.share` ACA-3607) join the same way, under their old keys.
import { withPhoneWords } from "./phone-namespaces.function";

type Catalogs = typeof ACADEMORIX_CATALOGS;
type Code = keyof Catalogs;

/* eslint-disable @typescript-eslint/no-require-imports -- a lazy require is the point (see above) */
const LOADERS: { readonly [C in Exclude<Code, "en">]: () => Catalogs[C] } = {
  ar: () => require("@academorix/i18n/locales/ar.json"),
  hi: () => require("@academorix/i18n/locales/hi.json"),
  ur: () => require("@academorix/i18n/locales/ur.json"),
  bn: () => require("@academorix/i18n/locales/bn.json"),
  ml: () => require("@academorix/i18n/locales/ml.json"),
  fil: () => require("@academorix/i18n/locales/fil.json"),
  fa: () => require("@academorix/i18n/locales/fa.json"),
  ru: () => require("@academorix/i18n/locales/ru.json"),
  "zh-Hans": () => require("@academorix/i18n/locales/zh-Hans.json"),
  fr: () => require("@academorix/i18n/locales/fr.json"),
  es: () => require("@academorix/i18n/locales/es.json"),
  "pt-BR": () => require("@academorix/i18n/locales/pt-BR.json"),
  de: () => require("@academorix/i18n/locales/de.json"),
  tr: () => require("@academorix/i18n/locales/tr.json"),
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** The catalogue codes built so far (English always) — read by the tests. */
export const loadedCatalogs = new Set<string>(["en"]);

/** Every catalogue by code, each built on first read; a drop-in for `ACADEMORIX_CATALOGS`. */
export const MOBILE_CATALOGS: Catalogs = (() => {
  const out: Record<string, unknown> = { en: withPhoneWords("en", withPublicWords("en", en)) };
  for (const [code, load] of Object.entries(LOADERS) as [string, () => unknown][]) {
    let built: unknown;
    Object.defineProperty(out, code, {
      enumerable: true,
      get() {
        if (built === undefined) {
          built = withPhoneWords(code, withPublicWords(code, load() as object));
          loadedCatalogs.add(code);
        }
        return built;
      },
    });
  }
  return Object.freeze(out) as Catalogs;
})();
