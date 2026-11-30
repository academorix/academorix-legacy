import type { PublicSiteDocument, SiteLocale, SiteTerms } from "@academorix/domain";
import type { CSSProperties, ReactNode } from "react";

import type { EmbedOptions, EmbedWidget } from "@/src/functions/embed.function";
import { siteTheme } from "@/src/functions/site-theme.function";
import { liveItems } from "@/src/functions/v2-view.function";
import { fill, type SiteWordsData } from "@/src/functions/words.function";

import { ctxWords, type SiteQuery } from "../ctx";
import { Ic } from "../icons";
import { branchGroup, FilterBar, sportGroup } from "../live/filters";
import { siteBranches } from "../live/links";
import { matches, readFilter } from "../live/model";
import { WidgetShell } from "../widget-shell";
import { BranchesBody, OpenDayBody, ProgrammesBody, TimetableBody, TrialBody } from "./bodies";
import { Down, Limited, Nothing, type WidgetCtx } from "./common";
import { sitePhone, todayIn, upcomingTrials, widgetSection, type WidgetLive } from "./data";
import { EnquiryWidgetBody } from "./forms-enquiry";
import { RegisterWidgetBody } from "./forms-register";
import { ResultsBody } from "./results-body";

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
  /** Every word the frame says (the site data's word catalogue). */
  words: SiteWordsData;
  terms: SiteTerms;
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
  /** The frame address's query (first values): the filters and a form's step and handle. */
  query?: SiteQuery;
  /** The embedding page's origin (from the Referer), or null. */
  parent?: string | null;
}) {
  const { widget, options, doc, academy, locale, live, now } = props;
  const query = props.query ?? {};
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
  const group = ctxWords({ words: props.words, terms: props.terms }, locale);
  const w = group.words.widgets;
  const hit = widgetSection(doc, widget);
  const ctx: WidgetCtx = {
    doc,
    page: hit?.page ?? { id: "embed", path: "/", title: {}, sections: [] },
    locale,
    fallback: doc.defaultLocale,
    languages: [locale],
    ...group,
    live: live.state === "ok" ? live.data : null,
    now,
    academy: { name: academy.name, logo: academy.logo },
    // The frame's own address: a filter chip reloads it with the same options.
    path: `/~embed/${widget}`,
    query,
    w,
    embed: { widget, key: options.key, parent: props.parent ?? null },
  };
  let body: ReactNode;
  if (!hit) body = <Nothing ctx={ctx} />;
  else if (live.state === "limited") body = <Limited ctx={ctx} phone={sitePhone(doc)} />;
  else if (live.state === "unavailable") body = <Down ctx={ctx} />;
  else if (widget === "register") body = <RegisterWidgetBody ctx={ctx} query={query} />;
  else if (widget === "enquiry") body = <EnquiryWidgetBody ctx={ctx} query={query} />;
  else {
    // The host page's narrowing (`only=`): that branch's records alone.
    const all = (liveItems(live.data, hit.section.id) ?? []).filter(
      (i) => !options.only || i.branch === options.only,
    );
    const today = todayIn(live.data.timeZone, now);
    const s = hit.section;
    const page = { ...hit.page };
    // The filter rows of the board (EmbedCatalogue): Branch on the timetable, Sport on the
    // programmes; each a link that reloads the frame. Values are checked against what is listed.
    const sports = new Set(all.flatMap((i) => i.sports ?? []));
    const branches = siteBranches(ctx).filter((b) => all.some((i) => i.branch === b.key));
    const f = readFilter(query, { sports, branches: new Set(branches.map((b) => b.key)) });
    const items = all.filter((i) => matches(i, f));
    // A chip keeps the frame's options; `by=filter` marks the render the Worker counts as a filter.
    const keep = { ...frameQuery(query), by: "filter" };
    const filters =
      s.kind === "schedule" && !options.only ? (
        <FilterBar
          ctx={ctx}
          groups={[branchGroup(ctx, branches, f)]}
          keep={keep}
          sectionId={s.id}
        />
      ) : s.kind === "programmes" ? (
        <FilterBar
          ctx={ctx}
          groups={[sportGroup(ctx, [...sports], f)]}
          keep={keep}
          sectionId={s.id}
        />
      ) : null;
    const common = { ctx, page, items };
    body = (
      <>
        {filters}
        {s.kind === "schedule" ? (
          <TimetableBody {...common} section={s} />
        ) : s.kind === "programmes" ? (
          <ProgrammesBody {...common} section={s} />
        ) : s.kind === "branches" ? (
          <BranchesBody {...common} section={s} />
        ) : s.kind === "results" ? (
          <ResultsBody ctx={ctx} section={s} />
        ) : s.kind === "trials" && widget === "trial" ? (
          <TrialBody {...common} items={upcomingTrials(items, today)} section={s} />
        ) : s.kind === "trials" ? (
          <OpenDayBody {...common} items={upcomingTrials(items, today)} section={s} />
        ) : null}
      </>
    );
  }
  // A test key says so in the head and above the body; a live key never shows the tag.
  if (options.test)
    body = (
      <>
        <p className="st-small st-muted">{w.testLine}</p>
        {body}
      </>
    );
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
          poweredBy={group.frame.poweredBy}
          siteAddress={props.siteAddress}
          tag={
            options.test ? (
              <span className="st-testtag">
                <Ic size={12}>
                  <circle cx="8" cy="15" r="4" />
                  <path d="M11 12l9-9M17 6l3 3M14 9l2 2" />
                </Ic>
                {w.testTag}
              </span>
            ) : null
          }
          locale={locale}
          title={fill(w.title[widget], { name: academy.name }, locale)}
        >
          {body}
        </WidgetShell>
      </div>
    </div>
  );
}

/** The frame options a filter link keeps (the loader's choices and the key), nothing else. */
const FRAME_PARAMS = ["v", "look", "theme", "id", "key", "in", "only"] as const;

export function frameQuery(query: SiteQuery): SiteQuery {
  const out: Record<string, string> = {};
  for (const k of FRAME_PARAMS) if (query[k]) out[k] = query[k];
  return out;
}
