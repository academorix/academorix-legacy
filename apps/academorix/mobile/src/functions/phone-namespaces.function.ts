import { flattenUnder } from "@academorix/i18n/definitions/public";

import communityPhoneAr from "../../assets/lang/ar/community.phone.json";
import communityPhoneEn from "../../assets/lang/en/community.phone.json";
import videoPhoneAr from "../../assets/lang/ar/video.phone.json";
import videoPhoneDe from "../../assets/lang/de/video.phone.json";
import videoPhoneEn from "../../assets/lang/en/video.phone.json";
import videoPhoneEs from "../../assets/lang/es/video.phone.json";
import videoPhoneFa from "../../assets/lang/fa/video.phone.json";
import videoPhoneFil from "../../assets/lang/fil/video.phone.json";
import videoPhoneFr from "../../assets/lang/fr/video.phone.json";
import videoPhoneHi from "../../assets/lang/hi/video.phone.json";
import videoPhonePtBr from "../../assets/lang/pt-BR/video.phone.json";
import videoPhoneRu from "../../assets/lang/ru/video.phone.json";
import videoPhoneTr from "../../assets/lang/tr/video.phone.json";
import videoPhoneUr from "../../assets/lang/ur/video.phone.json";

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
  // ACA-3996: the video entry's "waiting for processing capacity" words.
  {
    movedFrom: "mobile.video",
    words: {
      en: videoPhoneEn,
      ar: videoPhoneAr,
      de: videoPhoneDe,
      es: videoPhoneEs,
      fa: videoPhoneFa,
      fil: videoPhoneFil,
      fr: videoPhoneFr,
      hi: videoPhoneHi,
      "pt-BR": videoPhonePtBr,
      ru: videoPhoneRu,
      tr: videoPhoneTr,
      ur: videoPhoneUr,
    },
  },
];

/** The phone namespaces' English files, typed: `MobileMessageKey` is built from them. */
export type CommunityPhoneWords = typeof communityPhoneEn;
/** The `video.phone` namespace's English file, typed (ACA-3996). */
export type VideoPhoneWords = typeof videoPhoneEn;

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
