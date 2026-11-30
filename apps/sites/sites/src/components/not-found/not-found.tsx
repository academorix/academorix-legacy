import type { SiteLocale } from "@academorix/domain";

import { Illustration } from "@/src/components/site/media";
import type { PublicSite } from "@/src/functions/site.function";
import { httpsUrl, localizeHref } from "@/src/functions/site-url.function";
import { wordsFor } from "@/src/functions/words.function";

/**
 * "Page not found" on a known academy site: the academy's name, the brand drawing, one line and a
 * link home, in the visited language (ui.md, "Full-page states always carry a brand illustration":
 * `error`, decorative). Plain server-rendered markup: no script, so it works under the CSP.
 */
export function NotFoundView({ found, locale }: { found: PublicSite; locale: SiteLocale }) {
  const fallback = found.site.defaultLocale;
  const labels = wordsFor(found.words, locale).labels;
  const logo = httpsUrl(found.academy.logoUrl);
  const home = localizeHref("/", locale, fallback);
  return (
    <>
      <header className="frame header">
        <a className="brand" href={home}>
          {logo ? <img alt="" height={32} src={logo} width={32} /> : null}
          <span>{found.academy.name}</span>
        </a>
      </header>
      <main className="frame not-found" id="content">
        <Illustration className="not-found-art" name="error" />
        <h1>{labels.notFoundTitle}</h1>
        <p className="lead">{labels.notFoundBody}</p>
        <a className="button" href={home}>
          {labels.notFoundHome}
        </a>
      </main>
    </>
  );
}
