import { siteMoney } from "@/src/functions/intl.function";
import { isolate } from "@/src/functions/locales.function";
import { fill, type FormsStrings } from "@/src/functions/words.function";
import { localizeHref } from "@/src/functions/site-url.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { sportName } from "../kit";
import { SportGlyph, sportKind } from "../live/sport";
import type { academyLinks } from "./frame";
import { StepHead } from "./form-bits";
import { TRIAL_BASE } from "../booking/model";
import type { TrialChoice, TrialModel } from "./model";
import { SiteButton } from "../site-button";
import { SiteNavLink } from "../nav-link";

/**
 * Step 1 of the trial booking, "What would you like to try?": sport, age and branch, then on to
 * the day (a plain GET to `/trial/when`, no script, no security check yet). Drawn by the trial page
 * and by a trial form placed as a section on any page (sections/form.tsx).
 */
export function TrialStart({
  ctx,
  m,
  choice,
  s,
  links,
  heading = "h1",
  title,
  lead,
}: {
  ctx: SiteCtx;
  m: TrialModel;
  choice: TrialChoice;
  s: FormsStrings;
  links: ReturnType<typeof academyLinks>;
  /** The step's heading level: the trial page's h1, or an h2 in a section. */
  heading?: "h1" | "h2";
  /** A section's own title and line instead of the step's. */
  title?: string | null;
  lead?: string | null;
}) {
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  const sportOpts = m.sports;
  return (
    <div className="bf-main">
      <StepHead
        lead={lead || s.trialLead}
        level={heading}
        n={1}
        name={s.stepWhat}
        s={s}
        title={title || s.trialTitle}
      />
      {ctx.terms.trial?.kind === "priced" ? (
        <p className="st-small">
          <b>
            {fill(
              s.trialPriceLine,
              {
                price: siteMoney({
                  amountMinor: ctx.terms.trial.priceMinor,
                  currency: ctx.terms.trial.currency,
                }),
              },
              ctx.locale,
            )}
          </b>
        </p>
      ) : null}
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
            <SiteNavLink plain className="st-link" href={links.callHref}>
              <Ic name="phone" size={16} />
              {s.questions.replace("{phone}", isolate(links.phone, ctx.locale))}
            </SiteNavLink>
          ) : (
            <span />
          )}
          <SiteButton className="st-btn" type="submit">
            {s.continue}
            <Ic className="dir" name="chevronEnd" size={16} />
          </SiteButton>
        </div>
      </form>
    </div>
  );
}
