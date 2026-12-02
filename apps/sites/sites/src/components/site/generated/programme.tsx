import {
  type PublicProgrammesSection,
  type PublicQuotesSection,
  type PublicTrialsSection,
  type SiteLiveItem,
  type SiteText,
} from "@academorix/domain";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import {
  generatedKey,
  generatedLocales,
  generatedOn,
  hasGeneratedSource,
} from "@/src/functions/generated-pages.function";
import { fill, wordsFor } from "@/src/functions/words.function";
import {
  coursesLd,
  daysLine,
  liveItems,
  timeText,
  tx,
  weekdayName,
  weekOrder,
} from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Availability, Btn, hrefIn, SiteNavLink, sportName } from "../kit";
import { Crumbs, feeText, LivePage, liveMetadata, resolveLive } from "../live/generated";
import {
  contactPage,
  generatedHref,
  generatedIndex,
  pageHref,
  pageWith,
  weekStartOf,
  words,
} from "../live/links";
import { upcomingTrials, wallNow } from "../live/model";
import { agesOf, branchName } from "../live/programme-card";
import { SportTag } from "../live/sport";
import { AcademyShell, generatedCtx } from "../page";
import { CoachCard } from "../sections/coaches";
import { TrialRow } from "../sections/trials";
import type { GeneratedInput, GeneratedPage } from "./types";
import { siteMoney } from "@/src/functions/intl.function";

/*
 * The generated programme page (decision G; canvas SiteProgrammeP1, SiteProgrammeP2,
 * SiteGenStates "A full group" and "A group taken off the website"): `/programmes/<key>` for each
 * group of a published programmes section.
 *
 *   1. The quick answer: the sport tag and the availability word, the group's name, the academy's
 *      line, the facts (ages, when, fee; "Ask us about fees" when the academy hides fees), then
 *      Book a free trial and Register while the group has places; beside it "Next free trials":
 *      the trial dates still to come for the same sport at the same branch whose ages meet the
 *      group's, each with its Book button (the trials section's booking link). A full group says
 *      so: the waiting list (the academy's register link) and the same group at another branch
 *      that still has places.
 *   2. "Who coaches this group": the coaches the site shows (their own yes) for the group's sport.
 *   3. "Training times" (day, time, where) beside "What it costs" (the group's fee).
 *   4. "What families say": the academy's reviews (role attribution only, never a name).
 *   5. The brand band: Book a free trial and Register.
 *
 * Each band only when it has something to say; the bands alternate their ground. A key the live
 * data no longer holds keeps its address and says the group is not on the website any more, with
 * the way to every programme, answered as a 404 (`gone`; never indexed); an unknown language, a page switched off or no live
 * data is a 404. JSON-LD (a Course) only when the group has a name and the academy's line.
 */

/** Trial dates shown beside the group. */
const NEXT_TRIALS = 3;

/** Coaches and reviews shown on the page. */
const COACHES = 4;
const QUOTES = 2;

/** Whether two age ranges meet (an open end meets everything). */
function agesMeet(a: SiteLiveItem, b: SiteLiveItem): boolean {
  const lo = (n: number | null | undefined, d: number) => (typeof n === "number" ? n : d);
  return lo(a.minAge, 0) <= lo(b.maxAge, Infinity) && lo(b.minAge, 0) <= lo(a.maxAge, Infinity);
}

/** Whether a trial suits the group: same sport, same branch and ages that meet, when both say. */
function suits(trial: SiteLiveItem, group: SiteLiveItem): boolean {
  const ts = trial.sports ?? [];
  const gs = group.sports ?? [];
  if (ts.length && gs.length && !ts.some((k) => gs.includes(k))) return false;
  if (trial.branch && group.branch && trial.branch !== group.branch) return false;
  return agesMeet(trial, group);
}

