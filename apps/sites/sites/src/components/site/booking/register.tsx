import type { Metadata } from "next";
import type { ReactNode } from "react";

import { fill, wordsFor } from "@/src/functions/words.function";
import { agesLine, daysLine } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import type { GeneratedInput } from "../generated/types";
import { Availability, Btn, hrefIn, Price, Unavailable } from "../kit";
import { generatedCtx } from "../page";
import { bookingMetadata, bookingTrail } from "./meta";
import {
  bookingLocales,
  bookingView,
  contactWays,
  firstHandOff,
  groupPicks,
  REGISTER_BASE,
  viewPath,
  type GroupPick,
} from "./model";
import {
  BookingFrame,
  ChoiceCard,
  Choices,
  FormNote,
  HandOffNav,
  Notice,
  Picked,
  StepHead,
  Ways,
} from "./parts";

/*
 * The registration hand-off (`/register`; canvas SiteRegister): the groups the academy shows in
 * its programmes sections (public name, ages, training days, the fee where the academy shows it,
 * the availability word), then the picked group and the academy's own registration link. The
 * academy's form, the confirmation code and the done page of the canvas need a public
 * registration endpoint the site can call (the one today is keyed by a tenant id the site does not
 * expose): nothing here collects or pretends to send.
 *
 *   /register                every group
 *   /register/group/<key>    one group picked: the hand-off
 */

function model(input: GeneratedInput) {
  const view = bookingView(input.path, REGISTER_BASE);
  if (!view || view.view === "at") return null;
  return { view, picks: groupPicks(input.found.v2, input.live) };
}

const ages = (ctx: SiteCtx, p: GroupPick) =>
  agesLine(p.item.minAge, p.item.maxAge, {
    ages: ctx.v2.ages,
    agesTo: "",
    agesUpTo: ctx.v2.agesUpTo,
  });

/** "Ages 7 to 9 · Mon, Wed · 17:00" */
const groupMeta = (ctx: SiteCtx, p: GroupPick) =>
  [ages(ctx, p), daysLine(p.item.slots ?? [], ctx.locale)].filter(Boolean).join(" · ");

export function renderRegister(input: GeneratedInput) {
  const m = model(input);
  if (!m) return null;
  const doc = input.found.v2;
  const s = wordsFor(input.found.words, input.locale).booking;
  const ctx = generatedCtx({
    found: input.found,
    path: input.path,
    title: Object.fromEntries(
      bookingLocales(doc).map((l) => [l, wordsFor(input.found.words, l).booking.registerTitle]),
    ),
    locale: input.locale,
    fallback: input.fallback,
    languages: bookingLocales(doc),
    live: input.live,
    now: input.now,
  });
  const name = ctx.academy.name;
  const ways = contactWays(doc);
  const fallbackLink = firstHandOff(doc, "programmes");
  const linkOf = (p: GroupPick) => p.register ?? fallbackLink;
  const picks = m.picks;
  const pickKey = m.view.view === "pick" ? m.view.key : null;
  const picked = pickKey && picks ? (picks.find((p) => p.item.key === pickKey) ?? null) : null;
  const pickedLink = picked ? linkOf(picked) : null;
  const ld =
    m.view.view === "list"
      ? [bookingTrail(input, REGISTER_BASE, s.registerTitle, ctx.labels.home)]
      : [];
  const aside = ways ? <Ways ctx={ctx} s={s} ways={ways} /> : null;
  const frame = (body: ReactNode) => (
    <BookingFrame aside={aside} ctx={ctx} here={s.registerTitle} ld={ld} s={s}>
      {body}
    </BookingFrame>
  );

  // One group picked: the summary and the academy's own registration link.
  if (picked && pickedLink) {
    const label = t(ctx, picked.item.label);
    return frame(
      <>
        <StepHead s={s} step={{ n: 2, total: 2, name: s.stepRegister }} title={s.registerTitle} />
        <div className="st-stack bk-step">
          <Picked change={REGISTER_BASE} ctx={ctx} icon="people" s={s}>
            {[label, groupMeta(ctx, picked)].filter(Boolean).join(" · ")}
          </Picked>
          {picked.showFee ? <Price ctx={ctx} fee={picked.item.fee} /> : null}
          <FormNote>{fill(s.registerHandOff, { name, group: label }, ctx.locale)}</FormNote>
          <HandOffNav back={REGISTER_BASE} ctx={ctx} link={pickedLink} s={s} />
        </div>
      </>,
    );
  }
  // A group that isn't shown (any more), or a page with no link to hand off to: 404.
  if (m.view.view === "pick") return null;

  const anyLink = picks ? picks.some((p) => linkOf(p)) : !!fallbackLink;
  const head = (
    <StepHead
      lead={anyLink ? fill(s.registerLead, { name }, ctx.locale) : null}
      s={s}
      step={anyLink && picks ? { n: 1, total: 2, name: s.stepPickGroup } : null}
      title={s.registerTitle}
    />
  );
  const noLink = anyLink ? null : (
    <Notice>{fill(ways ? s.byContact : s.notOnline, { name }, ctx.locale)}</Notice>
  );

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

  return frame(
    <>
      {head}
      <div className="st-stack bk-step">
        {noLink}
        {picks.length === 0 ? <Notice>{s.noGroups}</Notice> : null}
        {picks.length ? (
          <Choices id="bk-groups" title={s.groups}>
            {picks.map((p) => (
              <ChoiceCard
                ctx={ctx}
                end={<Availability ctx={ctx} value={p.item.availability} />}
                href={
                  linkOf(p)
                    ? hrefIn(ctx, viewPath(REGISTER_BASE, { view: "pick", key: p.item.key }))
                    : null
                }
                key={p.item.key}
                meta={
                  <>
                    {groupMeta(ctx, p) ? (
                      <span className="st-meta">{groupMeta(ctx, p)}</span>
                    ) : null}
                    {t(ctx, p.item.description) ? (
                      <span className="st-meta">{t(ctx, p.item.description)}</span>
                    ) : null}
                    {p.showFee ? <Price ctx={ctx} fee={p.item.fee} small /> : null}
                  </>
                }
                title={t(ctx, p.item.label)}
              />
            ))}
          </Choices>
        ) : null}
      </div>
    </>,
  );
}

export function registerMetadata(input: GeneratedInput): Metadata | null {
  const m = model(input);
  if (!m) return null;
  if (m.view.view === "pick") {
    const key = m.view.key;
    const picked = m.picks?.find((p) => p.item.key === key) ?? null;
    const fallback = firstHandOff(input.found.v2, "programmes");
    if (!picked || !(picked.register ?? fallback)) return null;
  }
  const s = wordsFor(input.found.words, input.locale).booking;
  return bookingMetadata(input, {
    base: REGISTER_BASE,
    title: s.registerTitle,
    description: fill(s.registerDescription, { name: input.found.academy.name }, input.locale),
    real: !!m.picks?.length,
    atBase: m.view.view === "list",
  });
}
