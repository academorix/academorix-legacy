import { unwrapIsolate } from "../core/rtl";
import type { FallbackRenderer } from "../react/context";

/**
 * The web's mark for a fallback text (`I18nProvider renderFallback`): `<bdi lang dir>`, which the
 * browser isolates (`unicode-bidi: isolate`), so an English consent point inside a Persian page is
 * read as English and keeps its own order. The plain-text isolate the translator added is dropped:
 * the element does that job.
 */
export const markFallbackWeb: FallbackRenderer = (text, { lang, dir }) => (
  <bdi lang={lang} dir={dir}>
    {unwrapIsolate(text)}
  </bdi>
);