/** The next trial dates for this group, with the booking link of the section they come from. */
function nextTrials(ctx: SiteCtx, group: SiteLiveItem) {
  const now = wallNow(ctx.now, ctx.live?.timeZone ?? "UTC").wall;
  const sections = ctx.doc.pages.flatMap((p) =>
    p.sections.filter((x): x is PublicTrialsSection => x.kind === "trials"),
  );
  return sections
    .flatMap((sec) =>
      upcomingTrials(liveItems(ctx.live, sec.id) ?? [], now)
        .filter((i) => suits(i, group))
        .map((item) => ({ item, booking: sec.booking })),
    )
    .sort((x, y) => (x.item.startsAt ?? "").localeCompare(y.item.startsAt ?? ""))
    .filter((x, i, all) => all.findIndex((y) => y.item.key === x.item.key) === i)
    .slice(0, NEXT_TRIALS);
}

/** The group's first sport the registry knows. */
const sportOf = (ctx: SiteCtx, it: SiteLiveItem) =>
  (it.sports ?? []).find((k) => sportName(ctx, k)) ?? null;

/**
 * The same group at another branch with places (canvas SiteGenStates "Same group at Al Ain"): the
 * same sport, ages that meet, another branch of the site, not full.
 */
function sameGroupElsewhere(ctx: SiteCtx, it: SiteLiveItem): SiteLiveItem | null {
  const sport = sportOf(ctx, it);
  if (!sport || !it.branch) return null;
  for (const other of generatedIndex(ctx, "programme").values())
    if (
      other.key !== it.key &&
      other.availability !== "full" &&
      other.branch &&
      other.branch !== it.branch &&
      branchName(ctx, other.branch) &&
      sportOf(ctx, other) === sport &&
      agesMeet(other, it)
    )
      return other;
  return null;
}

/** The coaches the site shows for this sport (each once, in the coaches sections' order). */
function groupCoaches(ctx: SiteCtx, sport: string | null): SiteLiveItem[] {
  if (!sport) return [];
  const out = new Map<string, SiteLiveItem>();
  for (const s of ctx.live?.sections ?? [])
    if (s.kind === "coaches")
      for (const c of s.items)
        if ((c.sports ?? []).includes(sport) && !out.has(c.key)) out.set(c.key, c);
  return [...out.values()].slice(0, COACHES);
}

/** The academy's reviews with words in this language (role attribution only). */
function reviews(ctx: SiteCtx) {
  return ctx.doc.pages
    .flatMap((p) => p.sections.filter((x): x is PublicQuotesSection => x.kind === "quotes"))
    .flatMap((s) => s.items ?? [])
    .filter((i) => t(ctx, i.quote))
    .slice(0, QUOTES);
}

/** A band's ground: the bands after the answer alternate raised and plain. */
const ground = (n: number) => (n % 2 === 0 ? "st-sec st-sec-alt" : "st-sec");

