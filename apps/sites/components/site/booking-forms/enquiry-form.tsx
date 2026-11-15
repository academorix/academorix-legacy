"use client";

import type { SiteFormChannel } from "@academorix/domain";
import { startTransition, useActionState, useRef, useState } from "react";

import type { FormsStrings } from "@/lib/strings/forms";

import { Ic } from "../icons";
import { sendDetails, type DetailsState } from "./actions";
import { Challenge, type CheckState } from "./challenge";
import { CallBlock, FieldError, fieldErrors } from "./form-bits";

/*
 * The question form (canvas EmbedForms "Ask us a question", SiteContact): name, one field for an
 * email or a mobile number, the branch, the question; then a code like every website form. The
 * values stay in this form; the post answers enumerated errors only.
 */

const INITIAL: DetailsState = { error: null, fields: [], stamp: null, n: 0 };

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
  phone: string | null;
  callHref: string | null;
}) {
  const { s } = p;
  const [state, action, pending] = useActionState(sendDetails, INITIAL);
  const [contact, setContact] = useState("");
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
  const isEmail = contact.includes("@");
  const channel: SiteFormChannel = isEmail || !p.channels.includes("sms") ? "email" : "sms";
  const send = () => {
    const el = form.current;
    if (el) startTransition(() => action(new FormData(el)));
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
        call={p.phone ? s.call.replace("{phone}", p.phone) : null}
        href={p.callHref}
        notice={p.phone ? s.rateNotice.replace("{phone}", p.phone) : s.rateNoticeNoPhone}
        title={s.rateTitle}
      />
    );
  const busy = pending || waiting;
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
      {Object.entries(p.hidden).map(([k, v]) => (
        <input key={k} name={k} type="hidden" value={v} />
      ))}
      <input name="stamp" type="hidden" value={state.stamp ?? p.stamp} />
      <input name="channel" type="hidden" value={channel} />
      <input name={isEmail ? "email" : "phone"} type="hidden" value={contact} />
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
        <span>{s.yourName}</span>
        <input
          aria-invalid={errs.has("name") || undefined}
          autoComplete="name"
          className="input"
          maxLength={80}
          name="name"
        />
        <FieldError text={msg(errs.get("name"))} />
      </label>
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
      {p.branches.length > 1 ? (
        <label className="field">
          <span>{s.branch}</span>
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
      <label className="field">
        <span>{s.yourQuestion}</span>
        <textarea
          aria-invalid={errs.has("message") || undefined}
          className="input area"
          maxLength={1000}
          name="message"
          required
        />
        <FieldError text={msg(errs.get("message"))} />
      </label>
      <p className="st-formnote">
        <span>
          {p.note}{" "}
          {p.privacyHref ? (
            <a href={p.privacyHref} rel="noopener" target="_blank">
              {s.privacy}
            </a>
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
            failed: p.phone ? s.checkFailed.replace("{phone}", p.phone) : s.checkFailedNoPhone,
            tryAgain: s.tryAgain,
          }}
        />
      ) : null}
      <button
        aria-busy={busy || undefined}
        className="st-btn"
        disabled={check.state === "ask" || check.state === "bad"}
        type="submit"
      >
        {busy ? <span aria-hidden="true" className="w4-spin" /> : <Ic name="message" size={16} />}
        {busy && p.challengeKey ? s.checking : s.sendQuestion}
      </button>
    </form>
  );
}
