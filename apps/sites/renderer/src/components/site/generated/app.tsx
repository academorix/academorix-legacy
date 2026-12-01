import type { PublicSiteDocument, SiteLocale } from "@academorix/domain";

import { LOCALES } from "@/src/functions/locales.function";
import { fill, hasOwnWords, wordsFor, type SiteWordsData } from "@/src/functions/words.function";

import {
  AppFeats,
  AppIcon,
  AppPhone,
  AppQr,
  AppSheet,
  getAppTitle,
  StoreBadges,
} from "../app/parts";
import { bookingMetadata } from "../booking/meta";
import { bookingLocales } from "../booking/model";
import { Ic } from "../icons";
import { AcademyShell, generatedCtx } from "../page";
import type { GeneratedPage } from "./types";

/*
 * The app page, `/app` (canvas SiteGetApp "the app page, /app"; EditorApp "The app page"): the
 * app's icon and name, "Your week at <academy>, on your phone", both store badges and the QR code
 * (the link opens the right store), what families do in the app, how an invite works and three
 * questions. The app is the document's `app`: the academy's own store app once it is live, else
 * the Academorix app with the academy chosen. Off when the service sent no app or the academy
 * switched the page off (a 404); a page the academy wrote at `/app` always wins. The academy's own
 * app also shows its phone picture (`AppPhone`, the iPhone frame with "This week") beside the QR
 * code in the hero's end column; the Academorix app's page keeps the QR code alone. A phone shows
 * neither (you are on the phone already; 80-app.css).
 */
const PATH = "/app";

const on = (doc: PublicSiteDocument) => !!doc.app && doc.app.page !== false;

export const appPage: GeneratedPage = {
  kind: "app",
  matches: (path, doc) => path === PATH && on(doc),
  needsLive: false,
  render(input) {
    const doc = input.found.v2;
    const app = doc.app;
    if (!app || !on(doc)) return null;
    const w = wordsFor(input.found.words, input.locale).kinds;
    const ctx = generatedCtx({
      found: input.found,
      path: PATH,
      title: titles(input.found.words),
      locale: input.locale,
      fallback: input.fallback,
      languages: bookingLocales(doc),
      live: null,
      now: input.now,
    });
    const academy = ctx.academy.name;
    const own = app.which === "own";
    return (
      <AcademyShell ctx={ctx} ld={[]}>
        <AppSheet />
        <section aria-labelledby="app-h" className="st-sec">
          <div className="st-wrap">
            <div className="ap-page">
              <div className="col ap-g20">
                <div className="row g16">
                  <AppIcon app={app} ctx={ctx} size="xl" />
                  <span className="col g2">
                    <b className="st-h3">{app.name}</b>
                    <span className="st-small st-muted">
                      {own ? fill(w.ownAppOf, { academy }, ctx.locale) : w.freeForFamilies}
                    </span>
                  </span>
                </div>
                <h1 className="st-h1 ap-h1" id="app-h">
                  {own ? fill(w.pageH1Own, { academy }, ctx.locale) : getAppTitle(ctx, app)}
                </h1>
                <p className="st-lead st-muted">
                  {own ? w.pageLeadOwn : fill(w.leadShared, { academy }, ctx.locale)}
                </p>
                {own ? null : (
                  <ol className="ap-steps">
                    {w.stepsShared.map((step, i) => (
                      <li key={i}>
                        <span className="st-pinnum">{i + 1}</span>
                        <span>{fill(step, { academy }, ctx.locale)}</span>
                      </li>
                    ))}
                  </ol>
                )}
                <StoreBadges app={app} ctx={ctx} />
              </div>
              {own ? (
                <div className="ap-end">
                  <AppPhone app={app} ctx={ctx} />
                  <AppQr app={app} ctx={ctx} layout="v" lead={w.scanOpensStore} />
                </div>
              ) : (
                <AppQr app={app} ctx={ctx} layout="v" lead={w.scanOpensStore} />
              )}
            </div>
          </div>
        </section>
        <section aria-labelledby="what-h" className="st-sec st-sec-alt">
          <div className="st-wrap">
            <div className="st-sec-h">
              <span className="st-eyebrow">{w.inTheApp}</span>
              <h2 className="st-h2" id="what-h">
                {w.whatFamiliesDo}
              </h2>
            </div>
            <AppFeats cols="c4" ctx={ctx} />
          </div>
        </section>
        <section aria-labelledby="inv-h" className="st-sec">
          <div className="st-wrap">
            <div className="st-split">
              <div className="col ap-g24">
                <div className="st-sec-h">
                  <span className="st-eyebrow">{w.invites}</span>
                  <h2 className="st-h2" id="inv-h">
                    {w.inviteH}
                  </h2>
                  <p className="st-lead st-muted">{w.inviteLead}</p>
                </div>
                <ol className="ap-steps">
                  {w.inviteSteps.map((step, i) => (
                    <li key={i}>
                      <span className="st-pinnum">{i + 1}</span>
                      <span>{fill(step, { academy }, ctx.locale)}</span>
                    </li>
                  ))}
                </ol>
                <p className="row g8 top-a st-small st-muted">
                  <Ic name="info" size={18} />
                  <span>{w.inviteNote}</span>
                </p>
              </div>
              <div className="col ap-g16">
                <h3 className="st-h3">{w.questions}</h3>
                <div className="st-faq">
                  {w.faq.map((f, i) => (
                    <details className="st-q" key={f.q} open={i < 2}>
                      <summary>
                        {f.q}
                        <Ic className="st-q-more" name="plus" size={18} />
                        <Ic className="st-q-less" name="minus" size={18} />
                      </summary>
                      <p>{fill(!own && f.aShared ? f.aShared : f.a, { app: app.name, academy }, ctx.locale)}</p>
                    </details>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </AcademyShell>
    );
  },
  metadata(input) {
    const doc = input.found.v2;
    if (!on(doc)) return null;
    const w = wordsFor(input.found.words, input.locale).kinds;
    return bookingMetadata(input, {
      base: PATH,
      title: w.pageTitle,
      description: doc.app
        ? doc.app.which === "own"
          ? fill(w.pageH1Own, { academy: input.found.academy.name }, input.locale)
          : fill(w.getShared, { academy: input.found.academy.name }, input.locale)
        : w.pageTitle,
      real: true,
      atBase: true,
    });
  },
};

/** The page's title in every language (the tab and the phone menu). */
function titles(words: SiteWordsData): Partial<Record<SiteLocale, string>> {
  return Object.fromEntries(
    LOCALES.filter((l) => hasOwnWords(words, l)).map((l) => [l, wordsFor(words, l).kinds.pageTitle]),
  );
}
