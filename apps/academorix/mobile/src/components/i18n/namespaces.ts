/**
 * The phone app's own locale namespaces (ADR 0084 section 10, ACA-3070, ACA-3607).
 *
 * Phone modules keep their words in their own namespace (`src/modules/<m>/<id>.locale.ts`,
 * `assets/lang/<locale>/<id>.json`, nested by path), never in the shared flat catalogue. Until the phone
 * reads them by typed `<namespace>::<path>` keys, code names each word by a dotted key, so this loader
 * adds every namespace into a language's catalogue under its declaration's `movedFrom` prefix, the way
 * the ops console's loader does (apps/academorix/ops/src/components/i18n/namespaces.ts). English is
 * built at start-up with the English catalogue; every other language's file is required only when that
 * language's catalogue is first read (src/functions/catalogs.function.ts). When a namespace joins, its
 * English file joins `MobileMessageKey` and its files join `MOBILE_NAMESPACES`.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import enCardShare from "../../../assets/lang/en/card.share.json";

/** A namespace file: nested by path, a message at each leaf. */
interface NamespaceWords {
  readonly [segment: string]: string | NamespaceWords;
}

/** The dotted leaf paths of a namespace file nested by path, each under `P.`. */
type NamespaceKeys<T, P extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${P}.${K}` : NamespaceKeys<T[K], `${P}.${K}`>;
}[keyof T & string];

/** Every key the phone's `t()` accepts: the shared catalogue's and the phone namespaces'. */
export type MobileMessageKey =
  | AcademorixMessageKey
  | NamespaceKeys<typeof enCardShare, "mobile.cardShare">;

/** One phone namespace: its dotted prefix, its English words and a loader per other language. */
interface MobileNamespace {
  readonly movedFrom: string;
  readonly en: NamespaceWords;
  readonly load: Readonly<Record<string, () => NamespaceWords>>;
}

/* eslint-disable @typescript-eslint/no-require-imports -- a lazy require is the point (see above) */
/** `card.share` (src/modules/card/card.share.locale.ts). */
const CARD_SHARE: MobileNamespace = {
  movedFrom: "mobile.cardShare",
  en: enCardShare,
  load: {
    ar: () => require("../../../assets/lang/ar/card.share.json"),
    hi: () => require("../../../assets/lang/hi/card.share.json"),
    ur: () => require("../../../assets/lang/ur/card.share.json"),
    bn: () => require("../../../assets/lang/bn/card.share.json"),
    ml: () => require("../../../assets/lang/ml/card.share.json"),
    fil: () => require("../../../assets/lang/fil/card.share.json"),
    fa: () => require("../../../assets/lang/fa/card.share.json"),
    ru: () => require("../../../assets/lang/ru/card.share.json"),
    "zh-Hans": () => require("../../../assets/lang/zh-Hans/card.share.json"),
    fr: () => require("../../../assets/lang/fr/card.share.json"),
    es: () => require("../../../assets/lang/es/card.share.json"),
    "pt-BR": () => require("../../../assets/lang/pt-BR/card.share.json"),
    de: () => require("../../../assets/lang/de/card.share.json"),
    tr: () => require("../../../assets/lang/tr/card.share.json"),
  },
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** Every phone namespace. */
const MOBILE_NAMESPACES: readonly MobileNamespace[] = [CARD_SHARE];

/** The leaves of a namespace file, each under `prefix.`: `{ "mobile.cardShare.sheet.shareImage": "…" }`. */
function flattenUnder(
  value: string | NamespaceWords,
  prefix: string,
  out: Record<string, string>,
): Record<string, string> {
  if (typeof value === "string") out[prefix] = value;
  else for (const [k, v] of Object.entries(value)) flattenUnder(v, `${prefix}.${k}`, out);
  return out;
}

/**
 * A language's catalogue plus the phone namespaces' words it has, under their dotted keys. A language
 * without a namespace file keeps its catalogue as it is (a missing word falls back to English).
 *
 * @param code - the catalogue code (`en`, `ar`, `zh-Hans` …).
 * @param catalog - that language's catalogue (flat words plus the public namespaces).
 * @returns a new catalogue with the same type; the input is never changed.
 */
export function withMobileWords<C extends object>(code: string, catalog: C): C {
  const out: Record<string, string> = { ...(catalog as Record<string, string>) };
  for (const n of MOBILE_NAMESPACES) {
    const words = code === "en" ? n.en : n.load[code]?.();
    if (words) flattenUnder(words, n.movedFrom, out);
  }
  return out as C;
}
