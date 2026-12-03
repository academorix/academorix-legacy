import { flattenUnder } from "@academorix/i18n/definitions/public";

import aiPhoneAr from "../../assets/lang/ar/ai.phone.json";
import aiPhoneEn from "../../assets/lang/en/ai.phone.json";

import cardShareEn from "../../assets/lang/en/card.share.json";
import communityPhoneAr from "../../assets/lang/ar/community.phone.json";
import communityPhoneEn from "../../assets/lang/en/community.phone.json";
import medicalAccessEn from "../../assets/lang/en/medical.access.json";
import medicalEn from "../../assets/lang/en/medical.json";
import videoPhoneEn from "../../assets/lang/en/video.phone.json";

/*
 * The phone's own module locale namespaces (ACA-3070; ADR 0084 section 10), under their old dotted keys.
 *
 * A phone module keeps its words in `apps/academorix/mobile/assets/lang/<locale>/<id>.json` and declares
 * the namespace in `src/modules/<m>/<id>.locale.ts` (`movedFrom` is the dotted prefix code reads them by).
 * Until the phone's generated namespace loader lands, this adds each namespace's words into a language's
 * catalogue under that prefix, the way `withPublicWords` adds the public ones: `t("mobile.community.…")`
 * resolves as if the key were in the flat catalogue. A language with no file for a namespace has none of
 * its words, so the translator falls back to English.
 *
 * English is built at start-up with the English catalogue; every other language's file is read only when
 * that language's catalogue is first read (src/functions/catalogs.function.ts), so the fifteen-language
 * medical namespaces do not all load at start-up.
 *
 * The namespaces: `community.phone` (ACA-3163: the community video consent words, en + ar), `medical`
 * (ACA-3195: the on-duty coach's medical card), `medical.access` (ACA-3500: the medical read reason),
 * `card.share` (ACA-3607: the child's card share sheet), `video.phone` (ACA-3996: the video entry's
 * "waiting for processing capacity" words) and `ai.phone` (ACA-3880: the Assistant's saved-conversation
 * swipe labels and the Connected apps audit line).
 */

/** One phone namespace: its `movedFrom` prefix, its English file and a reader per other catalogue code. */
interface PhoneNamespace {
  readonly movedFrom: string;
  readonly en: object;
  readonly load: Readonly<Record<string, () => object>>;
}

/* eslint-disable @typescript-eslint/no-require-imports -- a lazy require is the point (see above) */
/** `medical` (src/modules/medical/medical.locale.ts). */
const MEDICAL: PhoneNamespace = {
  movedFrom: "mobile.medicalCard",
  en: medicalEn,
  load: {
    ar: () => require("../../assets/lang/ar/medical.json"),
    hi: () => require("../../assets/lang/hi/medical.json"),
    ur: () => require("../../assets/lang/ur/medical.json"),
    bn: () => require("../../assets/lang/bn/medical.json"),
    ml: () => require("../../assets/lang/ml/medical.json"),
    fil: () => require("../../assets/lang/fil/medical.json"),
    fa: () => require("../../assets/lang/fa/medical.json"),
    ru: () => require("../../assets/lang/ru/medical.json"),
    "zh-Hans": () => require("../../assets/lang/zh-Hans/medical.json"),
    fr: () => require("../../assets/lang/fr/medical.json"),
    es: () => require("../../assets/lang/es/medical.json"),
    "pt-BR": () => require("../../assets/lang/pt-BR/medical.json"),
    de: () => require("../../assets/lang/de/medical.json"),
    tr: () => require("../../assets/lang/tr/medical.json"),
  },
};

/** `medical.access` (src/modules/medical/medical.access.locale.ts). */
const MEDICAL_ACCESS: PhoneNamespace = {
  movedFrom: "mobile.medicalAccess",
  en: medicalAccessEn,
  load: {
    ar: () => require("../../assets/lang/ar/medical.access.json"),
    hi: () => require("../../assets/lang/hi/medical.access.json"),
    ur: () => require("../../assets/lang/ur/medical.access.json"),
    bn: () => require("../../assets/lang/bn/medical.access.json"),
    ml: () => require("../../assets/lang/ml/medical.access.json"),
    fil: () => require("../../assets/lang/fil/medical.access.json"),
    fa: () => require("../../assets/lang/fa/medical.access.json"),
    ru: () => require("../../assets/lang/ru/medical.access.json"),
    "zh-Hans": () => require("../../assets/lang/zh-Hans/medical.access.json"),
    fr: () => require("../../assets/lang/fr/medical.access.json"),
    es: () => require("../../assets/lang/es/medical.access.json"),
    "pt-BR": () => require("../../assets/lang/pt-BR/medical.access.json"),
    de: () => require("../../assets/lang/de/medical.access.json"),
    tr: () => require("../../assets/lang/tr/medical.access.json"),
  },
};

