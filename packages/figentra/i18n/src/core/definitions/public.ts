/**
 * The public locale namespaces under their old dotted keys (ADR 0084 section 10.3, ADR 0085 section 5.3,
 * ACA-3070).
 *
 * A public namespace is read by every surface: `errors` (the error contract's code messages, owned by
 * `@academorix/domain`) and `common` (this package's shared words). Until each surface's generated loader
 * carries them (the console's catalogue loader already does, from the catalogue index; the phone's
 * arrives with its namespace loader), this module adds each back into a language's catalogue under its
 * `movedFrom` prefix, so `t("error.code.<code>")` and `t("common.<path>")` resolve as before the move.
 * `ACADEMORIX_CATALOGS` (./index.ts, through `withPublicCatalogs`) and the phone's per-language catalogues
 * (apps/academorix/mobile/src/functions/catalogs.function.ts) both go through `withPublicWords`.
 *
 * It imports every language of both namespaces (a few entries each; ADR 0085 section 5.2 loads public
 * namespaces in the first chunk anyway) and no flat catalogue, so the phone can import it without
 * building all fifteen. The list must match the catalogue index's public namespaces
 * (src/core/__tests__/public-namespaces.test.ts compares them).
 */
import errorsAr from "@academorix/domain/locales/ar/errors.json";
import errorsBn from "@academorix/domain/locales/bn/errors.json";
import errorsDe from "@academorix/domain/locales/de/errors.json";
import errorsEn from "@academorix/domain/locales/en/errors.json";
import errorsEs from "@academorix/domain/locales/es/errors.json";
import errorsFa from "@academorix/domain/locales/fa/errors.json";
import errorsFil from "@academorix/domain/locales/fil/errors.json";
import errorsFr from "@academorix/domain/locales/fr/errors.json";
import errorsHi from "@academorix/domain/locales/hi/errors.json";
import errorsMl from "@academorix/domain/locales/ml/errors.json";
import errorsPtBR from "@academorix/domain/locales/pt-BR/errors.json";
import errorsRu from "@academorix/domain/locales/ru/errors.json";
import errorsTr from "@academorix/domain/locales/tr/errors.json";
import errorsUr from "@academorix/domain/locales/ur/errors.json";
import errorsZhHans from "@academorix/domain/locales/zh-Hans/errors.json";

import commonAr from "../../../assets/lang/ar/common.json";
import commonBn from "../../../assets/lang/bn/common.json";
import commonDe from "../../../assets/lang/de/common.json";
import commonEn from "../../../assets/lang/en/common.json";
import commonEs from "../../../assets/lang/es/common.json";
import commonFa from "../../../assets/lang/fa/common.json";
import commonFil from "../../../assets/lang/fil/common.json";
import commonFr from "../../../assets/lang/fr/common.json";
import commonHi from "../../../assets/lang/hi/common.json";
import commonMl from "../../../assets/lang/ml/common.json";
import commonPtBR from "../../../assets/lang/pt-BR/common.json";
import commonRu from "../../../assets/lang/ru/common.json";
import commonTr from "../../../assets/lang/tr/common.json";
import commonUr from "../../../assets/lang/ur/common.json";
import commonZhHans from "../../../assets/lang/zh-Hans/common.json";

/** A namespace file: nested by path, a message at each leaf. */
export interface NamespaceWords {
  readonly [segment: string]: string | NamespaceWords;
}

/** One public namespace: its catalogue-index id, its old dotted prefix and its file per language. */
export interface PublicNamespace {
  readonly id: string;
  readonly movedFrom: string;
  readonly words: Readonly<Record<string, NamespaceWords>>;
}

/** The dotted leaf paths of a namespace file, each under `P.`. */
export type NamespaceKeys<T, P extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${P}.${K}` : NamespaceKeys<T[K], `${P}.${K}`>;
}[keyof T & string];

/** The public namespaces' keys under their old dotted names: part of `AcademorixMessageKey`. */
export type PublicMessageKey =
  | NamespaceKeys<typeof errorsEn, "error.code">
  | NamespaceKeys<typeof commonEn, "common">;

/** Every public namespace, in catalogue-index order (`<product>.<id>`). */
export const PUBLIC_NAMESPACES: readonly PublicNamespace[] = [
  {
    id: "academorix.errors",
    movedFrom: "error.code",
    words: {
      ar: errorsAr,
      bn: errorsBn,
      de: errorsDe,
      en: errorsEn,
      es: errorsEs,
      fa: errorsFa,
      fil: errorsFil,
      fr: errorsFr,
      hi: errorsHi,
      ml: errorsMl,
      "pt-BR": errorsPtBR,
      ru: errorsRu,
      tr: errorsTr,
      ur: errorsUr,
      "zh-Hans": errorsZhHans,
    },
  },
  {
    id: "platform.common",
    movedFrom: "common",
    words: {
      ar: commonAr,
      bn: commonBn,
      de: commonDe,
      en: commonEn,
      es: commonEs,
      fa: commonFa,
      fil: commonFil,
      fr: commonFr,
      hi: commonHi,
      ml: commonMl,
      "pt-BR": commonPtBR,
      ru: commonRu,
      tr: commonTr,
      ur: commonUr,
      "zh-Hans": commonZhHans,
    },
  },
];

/** The leaves of a namespace file, nested by path, each under `prefix.`: `{ "common.a.b": "…" }`. */
export function flattenUnder(
  value: unknown,
  prefix: string,
  out: Record<string, string> = {},
): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const [k, v] of Object.entries(value)) flattenUnder(v, `${prefix}.${k}`, out);
  else if (typeof value === "string") out[prefix] = value;
  return out;
}

const wordsByCode = new Map<string, Readonly<Record<string, string>>>();

/**
 * One language's public words under their old dotted keys; a language with no file for a namespace has
 * none of its words (the translator falls back to English).
 *
 * @param code - the catalogue code (`ResolvedLocale.catalog`): `en`, `pt-BR`, `zh-Hans` …
 * @returns the words, built once per code.
 */
export function publicWords(code: string): Readonly<Record<string, string>> {
  let words = wordsByCode.get(code);
  if (!words) {
    const out: Record<string, string> = {};
    for (const ns of PUBLIC_NAMESPACES) {
      const file = ns.words[code];
      if (file) flattenUnder(file, ns.movedFrom, out);
    }
    words = Object.freeze(out);
    wordsByCode.set(code, words);
  }
  return words;
}

/**
 * A language's flat catalogue with the public namespaces' words added back under their old keys.
 *
 * @param code - the catalogue code the catalogue is for.
 * @param catalog - the flat catalogue (`@academorix/i18n/locales/<code>.json`).
 * @returns a new catalogue with the same type; the flat file is never changed.
 */
export function withPublicWords<C extends object>(code: string, catalog: C): C {
  return { ...catalog, ...publicWords(code) } as C;
}

/**
 * Every catalogue with the public namespaces' words added, each built on its first read (an enumerable
 * getter per code), so a reader of one language never copies the other fourteen.
 *
 * @param flat - the flat catalogues by catalogue code.
 * @returns a frozen object with the same codes and types.
 */
export function withPublicCatalogs<T extends Readonly<Record<string, object>>>(flat: T): T {
  const out: Record<string, unknown> = {};
  for (const [code, catalog] of Object.entries(flat)) {
    let built: object | undefined;
    Object.defineProperty(out, code, {
      enumerable: true,
      get: () => (built ??= withPublicWords(code, catalog)),
    });
  }
  return Object.freeze(out) as T;
}
