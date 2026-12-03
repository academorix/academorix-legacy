/**
 * The phone's own locale namespaces under their dotted keys (ADR 0084 section 10, ACA-3070; ACA-3280).
 *
 * A phone module declares a namespace (`src/modules/<m>/<id>.locale.ts`) and keeps its words in
 * `apps/academorix/mobile/assets/lang/<locale>/<id>.json`, nested by path; `academorix gen contributions`
 * lists it in the catalogue index. Until the phone's generated namespace loader lands, this module adds
 * each namespace back into a language's catalogue under its declaration's `movedFrom` prefix, so screens
 * read the words with `t("<movedFrom>.<path>")` like any other key (`catalogs.function.ts` wraps every
 * language with `withModuleWords`). A namespace that moves here adds its import lines, its entry in
 * `PHONE_NAMESPACES` and its line in `PhoneModuleKey`.
 *
 * It imports every language of each namespace (a few entries each), never a flat catalogue.
 */
import communityPhoneAr from "../../assets/lang/ar/community.phone.json";
import communityPhoneBn from "../../assets/lang/bn/community.phone.json";
import communityPhoneDe from "../../assets/lang/de/community.phone.json";
import communityPhoneEn from "../../assets/lang/en/community.phone.json";
import communityPhoneEs from "../../assets/lang/es/community.phone.json";
import communityPhoneFa from "../../assets/lang/fa/community.phone.json";
import communityPhoneFil from "../../assets/lang/fil/community.phone.json";
import communityPhoneFr from "../../assets/lang/fr/community.phone.json";
import communityPhoneHi from "../../assets/lang/hi/community.phone.json";
import communityPhoneMl from "../../assets/lang/ml/community.phone.json";
import communityPhonePtBR from "../../assets/lang/pt-BR/community.phone.json";
import communityPhoneRu from "../../assets/lang/ru/community.phone.json";
import communityPhoneTr from "../../assets/lang/tr/community.phone.json";
import communityPhoneUr from "../../assets/lang/ur/community.phone.json";
import communityPhoneZhHans from "../../assets/lang/zh-Hans/community.phone.json";

/** A namespace file: nested by path, a message at each leaf. */
interface NamespaceWords {
  readonly [segment: string]: string | NamespaceWords;
}

/** The dotted leaf paths of a namespace file, each under `P.`. */
type NamespaceKeys<T, P extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${P}.${K}` : NamespaceKeys<T[K], `${P}.${K}`>;
}[keyof T & string];

/** The phone's own namespaces' keys under their dotted names: with `AcademorixMessageKey`, what `t()` takes. */
export type PhoneModuleKey = NamespaceKeys<typeof communityPhoneEn, "mobile.community">;

/** One phone namespace: its catalogue-index id, its `movedFrom` prefix and its file per language. */
interface PhoneNamespace {
  readonly id: string;
  readonly movedFrom: string;
  readonly words: Readonly<Record<string, NamespaceWords>>;
}

/** Every phone namespace (`academorix.<id>` in the catalogue index). */
export const PHONE_NAMESPACES: readonly PhoneNamespace[] = [
  {
    id: "academorix.community.phone",
    movedFrom: "mobile.community",
    words: {
      ar: communityPhoneAr,
      bn: communityPhoneBn,
      de: communityPhoneDe,
      en: communityPhoneEn,
      es: communityPhoneEs,
      fa: communityPhoneFa,
      fil: communityPhoneFil,
      fr: communityPhoneFr,
      hi: communityPhoneHi,
      ml: communityPhoneMl,
      "pt-BR": communityPhonePtBR,
      ru: communityPhoneRu,
      tr: communityPhoneTr,
      ur: communityPhoneUr,
      "zh-Hans": communityPhoneZhHans,
    },
  },
];

/** The leaves of a namespace file, each under `prefix.`. */
function flattenUnder(value: unknown, prefix: string, out: Record<string, string>): void {
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const [k, v] of Object.entries(value)) flattenUnder(v, `${prefix}.${k}`, out);
  else if (typeof value === "string") out[prefix] = value;
}

/** One language's phone-namespace words under their dotted keys; a language with no file has none. */
export function phoneModuleWords(code: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of PHONE_NAMESPACES) {
    const file = n.words[code];
    if (file) flattenUnder(file, n.movedFrom, out);
  }
  return out;
}

/** A language's catalogue with the phone's own namespace words added (the flat file has none of them). */
export function withModuleWords<C extends object>(code: string, catalog: C): C {
  return { ...catalog, ...phoneModuleWords(code) };
}
