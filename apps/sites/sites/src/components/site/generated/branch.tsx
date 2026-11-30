import {
  SITE_MAP_PROVIDER,
  type PublicProgrammesSection,
  type PublicScheduleSection,
  type PublicTrialsSection,
  type SiteLink as SiteLinkValue,
  type SiteLiveItem,
} from "@academorix/domain";

import { generatedItems, generatedKey, generatedOn, hasGeneratedSource } from "@/src/functions/generated-pages.function";
import { fill } from "@/src/functions/words.function";
import { liveItems, placesLd, sportNames, timeText, tx, weekdayName, weekOrder } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Btn, SiteNavLink, sportName } from "../kit";
import { Crumbs, feeText, LivePage, liveMetadata, resolveLive } from "../live/generated";
import { pageHref, pageWith, weekStartOf, words } from "../live/links";
import { Directions, StaticMap } from "../live/map";
import { MapConsent } from "../live/map-consent";
import { upcomingTrials, wallNow } from "../live/model";
import { agesOf, ProgrammeCard } from "../live/programme-card";
import { TrialRow } from "../sections/trials";
import type { GeneratedPage } from "./types";
import { intl } from "@/src/functions/intl.function";

/*
 * The generated branch page (decision G; canvas SiteBranch P1 and P2, SiteBranchPhone):
 * `/branches/<key>` for each place of a published branches section, built from the live items
 * that run at this branch (content contract §1: each group's, timetable entry's and trial's
 * `branch` key).
 *
 *   1. The quick answer: the sports, the name, one line made from the branch's groups ("Swimming
 *      for ages 4 to 14. Saturday 10:00 to 12:00, Sunday to Thursday 16:00 to 19:15. From
 *      AED 450.00 a month."), the address, the sports and the next free trial, then "Book a free
 *      trial here" and "Get directions"; beside it the place on the static map with its number.
 *   2. "Groups at this branch": the programme cards, and the way to every programme filtered to
 *      this branch.
 *   3. "Training times each week": a group by weekday table (today marked, "Rest" elsewhere), how
 *      long sessions last and "Full timetable" filtered to this branch.
 *   4. "Next free trials here" beside "Visit or call" (the address and directions).
 *   5. "About this branch": the academy's words about the place.
 *   6. The brand band: Book a free trial and Register.
 *
 * Each band only when it has something to say; the bands alternate their ground. A key the live
 * data does not hold is a 404. JSON-LD (a SportsActivityLocation) only when the place has a name
 * and an address. The branch's phone, email, opening hours and its own "about" points are not in
 * the public data (a backend gap): the page leaves them out rather than invent them.
 */

/** Trial dates shown on the page. */
const TRIALS = 3;

interface Group {
  item: SiteLiveItem;
  register: SiteLinkValue | null | undefined;
}

/** The groups that run at this branch, each once, with the register link of their section. */
function groupsAt(ctx: SiteCtx, key: string): Group[] {
  const out = new Map<string, Group>();
  for (const p of ctx.doc.pages)
    for (const s of p.sections)
      if (s.kind === "programmes")
        for (const item of liveItems(ctx.live, s.id) ?? [])
          if (item.branch === key && !out.has(item.key))
            out.set(item.key, { item, register: (s as PublicProgrammesSection).register });
  return [...out.values()];
}

/** The timetable entries at this branch (the groups' own times when no timetable is published). */
function timedAt(ctx: SiteCtx, key: string, groups: Group[]): SiteLiveItem[] {
  const out = new Map<string, SiteLiveItem>();
  for (const p of ctx.doc.pages)
    for (const s of p.sections)
      if (s.kind === "schedule")
        for (const item of liveItems(ctx.live, (s as PublicScheduleSection).id) ?? [])
          if (item.branch === key && !out.has(item.key)) out.set(item.key, item);
  if (!out.size) for (const g of groups) out.set(g.item.key, g.item);
  return [...out.values()].filter((i) => (i.slots ?? []).length > 0);
}

