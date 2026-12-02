"use client";

import type { SiteFormView } from "@academorix/domain";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState } from "react";

import type { FormsStrings } from "@/src/functions/words.function";

import { CodeField } from "../code-field";
import { Ic } from "../icons";
import { codeStep, type CodeState } from "./actions";
import { CallBlock, StepHead } from "./form-bits";
import { CLOCK } from "@/src/functions/v2-view.function";
import { siteDate } from "@/src/functions/intl.function";
import { isolate } from "@/src/functions/locales.function";
import { SiteNavLink } from "../nav-link";
import { SiteButton } from "../site-button";

/*
 * Step 4: the 6-digit code (canvas SiteTrialBook "Check your phone", SiteTrialCode, SiteTrialDone
 * "That code has expired", SiteRegister "Check your email"). One real input under six drawn boxes
 * (`autocomplete="one-time-code"`), "Send again in 0:42", the other channel, and every state the
 * boards draw: wrong code with tries left, codes paused, code expired, link expired, too many
 * requests. The code is posted to the server only; nothing is kept here.
 */

export interface CodeFormProps {
  s: FormsStrings;
  handle: string;
  view: SiteFormView;
  hidden: Record<string, string>;
  register: boolean;
  confirmNote: string;
  back: string;
  again: string;
  againWord: string;
  programmes: string | null;
  phone: string | null;
  callHref: string | null;
  locale: string;
  timeZone: string;
  /** In a widget: no page heading, no step bars. */
  compact?: boolean;
  /**
   * The brand drawing of the expired state (ui.md, "Full-page states always carry a brand
   * illustration": `error`, the nearest for a code that is gone), drawn on the server and handed in.
   */
  expiredArt: ReactNode;
}

const left = (iso: string | null, now: number) =>
  iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000)) : 0;

