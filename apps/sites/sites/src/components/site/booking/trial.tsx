import type { Metadata } from "next";
import type { ReactNode } from "react";

import { fill, wordsFor, type BookingStrings } from "@/src/functions/words.function";
import { dateBlock, tx } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import type { GeneratedInput } from "../generated/types";
import { Ic } from "../icons";
import { Btn, hrefIn, PlacesOpen, Unavailable } from "../kit";
import { generatedCtx } from "../page";
import { bookingMetadata, bookingTrail } from "./meta";
import {
  bookingLocales,
  bookingView,
  comma,
  contactWays,
  firstHandOff,
  longDate,
  placeChoices,
  shortDay,
  timeRange,
  TRIAL_BASE,
  trialPicks,
  viewPath,
  type TrialPick,
} from "./model";
import {
  BookingFrame,
  ChoiceCard,
  Choices,
  DateBlock,
  FormNote,
  HandOffNav,
  IDS,
  Notice,
  Picked,
  StepHead,
  Ways,
} from "./parts";

/*
 * The trial booking hand-off (`/trial`; canvas SiteTrialBook step 1 and 2, SiteTrialBookPhone):
 * the academy's upcoming trial dates from its trials sections, a place filter when the dates are
 * in more than one place, then the picked date and the academy's own booking link. The details
 * form, the confirmation code and the done page of the canvas need the public trial-request
 * endpoint that does not exist yet (plan Stage 4): nothing here collects or pretends to send.
 *
 *   /trial               every upcoming date
 *   /trial/at/<place>    the dates at one place
 *   /trial/date/<key>    one date picked: the hand-off
 */

interface TrialModel {
  view: NonNullable<ReturnType<typeof bookingView>>;
  picks: TrialPick[] | null;
}

function model(input: GeneratedInput): TrialModel | null {
  const view = bookingView(input.path, TRIAL_BASE);
  if (!view) return null;
  const picks = trialPicks(input.found.v2, input.live, {
    now: input.now,
    tx,
    fallback: input.fallback,
  });
  return { view, picks };
}

const when = (ctx: SiteCtx, p: TrialPick) =>
  `${longDate(p.item.startsAt, ctx.locale)}${comma(ctx.locale)}${timeRange(p.item.startsAt, p.item.endsAt, ctx.locale)}`;

export function renderTrial(input: GeneratedInput) {
  const m = model(input);
  if (!m) return null;
  const doc = input.found.v2;
  const s = wordsFor(input.found.words, input.locale).booking;
  const ctx = generatedCtx({
    found: input.found,
    path: input.path,
    title: Object.fromEntries(
      bookingLocales(doc).map((l) => [l, wordsFor(input.found.words, l).booking.trialTitle]),
    ),
    locale: input.locale,
    fallback: input.fallback,
    languages: bookingLocales(doc),
    live: input.live,
    now: input.now,
  });
  const name = ctx.academy.name;
  const ways = contactWays(doc);
  const fallbackLink = firstHandOff(doc, "trials");
  const linkOf = (p: TrialPick) => (p.item.bookable ? (p.booking ?? fallbackLink) : null);
  const picks = m.picks;
  const pickKey = m.view.view === "pick" ? m.view.key : null;
  const picked = pickKey && picks ? (picks.find((p) => p.item.key === pickKey) ?? null) : null;
  const pickedLink = picked ? linkOf(picked) : null;
  const ld =
    m.view.view === "list" ? [bookingTrail(input, TRIAL_BASE, s.trialTitle, ctx.labels.home)] : [];
  const aside = ways ? <Ways ctx={ctx} s={s} ways={ways} /> : null;
  const frame = (body: ReactNode) => (
    <BookingFrame aside={aside} ctx={ctx} here={s.trialTitle} ld={ld} s={s}>
      {body}
    </BookingFrame>
  );

  // One date picked and open for booking: the summary and the academy's own booking link.
  if (picked && pickedLink) {
    const place = t(ctx, picked.item.place);
    return frame(
      <>
        <StepHead s={s} step={{ n: 2, total: 2, name: s.stepBook }} title={s.trialTitle} />
        <div className="st-stack bk-step">
          <Picked change={TRIAL_BASE} ctx={ctx} icon="calendar" s={s}>
            {[when(ctx, picked), t(ctx, picked.item.label), place].filter(Boolean).join(" · ")}
          </Picked>
          <FormNote>{fill(s.trialHandOff, { name, date: when(ctx, picked) }, ctx.locale)}</FormNote>
          <HandOffNav back={TRIAL_BASE} ctx={ctx} link={pickedLink} s={s} />
        </div>
      </>,
    );
  }

  const anyLink = !!picks?.some((p) => linkOf(p)) || (!picks && !!fallbackLink);
  const head = (
    <StepHead
      lead={anyLink ? fill(s.trialLead, { name }, ctx.locale) : null}
      s={s}
      step={anyLink && picks ? { n: 1, total: 2, name: s.stepPickDate } : null}
      title={s.trialTitle}
    />
  );
  const noLink = anyLink ? null : (
    <Notice>{fill(ways ? s.byContact : s.notOnline, { name }, ctx.locale)}</Notice>
  );

  // The live list could not be read: say so, and still offer the academy's own link.
  if (!picks)
    return frame(
      <>
        {head}
        <div className="st-stack bk-step">
          {noLink}
          <Unavailable ctx={ctx} />
          {fallbackLink ? (
            <div className="st-actions">
              <Btn ctx={ctx} link={fallbackLink}>
                {t(ctx, fallbackLink.label) || s.continue}
              </Btn>
            </div>
          ) : null}
        </div>
      </>,
    );

  const places = placeChoices(picks);
  const atKey = m.view.view === "at" ? m.view.key : null;
  const at = atKey ? (places.find((p) => p.key === atKey) ?? null) : null;
  const shown = at ? picks.filter((p) => p.place === at.key) : picks;
  const gone = m.view.view === "pick";

  return frame(
    <>
      {head}
      <div className="st-stack bk-step">
        {gone ? <Notice tone="warn">{s.dateGone}</Notice> : null}
        {noLink}
        {picks.length === 0 ? <Notice>{s.noTrials}</Notice> : null}
        {places.length > 1 ? (
          <Choices grid id="bk-where" title={s.where}>
            {[
              <ChoiceCard
                ctx={ctx}
                href={hrefIn(ctx, TRIAL_BASE)}
                key="all"
                meta={
                  <span className="st-meta">
                    {fill(
                      s.nextDate,
                      { date: longDate(picks[0]!.item.startsAt, ctx.locale) },
                      ctx.locale,
                    )}
                  </span>
                }
                selected={!at}
                title={s.everywhere}
              />,
              ...places.map((p) => (
                <ChoiceCard
                  ctx={ctx}
                  href={hrefIn(ctx, viewPath(TRIAL_BASE, { view: "at", key: p.key }))}
                  key={p.key}
                  lead={<Ic name="pin" size={18} />}
                  meta={
                    <span className="st-meta">
                      {fill(s.nextDate, { date: longDate(p.next, ctx.locale) }, ctx.locale)}
                    </span>
                  }
                  selected={at?.key === p.key}
                  title={t(ctx, p.label)}
                />
              )),
            ]}
          </Choices>
        ) : null}
        {shown.length ? (
          anyLink ? (
            <Choices
              id="bk-dates"
              title={at ? fill(s.datesAt, { place: t(ctx, at.label) }, ctx.locale) : s.dates}
            >
              {[
                ...shown.map((p) => (
                  <TrialCard ctx={ctx} key={p.item.key} link={!!linkOf(p)} p={p} s={s} />
                )),
                ...(ways
                  ? [
                      <ChoiceCard
                        ctx={ctx}
                        href={`#${IDS.ways}`}
                        key="none"
                        lead={
                          <span aria-hidden="true" className="st-pict">
                            <Ic name="message" />
                          </span>
                        }
                        meta={<span className="st-meta">{s.noDateSuitsMeta}</span>}
                        title={s.noDateSuits}
                      />,
                    ]
                  : []),
              ]}
            </Choices>
          ) : (
            <section aria-labelledby="bk-dates" className="bk-choice">
              <h2 className="bk-legend" id="bk-dates">
                {at ? fill(s.datesAt, { place: t(ctx, at.label) }, ctx.locale) : s.dates}
              </h2>
              <ul className="bk-trials">
                {shown.map((p) => (
                  <TrialRow ctx={ctx} key={p.item.key} p={p} s={s} />
                ))}
              </ul>
            </section>
          )
        ) : null}
      </div>
    </>,
  );
}

