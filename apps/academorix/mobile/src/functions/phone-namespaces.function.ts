import { flattenUnder } from "@academorix/i18n/definitions/public";

import communityPhoneAr from "../../assets/lang/ar/community.phone.json";
import communityPhoneEn from "../../assets/lang/en/community.phone.json";

/*
 * The phone's own module locale namespaces (ACA-3070; ADR 0084 section 10), under their old dotted keys.
 *
 * A phone module keeps its words in `apps/academorix/mobile/assets/lang/<locale>/<id>.json` and declares
 * the namespace in `src/modules/<m>/<id>.locale.ts` (`movedFrom` is the dotted prefix code reads them by).
 * Until the phone's generated namespace loader lands, this adds each namespace's words into a language's
 * catalogue under that prefix, the way `withPublicWords` adds the public ones: `t("mobile.community.…")`
 * resolves as if the key were in the flat catalogue. A language with no file for a namespace has none of
 * its words, so the translator falls back to English. The files are a few entries each, imported eagerly.
 *
 * Starts with `community.phone` (ACA-3163: the community video consent words, en + ar).
 */

/** One phone namespace: its `movedFrom` prefix and its file per catalogue code. */
interface PhoneNamespace {
  readonly movedFrom: string;
  readonly words: Readonly<Record<string, object>>;
}

/** Every phone module namespace; keep in step with the `*.locale.ts` declarations under src/modules. */
export const PHONE_NAMESPACES: readonly PhoneNamespace[] = [
  { movedFrom: "mobile.community", words: { en: communityPhoneEn, ar: communityPhoneAr } },
];

/** The phone namespaces' English files, typed: `MobileMessageKey` is built from them. */
export type CommunityPhoneWords = typeof communityPhoneEn;

/**
 * A language's catalogue with the phone's module namespaces' words added under their old dotted keys.
 *
 * @param code - the catalogue code (`en`, `ar`, `pt-BR` …).
 * @param catalog - the catalogue (flat plus public words).
 * @returns a new catalogue with the same type; the input is never changed.
 */
export function withPhoneWords<C extends object>(code: string, catalog: C): C {
  const out: Record<string, string> = {};
  for (const ns of PHONE_NAMESPACES) {
    const file = ns.words[code];
    if (file) flattenUnder(file, ns.movedFrom, out);
  }
  return { ...catalog, ...out } as C;
}
