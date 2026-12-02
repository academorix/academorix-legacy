import type { FallbackRenderer } from "../react/context";

/**
 * The web's mark for a fallback text (`I18nProvider renderFallback`): `<bdi lang dir>`, which the
 * browser isolates (`unicode-bidi: isolate`), so an English consent point inside a Persian or Urdu
 * page is read as English and keeps its own order. The element does the isolating: the text inside
 * is the translator's plain string, with no bidi control character (CTO, ACA-3020).
 */
export const markFallbackWeb: FallbackRenderer = (text, { lang, dir }) => (
  <bdi lang={lang} dir={dir}>
    {text}
  </bdi>
);
