import type { PublicSiteDocument, SiteLocale } from "@academorix/domain";
import type { CSSProperties, ReactNode } from "react";

import type { EmbedOptions, EmbedWidget } from "@/lib/embed";
import { LABELS } from "@/lib/labels";
import { siteTheme } from "@/lib/site-theme";
import { FRAME } from "@/lib/strings/frame";
import { WIDGETS } from "@/lib/strings/widgets";
import { V2_LABELS } from "@/lib/v2-labels";
import { liveItems } from "@/lib/v2-view";

import { WidgetShell } from "../widget-shell";
import { BranchesBody, OpenDayBody, ProgrammesBody, TimetableBody, TrialBody } from "./bodies";
import { Down, Limited, Nothing, type WidgetCtx } from "./common";
import { sitePhone, todayIn, upcomingTrials, widgetSection, type WidgetLive } from "./data";

/*
 * One widget frame (study 03 §7, canvas EmbedCatalogue / EmbedTrialHost / EmbedFallback): the
 * academy's theme on a wrapper (the theme attribute decides light, dark or the visitor's setting),
 * the widget shell, and the body of the asked widget from the site's own published choices.
 * `data-embed-root` is what frame.js measures; `data-embed-theme` is what it switches when the
 * host page changes theme.
 */
export function EmbedFrame(props: {
  widget: EmbedWidget;
  options: EmbedOptions;
  doc: PublicSiteDocument;
  academy: {
    name: string;
    logo: string | null;
    primary: string | null | undefined;
    brandColor: string | null | undefined;
    radius: unknown;
  };
  siteAddress: string;
  locale: SiteLocale;
  live: WidgetLive;
  now: Date;
}) {
  const { widget, options, doc, academy, locale, live, now } = props;
  const theme = siteTheme({
    primary: academy.primary,
    brandColor: academy.brandColor,
    radius: academy.radius,
    design: {
      ...doc.design,
      mode: "light",
      preset: doc.design.preset === "clean" ? "clean" : "bold",
    },
  });
  const w = WIDGETS[locale];
  const hit = widgetSection(doc, widget);
  const ctx: WidgetCtx = {
    doc,
    page: hit?.page ?? { id: "embed", path: "/", title: {}, sections: [] },
    locale,
    fallback: doc.defaultLocale,
    languages: [locale],
    labels: LABELS[locale],
    v2: V2_LABELS[locale],
    frame: FRAME[locale],
    live: live.state === "ok" ? live.data : null,
    now,
    academy: { name: academy.name, logo: academy.logo },
    path: hit?.page.path ?? "/",
    w,
  };
  let body: ReactNode;
  if (!hit) body = <Nothing ctx={ctx} />;
  else if (live.state === "limited") body = <Limited ctx={ctx} phone={sitePhone(doc)} />;
  else if (live.state === "unavailable") body = <Down ctx={ctx} />;
  else {
    const items = liveItems(live.data, hit.section.id) ?? [];
    const today = todayIn(live.data.timeZone, now);
    const s = hit.section;
    const common = { ctx, page: hit.page, items };
    body =
      s.kind === "schedule" ? (
        <TimetableBody {...common} section={s} />
      ) : s.kind === "programmes" ? (
        <ProgrammesBody {...common} section={s} />
      ) : s.kind === "branches" ? (
        <BranchesBody {...common} section={s} />
      ) : s.kind === "trials" && widget === "trial" ? (
        <TrialBody {...common} items={upcomingTrials(items, today)} section={s} />
      ) : s.kind === "trials" ? (
        <OpenDayBody {...common} items={upcomingTrials(items, today)} section={s} />
      ) : null;
  }
  // The theme attribute decides the mode: light (plain .ax), dark, or the visitor's setting.
  const mode = options.theme === "dark" ? "dark" : options.theme === "auto" ? "st-auto" : null;
  const html = theme.htmlClass
    .split(" ")
    .filter((c) => c !== "dark" && c !== "st-auto" && c !== "st-night");
  return (
    <div
      className={[...html, mode].filter(Boolean).join(" ")}
      data-embed-id={options.id ?? undefined}
      data-embed-root=""
      data-embed-theme={options.theme}
      style={theme.style as CSSProperties | undefined}
    >
      <div
        className={[theme.bodyClass, "st-embed-page", options.inDialog ? "st-in-dialog" : null]
          .filter(Boolean)
          .join(" ")}
      >
        <WidgetShell
          academy={{ name: academy.name, logo: academy.logo }}
          look={options.look}
          poweredBy={FRAME[locale].poweredBy}
          siteAddress={props.siteAddress}
          title={w.title[widget]}
        >
          {body}
        </WidgetShell>
      </div>
    </div>
  );
}
