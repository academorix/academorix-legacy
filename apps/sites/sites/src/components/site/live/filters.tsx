import type { SiteLiveItem } from "@academorix/domain";
import type { ReactNode } from "react";

import { fill } from "@/src/functions/words.function";
import { weekdayName } from "@/src/functions/v2-view.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { hrefIn, SiteNavLink, sportName } from "../kit";
import { weekStartOf, words } from "./links";
import {
  AGE_BANDS,
  bandParam,
  filterHref,
  isFiltered,
  type FilterParam,
  type LiveFilter,
  weekOrder,
} from "./model";
import { siteList } from "@/src/functions/intl.function";

/*
 * The filter chips of a live list (canvas SiteProgrammes, SiteTimetable, SiteCoaches): one row per
 * filter, each choice a plain link to this page with that query parameter (`readFilter` in ./model.ts), read on
 * the server; no script, no cookie, no stored choice. The chosen chip is the ink fill with a tick
 * and `aria-current` (selected never looks like hovered); "All …" clears the parameter. A row is
 * only drawn when it splits the list (two choices or more). `end` sits at the end of the last row
 * (the coaches' count).
 */

export interface FilterChoice {
  /** The parameter's value (`football`, a branch key, `8-11`). */
  value: string;
  label: string;
  /** A glyph before the words (a sport's pictogram). */
  icon?: ReactNode;
}

export interface FilterGroup {
  param: FilterParam;
  /** The group's name ("Sport"), also its accessible name. */
  label: string;
  /** The "everything" choice ("All sports"). */
  all: string;
  choices: FilterChoice[];
  /** The value the address chose, or null. */
  current: string | null;
}

/** The address of this page in the visited language (filter links keep the path). */
export const baseHref = (ctx: SiteCtx) => hrefIn(ctx, ctx.path);

/** The fragment a filter link returns to: the list's own anchor. */
export const filterAnchor = (sectionId: string) => `f-${sectionId}`;

export function FilterBar({
  ctx,
  sectionId,
  groups,
  end,
  keep,
  sheet = false,
}: {
  ctx: SiteCtx;
  sectionId: string;
  groups: FilterGroup[];
  end?: ReactNode;
  /** Parameters every chip keeps (a widget frame's options and `by=filter`). */
  keep?: Readonly<Record<string, string>>;
  /**
   * On a phone the rows fold into a Filters sheet (canvas SiteTimetablePhone): a `<details>` whose
   * summary says what is chosen ("All branches · All sports"); a desktop keeps the rows.
   */
  sheet?: boolean;
}) {
  const shown = groups.filter((g) => g.choices.length >= 2);
  if (!shown.length) return end ? <div className="st-filterbar">{end}</div> : null;
  const base = baseHref(ctx);
  const anchor = filterAnchor(sectionId);
  const chip = (g: FilterGroup, value: string | null, label: string, icon?: ReactNode) => {
    const on = g.current === value;
    return (
      <SiteNavLink
        ctx={ctx}
        aria-current={on ? "true" : undefined}
        className={on ? "chip on" : "chip"}
        data-selected={on ? "true" : undefined}
        href={filterHref(base, ctx.query, { [g.param]: value }, anchor, keep)}
        key={value ?? ""}
        rel="nofollow"
      >
        {on ? <Ic name="check" size={14} /> : icon}
        {label}
      </SiteNavLink>
    );
  };
  const rows = shown.map((g, i) => (
    <div aria-label={g.label} className="st-filters" key={g.param} role="group">
      <span aria-hidden="true" className="st-filters-l">
        {g.label}
      </span>
      {chip(g, null, g.all)}
      {g.choices.map((c) => chip(g, c.value, c.label, c.icon))}
      {i === shown.length - 1 ? end : null}
    </div>
  ));
  if (!sheet)
    return (
      <div className="st-filterbar" id={anchor}>
        {rows}
      </div>
    );
  const chosen = shown
    .map((g) => g.choices.find((c) => c.value === g.current)?.label ?? g.all)
    .join(" · ");
  return (
    <>
      <div className="st-filterbar st-lbar" id={anchor}>
        {rows}
      </div>
      <details className="st-sheet st-lsheet">
        <summary>
          <Ic>
            <path d="M4 6h16M7 12h10M10 18h4" />
          </Ic>
          {ctx.words.content.filters}
          <span className="st-meta st-lsheet-m">{chosen}</span>
          <Ic className="st-lsheet-v" name="chevronDown" />
        </summary>
        <div className="st-sheet-b">{rows}</div>
      </details>
    </>
  );
}

/** The sport row: the sports these items carry that the registry knows, as words only (the board's chips). */
export function sportGroup(ctx: SiteCtx, sports: readonly string[], f: LiveFilter): FilterGroup {
  const w = words(ctx);
  return {
    param: "sport",
    label: w.sport,
    all: w.allSports,
    current: f.sport,
    choices: sports.flatMap((k) => {
      const name = sportName(ctx, k);
      return name ? [{ value: k, label: name }] : [];
    }),
  };
}

