import type { MessageKey } from "../translator";
import ar from "../../../assets/lang/ar.json";
import bn from "../../../assets/lang/bn.json";
import de from "../../../assets/lang/de.json";
import en from "../../../assets/lang/en.json";
import type enVenue from "../../../assets/lang/en/venue.json";
import es from "../../../assets/lang/es.json";
import fa from "../../../assets/lang/fa.json";
import fil from "../../../assets/lang/fil.json";
import fr from "../../../assets/lang/fr.json";
import hi from "../../../assets/lang/hi.json";
import ml from "../../../assets/lang/ml.json";
import ptBR from "../../../assets/lang/pt-BR.json";
import ru from "../../../assets/lang/ru.json";
import tr from "../../../assets/lang/tr.json";
import ur from "../../../assets/lang/ur.json";
import zhHans from "../../../assets/lang/zh-Hans.json";

import { withPublicCatalogs, type PublicMessageKey } from "./public";

// The locale list lives in ./locales.ts (no catalogue import); re-exported here for every existing caller.
export { ACADEMORIX_LOCALES, type AcademorixLocale } from "./locales";

// Annotated: the inferred literal type of three full catalogs is too large for a declaration file
// (TS7056 in the tsdown dts build); `typeof en` keeps the same type without spelling it out.
export const ACADEMORIX_CATALOGS: {
  readonly en: typeof en;
  readonly ar: typeof ar;
  readonly hi: typeof hi;
  readonly ur: typeof ur;
  readonly bn: typeof bn;
  readonly ml: typeof ml;
  readonly fil: typeof fil;
  readonly fa: typeof fa;
  readonly ru: typeof ru;
  readonly "zh-Hans": typeof zhHans;
  readonly fr: typeof fr;
  readonly es: typeof es;
  readonly "pt-BR": typeof ptBR;
  readonly de: typeof de;
  readonly tr: typeof tr;
} = /* @__PURE__ */ withPublicCatalogs({
  // Each language is built on its first read: its flat catalogue plus the public namespaces' words
  // (`errors`, `common`; ACA-3070) under their old dotted keys (./public.ts).
  // The call is marked pure so a bundle that takes only `ACADEMORIX_LOCALES` from this module (the
  // console) drops `ACADEMORIX_CATALOGS` and its fifteen flat catalogues, as it did while this was a
  // plain object literal; unmarked, the call kept all fifteen in one ~15 MB chunk.
  en,
  ar,
  hi,
  ur,
  bn,
  ml,
  fil,
  fa,
  ru,
  "zh-Hans": zhHans,
  fr,
  es,
  "pt-BR": ptBR,
  de,
  tr,
});

/**
 * Every message key — `t()` in the apps is checked against it. The keys of a catalogue part (locales/<lang>/<part>.json,
 * locales/parts.json) are keys like any other: the part is where they are stored, so English's parts join the main file here.
 * The public namespaces' words (`errors`, `common`) join under their old dotted keys (ACA-3070, ./public.ts).
 */
export type AcademorixMessageKey = MessageKey<typeof en & typeof enVenue> | PublicMessageKey;
