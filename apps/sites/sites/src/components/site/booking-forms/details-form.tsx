"use client";

import type { SiteFormChannel, SiteFormField } from "@academorix/domain";
import { startTransition, useActionState, useRef, useState, type ReactNode } from "react";

import type { FormsStrings } from "@/src/functions/words.function";

import { Ic } from "../icons";
import { siteNumber } from "@/src/functions/intl.function";
import { isolate } from "@/src/functions/locales.function";
import { sendDetails, type DetailsState } from "./actions";
import { scripted, useMoveOn } from "./move-on";
import { Challenge, type CheckState } from "./challenge";
import { DayCard, type DayOption } from "./day-card";
import { CallBlock, FieldError, fieldErrors, FieldsSheet, StepHead } from "./form-bits";
import { SiteNavLink } from "../nav-link";
import { SiteButton } from "../site-button";

/*
 * Step 3 of the trial booking (canvas SiteTrialBook "Your details", SiteChallenge, SiteTrialDone
 * "Pick another date"): the family's details, the code channel and the quiet security check. The
 * values stay in this form (never in an address or storage); the post answers enumerated errors
 * only. When the date filled up meanwhile, the step 2 list comes back here with the details kept.
 */

const INITIAL: DetailsState = { error: null, fields: [], stamp: null, n: 0, next: null };

export interface DetailsFormProps {
  s: FormsStrings;
  hidden: Record<string, string>;
  stamp: string;
  challengeKey: string | null;
  locale: string;
  channels: SiteFormChannel[];
  note: string;
  privacyHref: string | null;
  ages: { value: string; label: string }[];
  age: string | null;
  noDate: boolean;
  /** The picked line above the form (server drawn). */
  picked: ReactNode;
  notice: ReactNode;
  back: string;
  phone: string | null;
  callHref: string | null;
  title: string;
  /** The other dates, for "Pick another date". */
  dates: DayOption[];
  legend: string;
  trial: string | null;
  dateWords: Record<string, string>;
}

