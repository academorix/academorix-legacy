import type { SiteFormView } from "@academorix/domain";
import { redirect } from "next/navigation";

import { FORMS } from "@/lib/strings/forms";
import { localizeHref } from "@/lib/site-url";
import { directionsUrl } from "@/lib/v2-view";

import { bookingLocales, TRIAL_BASE } from "../booking/model";
import { renderTrial } from "../booking/trial";
import { t, type SiteCtx } from "../ctx";
import type { GeneratedInput } from "../generated/types";
import { Ic } from "../icons";
import { SportGlyph, sportKind } from "../live/sport";
import { sportName, Unavailable } from "../kit";
import { generatedCtx } from "../page";
import { formsConfig, handleOf, viewForm } from "./api";
import { CodeForm } from "./code-form";
import { DayCard, type DayOption } from "./day-card";
import { DetailsForm } from "./details-form";
import { StepHead } from "./form-bits";
import {
  academyLinks,
  copiesLine,
  DoneHead,
  FormsFrame,
  NextSteps,
  Picked,
  postFields,
  Summary,
} from "./frame";
import {
  ageLabel,
  choiceOf,
  dateParts,
  dayLine,
  fitting,
  formStep,
  hours,
  icsHref,
  openAlternative,
  queryOf,
  shortWhen,
  trialModel,
  type TrialChoice,
  type TrialModel,
} from "./model";

/*
 * The trial booking on the academy's own site (canvas SiteTrialBook, SiteTrialCode,
 * SiteTrialInstant, SiteTrialDone, SiteChallenge; plan sites-builder Stage 4, open decision B):
 * four steps and a code, then the request is with the academy. A web trial is a request that takes
 * no place, unless the academy turned "Confirm automatically while places are open" on, then it is
 * booked at once. When the academy's forms are off (or the API can't say), the page is the
 * hand-off to the academy's own booking link as before (../booking/trial.tsx).
 */

