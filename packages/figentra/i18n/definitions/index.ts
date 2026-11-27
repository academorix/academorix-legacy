import type { MessageKey } from "../src/core/translator";
import ar from "../locales/ar.json";
import bn from "../locales/bn.json";
import de from "../locales/de.json";
import en from "../locales/en.json";
import es from "../locales/es.json";
import fa from "../locales/fa.json";
import fil from "../locales/fil.json";
import fr from "../locales/fr.json";
import hi from "../locales/hi.json";
import ml from "../locales/ml.json";
import ptBR from "../locales/pt-BR.json";
import ru from "../locales/ru.json";
import tr from "../locales/tr.json";
import ur from "../locales/ur.json";
import zhHans from "../locales/zh-Hans.json";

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
} = { en, ar, hi, ur, bn, ml, fil, fa, ru, "zh-Hans": zhHans, fr, es, "pt-BR": ptBR, de, tr };

/** Every message key — `t()` in the apps is checked against it. */
export type AcademorixMessageKey = MessageKey<typeof en>;
