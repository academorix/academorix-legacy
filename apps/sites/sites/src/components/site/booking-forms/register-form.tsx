"use client";

import type { SiteFormChannel } from "@academorix/domain";
import { startTransition, useActionState, useRef, useState } from "react";

import type { FormsStrings } from "@/src/functions/words.function";
import { isolate, isolateLatin } from "@/src/functions/locales.function";

import { Ic } from "../icons";
import { sendDetails, type DetailsState } from "./actions";
import { scripted, useMoveOn } from "./move-on";
import { Challenge, type CheckState } from "./challenge";
import { CallBlock, FieldError, fieldErrors, FieldsSheet } from "./form-bits";
import { SiteNavLink } from "../nav-link";
import { SiteButton } from "../site-button";

/*
 * The registration form (canvas SiteRegisterP1 / P2): who it is for, about you, about your child,
 * the group (sport and branch narrow the list; a full group is a waiting-list request), the
 * academy's own questions, the consent lines, then a code. Values stay in this form; the post
 * answers enumerated errors only.
 */

export interface RegisterGroup {
  key: string;
  label: string;
  meta: string;
  sports: string[];
  branch: string | null;
  availability: "open" | "few" | "full" | null;
  availWord: string | null;
  price: string | null;
}

export interface RegisterQuestion {
  id: string;
  kind: string;
  label: string;
  required: boolean;
  options: { id: string; label: string }[];
  maxLength: number | null;
}

const INITIAL: DetailsState = { error: null, fields: [], stamp: null, n: 0, next: null };