export function DetailsForm(p: DetailsFormProps) {
  const { s } = p;
  const [state, action, pending] = useActionState(sendDetails, INITIAL);
  useMoveOn(state.next);
  const [check, setCheck] = useState<{ state: CheckState; token: string | null }>({
    state: "idle",
    token: null,
  });
  const [waiting, setWaiting] = useState(false);
  const [trial, setTrial] = useState(p.trial ?? "none");
  const [repicked, setRepicked] = useState<number | null>(null);
  const [len, setLen] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const waitRef = useRef(false);
  const errs = fieldErrors(state.fields);
  const full =
    (state.error === "session_full" || state.error === "session_started") && repicked !== state.n;
  const stamp = state.stamp ?? p.stamp;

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

  const send = () => {
    const el = form.current;
    if (el) startTransition(() => action(scripted(el)));
  };
  const onState = (st: CheckState, token: string | null) => {
    setCheck({ state: st, token });
    if (token && waitRef.current) {
      waitRef.current = false;
      setWaiting(false);
      send();
    }
  };
  const needsCheck = !!p.challengeKey;
  const busy = pending || waiting || !!state.next;
  const err = (f: SiteFormField) => errs.get(f) ?? null;
  const msg = (code: string | null) =>
    code ? ((s.errors as Record<string, string>)[code] ?? null) : null;
  const chosen = p.dates.find((d) => d.key === p.trial);

  return (
    <>
      {full ? (
        <div className="bf-main">
          <StepHead s={s} n={2} name={s.stepWhen} title={s.pickAnother} />
          <div className="st-form">
            <div className="notice warn" role="alert">
              <Ic name="warning" size={18} />
              <span>
                {(state.error === "session_full" ? s.filledTyping : s.startedConfirming).replace(
                  "{date}",
                  (chosen && p.dateWords[chosen.key]) || "",
                )}
              </span>
            </div>
            <fieldset className="st-choice">
              <legend>{p.legend}</legend>
              {p.dates.map((d) => (
                <DayCard
                  checked={trial === d.key}
                  d={{ ...d, bookable: d.bookable && d.key !== p.trial }}
                  key={d.key}
                  name="repick"
                  onPick={setTrial}
                  s={s}
                />
              ))}
              <DayCard
                checked={trial === "none"}
                d={{ key: "none", none: true, title: s.noDate, meta: s.noDateMeta, bookable: true }}
                name="repick"
                onPick={setTrial}
                s={s}
              />
            </fieldset>
            <div className="st-stepnav">
              <SiteNavLink className="st-link" href={p.back}>
                <Ic className="dir" name="chevronStart" size={16} />
                {s.back}
              </SiteNavLink>
              <SiteButton className="st-btn" onPress={() => setRepicked(state.n)} type="button">
                {s.continue}
                <Ic className="dir" name="chevronEnd" size={16} />
              </SiteButton>
            </div>
          </div>
        </div>
      ) : null}
      <div className="bf-main" hidden={full}>
        <StepHead s={s} n={3} name={s.stepDetails} title={p.title} />
        <form
          action={action}
          aria-label={s.stepDetails}
          className="st-form"
          noValidate
          onSubmit={(e) => {
            // Sent by hand so React keeps what was typed when the answer is an error.
            e.preventDefault();
            if (needsCheck && !check.token) {
              waitRef.current = true;
              setWaiting(true);
            } else send();
          }}
          ref={form}
        >
          <FieldsSheet />
          {p.notice}
          {p.picked}
          {Object.entries(p.hidden).map(([k, v]) => (
            <input key={k} name={k} type="hidden" value={v} />
          ))}
          <input name="stamp" type="hidden" value={stamp} />
          <input name="trial" type="hidden" value={trial} />
          {state.error &&
          !["session_full", "session_started", "invalid", "challenge_failed"].includes(
            state.error,
          ) ? (
            <div className="notice warn" role="alert">
              <Ic name="warning" size={18} />
              <span>
                {state.error === "stale"
                  ? s.stale
                  : state.error === "form_off"
                    ? s.formOff
                    : s.unavailable}
              </span>
            </div>
          ) : null}
          <label className="field">
            <span>{s.guardianName}</span>
            <input
              aria-invalid={!!err("name") || undefined}
              autoComplete="name"
              className="input sm"
              maxLength={80}
              name="name"
              placeholder={s.namePh}
              required
            />
            <FieldError text={msg(err("name"))} />
          </label>
          <div className="st-formrow">
            <label className="field">
              <span>{s.email}</span>
              <input
                aria-invalid={!!(err("email") || err("contact")) || undefined}
                autoComplete="email"
                className="input sm"
                inputMode="email"
                maxLength={254}
                name="email"
                placeholder={s.emailPh}
                type="email"
              />
              <FieldError
                text={err("email") === "contact_missing" ? s.emailNeedsEmail : msg(err("email"))}
              />
            </label>
            <label className="field">
              <span>{s.phone}</span>
              <input
                aria-invalid={!!(err("phone") || err("contact")) || undefined}
                autoComplete="tel"
                className="input sm st-ltr"
                inputMode="tel"
                maxLength={24}
                name="phone"
                placeholder={s.phonePh}
                type="tel"
              />
              <FieldError
                text={err("phone") === "contact_missing" ? s.smsNeedsPhone : msg(err("phone"))}
              />
            </label>
          </div>
          {err("contact") ? (
            <FieldError text={msg(err("contact"))} />
          ) : (
            <span className="st-meta">{s.contactHint}</span>
          )}
          <div className="st-formrow">
            <label className="field">
              <span>
                {s.childFirst} <span className="st-opt">{s.optional}</span>
              </span>
              <input
                autoComplete="off"
                className="input sm"
                maxLength={40}
                name="childFirstName"
                placeholder={s.firstNamePh}
              />
            </label>
            {p.ages.length ? (
              <label className="field">
                <span>{s.childAge}</span>
                <select className="input sm" defaultValue={p.age ?? ""} name="ageBand">
                  <option value="">{s.chooseAge}</option>
                  {p.ages.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span />
            )}
          </div>
          {p.channels.length > 1 ? (
            <fieldset className="st-choice">
              <legend>{s.sendBy}</legend>
              <div className="bf-row">
                {p.channels.map((c, i) => (
                  <label className="st-check" key={c}>
                    <input
                      className="sr"
                      defaultChecked={i === 0}
                      name="channel"
                      type="radio"
                      value={c}
                    />
                    <span aria-hidden="true" className="radio" />
                    {c === "sms" ? s.bySms : s.byEmail}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <input name="channel" type="hidden" value={p.channels[0] ?? "email"} />
          )}
          <label className="field">
            <span>
              {s.message} <span className="st-opt">{s.optional}</span>
            </span>
            <textarea
              className="input sm area"
              maxLength={1000}
              name="message"
              onChange={(e) => setLen(e.target.value.length)}
              placeholder={p.noDate ? s.messagePhNoDate : s.messagePh}
            />
            <span className="st-meta">{s.chars.replace("{n}", siteNumber(p.locale, len))}</span>
          </label>
          <p className="st-formnote">
            <Ic name="info" size={16} />
            <span>
              {p.note}{" "}
              {p.privacyHref ? (
                <SiteNavLink className="st-ilink" href={p.privacyHref}>
                  {s.privacy}
                </SiteNavLink>
              ) : null}
            </span>
          </p>
          {p.challengeKey ? (
            <Challenge
              failedFromServer={state.error === "challenge_failed" ? state.n : 0}
              locale={p.locale}
              onState={onState}
              resetKey={state.n}
              siteKey={p.challengeKey}
              words={{
                confirmPerson: s.confirmPerson,
                oneTap: s.oneTap,
                checked: s.checked,
                byCloudflare: s.byCloudflare,
                failed: p.phone
                  ? s.checkFailed.replace("{phone}", isolate(p.phone, p.locale))
                  : s.checkFailedNoPhone,
                tryAgain: s.tryAgain,
              }}
            />
          ) : null}
          <div className="st-stepnav">
            <SiteNavLink className="st-link" href={p.back}>
              <Ic className="dir" name="chevronStart" size={16} />
              {s.back}
            </SiteNavLink>
            <SiteButton
              aria-busy={busy || undefined}
              className="st-btn"
              disabled={check.state === "ask" || check.state === "bad"}
              type="submit"
            >
              {busy ? <span aria-hidden="true" className="w4-spin" /> : null}
              {busy && needsCheck ? s.checking : s.sendCode}
            </SiteButton>
          </div>
          {needsCheck && check.state === "idle" ? (
            <span className="st-meta">{s.quietCheck}</span>
          ) : null}
        </form>
      </div>
    </>
  );
}
