import type { SiteAppSection } from "@academorix/domain";

import { fill } from "@/lib/strings/frame";

import {
  AppFeats,
  AppIcon,
  AppPhone,
  AppQr,
  AppSheet,
  appOf,
  appWords,
  getAppTitle,
  InviteLine,
  StoreBadges,
} from "../app/parts";
import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section } from "../kit";

/*
 * Get the app (canvas SiteGetApp, SiteSectionsText "Get the app"): no fields of its own beyond an
 * optional title and line; the plan decides which app. With the academy's own store app (branded
 * app add-on, live in both stores): "Get the Elite Sports app", what families do in it, both store
 * badges, the app on a phone and a QR code for computers. Otherwise the Academorix app: "Get the
 * Academorix app, then find <academy>", three steps, the badges and the QR code of
 * `academorix.com/app?academy=<slug>`, which opens the app with the academy chosen. Nothing when
 * the service sent no app.
 */
export function AppSection({ s, ctx, first }: { s: SiteAppSection; ctx: SiteCtx; first: boolean }) {
  const app = appOf(ctx);
  if (!app) return null;
  const w = appWords(ctx);
  const H = first ? "h1" : "h2";
  const hid = `app-${s.id}`;
  const title = t(ctx, s.title) ? <W ctx={ctx} v={s.title} /> : getAppTitle(ctx, app);
  const own = app.which === "own";
  const lead = t(ctx, s.intro) ? (
    <W ctx={ctx} v={s.intro} />
  ) : own ? (
    fill(w.leadOwn, { academy: ctx.academy.name })
  ) : (
    fill(w.leadShared, { academy: ctx.academy.name })
  );
  const head = (
    <div className="st-sec-h">
      <span className="st-eyebrow">
        {own ? fill(w.appEyebrowOwn, { app: app.name }) : w.appEyebrow}
      </span>
      <H className="st-h2" id={hid}>
        {title}
      </H>
      <p className="st-lead st-muted">{lead}</p>
    </div>
  );
  return (
    <Section className="ap-sec-app" ctx={ctx} label={undefined} s={s}>
      <AppSheet />
      <FallbackLine ctx={ctx} s={s} />
      {own ? (
        <div className="ap-own">
          <div className="col ap-g24">
            {head}
            <AppFeats ctx={ctx} />
            <div className="row g16 wrap">
              <StoreBadges app={app} ctx={ctx} />
            </div>
            <InviteLine app={app} ctx={ctx} />
          </div>
          <AppPhone app={app} ctx={ctx} />
          <AppQr app={app} ctx={ctx} layout="v" lead={w.scanToGet} />
        </div>
      ) : (
        <div className="col ap-g24">
          {head}
          <div className="row g12">
            <AppIcon app={app} ctx={ctx} size="lg" />
            <span className="col g2">
              <b className="st-h4" lang={ctx.locale === "en" ? undefined : "en"}>
                {app.name}
              </b>
              <span className="st-small st-muted">{w.freeForFamilies}</span>
            </span>
          </div>
          <ol className="ap-steps">
            {w.stepsShared.map((step, i) => (
              <li key={i}>
                <span className="st-pinnum">{i + 1}</span>
                <span>{fill(step, { academy: ctx.academy.name })}</span>
              </li>
            ))}
          </ol>
          <StoreBadges app={app} ctx={ctx} />
          <p className="st-small st-muted">{w.inTheAppLine}</p>
          <AppQr app={app} ctx={ctx} layout="sm" lead={w.scanToGet} />
          <InviteLine app={app} ctx={ctx} />
        </div>
      )}
    </Section>
  );
}