export async function TrialForms({ input }: { input: GeneratedInput }) {
  const step = formStep(input.path, TRIAL_BASE);
  const cfg = step ? await formsConfig("trial") : null;
  if (!step || !cfg?.on) return renderTrial({ ...input, path: TRIAL_BASE });
  const doc = input.found.v2;
  const s = FORMS[input.locale];
  const ctx = generatedCtx({
    found: input.found,
    path: input.path,
    title: Object.fromEntries(bookingLocales(doc).map((l) => [l, FORMS[l].trialTitle])),
    locale: input.locale,
    fallback: input.fallback,
    languages: bookingLocales(doc),
    live: input.live,
    now: input.now,
    query: input.query,
  });
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  const m = trialModel(doc, input.live, {
    now: input.now,
    locale: ctx.locale,
    fallback: ctx.fallback,
    s,
  });
  const links = academyLinks(ctx);
  const choice = choiceOf(input.query);
  const page = (body: React.ReactNode) => <FormsFrame ctx={ctx}>{body}</FormsFrame>;

  if (step === "confirm" || step === "done") {
    const handle = handleOf(input.query?.h);
    const res = handle ? await viewForm(handle) : null;
    const v = res?.view ?? null;
    if (step === "confirm" && v?.status === "sent") redirect(at(`${TRIAL_BASE}/done?h=${handle}`));
    if (step === "done" && v && v.status !== "sent")
      redirect(at(`${TRIAL_BASE}/confirm?h=${handle}`));
    if (!handle || !v) {
      if (res === null && handle) return page(<Unavailable ctx={ctx} />);
      return page(<CodeForm {...codeProps(ctx, s, links, "x".repeat(32), null)} />);
    }
    if (step === "confirm")
      return page(<CodeForm {...codeProps(ctx, s, links, handle, v, cfg.trialMode === "auto")} />);
    return page(<TrialDone ctx={ctx} m={m} again={input.query?.again === "1"} v={v} />);
  }

  if (!m) return page(<Unavailable ctx={ctx} />);

  if (step === "start") {
    const sportOpts = m.sports;
    return page(
      <div className="bf-main">
        <StepHead lead={s.trialLead} n={1} name={s.stepWhat} s={s} title={s.trialTitle} />
        <form
          action={at(`${TRIAL_BASE}/when`)}
          aria-label={s.stepWhat}
          className="st-form"
          method="get"
        >
          {sportOpts.length ? (
            <fieldset className="st-choice">
              <legend>{s.sport}</legend>
              <div className="st-grid st-c2">
                {sportOpts.map((k) => {
                  const kind = sportKind(k);
                  return (
                    <label className="st-daycard" key={k}>
                      <input
                        className="sr"
                        defaultChecked={choice.sport === k || sportOpts.length === 1}
                        name="sport"
                        type="radio"
                        value={k}
                      />
                      <span aria-hidden="true" className="radio" />
                      <span className={kind ? `st-sport-ic p-${kind}` : "st-sport-ic"}>
                        <SportGlyph size={16} sportKey={k} />
                      </span>
                      <b className="st-h4">{sportName(ctx, k)}</b>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          {m.ages.length ? (
            <fieldset className="st-choice">
              <legend>{s.childAgeQ}</legend>
              <div className="st-grid st-c3">
                {m.ages.map((a) => (
                  <label className="st-daycard" key={a.value}>
                    <input
                      className="sr"
                      defaultChecked={choice.age === a.value || m.ages.length === 1}
                      name="age"
                      type="radio"
                      value={a.value}
                    />
                    <span aria-hidden="true" className="radio" />
                    <b className="st-h4">{a.label}</b>
                  </label>
                ))}
              </div>
              <span className="st-meta">{s.ageOnDay}</span>
            </fieldset>
          ) : null}
          {m.branches.length ? (
            <fieldset className="st-choice">
              <legend>{s.branch}</legend>
              {m.branches.map((b) => (
                <label className="st-daycard" key={b.key}>
                  <input
                    className="sr"
                    defaultChecked={choice.branch === b.key || m.branches.length === 1}
                    name="branch"
                    type="radio"
                    value={b.key}
                  />
                  <span aria-hidden="true" className="radio" />
                  <span className="col g2 grow">
                    <b className="st-h4">{b.label}</b>
                    {b.meta ? <span className="st-meta">{b.meta}</span> : null}
                  </span>
                </label>
              ))}
              <span className="st-meta">{s.onlyWithDates}</span>
            </fieldset>
          ) : null}
          <div className="st-stepnav">
            {links.phone && links.callHref ? (
              <a className="st-link" href={links.callHref}>
                <Ic name="phone" size={16} />
                {s.questions.replace("{phone}", links.phone)}
              </a>
            ) : (
              <span />
            )}
            <button className="st-btn" type="submit">
              {s.continue}
              <Ic className="dir" name="chevronEnd" size={16} />
            </button>
          </div>
        </form>
      </div>,
    );
  }

  const fits = fitting(m.picks, choice);
  const back1 = at(`${TRIAL_BASE}${queryOf(choice)}`);
  const what = whatLine(ctx, m, choice);
  const tag = choice.sport ? <SportChip ctx={ctx} k={choice.sport} /> : null;
  const days = fits.map((p): DayOption => ({
    key: p.item.key,
    title: dayLine(p, ctx.locale),
    meta: [hours(p, ctx.locale), t(ctx, p.item.place)].filter(Boolean).join(" · "),
    bookable: p.item.bookable !== false,
    date: dateParts(p.item.startsAt, ctx.locale),
  }));
  const groups = [...new Set(fits.map((p) => t(ctx, p.item.label)))];
  const legend = groups.length === 1 ? s.trialsFor.replace("{group}", groups[0]!) : s.trialsAll;
  const date = input.query?.date;

  if (step === "when" && fits.length) {
    return page(
      <div className="bf-main">
        <StepHead n={2} name={s.stepWhen} s={s} title={s.pickDate} />
        <form
          action={at(`${TRIAL_BASE}/details`)}
          aria-label={s.stepWhen}
          className="st-form"
          method="get"
        >
          {Object.entries(choice).map(([k, v]) =>
            v ? <input key={k} name={k} type="hidden" value={v} /> : null,
          )}
          <Picked change={back1} s={s} tag={tag}>
            {what}
          </Picked>
          <fieldset className="st-choice">
            <legend>{legend}</legend>
            {days.map((d) => (
              <DayCard checked={date === d.key} d={d} key={d.key} name="date" s={s} />
            ))}
            <DayCard
              checked={date === "none"}
              d={{ key: "none", none: true, title: s.noDate, meta: s.noDateMeta, bookable: true }}
              name="date"
              s={s}
            />
          </fieldset>
          <p className="st-formnote">
            <Ic name="info" size={16} />
            <span>{s.freeNote}</span>
          </p>
          <div className="st-stepnav">
            <a className="st-link" href={back1}>
              <Ic className="dir" name="chevronStart" size={16} />
              {s.back}
            </a>
            <button className="st-btn" type="submit">
              {s.continue}
              <Ic className="dir" name="chevronEnd" size={16} />
            </button>
          </div>
        </form>
      </div>,
    );
  }

  // Step 3: the details (also the "no dates right now" case straight from step 2).
  const picked = fits.find((p) => p.item.key === date && p.item.bookable !== false) ?? null;
  const noDate = !picked;
  const back2 = fits.length
    ? at(`${TRIAL_BASE}/when${queryOf(choice, { date: date ?? null })}`)
    : back1;
  const dateWords = Object.fromEntries(fits.map((p) => [p.item.key, dayLine(p, ctx.locale)]));
  return page(
    <DetailsForm
      age={choice.age}
      ages={m.ages}
      back={back2}
      callHref={links.callHref}
      challengeKey={cfg.challengeKey}
      channels={cfg.channels}
      dateWords={dateWords}
      dates={days}
      hidden={{
        ...postFields(ctx, TRIAL_BASE),
        kind: "trial",
        sport: choice.sport ?? "",
        branch: choice.branch ?? "",
      }}
      legend={legend}
      locale={ctx.locale}
      noDate={noDate}
      note={s.formNote.replace("{name}", ctx.academy.name)}
      notice={
        fits.length ? null : (
          <div className="notice">
            <Ic name="info" size={18} />
            <span>{s.noDates.replace("{what}", what)}</span>
          </div>
        )
      }
      phone={links.phone}
      picked={
        picked ? (
          <Picked change={back2} icon s={s}>
            {[shortWhen(picked, ctx.locale), t(ctx, picked.item.label), t(ctx, picked.item.place)]
              .filter(Boolean)
              .join(" · ")}
          </Picked>
        ) : (
          <Picked change={back2} s={s} tag={tag}>
            {[what, s.noDateYet].filter(Boolean).join(" · ")}
          </Picked>
        )
      }
      privacyHref={links.privacy}
      s={s}
      stamp={cfg.stamp}
      title={fits.length ? s.details : s.leaveDetails}
      trial={picked ? picked.item.key : "none"}
    />,
  );
}

function SportChip({ ctx, k }: { ctx: SiteCtx; k: string }) {
  const kind = sportKind(k);
  return (
    <span className={kind ? `tag p-${kind}` : "tag"}>
      <SportGlyph size={12} sportKey={k} />
      {sportName(ctx, k)}
    </span>
  );
}

/** "Ages 8 to 11 · Downtown Sports Park": the step 1 choice in words. */
function whatLine(ctx: SiteCtx, m: TrialModel, c: TrialChoice): string {
  const s = FORMS[ctx.locale];
  const branch = m.branches.find((b) => b.key === c.branch)?.label;
  const parts = [c.age ? s.agesLine.replace("{ages}", ageLabel(c.age, s)) : null, branch ?? null];
  const line = parts.filter(Boolean).join(" · ");
  return line || (c.sport ? (sportName(ctx, c.sport) ?? "") : "");
}

function codeProps(
  ctx: SiteCtx,
  s: (typeof FORMS)["en"],
  links: ReturnType<typeof academyLinks>,
  handle: string,
  view: SiteFormView | null,
  auto = false,
) {
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  return {
    s,
    handle,
    view:
      view ??
      ({
        kind: "trial",
        status: "expired",
        channel: "email",
        to: "",
        other: null,
        resendAt: null,
        pausedUntil: null,
        codeExpiresAt: null,
        triesLeft: 0,
        outcome: null,
        reference: null,
        sentAt: null,
        copies: [],
        choice: { trial: null, programme: null, branch: null, sport: null },
        ageBand: null,
        duplicate: false,
      } as const),
    hidden: postFields(ctx, TRIAL_BASE),
    register: false,
    confirmNote: auto ? s.confirmNoteAuto : s.confirmNote.replace("{name}", ctx.academy.name),
    back: at(TRIAL_BASE),
    again: at(TRIAL_BASE),
    againWord: s.bookAgain,
    programmes: links.programmes ? at(links.programmes) : null,
    phone: links.phone,
    callHref: links.callHref,
    locale: ctx.locale,
    timeZone: ctx.live?.timeZone ?? "UTC",
  };
}

function TrialDone({
  ctx,
  m,
  v,
  again,
}: {
  ctx: SiteCtx;
  m: TrialModel | null;
  v: SiteFormView;
  again: boolean;
}) {
  const s = FORMS[ctx.locale];
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  const links = academyLinks(ctx);
  const p = m?.picks.find((x) => x.item.key === v.choice.trial) ?? null;
  const name = ctx.academy.name;
  const place = p ? t(ctx, p.item.place) : "";
  const address = p ? t(ctx, p.item.address) : "";
  const maps = p ? directionsUrl({ address: [place, address].filter(Boolean).join(", ") }) : null;
  const when = p ? `${dayLine(p, ctx.locale)}, ${hours(p, ctx.locale)}` : null;
  const rows: [string, React.ReactNode][] = [
    ...(p ? ([[s.group, t(ctx, p.item.label)]] as [string, string][]) : []),
    ...(when ? ([[s.date, when]] as [string, string][]) : []),
    ...(place
      ? ([[s.branch, [place, address].filter(Boolean).join(", ")]] as [string, string][])
      : []),
    [s.price, s.freeTrial],
    ...(v.reference
      ? ([
          [
            s.reference,
            <span className="st-tnum" key="ref">
              {v.reference}
            </span>,
          ],
        ] as [string, React.ReactNode][])
      : []),
  ];
  const home = (
    <div className="st-actions">
      <a className="st-btn" href={at("/")}>
        {s.home}
      </a>
      {links.programmes ? (
        <a className="st-link" href={at(links.programmes)}>
          {s.programmes}
          <Ic className="dir" name="chevronEnd" size={16} />
        </a>
      ) : null}
    </div>
  );
  if (again) {
    const sent = v.sentAt ? new Date(v.sentAt) : null;
    const zone = ctx.live?.timeZone ?? "UTC";
    const sameDay = sent && sent.toDateString() === ctx.now.toDateString();
    const lead = sent
      ? (sameDay ? s.dupToday : s.dupOn)
          .replace(
            "{time}",
            new Intl.DateTimeFormat(ctx.locale, {
              hour: "2-digit",
              minute: "2-digit",
              timeZone: zone,
            }).format(sent),
          )
          .replace(
            "{date}",
            new Intl.DateTimeFormat(ctx.locale, {
              day: "numeric",
              month: "long",
              timeZone: zone,
            }).format(sent),
          )
          .replace("{name}", name)
      : "";
    return (
      <div className="bf-main">
        <DoneHead lead={lead} title={s.dupTitle} />
        {p ? (
          <Picked icon s={s}>
            {[shortWhen(p, ctx.locale), t(ctx, p.item.label)].join(" · ")}
          </Picked>
        ) : null}
        <div className="st-actions">
          <a className="st-btn" href={at("/")}>
            {s.home}
          </a>
          <a className="st-link" href={at(TRIAL_BASE)}>
            {s.bookDifferent}
            <Ic className="dir" name="chevronEnd" size={16} />
          </a>
        </div>
      </div>
    );
  }
  if (v.outcome === "booked") {
    const ics = p
      ? icsHref({
          key: p.item.key,
          startsAt: p.item.startsAt,
          endsAt: p.item.endsAt,
          title: [t(ctx, p.item.label), name].filter(Boolean).join(" · "),
          place: [place, address].filter(Boolean).join(", "),
          timeZone: ctx.live?.timeZone ?? "UTC",
          now: ctx.now,
        })
      : null;
    return (
      <div className="bf-main">
        <div className="col g16">
          <span className="ap-eic ok">
            <Ic name="check" size={24} />
          </span>
          <h1 className="st-h1">{s.bookedTitle}</h1>
          <p className="st-small st-muted">{copiesLine(s, v)}</p>
          <Summary rows={rows} />
          {ics || maps ? (
            <div className="st-actions">
              {ics ? (
                <a
                  className="st-btn"
                  download={`trial-${p!.item.startsAt.slice(0, 10)}.ics`}
                  href={ics}
                >
                  <Ic name="calendar" size={16} />
                  {s.addCalendar}
                </a>
              ) : null}
              {maps ? (
                <a className="st-link" href={maps} rel="noopener noreferrer" target="_blank">
                  {s.directions}
                  <Ic className="ext" name="ext" size={14} />
                  <span className="sr">{s.opensNew}</span>
                </a>
              ) : null}
            </div>
          ) : null}
          <span className="st-meta">{s.bookedBring}</span>
        </div>
      </div>
    );
  }
  if (v.outcome === "waits") {
    const alt = p && m ? openAlternative(m.picks, p) : null;
    const altDay = alt
      ? new Intl.DateTimeFormat(ctx.locale, { weekday: "long", timeZone: "UTC" }).format(
          new Date(`${alt.item.startsAt.slice(0, 10)}T12:00:00Z`),
        )
      : "";
    return (
      <div className="bf-main">
        <div className="col g12">
          <span className="ap-eic">
            <Ic name="full" size={24} />
          </span>
          <h1 className="st-h1">{s.waitsTitle}</h1>
          {p ? (
            <div className="notice warn" role="status">
              <Ic name="warning" size={18} />
              <span className="grow">
                {s.waitsNotice
                  .replace(
                    "{time}",
                    new Intl.DateTimeFormat(ctx.locale, {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "UTC",
                    }).format(new Date(`${p.item.startsAt}:00Z`)),
                  )
                  .replace("{date}", dayLine(p, ctx.locale))}
              </span>
            </div>
          ) : null}
          <p className="st-small">
            {s.waitsBody.replace("{name}", name)}
            {alt ? ` ${s.orPickOpen}` : ""}
          </p>
          {alt ? (
            <form
              action={at(`${TRIAL_BASE}/details`)}
              aria-label={s.pickAnother}
              className="col g12"
              method="get"
            >
              {v.choice.sport ? <input name="sport" type="hidden" value={v.choice.sport} /> : null}
              {v.ageBand ? <input name="age" type="hidden" value={v.ageBand} /> : null}
              {alt.item.branch ? (
                <input name="branch" type="hidden" value={alt.item.branch} />
              ) : null}
              <DayCard
                checked
                d={{
                  key: alt.item.key,
                  title: dayLine(alt, ctx.locale),
                  meta: hours(alt, ctx.locale),
                  bookable: true,
                  date: dateParts(alt.item.startsAt, ctx.locale),
                }}
                name="date"
                s={s}
              />
              <div className="st-actions">
                <button className="st-btn" type="submit">
                  {s.bookInstead.replace("{day}", altDay)}
                </button>
                <a className="st-link" href={at("/")}>
                  {s.keepRequest}
                </a>
              </div>
            </form>
          ) : (
            <div className="st-actions">
              <a className="st-btn" href={at("/")}>
                {s.keepRequest}
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="bf-main">
      <DoneHead big lead={copiesLine(s, v)} title={s.doneTitle.replace("{name}", name)} />
      <div className="st-split st-top">
        <div className="st-stack">
          <NextSteps steps={[s.next1.replace("{name}", name), s.next2, s.next3]} title={s.next} />
        </div>
        <article className="st-card">
          <h2 className="st-h3">{s.yourRequest}</h2>
          <Summary rows={rows} />
          {maps ? (
            <div className="st-card-foot">
              <a className="st-link" href={maps} rel="noopener noreferrer" target="_blank">
                {s.directions}
                <span className="sr">
                  {s.directionsTo.replace("{place}", place)} {s.opensNew}
                </span>
                <Ic className="ext" name="ext" size={14} />
              </a>
            </div>
          ) : null}
        </article>
      </div>
      {home}
      <p className="st-formnote">
        <Ic name="info" size={16} />
        <span>
          {links.phone ? s.changedMind.replace("{phone}", links.phone) : s.changedMindNoPhone}
        </span>
      </p>
    </div>
  );
}