/** The trial dates still to come at this branch, soonest first, with their booking link. */
function trialsAt(ctx: SiteCtx, key: string) {
  const now = wallNow(ctx.now, ctx.live?.timeZone ?? "UTC").wall;
  return ctx.doc.pages
    .flatMap((p) => p.sections.filter((x): x is PublicTrialsSection => x.kind === "trials"))
    .flatMap((sec) =>
      upcomingTrials(liveItems(ctx.live, sec.id) ?? [], now)
        .filter((i) => i.branch === key)
        .map((item) => ({ item, booking: sec.booking })),
    )
    .sort((a, b) => (a.item.startsAt ?? "").localeCompare(b.item.startsAt ?? ""))
    .filter((x, i, all) => all.findIndex((y) => y.item.key === x.item.key) === i);
}

const minutes = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * The branch's week in words: each run of days with the same first start and last end, in the
 * academy's order ("Saturday 10:00 to 12:00, Sunday to Thursday 16:00 to 19:15").
 */
function weekLine(ctx: SiteCtx, items: readonly SiteLiveItem[]): string {
  const c = ctx.words.content;
  const span = new Map<number, { start: string; end: string }>();
  for (const s of items.flatMap((i) => i.slots ?? [])) {
    const cur = span.get(s.weekday);
    span.set(s.weekday, {
      start: !cur || s.start < cur.start ? s.start : cur.start,
      end: !cur || s.end > cur.end ? s.end : cur.end,
    });
  }
  const runs: { days: number[]; start: string; end: string }[] = [];
  let prevTrained = false;
  for (const d of weekOrder(weekStartOf(ctx.doc))) {
    const sp = span.get(d);
    const last = runs[runs.length - 1];
    if (sp && prevTrained && last && last.start === sp.start && last.end === sp.end)
      last.days.push(d);
    else if (sp) runs.push({ days: [d], ...sp });
    prevTrained = !!sp;
  }
  const list = new Intl.ListFormat(intl(ctx.locale), { style: "long", type: "unit" });
  return list.format(
    runs.map((r) => {
      const first = weekdayName(r.days[0]!, ctx.locale, "long");
      const days =
        r.days.length > 1
          ? fill(c.daysSpan, {
              from: first,
              to: weekdayName(r.days[r.days.length - 1]!, ctx.locale, "long"),
            }, ctx.locale)
          : first;
      const time = fill(c.timeRange, {
        start: timeText(r.start, ctx.locale),
        end: timeText(r.end, ctx.locale),
      }, ctx.locale);
      return `${days} ${time}`;
    }),
  );
}

/** The quick answer's line, from the groups at this branch. */
function answerLine(ctx: SiteCtx, it: SiteLiveItem, groups: Group[], timed: SiteLiveItem[]) {
  const c = ctx.words.content;
  const sports = sportNames(it.sports, (k) => sportName(ctx, k));
  const list = new Intl.ListFormat(intl(ctx.locale), { style: "long", type: "conjunction" });
  const out: string[] = [];
  const mins = groups.map((g) => g.item.minAge).filter((n): n is number => typeof n === "number");
  const maxs = groups.map((g) => g.item.maxAge).filter((n): n is number => typeof n === "number");
  if (sports.length)
    out.push(
      mins.length && maxs.length && mins.length === groups.length && maxs.length === groups.length
        ? fill(c.sportsForAges, {
            sports: list.format(sports),
            min: Math.min(...mins),
            max: Math.max(...maxs),
          }, ctx.locale)
        : fill(c.sportsOnly, { sports: list.format(sports) }, ctx.locale),
    );
  const week = weekLine(ctx, timed);
  if (week) out.push(`${week}.`);
  // The lowest fee, when every group shows one in the same currency and cadence.
  const fees = groups.map((g) => g.item.fee ?? null);
  const first = fees[0];
  if (
    first &&
    fees.every((f) => f && f.currency === first.currency && f.cadence === first.cadence)
  ) {
    const low = fees.reduce((a, b) => (b!.amountMinor < a!.amountMinor ? b : a), first);
    const text = feeText(ctx, low);
    if (text && low!.amountMinor > 0) out.push(fill(c.fromFee, { fee: text }, ctx.locale));
  }
  return out.join(" ");
}

