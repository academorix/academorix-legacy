import type { SiteLocale } from "@academorix/domain";
import type { ReactNode } from "react";

import { isRtl } from "@/src/functions/locales.function";
import { fill } from "@/src/functions/words.function";

import { Crest } from "./media";

/*
 * The frame of an embeddable widget (canvas EmbedTrialHost / EmbedCatalogue; site.css part 16):
 * what the iframe on an academy's own website shows. It resets its own font and colours, so
 * nothing of the host page reaches it. Looks: card (default), plain (blends in), compact (320 px
 * columns). "Powered by Academorix" stays at its foot unless the academy has the white label
 * add-on (not in the public data yet: backend gap). The site address is shown in mono so a
 * visitor sees whose widget it is. The frame is a document of its own, so it is the page's one `main`
 * and its title the page's one `h1` (drawn at the heading size of the board, not the page one).
 */
export type WidgetLook = "card" | "plain" | "compact";

export function WidgetShell({
  title,
  academy,
  locale,
  look = "card",
  siteAddress,
  poweredBy,
  children,
  footer,
  tag,
}: {
  /** The widget's job in words ("Book a free trial"): its heading and accessible name. */
  title: string;
  academy: { name: string; logo: string | null };
  /** The widget's language, so the academy's name keeps its order inside a right-to-left name. */
  locale?: SiteLocale;
  look?: WidgetLook;
  /** The academy's public site host, shown at the foot (`elite.sites.academorix.com`). */
  siteAddress: string | null;
  /** "Powered by" in the widget's language; null hides the line (white label). */
  poweredBy: string | null;
  children: ReactNode;
  footer?: ReactNode;
  /** A tag at the end of the head (the Test key tag of a `pk_test_` frame). */
  tag?: ReactNode;
}) {
  const cls = [
    "st-widget",
    look === "plain" ? "st-look-plain" : null,
    look === "compact" ? "st-look-compact" : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <main
      aria-label={fill("{title} · {name}", { title, name: academy.name }, locale)}
      className={cls}
      dir={locale ? (isRtl(locale) ? "rtl" : "ltr") : undefined}
      lang={locale}
    >
      <div className="st-widget-h">
        <Crest logo={academy.logo} name={academy.name} size="sm" />
        <span className="col grow" style={{ gap: 0 }}>
          <h1 className="st-h4">{title}</h1>
          <span className="st-meta">{academy.name}</span>
        </span>
        {tag}
      </div>
      <div className="st-widget-b">{children}</div>
      {(footer ?? (poweredBy || siteAddress)) ? (
        <div className="st-widget-f">
          {footer ?? (
            <>
              {poweredBy ? (
                <span className="st-powered">
                  {poweredBy} <b lang="en">Academorix</b>
                </span>
              ) : (
                <span />
              )}
              {siteAddress ? (
                <span className="mono" dir="ltr" lang="en">
                  {siteAddress}
                </span>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </main>
  );
}
