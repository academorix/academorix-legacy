"use client";

import type { SiteFormChannel } from "@academorix/domain";
import { startTransition, useActionState, useRef, useState } from "react";

import type { FormsStrings } from "@/src/functions/words.function";
import { isolate } from "@/src/functions/locales.function";

import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { sendDetails, type DetailsState } from "./actions";
import { scripted, useMoveOn } from "./move-on";
import { Challenge, type CheckState } from "./challenge";
import { CallBlock, FieldError, fieldErrors, FieldsSheet } from "./form-bits";
import { SiteNavLink } from "../nav-link";
import { SiteButton } from "../site-button";

/*
 * The question form: name, how to reach the family, the branch, the question; then a code like
 * every website form. Two looks. `widget` (canvas EmbedForms "Ask us a question"): one field for an
 * email or a mobile number. `section` (board EditorSectionForm, a form section placed on a page):
 * the guardian's name, an email and a mobile number side by side (one of them, or both), the
 * branch (unless the section is for one), the programme (only those the academy ticked), the
 * question (optional), and "Send my request". The values stay in this form; the post answers
 * enumerated errors only.
 */

const INITIAL: DetailsState = { error: null, fields: [], stamp: null, n: 0, next: null };

export function EnquiryForm(p: {
  s: FormsStrings;
  hidden: Record<string, string>;
  stamp: string;
  challengeKey: string | null;
  locale: string;
  channels: SiteFormChannel[];
  note: string;
  privacyHref: string | null;
  branches: { key: string; label: string }[];
  /** `section` look only: the branch the section is for (the select is left out) and the programmes to pick. */
  branch?: string | null;
  programmes?: { key: string; label: string }[];
  look?: "widget" | "section";
  phone: string | null;
  callHref: string | null;
}) {
  const { s } = p;
  const [state, action, pending] = useActionState(sendDetails, INITIAL);
  useMoveOn(state.next);
  const section = p.look === "section";
  const [contact, setContact] = useState("");
  const [mail, setMail] = useState("");
  const [mobile, setMobile] = useState("");
  const [check, setCheck] = useState<{ state: CheckState; token: string | null }>({
    state: "idle",
    token: null,
  });
  const [waiting, setWaiting] = useState(false);
  const waitRef = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const errs = fieldErrors(state.fields);
  const msg = (code: string | undefined) =>
    code ? ((s.errors as Record<string, string>)[code] ?? null) : null;
  const isEmail = section ? !!mail : contact.includes("@");
  const channel: SiteFormChannel = isEmail || !p.channels.includes("sms") ? "email" : "sms";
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
  const busy = pending || waiting || !!state.next;
  const contactErr = errs.get("email") ?? errs.get("phone") ?? errs.get("contact");
  return (
    <form
      action={action}
      aria-label={s.askTitle}
      className="st-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (p.challengeKey && !check.token) {
          waitRef.current = true;
          setWaiting(true);
        } else send();
      }}
      ref={form}
    >
      <FieldsSheet />
      {Object.entries(p.hidden).map(([k, v]) => (
        <input key={k} name={k} type="hidden" value={v} />
      ))}
      <input name="stamp" type="hidden" value={state.stamp ?? p.stamp} />
      <input name="channel" type="hidden" value={channel} />
      {section ? null : <input name={isEmail ? "email" : "phone"} type="hidden" value={contact} />}
      {section && p.branch ? <input name="branch" type="hidden" value={p.branch} /> : null}
      {state.error && !["invalid", "challenge_failed"].includes(state.error) ? (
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
        <span>{section ? s.guardianName : s.yourName}</span>
        <input
          aria-invalid={errs.has("name") || undefined}
          autoComplete="name"
          className="input"
          maxLength={80}
          name="name"
          placeholder={section ? s.namePh : undefined}
        />
        <FieldError text={msg(errs.get("name"))} />
      </label>
      {section ? (
        <>
          <div className="st-formrow">
            <label className="field">
              <span>{s.email}</span>
              <input
                aria-invalid={!!(errs.get("email") ?? errs.get("contact")) || undefined}
                autoComplete="email"
                className="input"
                inputMode="email"
                maxLength={254}
                name="email"
                onChange={(e) => setMail(e.target.value.trim())}
                placeholder={s.emailPh}
                type="email"
                value={mail}
              />
              <FieldError text={msg(errs.get("email") ?? errs.get("contact"))} />
            </label>
            <label className="field">
              <span>{s.phone}</span>
              <input
                aria-invalid={!!errs.get("phone") || undefined}
                autoComplete="tel"
                className="input"
                dir="ltr"
                inputMode="tel"
                maxLength={32}
                name="phone"
                onChange={(e) => setMobile(e.target.value.trim())}
                placeholder={s.phonePh}
                type="tel"
                value={mobile}
              />
              <FieldError text={msg(errs.get("phone"))} />
            </label>
          </div>
          <span className="st-meta">{s.contactBoth}</span>
        </>
      ) : (
        <label className="field">
          <span>{s.emailOrMobile}</span>
          <input
            aria-invalid={!!contactErr || undefined}
            autoComplete="email"
            className="input"
            maxLength={254}
            onChange={(e) => setContact(e.target.value.trim())}
            value={contact}
          />
          <FieldError text={msg(contactErr)} />
        </label>
      )}
      {p.branches.length > 1 && !(section && p.branch) ? (
        <label className="field">
          <span>
            {s.branch}
            {section ? (
              <>
                {" "}
                <span className="st-opt">{s.optional}</span>
              </>
            ) : null}
          </span>
          <select className="input" defaultValue="" name="branch">
            <option value="">{s.allBranches}</option>
            {p.branches.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {section && p.programmes?.length ? (
        <label className="field">
          <span>
            {s.programme} <span className="st-opt">{s.optional}</span>
          </span>
          <select className="input" defaultValue="" name="programme">
            <option value="">{s.programmeAny}</option>
            {p.programmes.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="field">
        <span>
          {s.yourQuestion}
          {section ? (
            <>
              {" "}
              <span className="st-opt">{s.optional}</span>
            </>
          ) : null}
        </span>
        <textarea
          aria-invalid={errs.has("message") || undefined}
          className="input area"
          maxLength={1000}
          name="message"
          required={!section}
        />
        <FieldError text={msg(errs.get("message"))} />
      </label>
      <p className="st-formnote">
        {section ? <Ic name="info" size={16} /> : null}
        <span>
          {p.note}{" "}
          {p.privacyHref ? (
            section ? (
              <SiteNavLink className="st-ilink" href={p.privacyHref}>
                {s.privacy}
              </SiteNavLink>
            ) : (
              <ExtLink
                className="st-ilink"
                href={p.privacyHref}
                rel="noopener"
                v2={{ newTab: s.opensNew }}
              >
                {s.privacy}
              </ExtLink>
            )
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
      <SiteButton
        aria-busy={busy || undefined}
        className="st-btn"
        disabled={check.state === "ask" || check.state === "bad"}
        type="submit"
      >
        {busy ? (
          <span aria-hidden="true" className="w4-spin" />
        ) : section ? null : (
          <Ic name="message" size={16} />
        )}
        {busy && p.challengeKey ? s.checking : section ? s.sendRequest : s.sendQuestion}
      </SiteButton>
    </form>
  );
}
