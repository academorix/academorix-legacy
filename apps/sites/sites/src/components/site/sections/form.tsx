import type { PublicFormSection } from "@academorix/domain";

import { localizeHref } from "@/src/functions/site-url.function";

import { FallbackLine } from "../authored/words";
import { formsConfig } from "../booking-forms/api";
import { academyLinks } from "../booking-forms/frame";
import { choiceOf, trialModel } from "../booking-forms/model";
import { TrialStart } from "../booking-forms/trial-start";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section, SiteNavLink } from "../kit";
import { EnquiryWidgetBody } from "../widgets/forms-enquiry";
import { RegisterWidgetBody } from "../widgets/forms-register";
import { blockWords, BlocksSheet } from "./blocks";

/*
 * A public form placed as a section (canvas EditorLibrary "Get in touch", EditorForms "Book a
 * trial form · Four steps and a code", SiteContact "Send us a question"). The form is the one the
 * trial and registration pages and the widgets use, so its steps, code and security check are the
 * same everywhere:
 *
 *   trial     step 1 in place on any page (a plain GET on to `/trial/when`; the check comes later,
 *             on the trial page's own steps)
 *   register  in place on the registration page, its post going on to `/register/confirm`
 *   enquiry   in place on the contact page, its code and "We have your question" in place too
 *
 * The security check's script may load on the form pages only (security-headers.mjs), so a
 * register or question form placed on another page shows its start as a button to its page. When
 * the academy's forms are off (or the API can't say), one quiet line with the way to call.
 */

/** Where each form lives in place. */
const HOME: Record<"register" | "enquiry", string> = {
  register: "/register",
  enquiry: "/contact",
};

export async function FormSection({
  s,
  ctx,
  first,
}: {
  s: PublicFormSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = blockWords(ctx);
  const f = ctx.words.forms;
  const title = t(ctx, s.title);
  const intro = t(ctx, s.intro);
  const H = first ? "h1" : "h2";
  const links = academyLinks(ctx);
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  const off = (
    <p className="st-unavail">
      <Ic name="info" size={18} />
      <span>
        {w.formOff}
        {links.phone && links.callHref ? (
          <>
            {" "}
            <SiteNavLink plain className="st-link" dir="ltr" href={links.callHref}>
              {links.phone}
            </SiteNavLink>
          </>
        ) : null}
      </span>
    </p>
  );

  if (s.variant === "trial") {
    const cfg = await formsConfig("trial");
    const m = cfg?.on
      ? trialModel(ctx.doc, ctx.live, {
          now: ctx.now,
          locale: ctx.locale,
          fallback: ctx.fallback,
          s: f,
        })
      : null;
    return (
      <Section className="st-formsec" ctx={ctx} s={s}>
        <FallbackLine ctx={ctx} s={s} />
        {m ? (
          <div className="st-card bf-main">
            <TrialStart
              choice={choiceOf(ctx.query)}
              ctx={ctx}
              heading={first ? "h1" : "h2"}
              lead={intro}
              links={links}
              m={m}
              s={f}
              title={title}
            />
          </div>
        ) : (
          <>
            <H className="st-h2">{title || f.trialTitle}</H>
            {off}
          </>
        )}
      </Section>
    );
  }

  const kind = s.variant === "register" ? "register" : "enquiry";
  const home = HOME[kind];
  // Board EditorSectionForm: the eyebrow names the form, the title is a third-size heading and the
  // words above are a small muted line.
  const head = (
    <div className="st-sec-h">
      <span className="st-eyebrow">{w.formTag[kind]}</span>
      <H className="st-h3">{title || (kind === "register" ? f.regTitle : w.askStart)}</H>
      {intro ? <p className="st-small st-muted">{intro}</p> : null}
    </div>
  );
  // Another page: the start as a button to the form's own page.
  if (ctx.page.path !== home) {
    const cfg = await formsConfig(kind);
    return (
      <Section className="st-formsec" ctx={ctx} s={s}>
        <FallbackLine ctx={ctx} s={s} />
        {head}
        {cfg?.on ? (
          <div className="st-actions" data-st-primary="">
            <SiteNavLink ctx={ctx} className="st-btn" href={at(home)}>
              {kind === "register" ? w.registerStart : w.askStart}
              <Ic className="dir" name="chevronEnd" size={16} />
            </SiteNavLink>
            <span className="st-meta">{w.formElsewhere}</span>
          </div>
        ) : (
          off
        )}
      </Section>
    );
  }
  const cfg = await formsConfig(kind);
  const wctx = { ...ctx, w: ctx.words.widgets, embed: null };
  const query = ctx.query ?? {};
  const body = !cfg?.on ? null : kind === "register" ? (
    <RegisterWidgetBody base={home} ctx={wctx} query={query} />
  ) : (
    <EnquiryWidgetBody
      base={home}
      ctx={wctx}
      query={query}
      section={{ id: s.id, doneText: t(ctx, s.doneText) }}
    />
  );
  return (
    <Section className="st-formsec" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className={kind === "register" ? "st-form st-card" : "sx-formbox"}>
        {head}
        {body ?? off}
      </div>
    </Section>
  );
}
