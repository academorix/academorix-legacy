import type { SiteFormView, SiteLiveItem } from "@academorix/domain";
import { redirect } from "next/navigation";

import { fill, wordsFor, type FormsStrings } from "@/src/functions/words.function";
import { isolate, isolateLatin } from "@/src/functions/locales.function";
import { localizeHref } from "@/src/functions/site-url.function";
import { directionsUrl, CLOCK } from "@/src/functions/v2-view.function";

import { bookingLocales, TRIAL_BASE } from "../booking/model";
import { renderTrial } from "../booking/trial";
import { t, type SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import type { GeneratedInput } from "../generated/types";
import { Ic } from "../icons";
import { isVerifiedCoach, PhotoMark } from "../marks";
import { SportGlyph, sportKind } from "../live/sport";
import { SiteNavLink, sportName, Unavailable } from "../kit";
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
  formDoneWords,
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
import { siteDate, siteMoney } from "@/src/functions/intl.function";

import { AppBand } from "../app/band";
import { Illustration, SiteImg, StaffCharacter } from "../media";
import { FormsFrame } from "./forms-frame";
import { TrialStart } from "./trial-start";
import { SiteButton } from "../site-button";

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
  const s = wordsFor(input.found.words, input.locale).forms;
  const ctx = generatedCtx({
    found: input.found,
    path: input.path,
    title: Object.fromEntries(
      bookingLocales(doc).map((l) => [l, wordsFor(input.found.words, l).forms.trialTitle]),
    ),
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

  if (step === "start")
    return page(<TrialStart choice={choice} ctx={ctx} links={links} m={m} s={s} />);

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
  const legend =
    groups.length === 1
      ? s.trialsFor.replace("{group}", isolateLatin(groups[0]!, ctx.locale))
      : s.trialsAll;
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
            <SiteNavLink ctx={ctx} className="st-link" href={back1}>
              <Ic className="dir" name="chevronStart" size={16} />
              {s.back}
            </SiteNavLink>
            <SiteButton className="st-btn" type="submit">
              {s.continue}
              <Ic className="dir" name="chevronEnd" size={16} />
            </SiteButton>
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
      note={s.formNote.replace("{name}", isolateLatin(ctx.academy.name, ctx.locale))}
      notice={
        fits.length ? null : (
          <div className="notice">
            <Ic name="info" size={18} />
            <span>{s.noDates.replace("{what}", isolateLatin(what, ctx.locale))}</span>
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
  const s = ctx.words.forms;
  const branch = m.branches.find((b) => b.key === c.branch)?.label;
  const parts = [c.age ? s.agesLine.replace("{ages}", ageLabel(c.age, s)) : null, branch ?? null];
  const line = parts.filter(Boolean).join(" · ");
  return line || (c.sport ? (sportName(ctx, c.sport) ?? "") : "");
}

function codeProps(
  ctx: SiteCtx,
  s: FormsStrings,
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
    confirmNote: auto
      ? s.confirmNoteAuto
      : s.confirmNote.replace("{name}", isolateLatin(ctx.academy.name, ctx.locale)),
    back: at(TRIAL_BASE),
    again: at(TRIAL_BASE),
    againWord: s.bookAgain,
    expiredArt: <Illustration className="st-state-art" name="error" />,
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
  const s = ctx.words.forms;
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
    // What the trial costs comes from the academy's own setting, never from a phrase.
    ...(ctx.terms.trial
      ? ([
          [
            s.price,
            ctx.terms.trial.kind === "free"
              ? s.freeTrial
              : siteMoney({
                  amountMinor: ctx.terms.trial.priceMinor,
                  currency: ctx.terms.trial.currency,
                }),
          ],
        ] as [string, string][])
      : []),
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
      <SiteNavLink ctx={ctx} className="st-btn" href={at("/")}>
        {s.home}
      </SiteNavLink>
      {links.programmes ? (
        <SiteNavLink ctx={ctx} className="st-link" href={at(links.programmes)}>
          {s.programmes}
          <Ic className="dir" name="chevronEnd" size={16} />
        </SiteNavLink>
      ) : null}
    </div>
  );
  if (again) {
    const sent = v.sentAt ? new Date(v.sentAt) : null;
    const zone = ctx.live?.timeZone ?? "UTC";
    const sameDay = sent && sent.toDateString() === ctx.now.toDateString();
    const lead = sent
      ? (sameDay ? s.dupToday : s.dupOn)
          .replace("{time}", siteDate(ctx.locale, sent, { ...CLOCK, timeZone: zone }))
          .replace(
            "{date}",
            siteDate(ctx.locale, sent, { day: "numeric", month: "long", timeZone: zone }),
          )
          .replace("{name}", isolateLatin(name, ctx.locale))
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
          <SiteNavLink ctx={ctx} className="st-btn" href={at("/")}>
            {s.home}
          </SiteNavLink>
          <SiteNavLink ctx={ctx} className="st-link" href={at(TRIAL_BASE)}>
            {s.bookDifferent}
            <Ic className="dir" name="chevronEnd" size={16} />
          </SiteNavLink>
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
          {p?.item.coach ? <YourCoach coach={p.item.coach} ctx={ctx} /> : null}
          {ics || maps ? (
            <div className="st-actions">
              {ics ? (
                <SiteNavLink
                  plain
                  className="st-btn"
                  download={`trial-${p!.item.startsAt.slice(0, 10)}.ics`}
                  href={ics}
                >
                  <Ic name="calendar" size={16} />
                  {s.addCalendar}
                </SiteNavLink>
              ) : null}
              {maps ? (
                <ExtLink
                  className="st-link"
                  href={maps}
                  rel="noopener noreferrer"
                  v2={{ newTab: s.opensNew }}
                >
                  {s.directions}
                </ExtLink>
              ) : null}
            </div>
          ) : null}
          <span className="st-meta">{s.bookedBring}</span>
          <AppBand ctx={ctx} kind="trial" view={v} />
        </div>
      </div>
    );
  }
  if (v.outcome === "waits") {
    const alt = p && m ? openAlternative(m.picks, p) : null;
    const altDay = alt
      ? siteDate(ctx.locale, new Date(`${alt.item.startsAt.slice(0, 10)}T12:00:00Z`), {
          weekday: "long",
          timeZone: "UTC",
        })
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
                    siteDate(ctx.locale, new Date(`${p.item.startsAt}:00Z`), {
                      ...CLOCK,
                      timeZone: "UTC",
                    }),
                  )
                  .replace("{date}", dayLine(p, ctx.locale))}
              </span>
            </div>
          ) : null}
          <p className="st-small">
            {s.waitsBody.replace("{name}", isolateLatin(name, ctx.locale))}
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
                <SiteButton className="st-btn" type="submit">
                  {s.bookInstead.replace("{day}", altDay)}
                </SiteButton>
                <SiteNavLink ctx={ctx} className="st-link" href={at("/")}>
                  {s.keepRequest}
                </SiteNavLink>
              </div>
            </form>
          ) : (
            <div className="st-actions">
              <SiteNavLink ctx={ctx} className="st-btn" href={at("/")}>
                {s.keepRequest}
              </SiteNavLink>
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="bf-main">
      <DoneHead
        big
        lead={copiesLine(s, v)}
        title={s.doneTitle.replace("{name}", isolateLatin(name, ctx.locale))}
        words={formDoneWords(ctx, "trial")}
      />
      <AppBand ctx={ctx} kind="trial" view={v} />
      <div className="st-split st-top">
        <div className="st-stack">
          <NextSteps
            steps={[s.next1.replace("{name}", isolateLatin(name, ctx.locale)), s.next2, s.next3]}
            title={s.next}
          />
        </div>
        <article className="st-card">
          <h2 className="st-h3">{s.yourRequest}</h2>
          <Summary rows={rows} />
          {maps ? (
            <div className="st-card-foot">
              <ExtLink
                className="st-link"
                href={maps}
                label={`${s.directions} ${s.directionsTo.replace("{place}", isolateLatin(place, ctx.locale))}`}
                rel="noopener noreferrer"
                v2={{ newTab: s.opensNew }}
              >
                {s.directions}
              </ExtLink>
            </div>
          ) : null}
        </article>
      </div>
      {home}
      <p className="st-formnote">
        <Ic name="info" size={16} />
        <span>
          {links.phone
            ? s.changedMind.replace("{phone}", isolate(links.phone, ctx.locale))
            : s.changedMindNoPhone}
        </span>
      </p>
    </div>
  );
}

