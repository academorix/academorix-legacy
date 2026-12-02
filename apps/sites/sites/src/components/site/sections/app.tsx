import { siteAppSectionOn, type SiteAppSection } from "@academorix/domain";

import { fill } from "@/src/functions/words.function";

import { AppIcon, AppQr, AppSheet, appOf, appWords, getAppTitle, StoreBadges } from "../app/parts";
import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section } from "../kit";

/*
 * Get the app (board EditorSectionAppDownload, "On the site"): a compact band on the raised
 * surface. The words are at the start (the eyebrow "The app", the title in the third size, the
 * line), the store badges under them, and on a computer a QR card at the end ("On a computer?");
 * on a phone the app's icon sits above the words and the QR card is left out (you are on the
 * phone). No fields of its own beyond an optional title and line; the plan decides which app:
 * the academy's own store app ("Get the Elite Sports app", its badges when live) or the
 * Academorix app ("Get the Academorix app, then find <academy>", the QR code of
 * `academorix.com/app?academy=<slug>`, which opens the app with the academy chosen). Each of the App
 * Store badge, the Google Play badge and the QR card can be switched off in the section's panel
 * (`appStore`, `googlePlay`, `qr`, on unless false; the server will not publish all three off). The full page
 * with what families do in the app is the generated /app page (generated/app.tsx). Nothing when
 * the service sent no app.
 */
export function AppSection({ s, ctx, first }: { s: SiteAppSection; ctx: SiteCtx; first: boolean }) {
  const app = appOf(ctx);
  if (!app) return null;
  const w = appWords(ctx);
  const H = first ? "h1" : "h2";
  const hid = `app-${s.id}`;
  const title = t(ctx, s.title) ? <W ctx={ctx} v={s.title} /> : getAppTitle(ctx, app);
  const lead = t(ctx, s.intro) ? (
    <W ctx={ctx} v={s.intro} />
  ) : (
    fill(w.leadOwn, { academy: ctx.academy.name }, ctx.locale)
  );
  return (
    <Section className="sx-adsec" ctx={ctx} label={undefined} s={s} tone="alt">
      <AppSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="sx-adrow">
        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          <span className="sx-adicon">
            <AppIcon app={app} ctx={ctx} size="lg" />
          </span>
          <div className="st-sec-h" style={{ marginBlockEnd: 0 }}>
            <span className="st-eyebrow">{w.appEyebrow}</span>
            <H className="st-h3" id={hid}>
              {title}
            </H>
            <p className="st-small st-muted">{lead}</p>
          </div>
          <StoreBadges
            app={app}
            ctx={ctx}
            show={{
              appStore: siteAppSectionOn(s, "appStore"),
              googlePlay: siteAppSectionOn(s, "googlePlay"),
            }}
          />
        </div>
        {siteAppSectionOn(s, "qr") ? (
          <AppQr app={app} ctx={ctx} layout="sm" lead={w.scanToGet} />
        ) : null}
      </div>
    </Section>
  );
}