export function CodeForm(p: CodeFormProps) {
  const { s } = p;
  const init: CodeState = { error: null, view: p.view, intent: null, n: 0, done: null };
  const [state, action, pending] = useActionState(codeStep, init);
  const [code, setCode] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const v = state.view ?? p.view;
  const wait = left(v.resendAt, now);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // The right code: the cells play their success wave, then the done page (at once under reduced motion).
  const router = useRouter();
  const done = state.done;
  useEffect(() => {
    if (!done) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => router.push(done), still ? 0 : 700);
    return () => clearTimeout(t);
  }, [done, router]);
  // A wrong or expired code clears the boxes once per answer (set while rendering, no effect).
  const [answered, setAnswered] = useState(state.n);
  if (answered !== state.n) {
    setAnswered(state.n);
    if (state.intent === "confirm" && state.error) setCode("");
  }

  const post = (intent: string, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    for (const [k, val] of Object.entries({ ...p.hidden, h: p.handle, intent, code, ...extra }))
      fd.set(k, val);
    startTransition(() => action(fd));
  };
  const head = (title: string, lead?: string | null) =>
    p.compact ? (
      <h3 className="st-h3">{title}</h3>
    ) : p.register ? (
      <div className="st-stack">
        <span className="st-eyebrow">{s.regEyebrow}</span>
        <h1 className="st-h1">{title}</h1>
        {lead ? <p className="st-body st-muted">{lead}</p> : null}
      </div>
    ) : (
      <StepHead lead={lead} n={4} name={s.stepConfirm} s={s} title={title} />
    );

  if (state.error === "rate_limited")
    return (
      <CallBlock
        body={s.rateBody}
        call={p.phone ? s.call.replace("{phone}", isolate(p.phone, p.locale)) : null}
        href={p.callHref}
        notice={
          p.phone
            ? s.rateNotice.replace("{phone}", isolate(p.phone, p.locale))
            : s.rateNoticeNoPhone
        }
        title={s.rateTitle}
      />
    );
  if (state.error === "expired" || v.status === "expired")
    return (
      <div className="bf-main">
        <div className="col g12">
          {p.expiredArt}
          <h1 className="st-h1">{s.expiredTitle}</h1>
          <p className="st-body st-muted">{s.expiredBody}</p>
          <div className="st-actions">
            <SiteNavLink className="st-btn" href={p.again} plain={p.compact}>
              {p.againWord}
            </SiteNavLink>
            {p.programmes ? (
              <SiteNavLink className="st-link" href={p.programmes} plain={p.compact}>
                {s.programmes}
                <Ic className="dir" name="chevronEnd" size={16} />
              </SiteNavLink>
            ) : null}
          </div>
        </div>
      </div>
    );
  if (state.error === "paused" || v.status === "paused") {
    const until = v.pausedUntil
      ? siteDate(p.locale, new Date(v.pausedUntil), { ...CLOCK, timeZone: p.timeZone })
      : "";
    return (
      <div className="bf-main">
        {head(s.pausedTitle)}
        <div className="st-form">
          <div className="notice warn" role="status">
            <Ic name="warning" size={18} />
            <span className="grow">{s.pausedNotice}</span>
          </div>
          <p className="st-small">{s.pausedBody.replace("{time}", until)}</p>
          {p.phone && p.callHref ? (
            <div className="st-actions">
              <SiteNavLink plain className="st-btn st-btn-ghost" href={p.callHref}>
                <Ic name="phone" size={16} />
                {s.call.replace("{phone}", isolate(p.phone, p.locale))}
              </SiteNavLink>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const sms = v.channel === "sms";
  const title = sms ? s.checkPhone : s.checkEmail;
  const lead = (p.register ? s.regSent : sms ? s.sentSms : s.sentEmail).replace(
    "{to}",
    "⁨" + v.to + "⁩",
  );
  const expiredCode = state.error === "code_expired";
  const wrong = state.error === "code_wrong";

  return (
    <div className="bf-main">
      {head(title, lead)}
      <form
        aria-label={title}
        className="st-form"
        onSubmit={(e) => {
          e.preventDefault();
          post("confirm");
        }}
      >
        <label className="field">
          <span>{s.code}</span>
          <CodeField
            autoFocus
            invalid={wrong || expiredCode}
            label={s.codeLabel}
            onChange={setCode}
            shake={state.n}
            success={!!state.done}
            value={code}
          />
        </label>
        {wrong ? (
          <span className="st-err" role="alert">
            <Ic name="warning" size={16} />
            {v.triesLeft === 1 ? s.codeWrongOne : s.codeWrong.replace("{n}", String(v.triesLeft))}
          </span>
        ) : expiredCode ? (
          <>
            <span className="st-err" role="alert">
              <Ic name="warning" size={16} />
              {s.codeExpired}
            </span>
            <p className="st-small">{s.askNew}</p>
          </>
        ) : state.error === "unavailable" ||
          state.error === "resend_wait" ||
          state.error === "invalid" ? (
          <div className="notice warn" role="alert">
            <Ic name="warning" size={18} />
            <span>{state.error === "resend_wait" ? s.everyMinute : s.unavailable}</span>
          </div>
        ) : (
          <span className="st-meta">{s.codeWorks}</span>
        )}
        <div className="bf-row">
          <SiteButton
            className={expiredCode ? "st-btn st-btn-ghost" : "st-btn st-btn-quiet"}
            disabled={wait > 0 || pending}
            onPress={() => post("resend")}
            type="button"
          >
            <Ic name="refresh" size={16} />
            {wait > 0
              ? s.sendAgainIn.replace(
                  "{time}",
                  `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")}`,
                )
              : expiredCode
                ? s.sendNew
                : s.sendAgain}
          </SiteButton>
          {v.other ? (
            <SiteButton
              className="st-link"
              disabled={pending}
              onPress={() => post("switch", { channel: v.other! })}
              type="button"
            >
              {v.other === "email" ? s.toEmail : s.toSms}
            </SiteButton>
          ) : null}
        </div>
        {expiredCode ? <span className="st-meta">{s.everyMinute}</span> : null}
        <p className="st-formnote">
          <Ic name="info" size={16} />
          <span>{p.confirmNote}</span>
        </p>
        <div className="st-stepnav">
          <SiteNavLink className="st-link" href={p.back} plain={p.compact}>
            <Ic className="dir" name="chevronStart" size={16} />
            {p.register ? s.changeForm : s.changeDetails}
          </SiteNavLink>
          <SiteButton
            aria-busy={pending || undefined}
            className="st-btn"
            disabled={code.length !== 6 || pending}
            type="submit"
          >
            {pending ? <span aria-hidden="true" className="w4-spin" /> : null}
            {s.confirmSend}
          </SiteButton>
        </div>
      </form>
    </div>
  );
}