/**
 * "Your coach: Omar, Head football coach" on the booked page (canvas SiteTrialInstant "Booked at
 * once"): the session's coach as the trials live item carries them, only while their own "show me
 * on the website" answer is yes; the approved official photo with the verified mark, else the
 * staff drawn character.
 */
function YourCoach({ ctx, coach }: { ctx: SiteCtx; coach: NonNullable<SiteLiveItem["coach"]> }) {
  const k = ctx.words.kinds;
  const name = t(ctx, coach.label);
  if (!name) return null;
  const role = t(ctx, coach.description);
  // The server's mark for this coach (by their public key); none sent, none drawn.
  const verified = isVerifiedCoach(ctx, coach.key);
  return (
    <div className="row g12">
      <span className="w4-ph">
        {coach.photo ? (
          <>
            <SiteImg
              alt={fill(k.photoOf, { name }, ctx.locale)}
              avatar
              img={coach.photo}
              sizes="48px"
            />
            {verified ? <PhotoMark small /> : null}
          </>
        ) : (
          <StaffCharacter kitColour={ctx.academy.brand} label={name} seed={coach.key} />
        )}
      </span>
      <span className="col g2">
        <b className="st-small">
          {fill(k.yourCoach, { name }, ctx.locale)}
          {verified ? <span className="sr">{` ${ctx.words.content.verifiedCoach}`}</span> : null}
        </b>
        {role ? <span className="st-meta">{role}</span> : null}
      </span>
    </div>
  );
}