export function RegisterForm(p: {
  s: FormsStrings;
  hidden: Record<string, string>;
  stamp: string;
  challengeKey: string | null;
  locale: string;
  channels: SiteFormChannel[];
  name: string;
  privacyHref: string | null;
  /** In a widget frame: its links are plain anchors (no soft navigation inside the frame). */
  plain?: boolean;
  termsHref: string | null;
  refundsHref: string | null;
  groups: RegisterGroup[];
  sports: { key: string; name: string }[];
  branches: { key: string; label: string }[];
  group: string | null;
  childYears: number[];
  selfYears: number[];
  questions: { key: string; version: number; fields: RegisterQuestion[] } | null;
  phone: string | null;
  callHref: string | null;
}) {
  const { s } = p;
  const [state, action, pending] = useActionState(sendDetails, INITIAL);
  useMoveOn(state.next);
  const [who, setWho] = useState<"child" | "self">("child");
  const [sport, setSport] = useState("");
  const [branch, setBranch] = useState("");
  const [group, setGroup] = useState(p.group ?? "");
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
  const stamp = state.stamp ?? p.stamp;

  const shown = p.groups.filter(
    (g) => (!sport || g.sports.includes(sport)) && (!branch || g.branch === branch),
  );
  // A filter that hides the chosen group clears the choice: a registration never goes without the
  // group the family thinks they chose (nor with one they can no longer see).
  const groupKey = shown.some((g) => g.key === group) ? group : "";
  const chosen = p.groups.find((g) => g.key === groupKey) ?? null;
  const full = chosen?.availability === "full";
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
  const channel: SiteFormChannel = p.channels.includes("email") ? "email" : "sms";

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
  const note = (who === "child" ? s.regFormNote : s.regFormNoteSelf).replace(
    "{name}",
    isolateLatin(p.name, p.locale),
  );
  const legal = [
    p.termsHref ? (
      <SiteNavLink className="st-ilink" href={p.termsHref} key="t" plain={p.plain}>
        {s.terms}
      </SiteNavLink>
    ) : null,
    p.refundsHref ? (
      <SiteNavLink className="st-ilink" href={p.refundsHref} key="r" plain={p.plain}>
        {s.refunds}
      </SiteNavLink>
    ) : null,
  ].filter(Boolean);

  return (
    <form
      action={action}
      aria-label={s.regTitle}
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
      <input name="stamp" type="hidden" value={stamp} />
      <input name="channel" type="hidden" value={channel} />
      {p.questions ? (
        <>
          <input name="questionsKey" type="hidden" value={p.questions.key} />
          <input name="questionsVersion" type="hidden" value={String(p.questions.version)} />
        </>
      ) : null}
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
      <fieldset className="st-choice">
        <legend>{s.whoFor}</legend>
        <div className="st-grid st-c2">
          {(["child", "self"] as const).map((w) => (
            <label className="st-daycard" key={w}>
              <input
                checked={who === w}
                className="sr"
                name="forWhom"
                onChange={() => setWho(w)}
                type="radio"
                value={w}
              />
              <span aria-hidden="true" className="radio" />
              <span className="col g2 grow">
                <b className="st-h4">{w === "child" ? s.myChild : s.myself}</b>
                <span className="st-meta">{w === "child" ? s.myChildMeta : s.myselfMeta}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <h2 className="st-h3">{s.aboutYou}</h2>
      <label className="field">
        <span>{who === "child" ? s.guardianName : s.yourName}</span>
        <input
          aria-invalid={errs.has("name") || undefined}
          autoComplete="name"
          className="input sm"
          maxLength={80}
          name="name"
        />
        <FieldError text={msg(errs.get("name"))} />
      </label>
      <div className="st-formrow">
        <label className="field">
          <span>{s.email}</span>
          <input
            aria-invalid={errs.has("email") || errs.has("contact") || undefined}
            autoComplete="email"
            className="input sm"
            inputMode="email"
            maxLength={254}
            name="email"
            type="email"
          />
          <FieldError
            text={
              errs.get("email") === "contact_missing"
                ? s.emailNeedsEmail
                : msg(errs.get("email") ?? errs.get("contact"))
            }
          />
        </label>
        <label className="field">
          <span>
            {s.phone} <span className="st-opt">{s.optional}</span>
          </span>
          <input
            aria-invalid={errs.has("phone") || undefined}
            autoComplete="tel"
            className="input sm st-ltr"
            inputMode="tel"
            maxLength={24}
            name="phone"
            type="tel"
          />
          <FieldError text={msg(errs.get("phone"))} />
        </label>
      </div>
      {who === "self" ? (
        <div className="st-formrow">
          <YearField errs={errs} msg={msg} s={s} years={p.selfYears} />
          <span />
        </div>
      ) : (
        <>
          <h2 className="st-h3">{s.aboutChild}</h2>
          <div className="st-formrow">
            <label className="field">
              <span>{s.firstName}</span>
              <input
                autoComplete="off"
                className="input sm"
                maxLength={40}
                name="childFirstName"
                placeholder={s.firstNamePh}
              />
            </label>
            <YearField errs={errs} msg={msg} s={s} years={p.childYears} />
          </div>
        </>
      )}

      <h2 className="st-h3">{s.group}</h2>
      {p.sports.length > 1 || p.branches.length > 1 ? (
        <div className="st-formrow">
          {p.sports.length > 1 ? (
            <label className="field">
              <span>{s.sport}</span>
              <select
                className="input sm"
                name="sport"
                onChange={(e) => setSport(e.target.value)}
                value={sport}
              >
                <option value="">{s.allSports}</option>
                {p.sports.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {p.branches.length > 1 ? (
            <label className="field">
              <span>{s.branch}</span>
              <select
                className="input sm"
                name="branch"
                onChange={(e) => setBranch(e.target.value)}
                value={branch}
              >
                <option value="">{s.allBranches}</option>
                {p.branches.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
      <fieldset className="st-choice">
        <legend>{s.group}</legend>
        {shown.map((g) => (
          <label className="st-daycard" key={g.key}>
            <input
              checked={groupKey === g.key}
              className="sr"
              name="programme"
              onChange={() => setGroup(g.key)}
              type="radio"
              value={g.key}
            />
            <span aria-hidden="true" className="radio" />
            <span className="col g2 grow">
              <b className="st-h4">{g.label}</b>
              <span className="st-meta">{g.meta}</span>
            </span>
            {g.availability && g.availWord ? (
              <span
                className={
                  g.availability === "open"
                    ? "st st-ok"
                    : g.availability === "few"
                      ? "st st-warn"
                      : "st"
                }
              >
                <Ic
                  name={
                    g.availability === "open"
                      ? "check"
                      : g.availability === "few"
                        ? "warning"
                        : "full"
                  }
                  size={12}
                />
                {g.availWord}
              </span>
            ) : null}
          </label>
        ))}
      </fieldset>
      {full && chosen ? (
        <div className="notice" role="status">
          <Ic name="info" size={18} />
          <span>{s.fullNotice.replace("{group}", isolateLatin(chosen.label, p.locale))}</span>
        </div>
      ) : null}

      {p.questions?.fields.length ? (
        <>
          <h2 className="st-h3">{s.questionsH}</h2>
          {p.questions.fields.map((q) => (
            <Question key={q.id} q={q} s={s} />
          ))}
          <FieldError text={msg(errs.get("answers"))} />
        </>
      ) : null}

      <h2 className="st-h3">{s.beforeSend}</h2>
      {who === "child" ? (
        <div className="col g6">
          <label className="st-check st-consent">
            <input className="sr" name="consent" type="checkbox" value="guardian" />
            <span aria-hidden="true" className="cbx">
              <Ic className="bf-tick" name="check" size={12} />
            </span>
            <span>{s.guardianTick}</span>
          </label>
          <FieldError text={msg(errs.get("consent"))} />
        </div>
      ) : null}
      {legal.length ? (
        <label className="st-check st-consent">
          <input className="sr" name="consent" type="checkbox" value="terms" />
          <span aria-hidden="true" className="cbx">
            <Ic className="bf-tick" name="check" size={12} />
          </span>
          <span>
            {s.readTerms} {legal[0]}
            {legal[1] ? (
              <>
                {" "}
                {s.and} {legal[1]}
              </>
            ) : null}
            .
          </span>
        </label>
      ) : null}
      {who === "self" ? <FieldError text={msg(errs.get("consent"))} /> : null}
      {chosen?.price ? (
        <div className="st-picked">
          <Ic name="info" size={16} />
          <span className="grow">
            {(full ? s.waitNote : s.priceNote)
              .replace("{group}", isolateLatin(chosen.label, p.locale))
              .replace("{price}", chosen.price)}
          </span>
        </div>
      ) : null}
      <p className="st-formnote">
        <Ic name="info" size={16} />
        <span>
          {note}{" "}
          {p.privacyHref ? (
            <SiteNavLink className="st-ilink" href={p.privacyHref} plain={p.plain}>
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
      <div className="st-actions">
        <SiteButton
          aria-busy={busy || undefined}
          className="st-btn"
          disabled={check.state === "ask" || check.state === "bad"}
          type="submit"
        >
          {busy ? <span aria-hidden="true" className="w4-spin" /> : null}
          {busy && p.challengeKey ? s.checking : full ? s.joinWaiting : s.sendCode}
        </SiteButton>
      </div>
    </form>
  );
}

function YearField({
  s,
  years,
  errs,
  msg,
}: {
  s: FormsStrings;
  years: number[];
  errs: Map<string, string>;
  msg: (c: string | undefined) => string | null;
}) {
  return (
    <label className="field">
      <span>{s.birthYear}</span>
      <select
        aria-invalid={errs.has("birthYear") || undefined}
        className="input sm"
        defaultValue=""
        name="birthYear"
      >
        <option value="">{s.chooseYear}</option>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <FieldError text={msg(errs.get("birthYear"))} />
    </label>
  );
}

/** One of the academy's questions: yes / no and short choices as radios, longer ones as a select. */
function Question({ q, s }: { q: RegisterQuestion; s: FormsStrings }) {
  const label = (
    <>
      {q.label} {q.required ? null : <span className="st-opt">{s.optional}</span>}
    </>
  );
  const hidden = <input name="q" type="hidden" value={q.id} />;
  if (q.kind === "switch" || (q.kind === "select" && q.options.length <= 3)) {
    const opts =
      q.kind === "switch"
        ? [
            { id: "true", label: s.yes },
            { id: "false", label: s.no },
          ]
        : q.options;
    return (
      <fieldset className="st-choice">
        <legend>{label}</legend>
        {hidden}
        <div className="bf-row">
          {opts.map((o) => (
            <label className="st-check" key={o.id}>
              <input className="sr" name={`q:${q.id}`} type="radio" value={o.id} />
              <span aria-hidden="true" className="radio" />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (q.kind === "multiselect")
    return (
      <fieldset className="st-choice">
        <legend>{label}</legend>
        {hidden}
        {q.options.map((o) => (
          <label className="st-check" key={o.id}>
            <input className="sr" name={`q:${q.id}`} type="checkbox" value={o.id} />
            <span aria-hidden="true" className="cbx">
              <Ic className="bf-tick" name="check" size={12} />
            </span>
            {o.label}
          </label>
        ))}
      </fieldset>
    );
  return (
    <label className="field">
      <span>{label}</span>
      {hidden}
      {q.kind === "select" ? (
        <select className="input sm" defaultValue="" name={`q:${q.id}`}>
          <option value="">{s.choose}</option>
          {q.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : q.kind === "textarea" ? (
        <textarea className="input sm area" maxLength={q.maxLength ?? 200} name={`q:${q.id}`} />
      ) : (
        <input
          className="input sm"
          maxLength={q.maxLength ?? 200}
          name={`q:${q.id}`}
          type={
            q.kind === "number"
              ? "number"
              : q.kind === "date"
                ? "date"
                : q.kind === "email"
                  ? "email"
                  : q.kind === "phone"
                    ? "tel"
                    : "text"
          }
        />
      )}
    </label>
  );
}