function dateParts(ctx: SiteCtx, p: TrialPick) {
  const d = dateBlock(p.item.startsAt, ctx.locale);
  return { day: shortDay(p.item.startsAt, ctx.locale), num: d.day, month: d.month };
}

/** "17:00–18:00 · Al Barsha pitch" under a date. */
function TrialMeta({ ctx, p }: { ctx: SiteCtx; p: TrialPick }) {
  const place = t(ctx, p.item.place);
  return (
    <span className="st-meta">
      <time dateTime={p.item.startsAt}>{when(ctx, p)}</time>
      {place ? ` · ${place}` : null}
    </span>
  );
}

function Closed({ s }: { s: BookingStrings }) {
  return (
    <span className="st">
      <Ic name="full" size={12} />
      {s.closed}
    </span>
  );
}

/** One date as a choice: a link to its hand-off while it is open, else switched off with the reason. */
function TrialCard({
  ctx,
  s,
  p,
  link,
}: {
  ctx: SiteCtx;
  s: BookingStrings;
  p: TrialPick;
  link: boolean;
}) {
  return (
    <ChoiceCard
      ctx={ctx}
      end={link ? <PlacesOpen ctx={ctx} /> : <Closed s={s} />}
      href={link ? hrefIn(ctx, viewPath(TRIAL_BASE, { view: "pick", key: p.item.key })) : null}
      off={!link}
      lead={<DateBlock {...dateParts(ctx, p)} />}
      meta={<TrialMeta ctx={ctx} p={p} />}
      title={t(ctx, p.item.label)}
    />
  );
}

/** One date shown, not chosen (no hand-off to choose for): the trials section's row. */
function TrialRow({ ctx, s, p }: { ctx: SiteCtx; s: BookingStrings; p: TrialPick }) {
  return (
    <li className="st-trial">
      <DateBlock {...dateParts(ctx, p)} />
      <span className="st-trial-b">
        <b className="st-h4">{t(ctx, p.item.label)}</b>
        <TrialMeta ctx={ctx} p={p} />
      </span>
      {p.item.bookable ? <PlacesOpen ctx={ctx} /> : <Closed s={s} />}
    </li>
  );
}

export function trialMetadata(input: GeneratedInput): Metadata | null {
  const m = model(input);
  if (!m) return null;
  const s = wordsFor(input.found.words, input.locale).booking;
  return bookingMetadata(input, {
    base: TRIAL_BASE,
    title: s.trialTitle,
    description: fill(s.trialDescription, { name: input.found.academy.name }, input.locale),
    real: !!m.picks?.length,
    atBase: m.view.view === "list",
  });
}