/** "Sessions last 45 to 75 minutes." from the slots' lengths. */
function lengthLine(ctx: SiteCtx, timed: readonly SiteLiveItem[]): string {
  const c = ctx.words.content;
  const lens = timed
    .flatMap((i) => i.slots ?? [])
    .map((s) => minutes(s.end) - minutes(s.start))
    .filter((n) => n > 0);
  if (!lens.length) return "";
  const lo = Math.min(...lens);
  const hi = Math.max(...lens);
  return lo === hi ? fill(c.sessionsLastOne, { min: lo }, ctx.locale) : fill(c.sessionsLast, { min: lo, max: hi }, ctx.locale);
}

/** The group by weekday table (canvas SiteBranch "Training times each week"). */
function WeekTable({ ctx, items, label }: { ctx: SiteCtx; items: SiteLiveItem[]; label: string }) {
  const c = ctx.words.content;
  const order = weekOrder(weekStartOf(ctx.doc));
  const today = wallNow(ctx.now, ctx.live?.timeZone ?? "UTC").weekday;
  const at = (d: number) => (d === today ? "st-today" : undefined);
  return (
    <table className="w4-tt st-ltt">
      <caption className="sr">{fill(c.weeklyAt, { branch: label }, ctx.locale)}</caption>
      <thead>
        <tr>
          <th scope="col">{c.group}</th>
          {order.map((d) => (
            <th className={at(d)} key={d} scope="col">
              <abbr title={weekdayName(d, ctx.locale, "long")}>{weekdayName(d, ctx.locale)}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {items.map((it) => {
          const ages = agesOf(ctx, it);
          return (
            <tr key={it.key}>
              <th scope="row">
                {t(ctx, it.label)}
                {ages ? <small>{ages}</small> : null}
              </th>
              {order.map((d) => {
                const slots = (it.slots ?? []).filter((s) => s.weekday === d);
                return slots.length ? (
                  <td className={at(d)} key={d}>
                    {slots.map((s) => timeText(s.start, ctx.locale)).join(", ")}
                  </td>
                ) : (
                  <td className={["st-rest", at(d)].filter(Boolean).join(" ")} key={d}>
                    {ctx.v2.rest}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A band's ground: the bands after the answer alternate plain and raised. */
const ground = (n: number) => (n % 2 === 0 ? "st-sec" : "st-sec st-sec-alt");

export const branchPage: GeneratedPage = {
  kind: "branch",
  matches: (path, doc) =>
    generatedKey(path, "branch") !== null && hasGeneratedSource(doc, "branch"),
  needsLive: true,
  render: (input) => {
    const hit = resolveLive(input, "branch");
    if (!hit) return null;
    const all = generatedItems(input.found.v2, input.live, "branch").map((g) => g.item);
    const n = all.findIndex((i) => i.key === hit.key) + 1;
    const it = hit.item;
    return (
      <LivePage
        hit={hit}
        input={input}
        kind="branch"
        ld={(ctx, org) =>
          placesLd(
            [
              {
                name: t(ctx, it.label),
                address: t(ctx, it.address),
                location: it.location ?? null,
              },
            ],
            org,
          )
        }
      >
        {(ctx) => {
          const w = words(ctx);
          const c = ctx.words.content;
          const label = t(ctx, it.label);
          const address = t(ctx, it.address);
          const about = t(ctx, it.description);
          const sports = sportNames(it.sports, (k) => sportName(ctx, k));
          const groups = groupsAt(ctx, it.key);
          const timed = timedAt(ctx, it.key, groups);
          const trials = trialsAt(ctx, it.key);
          const next = trials[0]?.item ?? null;
          const answer = answerLine(ctx, it, groups, timed);
          const programmesPage = pageWith(ctx, "programmes");
          const timetablePage = pageWith(ctx, "schedule");
          const trialsPage = pageWith(ctx, "trials");
          const filtered = (path: string) => `${path}?branch=${encodeURIComponent(it.key)}`;
          const book = trials.find((x) => x.booking)?.booking ?? null;
          const register = groups.find((g) => g.register)?.register ?? null;
          const details = generatedOn(ctx.doc, "programme");
          const nextText = next?.startsAt
            ? fill(c.trialAt, {
                date: new Intl.DateTimeFormat(intl(ctx.locale), {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                }).format(new Date(`${next.startsAt.slice(0, 10)}T12:00:00Z`)),
                time: timeText(next.startsAt.slice(11, 16), ctx.locale),
              }, ctx.locale)
            : "";
          const bookHere = book ? (
            <Btn ctx={ctx} link={book} look="ghost">
              {c.bookHere}
            </Btn>
          ) : trialsPage ? (
            <SiteNavLink ctx={ctx} className="st-btn st-btn-ghost" href={filtered(pageHref(ctx, trialsPage))}>
              {c.bookHere}
            </SiteNavLink>
          ) : (
            <Btn ctx={ctx} link={ctx.doc.header.button} look="ghost" />
          );
          // One place: its pin in the middle, with its number from the list.
          const pin = [{ key: it.key, n, x: 56, y: 58 }];
          let band = 0;
          return (
            <>
              <section aria-labelledby="page-h" className="st-sec st-tight st-sec-alt">
                <div className="st-wrap">
                  <div className={it.location ? "st-split st-wide" : undefined}>
                    <div className="st-stack">
                      <Crumbs ctx={ctx} hit={hit} />
                      {sports.length || t(ctx, it.place) ? (
                        <span className="st-eyebrow">
                          {[...sports, t(ctx, it.place)].filter(Boolean).join(" · ")}
                        </span>
                      ) : null}
                      <h1 className="st-h1" id="page-h">
                        {label}
                      </h1>
                      {answer || address || sports.length || nextText ? (
                        <div className="st-answer">
                          {answer ? <p>{answer}</p> : null}
                          {address || sports.length || nextText ? (
                            <dl>
                              {address ? (
                                <div>
                                  <dt>{ctx.labels.address}</dt>
                                  <dd>{address}</dd>
                                </div>
                              ) : null}
                              {sports.length ? (
                                <div>
                                  <dt>{ctx.v2.sports}</dt>
                                  <dd>
                                    {new Intl.ListFormat(intl(ctx.locale), {
                                      style: "long",
                                      type: "conjunction",
                                    }).format(sports)}
                                  </dd>
                                </div>
                              ) : null}
                              {nextText ? (
                                <div>
                                  <dt>{c.nextTrial}</dt>
                                  <dd>{nextText}</dd>
                                </div>
                              ) : null}
                            </dl>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="st-actions">
                        {bookHere}
                        <Directions ctx={ctx} item={it} />
                      </div>
                    </div>
                    {it.location ? (
                      <MapConsent ctx={ctx} provider={SITE_MAP_PROVIDER}>
                        <StaticMap
                          className="st-lmap-one"
                          ctx={ctx}
                          current={it.key}
                          items={[it]}
                          pins={pin}
                        />
                      </MapConsent>
                    ) : null}
                  </div>
                </div>
              </section>

              {groups.length ? (
                <section aria-labelledby="prog-h" className={ground(band++)}>
                  <div className="st-wrap">
                    <div className="st-sec-hr">
                      <div className="st-sec-h">
                        <span className="st-eyebrow">{c.programmesEyebrow}</span>
                        <h2 className="st-h2" id="prog-h">
                          {c.branchGroups}
                        </h2>
                      </div>
                      {programmesPage ? (
                        <SiteNavLink ctx={ctx} className="st-link" href={filtered(pageHref(ctx, programmesPage))}>
                          {w.allProgrammes}
                          <Ic name="arrow" size={16} />
                        </SiteNavLink>
                      ) : null}
                    </div>
                    <div className="st-grid st-c3">
                      {groups.map((g) => (
                        <ProgrammeCard
                          ctx={ctx}
                          details={details}
                          item={g.item}
                          key={g.item.key}
                          register={g.register}
                        />
                      ))}
                    </div>
                  </div>
                </section>
              ) : null}

              {timed.length ? (
                <section aria-labelledby="tt-h" className={ground(band++)}>
                  <div className="st-wrap">
                    <div className="st-sec-hr">
                      <div className="st-sec-h">
                        <span className="st-eyebrow">{c.timetableEyebrow}</span>
                        <h2 className="st-h2" id="tt-h">
                          {c.weeklyTimes}
                        </h2>
                        <p className="st-lead st-muted">
                          {[
                            fill(c.weekStartsOn, {
                              day: weekdayName(
                                weekOrder(weekStartOf(ctx.doc))[0]!,
                                ctx.locale,
                                "long",
                              ),
                            }, ctx.locale),
                            lengthLine(ctx, timed),
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        </p>
                      </div>
                      {timetablePage ? (
                        <SiteNavLink ctx={ctx} className="st-link" href={filtered(pageHref(ctx, timetablePage))}>
                          {w.fullTimetable}
                          <Ic name="arrow" size={16} />
                        </SiteNavLink>
                      ) : null}
                    </div>
                    <div className="st-lscroll">
                      <WeekTable ctx={ctx} items={timed} label={label} />
                    </div>
                  </div>
                </section>
              ) : null}

              <section aria-labelledby={trials.length ? "trial-h" : "ct-h"} className={ground(band++)}>
                <div className="st-wrap">
                  <div className={trials.length ? "st-split st-wide st-top" : undefined}>
                    {trials.length ? (
                      <div>
                        <div className="st-sec-h">
                          <span className="st-eyebrow">{c.trialsEyebrow}</span>
                          <h2 className="st-h2" id="trial-h">
                            {c.trialsHere}
                          </h2>
                        </div>
                        <ul className="st-ltrials">
                          {trials.slice(0, TRIALS).map((x) => (
                            <TrialRow
                              booking={x.booking}
                              ctx={ctx}
                              detail={agesOf(ctx, x.item).toLocaleLowerCase(ctx.locale) || undefined}
                              item={x.item}
                              key={x.item.key}
                            />
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div className="st-stack">
                      <div className="st-sec-h">
                        <span className="st-eyebrow">{c.contactEyebrow}</span>
                        <h2 className="st-h2" id="ct-h">
                          {c.visitOrCall}
                        </h2>
                      </div>
                      {address ? (
                        <ul className="st-facts">
                          <li>
                            <Ic name="pin" />
                            {address}
                          </li>
                        </ul>
                      ) : null}
                      <span className="row g16">
                        <Directions ctx={ctx} item={it} />
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {about ? (
                <section aria-labelledby="ab-h" className={ground(band++)}>
                  <div className="st-wrap">
                    <div className="st-sec-h">
                      <h2 className="st-eyebrow" id="ab-h">
                        {c.aboutBranch}
                      </h2>
                      <p className="st-lead st-muted">{about}</p>
                    </div>
                  </div>
                </section>
              ) : null}

              {book || trialsPage || register ? (
                <section aria-labelledby="cta-h" className="st-sec st-cta st-sec-brand">
                  <div className="st-wrap">
                    <div className="st-cta-words">
                      <h2 className="st-h2" id="cta-h">
                        {c.ctaTitle}
                      </h2>
                      <p className="st-lead">{c.ctaBody}</p>
                    </div>
                    <div className="st-actions" data-st-primary="">
                      {book ? (
                        <Btn ctx={ctx} link={book}>
                          {c.bookTrial}
                        </Btn>
                      ) : trialsPage ? (
                        <SiteNavLink ctx={ctx}
                          className="st-btn"
                          href={filtered(pageHref(ctx, trialsPage))}
                        >
                          {c.bookTrial}
                        </SiteNavLink>
                      ) : null}
                      <Btn
                        ctx={ctx}
                        link={register}
                        look={book || trialsPage ? "ghost" : "fill"}
                      />
                    </div>
                  </div>
                </section>
              ) : null}
            </>
          );
        }}
      </LivePage>
    );
  },
  metadata: (input) => {
    const hit = resolveLive(input, "branch");
    if (!hit) return null;
    const about =
      tx(hit.item.description, input.locale, input.fallback) ||
      tx(hit.item.address, input.locale, input.fallback);
    return liveMetadata(input, hit, "branch", about);
  },
};