/** The branch row: the site's branches these items run at, in the branches section's order. */
export function branchGroup(
  ctx: SiteCtx,
  branches: readonly { key: string; label: string }[],
  f: LiveFilter,
): FilterGroup {
  const c = ctx.words.content;
  return {
    param: "branch",
    label: c.branch,
    all: c.allBranches,
    current: f.branch,
    choices: branches.map((b) => ({ value: b.key, label: b.label })),
  };
}

/** The age row: the bands that split these groups. */
export function ageGroup(ctx: SiteCtx, bands: readonly number[], f: LiveFilter): FilterGroup {
  const w = words(ctx);
  return {
    param: "age",
    label: w.age,
    all: w.anyAge,
    current: f.age === null ? null : bandParam(f.age),
    choices: bands.map((i) => {
      const b = AGE_BANDS[i]!;
      return {
        value: bandParam(i),
        label:
          b.max === null
            ? fill(w.agesFrom, { min: b.min }, ctx.locale)
            : b.min === 0
              ? fill(ctx.v2.agesUpTo, { max: b.max }, ctx.locale)
              : fill(ctx.v2.ages, { min: b.min, max: b.max }, ctx.locale),
      };
    }),
  };
}

/**
 * The "no match" state (canvas SiteGenStates "A filtered timetable with no match"): the chosen
 * filters as selected chips under "Filters" (each one a link that drops it), what is missing in
 * words, where and on which days the sport does run when the items say so, and one way on:
 * "Clear filters". It stands in for the filter rows.
 */
export function NoMatch({
  ctx,
  f,
  sectionId,
  branchName,
  runsAt,
  days = [],
}: {
  ctx: SiteCtx;
  f: LiveFilter;
  sectionId: string;
  branchName: string | null;
  /** The branches the chosen sport runs at, by name (empty: no line). */
  runsAt: readonly string[];
  /** The weekdays it runs on, by number (0 Sunday), in the academy's order. */
  days?: readonly number[];
}) {
  if (!isFiltered(f)) return null;
  const c = ctx.words.content;
  const w = words(ctx);
  const sport = f.sport ? sportName(ctx, f.sport) : null;
  const band = f.age === null ? null : bandParam(f.age);
  const title =
    sport && branchName
      ? fill(c.noSportAt, { sport, branch: branchName }, ctx.locale)
      : sport
        ? fill(c.noSport, { sport }, ctx.locale)
        : branchName
          ? fill(c.nothingAt, { branch: branchName }, ctx.locale)
          : c.clearFilters;
  const and = {
    format: (xs: readonly string[]) => siteList(ctx.locale, xs, { type: "conjunction" }),
  };
  const base = baseHref(ctx);
  const anchor = filterAnchor(sectionId);
  const chosen: { param: FilterParam; label: string }[] = [
    ...(sport ? [{ param: "sport" as const, label: sport }] : []),
    ...(branchName ? [{ param: "branch" as const, label: branchName }] : []),
    ...(band ? [{ param: "age" as const, label: `${w.age} ${band}` }] : []),
  ];
  const dayNames = days.map((d) => weekdayName(d, ctx.locale, "long"));
  return (
    <>
      <div aria-label={c.filters} className="st-filters st-lchosen" id={anchor} role="group">
        <span aria-hidden="true" className="st-filters-l">
          {c.filters}
        </span>
        {chosen.map((x) => (
          <SiteNavLink
            ctx={ctx}
            aria-current="true"
            className="chip on"
            data-selected="true"
            href={filterHref(base, ctx.query, { [x.param]: null }, anchor)}
            key={x.param}
            rel="nofollow"
          >
            <Ic name="check" size={14} />
            {x.label}
          </SiteNavLink>
        ))}
      </div>
      <div className="ap-empty">
        <span className="ap-eic">
          <Ic name="info" />
        </span>
        <b className="st-h4">{title}</b>
        {sport && runsAt.length ? (
          <p className="st-small st-muted">
            {dayNames.length
              ? fill(
                  c.runsAtOn,
                  {
                    sport,
                    branches: and.format(runsAt),
                    days: and.format(dayNames),
                  },
                  ctx.locale,
                )
              : fill(c.runsAt, { sport, branches: and.format(runsAt) }, ctx.locale)}
          </p>
        ) : null}
        <SiteNavLink ctx={ctx} className="st-btn st-btn-sm" href={filterHref(base, undefined, {})}>
          {c.clearFilters}
        </SiteNavLink>
      </div>
    </>
  );
}

/** The weekdays these items train on, in the academy's week order (for the "no match" line). */
export function runDays(ctx: SiteCtx, items: readonly SiteLiveItem[]): number[] {
  const used = new Set(items.flatMap((i) => (i.slots ?? []).map((x) => x.weekday)));
  return weekOrder(weekStartOf(ctx.doc)).filter((d) => used.has(d));
}