/** `card.share` (src/modules/card/card.share.locale.ts). */
const CARD_SHARE: PhoneNamespace = {
  movedFrom: "mobile.cardShare",
  en: cardShareEn,
  load: {
    ar: () => require("../../assets/lang/ar/card.share.json"),
    hi: () => require("../../assets/lang/hi/card.share.json"),
    ur: () => require("../../assets/lang/ur/card.share.json"),
    bn: () => require("../../assets/lang/bn/card.share.json"),
    ml: () => require("../../assets/lang/ml/card.share.json"),
    fil: () => require("../../assets/lang/fil/card.share.json"),
    fa: () => require("../../assets/lang/fa/card.share.json"),
    ru: () => require("../../assets/lang/ru/card.share.json"),
    "zh-Hans": () => require("../../assets/lang/zh-Hans/card.share.json"),
    fr: () => require("../../assets/lang/fr/card.share.json"),
    es: () => require("../../assets/lang/es/card.share.json"),
    "pt-BR": () => require("../../assets/lang/pt-BR/card.share.json"),
    de: () => require("../../assets/lang/de/card.share.json"),
    tr: () => require("../../assets/lang/tr/card.share.json"),
  },
};

/** `video.phone` (src/modules/video/video.phone.locale.ts, ACA-3996): no bn, ml or zh-Hans file yet. */
const VIDEO_PHONE: PhoneNamespace = {
  movedFrom: "mobile.video",
  en: videoPhoneEn,
  load: {
    ar: () => require("../../assets/lang/ar/video.phone.json"),
    hi: () => require("../../assets/lang/hi/video.phone.json"),
    ur: () => require("../../assets/lang/ur/video.phone.json"),
    fil: () => require("../../assets/lang/fil/video.phone.json"),
    fa: () => require("../../assets/lang/fa/video.phone.json"),
    ru: () => require("../../assets/lang/ru/video.phone.json"),
    fr: () => require("../../assets/lang/fr/video.phone.json"),
    es: () => require("../../assets/lang/es/video.phone.json"),
    "pt-BR": () => require("../../assets/lang/pt-BR/video.phone.json"),
    de: () => require("../../assets/lang/de/video.phone.json"),
    tr: () => require("../../assets/lang/tr/video.phone.json"),
  },
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** `community.phone` (src/modules/community/community.phone.locale.ts): en + ar only. */
const COMMUNITY_PHONE: PhoneNamespace = {
  movedFrom: "mobile.community",
  en: communityPhoneEn,
  load: { ar: () => communityPhoneAr },
};

/** `ai.phone` (src/modules/ai/ai.phone.locale.ts, ACA-3880): en + ar only. */
const AI_PHONE: PhoneNamespace = {
  movedFrom: "mobile.ai",
  en: aiPhoneEn,
  load: { ar: () => aiPhoneAr },
};

/** Every phone module namespace; keep in step with the `*.locale.ts` declarations under src/modules. */
export const PHONE_NAMESPACES: readonly PhoneNamespace[] = [
  COMMUNITY_PHONE,
  MEDICAL,
  MEDICAL_ACCESS,
  CARD_SHARE,
  VIDEO_PHONE,
  AI_PHONE,
];

/** The phone namespaces' English files, typed: `MobileMessageKey` is built from them. */
export type CommunityPhoneWords = typeof communityPhoneEn;
export type MedicalWords = typeof medicalEn;
export type MedicalAccessWords = typeof medicalAccessEn;
export type CardShareWords = typeof cardShareEn;
/** The `video.phone` namespace's English file, typed (ACA-3996). */
export type VideoPhoneWords = typeof videoPhoneEn;
/** The `ai.phone` namespace's English file, typed (ACA-3880). */
export type AiPhoneWords = typeof aiPhoneEn;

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
    const file = code === "en" ? ns.en : ns.load[code]?.();
    if (file) flattenUnder(file, ns.movedFrom, out);
  }
  return { ...catalog, ...out } as C;
}