function TimesTable({ ctx, it }: { ctx: SiteCtx; it: SiteLiveItem }) {
  const c = ctx.words.content;
  const order = weekOrder(weekStartOf(ctx.doc));
  const slots = [...(it.slots ?? [])].sort(
    (a, b) => order.indexOf(a.weekday) - order.indexOf(b.weekday) || a.start.localeCompare(b.start),
  );
  const where = branchName(ctx, it.branch) || t(ctx, it.place);
  return (
    <table className="w4-tt">
      <caption className="sr">{fill(c.timesCaption, { name: t(ctx, it.label) }, ctx.locale)}</caption>
      <thead>
        <tr>
          <th scope="col">{c.day}</th>
          <th scope="col">{c.time}</th>
          {where ? <th scope="col">{c.where}</th> : null}
        </tr>
      </thead>
      <tbody>
        {slots.map((s) => (
          <tr key={`${s.weekday}-${s.start}`}>
            <th scope="row">{weekdayName(s.weekday, ctx.locale, "long")}</th>
            <td className="st-tnum">
              {fill(c.timeRange, {
                start: timeText(s.start, ctx.locale),
                end: timeText(s.end, ctx.locale),
              }, ctx.locale)}
            </td>
            {where ? <td>{where}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FeeCard({ ctx, fee }: { ctx: SiteCtx; fee: SiteLiveItem["fee"] }) {
  const c = ctx.words.content;
  const w = words(ctx);
  if (!fee)
    return (
      <article className="st-card">
        <h3 className="st-h4">{w.askFees}</h3>
      </article>
    );
  const cadence = fee.cadence as keyof typeof c.cadenceTitle | null | undefined;
  return (
    <article className="st-card">
      {cadence && c.cadenceTitle[cadence] ? (
        <h3 className="st-h4">{c.cadenceTitle[cadence]}</h3>
      ) : null}
      <span className="st-price">
        <b>
          {fee.amountMinor === 0
            ? w.priceFree
            : siteMoney({ amountMinor: fee.amountMinor, currency: fee.currency })}
        </b>
        {fee.amountMinor !== 0 && cadence ? <span>{ctx.v2.cadence[cadence]}</span> : null}
      </span>
    </article>
  );
}

function ProgrammeBody({
  ctx,
  hit,
  section,
}: {
  ctx: SiteCtx;
  hit: Parameters<typeof Crumbs>[0]["hit"];
  section: PublicProgrammesSection;
}) {
  const it = hit.item;
  const w = words(ctx);
  const c = ctx.words.content;
  const label = t(ctx, it.label);
  const about = t(ctx, it.description);
  const ages = agesOf(ctx, it);
  const days = daysLine(it.slots ?? [], ctx.locale);
  const fee = feeText(ctx, it.fee ?? null);
  const full = it.availability === "full";
  const sport = sportOf(ctx, it);
  const trials = full ? [] : nextTrials(ctx, it);
  const trialsPage = pageWith(ctx, "trials");
  const timetable = pageWith(ctx, "schedule");
  const book = trials.find((x) => x.booking)?.booking ?? null;
  const contact = contactPage(ctx);
  const elsewhere = full ? sameGroupElsewhere(ctx, it) : null;
  const coaches = groupCoaches(ctx, sport);
  const quotes = reviews(ctx);
  const timed = (it.slots ?? []).length > 0;
  const bookAction = book ? (
    <Btn ctx={ctx} link={book} look="fill">
      {c.bookTrial}
    </Btn>
  ) : trialsPage ? (
    <SiteNavLink ctx={ctx} className="st-btn" href={pageHref(ctx, trialsPage)}>
      {c.bookTrial}
    </SiteNavLink>
  ) : null;
  let band = 0;
  return (
    <>
      <section aria-labelledby="page-h" className="st-sec st-lgen">
        <div className="st-wrap">
          <Crumbs ctx={ctx} hit={hit} />
          <div className="w4-hero">
            <div className="col g16 st-lstart">
              {sport || it.availability ? (
                <span className="row g8 st-lwrap">
                  {sport ? <SportTag ctx={ctx} sportKey={sport} /> : null}
                  <Availability ctx={ctx} value={it.availability} />
                </span>
              ) : null}
              <h1 className="st-h1" id="page-h">
                {label}
              </h1>
              {about ? <p className="st-lead">{about}</p> : null}
              {full ? (
                <p className="st-small">{section.register ? c.fullWaitNote : c.fullNote}</p>
              ) : null}
              <dl className="w4-facts">
                {ages ? (
                  <div>
                    <dt>{w.ages}</dt>
                    <dd>{ages}</dd>
                  </div>
                ) : null}
                {days ? (
                  <div>
                    <dt>{c.when}</dt>
                    <dd>{days}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>{w.fee}</dt>
                  <dd>{fee ?? w.askFees}</dd>
                </div>
              </dl>
              {full ? (
                section.register || contact || elsewhere ? (
                  <div className="st-actions" data-st-primary="">
                    {section.register ? (
                      <Btn ctx={ctx} link={section.register} look="fill">
                        {c.joinWaitlist}
                      </Btn>
                    ) : contact ? (
                      <SiteNavLink ctx={ctx} className="st-btn" href={pageHref(ctx, contact)}>
                        {w.contactUs}
                      </SiteNavLink>
                    ) : null}
                    {elsewhere ? (
                      <SiteNavLink ctx={ctx} className="st-link" href={generatedHref(ctx, "programme", elsewhere.key)}>
                        {fill(c.sameGroupAt, { branch: branchName(ctx, elsewhere.branch) }, ctx.locale)}
                        <Ic name="arrow" size={16} />
                      </SiteNavLink>
                    ) : null}
                  </div>
                ) : null
              ) : bookAction || section.register ? (
                <div className="st-actions" data-st-primary="">
                  {bookAction}
                  <Btn ctx={ctx} link={section.register} look={bookAction ? "ghost" : "fill"} />
                </div>
              ) : null}
            </div>
            {trials.length ? (
              <div className="st-card st-lnext">
                <h2 className="st-h4">{c.nextTrials}</h2>
                <p className="st-meta">{c.nextTrialsNote}</p>
                <ul className="st-ltrials">
                  {trials.map((x) => (
                    <TrialRow booking={x.booking} ctx={ctx} item={x.item} key={x.item.key} />
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {coaches.length ? (
        <section aria-labelledby="c-h" className={ground(band++)}>
          <div className="st-wrap">
            <div className="st-sec-h">
              <span className="st-eyebrow">{c.coachesEyebrow}</span>
              <h2 className="st-h2" id="c-h">
                {c.groupCoaches}
              </h2>
            </div>
            <ul className="st-grid st-c2 st-lcoaches">
              {coaches.map((x) => (
                <li key={x.key}>
                  <CoachCard ctx={ctx} heading="h3" item={x} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <section aria-labelledby={timed ? "t-h" : "fe-h"} className={ground(band++)}>
        <div className="st-wrap">
          <div className={timed ? "st-split st-top" : undefined}>
            {timed ? (
              <div className="col g16 st-lstart">
                <div className="st-sec-h">
                  <span className="st-eyebrow">{c.timetableEyebrow}</span>
                  <h2 className="st-h2" id="t-h">
                    {c.trainingTimes}
                  </h2>
                </div>
                <TimesTable ctx={ctx} it={it} />
                {timetable ? (
                  <SiteNavLink ctx={ctx} className="st-link" href={pageHref(ctx, timetable)}>
                    {w.fullTimetable}
                    <Ic name="arrow" size={16} />
                  </SiteNavLink>
                ) : null}
              </div>
            ) : null}
            <div className="col g16">
              <div className="st-sec-h">
                <span className="st-eyebrow">{c.feesEyebrow}</span>
                <h2 className="st-h2" id="fe-h">
                  {c.whatItCosts}
                </h2>
              </div>
              <div className="st-grid st-c2">
                <FeeCard ctx={ctx} fee={it.fee ?? null} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {quotes.length ? (
        <section aria-labelledby="r-h" className={ground(band++)}>
          <div className="st-wrap">
            <div className="st-sec-h">
              <span className="st-eyebrow">{c.reviewsEyebrow}</span>
              <h2 className="st-h2" id="r-h">
                {c.familiesSay}
              </h2>
            </div>
            <ul className="st-grid st-c2 st-lquotes">
              {quotes.map((q, i) => (
                <li key={i}>
                  <figure className="st-quote">
                    <span aria-hidden="true" className="st-qmark">
                      <i />
                      <i />
                    </span>
                    <blockquote>{t(ctx, q.quote)}</blockquote>
                    {t(ctx, q.role) ? <figcaption>{t(ctx, q.role)}</figcaption> : null}
                  </figure>
                </li>
              ))}
            </ul>
            <p className="st-meta st-lnote">{c.quotesNote}</p>
          </div>
        </section>
      ) : null}

      {!full && (bookAction || section.register) ? (
        <section aria-labelledby="cta-h" className="st-sec st-cta st-sec-brand">
          <div className="st-wrap">
            <div className="st-cta-words">
              <h2 className="st-h2" id="cta-h">
                {c.ctaTitle}
              </h2>
            </div>
            <div className="st-actions" data-st-primary="">
              {book ? (
                <Btn ctx={ctx} link={book}>
                  {c.bookTrial}
                </Btn>
              ) : trialsPage ? (
                <SiteNavLink ctx={ctx} className="st-btn" href={pageHref(ctx, trialsPage)}>
                  {c.bookTrial}
                </SiteNavLink>
              ) : null}
              <Btn
                ctx={ctx}
                link={section.register}
                look={book || trialsPage ? "ghost" : "fill"}
              />
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}

/**
 * Whether the path names a group the site no longer shows (canvas SiteGenStates "A group taken
 * off the website"): a well-formed key, a published language, programme pages on and the live
 * data here (without it nothing can be said: a 404).
 */
function takenOff(input: GeneratedInput): boolean {
  const doc = input.found.v2;
  return (
    generatedKey(input.path, "programme") !== null &&
    doc.locales.includes(input.locale) &&
    generatedOn(doc, "programme") &&
    input.live !== null
  );
}

/** The "taken off the website" page: the academy's frame, what happened and one way on. */
function TakenOffPage({ input }: { input: GeneratedInput }): ReactNode {
  const c = wordsFor(input.found.words, input.locale).content;
  const title: SiteText = { [input.locale]: c.removedTitle };
  const ctx = generatedCtx({
    found: input.found,
    path: input.path,
    title,
    locale: input.locale,
    fallback: input.fallback,
    languages: generatedLocales(input.found.v2),
    live: input.live,
    now: input.now,
    query: input.query,
  });
  const list = pageWith(ctx, "programmes");
  return (
    <AcademyShell ctx={ctx} ld={[]}>
      <section aria-labelledby="page-h" className="st-sec st-lgen">
        <div className="st-wrap">
          <div className="ap-empty">
            <span className="ap-eic">
              <Ic name="info" />
            </span>
            <h1 className="st-h4" id="page-h">
              {c.removedTitle}
            </h1>
            <p className="st-small st-muted">{c.removedBody}</p>
            <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, list?.path ?? "/")}>
              {c.seeAllProgrammes}
              <Ic name="arrow" size={16} />
            </SiteNavLink>
          </div>
        </div>
      </section>
    </AcademyShell>
  );
}

export const programmePage: GeneratedPage = {
  kind: "programme",
  matches: (path, doc) =>
    generatedKey(path, "programme") !== null && hasGeneratedSource(doc, "programme"),
  needsLive: true,
  render: (input) => {
    const hit = resolveLive(input, "programme");
    if (!hit) return null;
    const it = hit.item;
    return (
      <LivePage
        hit={hit}
        input={input}
        kind="programme"
        ld={(ctx, org) =>
          coursesLd([{ name: t(ctx, it.label), description: t(ctx, it.description) }], org)
        }
      >
        {(ctx) => (
          <ProgrammeBody ctx={ctx} hit={hit} section={hit.section as PublicProgrammesSection} />
        )}
      </LivePage>
    );
  },
  metadata: (input): Metadata | null => {
    const hit = resolveLive(input, "programme");
    if (!hit) return null;
    return liveMetadata(
      input,
      hit,
      "programme",
      tx(hit.item.description, input.locale, input.fallback),
    );
  },
  // A group the live data no longer holds: the same body at its address, answered as a 404 and
  // never indexed, so search engines drop it while a visitor still reads what happened.
  gone: (input) => {
    if (resolveLive(input, "programme") || !takenOff(input)) return null;
    const c = wordsFor(input.found.words, input.locale).content;
    return {
      body: <TakenOffPage input={input} />,
      metadata: {
        title: `${c.removedTitle} · ${input.found.academy.name}`,
        robots: { index: false, follow: false },
      },
    };
  },
};
