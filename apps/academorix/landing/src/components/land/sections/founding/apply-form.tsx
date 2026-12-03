"use client";

/**
 * The founding application. It posts through the book-a-demo plumbing (`/api/forms/demo`: the same
 * schema, rate limit, honeypot, team email and CRM hand-off; `./submit.ts`) and marks the request
 * as a founding application: the plan is the offer's plan and the message starts with `marker`
 * (the offer key), followed by what the academy uses today and the visitor's own words.
 *
 * Every state (apps/academorix/docs/src/internal/standards/ui.md, "Every interactive element has every state" and 5g.6):
 * - rest, hover and focus visible on every field (HeroUI fields, the picker, the sport chips);
 * - invalid: a field is checked when it loses focus with something in it, and every field when
 *   the visitor presses Send; the edge turns danger and the message sits under the field, icon and
 *   words on one line; a notice under the heading counts what needs attention and focus moves to
 *   the first field to fix; once shown, an error re-checks as the visitor types;
 * - submitting: the fields are disabled and the button shows its spinner, its size unchanged;
 * - failed: a danger notice under the heading says why (the server's words) and focus moves to it;
 *   nothing the visitor typed is cleared, and Send tries again;
 * - done: the form is replaced by the confirmation (with the request's reference when the server
 *   returns one) and focus moves to it.
 *
 * Labels the demo form shares (name, email, phone, academy, country, role, sizes, errors) are
 * `siteSettings.forms`; the rest is the section's `form` copy.
 */
import { Check, CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Form,
  Input,
  Label,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import { useRef, useState, type FormEvent } from "react";

import { localizeFieldErrors } from "@/src/functions/forms/submit.function";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";
import type {
  FormServerCopy,
  FormsCopy,
  FoundingApplySection,
  LabeledOption,
} from "@/src/constants/marketing/content";

import { Marked, More } from "../../kit/base";
import { CountryFlag } from "../../kit/country-flag";
import { Honeypot } from "../../util/honeypot";
import { LegalSpan, LegalText } from "../../util/legal-lang";
import { SmartLink } from "../../util/smart-link";
import { WHY_NOW_MAX } from "./limits";
import { FieldLabel, FieldMessage, LabelText, Picker } from "./picker";
import { submitApplication } from "./submit";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;

interface Values {
  name: string;
  email: string;
  phone: string;
  academy: string;
  country: string | null;
  size: string | null;
  role: string | null;
  today: string | null;
  sports: string[];
  message: string;
  consent: boolean;
}
type Field = keyof Values;
type Errors = Partial<Record<Field, string>>;

/** The order focus visits fields that need attention (the order they are drawn). */
const ORDER: Field[] = [
  "name",
  "email",
  "academy",
  "phone",
  "country",
  "size",
  "role",
  "today",
  "sports",
  "message",
  "consent",
];

const EMPTY: Values = {
  name: "",
  email: "",
  phone: "",
  academy: "",
  country: null,
  size: null,
  role: null,
  today: null,
  sports: [],
  message: "",
  consent: false,
};

const fieldCls = "flex min-w-0 flex-col gap-1.5";
const errorCls = "flex items-start gap-1.5 px-0 text-[13px] leading-snug font-medium";
const noticeCls =
  "flex items-start gap-2 rounded-(--radius-lg) bg-danger-soft px-3 py-2.5 text-[14px] leading-snug text-danger-soft-foreground focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** A text field's message under it: icon and words on one line. */
function TextError({ children }: { children?: string }) {
  return (
    <FieldError className={errorCls}>
      <TriangleExclamation aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </FieldError>
  );
}

/** Is there something in the field (a blur checks only a field the visitor filled in)? */
const filled = (v: Values[Field]) =>
  Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim() !== "" : Boolean(v);

export function FoundingApplyForm({
  copy,
  form,
  success,
  sports,
  plan,
  marker,
  formId,
  hostingFlag,
}: {
  copy: FormsCopy;
  form: FoundingApplySection["form"];
  /** Success words with the offer's tokens already filled (`{email}`, `{ref}` are left for here). */
  success: FoundingApplySection["success"];
  sports: LabeledOption[];
  /** The offer's plan id (`pro`), sent as the request's plan. */
  plan: "starter" | "pro" | "business" | "enterprise";
  /** First line of the message: marks the request as a founding application for the team. */
  marker: string;
  formId: string;
  /** Accessible name of the UAE flag beside the privacy line. */
  hostingFlag: string;
}) {
  const { common, demo } = copy;
  const m: Errors = {
    name: common.errors.fullName,
    email: common.errors.email,
    phone: demo.errors.phone,
    academy: demo.errors.academy,
    country: common.errors.country,
    size: demo.errors.size,
    role: demo.errors.role,
    sports: demo.errors.sports,
    consent: form.consentError,
  };
  const [values, setValues] = useState<Values>(EMPTY);
  /** Fields whose check is shown (blurred with something in them, or every field after Send). */
  const [shown, setShown] = useState<ReadonlySet<Field>>(new Set());
  /** Errors the server named, until the visitor changes that field. */
  const [server, setServer] = useState<Errors>({});
  const [attention, setAttention] = useState(0);
  const [failure, setFailure] = useState<keyof FormServerCopy | null>(null);
  const [done, setDone] = useState<{ email: string; reference?: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [trap, setTrap] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);

  const validate = (v: Values): Errors => {
    const e: Errors = {};
    if (v.name.trim().length < 2) e.name = m.name;
    if (!EMAIL.test(v.email.trim())) e.email = m.email;
    if (v.academy.trim().length < 2) e.academy = m.academy;
    if (v.phone.trim() && !PHONE.test(v.phone.trim())) e.phone = m.phone;
    if (!v.country) e.country = m.country;
    if (!v.size) e.size = m.size;
    if (!v.role) e.role = m.role;
    if (v.sports.length === 0) e.sports = m.sports;
    if (!v.consent) e.consent = m.consent;
    return e;
  };

  const checked = validate(values);
  const errors: Errors = { ...server };
  for (const k of shown) if (checked[k]) errors[k] = checked[k];

  const set = <K extends Field>(k: K, val: Values[K]) => {
    setValues((prev) => ({ ...prev, [k]: val }));
    if (server[k])
      setServer((prev) => {
        const next = { ...prev };
        delete next[k];
        return next;
      });
  };
  const blur = (k: Field) => {
    if (filled(values[k])) setShown((prev) => (prev.has(k) ? prev : new Set(prev).add(k)));
  };

  const focusField = (k: Field) => {
    formRef.current
      ?.querySelector<HTMLElement>(
        `[data-field="${k}"] input:not([type="hidden"]), [data-field="${k}"] button, [data-field="${k}"] textarea`,
      )
      ?.focus();
  };
  const firstOf = (e: Errors) => ORDER.find((k) => e[k]);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    setFailure(null);
    setShown(new Set(ORDER));
    const e = validate(values);
    const first = firstOf(e);
    setAttention(Object.keys(e).length);
    if (first) {
      focusField(first);
      return;
    }
    setPending(true);
    const lines = [marker];
    if (values.today) lines.push(`today: ${values.today}`);
    if (values.message.trim()) lines.push("", values.message.trim());
    const res = await submitApplication({
      name: values.name,
      email: values.email,
      phone: values.phone,
      academy: values.academy,
      role: values.role,
      size: values.size,
      country: values.country,
      sports: values.sports,
      message: lines.join("\n"),
      consent: values.consent,
      plan,
      website: trap,
    });
    setPending(false);
    if (!res.ok) {
      const named = localizeFieldErrors<Field>(res.errors, m);
      setServer(named);
      setFailure(res.failure);
      const firstNamed = firstOf(named);
      requestAnimationFrame(() =>
        firstNamed ? focusField(firstNamed) : noticeRef.current?.focus(),
      );
      return;
    }
    setDone({ email: values.email.trim(), reference: res.reference });
    requestAnimationFrame(() => successRef.current?.focus());
  };

  if (done) {
    return (
      <div
        ref={successRef}
        aria-live="polite"
        className="ld-form gap-5! focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="ld-st ok">
            <CircleCheck aria-hidden="true" />
            {success.chip}
          </span>
          {done.reference && success.reference ? (
            <span className="ld-small text-muted">
              {fillNodes(success.reference, {
                ref: (
                  <span className="font-mono text-foreground" dir="ltr">
                    {done.reference}
                  </span>
                ),
              })}
            </span>
          ) : null}
        </p>
        <h3 className="ld-h2">
          <Marked mark={success.titleMark} title={success.title} />
        </h3>
        <p className="ld-body text-muted">
          {fillNodes(success.body, {
            email: (
              <strong className="text-foreground" dir="ltr">
                {done.email}
              </strong>
            ),
          })}
        </p>
        <ol className="ld-next">
          {success.next.map((s) => (
            <li key={s}>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <More className="self-start" href={success.link.href}>
          {success.link.label}
        </More>
      </div>
    );
  }

  const invalidCount = attention && Object.keys(errors).length;

  return (
    <Form
      ref={formRef}
      aria-busy={pending || undefined}
      aria-labelledby={`${formId}-title`}
      className="ld-form relative min-w-0 gap-5!"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <Honeypot label={common.honeypot} value={trap} onChange={setTrap} />
      <div className="flex flex-col gap-2">
        <h3 className="ld-h3" id={`${formId}-title`}>
          {form.title}
        </h3>
        <p className="ld-small text-muted">{common.requiredUnlessOptional}</p>
      </div>

      <div aria-live="assertive" className={failure || invalidCount ? "contents" : "sr-only"}>
        {failure ? (
          <div ref={noticeRef} className={noticeCls} role="alert" tabIndex={-1}>
            <TriangleExclamation aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{common.server[failure]}</span>
          </div>
        ) : invalidCount ? (
          <p className={noticeCls} role="alert">
            <TriangleExclamation aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              {invalidCount === 1
                ? common.attentionOne
                : fill(common.attentionMany, { count: invalidCount })}
            </span>
          </p>
        ) : null}
      </div>

      <div className="ld-fgrid2 items-start">
        <TextField
          autoComplete="name"
          className={fieldCls}
          data-field="name"
          isDisabled={pending}
          isInvalid={Boolean(errors.name)}
          name="name"
          value={values.name}
          variant="secondary"
          onBlur={() => blur("name")}
          onChange={(v) => set("name", v)}
        >
          <Label>{common.fullName}</Label>
          <Input aria-required="true" placeholder={common.namePlaceholder} />
          <TextError>{errors.name}</TextError>
        </TextField>
        <TextField
          autoComplete="email"
          className={fieldCls}
          data-field="email"
          isDisabled={pending}
          isInvalid={Boolean(errors.email)}
          name="email"
          type="email"
          value={values.email}
          variant="secondary"
          onBlur={() => blur("email")}
          onChange={(v) => set("email", v)}
        >
          <Label>{common.email}</Label>
          <Input dir="ltr" aria-required="true" placeholder={common.emailPlaceholder} />
          <TextError>{errors.email}</TextError>
        </TextField>
        <TextField
          autoComplete="organization"
          className={fieldCls}
          data-field="academy"
          isDisabled={pending}
          isInvalid={Boolean(errors.academy)}
          name="academy"
          value={values.academy}
          variant="secondary"
          onBlur={() => blur("academy")}
          onChange={(v) => set("academy", v)}
        >
          <Label>{demo.academy}</Label>
          <Input aria-required="true" placeholder={demo.academyPlaceholder} />
          <TextError>{errors.academy}</TextError>
        </TextField>
        <TextField
          autoComplete="tel"
          className={fieldCls}
          data-field="phone"
          isDisabled={pending}
          isInvalid={Boolean(errors.phone)}
          name="phone"
          type="tel"
          value={values.phone}
          variant="secondary"
          onBlur={() => blur("phone")}
          onChange={(v) => set("phone", v)}
        >
          <Label>
            <LabelText>{demo.phone}</LabelText>
          </Label>
          <Input dir="ltr" placeholder={demo.phonePlaceholder} />
          <TextError>{errors.phone}</TextError>
        </TextField>
        {(
          [
            ["country", common.country, common.countries, true],
            ["size", form.size, demo.sizes, true],
            ["role", demo.role, demo.roles, true],
            ["today", form.today, form.todayOptions, false],
          ] as const
        ).map(([key, label, options, required]) => (
          <Picker
            key={key}
            clearSearchLabel={form.clearSearch}
            closeLabel={form.close}
            error={errors[key]}
            field={key}
            isDisabled={pending}
            isRequired={required}
            label={label}
            noMatchesLabel={form.noMatches}
            optional={required ? undefined : form.optional}
            options={options}
            placeholder={common.chooseOne}
            value={values[key]}
            onBlur={() => blur(key)}
            onChange={(v) => set(key, v)}
          />
        ))}
      </div>

      <div
        aria-describedby={errors.sports ? `${formId}-sports-error` : undefined}
        aria-labelledby={`${formId}-sports`}
        className="flex flex-col gap-2.5"
        data-field="sports"
        role="group"
      >
        <span className="text-sm font-medium" id={`${formId}-sports`}>
          <FieldLabel label={demo.sports} optional={form.sportsHint} />
        </span>
        <span className="flex flex-wrap gap-2">
          {sports.map((s) => {
            const on = values.sports.includes(s.id);
            return (
              <button
                key={s.id}
                aria-pressed={on}
                className={cn(
                  "ld-chip h-9! px-3! text-[13.5px]! font-medium disabled:pointer-events-none disabled:opacity-50 max-md:h-11!",
                  on && "border-mark! bg-accent-soft! font-semibold! text-accent-soft-foreground!",
                  errors.sports && !on && "border-danger!",
                )}
                disabled={pending}
                type="button"
                onClick={() =>
                  set(
                    "sports",
                    on ? values.sports.filter((x) => x !== s.id) : [...values.sports, s.id],
                  )
                }
              >
                {on ? <Check aria-hidden="true" /> : null}
                {s.label}
              </button>
            );
          })}
        </span>
        {errors.sports ? (
          <FieldMessage id={`${formId}-sports-error`}>{errors.sports}</FieldMessage>
        ) : null}
      </div>

      <TextField
        className={fieldCls}
        data-field="message"
        isDisabled={pending}
        name="message"
        value={values.message}
        variant="secondary"
        onChange={(v) => set("message", v.slice(0, WHY_NOW_MAX))}
      >
        <Label>
          <FieldLabel label={form.whyNow} optional={form.optional} />
        </Label>
        <TextArea maxLength={WHY_NOW_MAX} placeholder={form.whyNowPlaceholder} rows={3} />
        <Description>{form.whyNowHint}</Description>
      </TextField>

      <div className="flex flex-col gap-2" data-field="consent">
        <Checkbox
          aria-describedby={errors.consent ? `${formId}-consent-error` : undefined}
          isDisabled={pending}
          isInvalid={Boolean(errors.consent)}
          isSelected={values.consent}
          variant="secondary"
          onChange={(on) => set("consent", on)}
        >
          <Checkbox.Content className="text-sm">
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <LegalText>{form.consent}</LegalText>
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? (
          <FieldMessage id={`${formId}-consent-error`}>
            <LegalText>{errors.consent}</LegalText>
          </FieldMessage>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* the page's one lime action is the hero's "Apply": the form's own is the flat secondary */}
        <Button
          className="relative"
          isPending={pending}
          size="lg"
          type="submit"
          variant="secondary"
        >
          {/* Loading: the spinner in place of the words, the button's size unchanged. */}
          <span className={cn(pending && "invisible")}>{form.submit}</span>
          {pending ? (
            <span aria-hidden="true" className="absolute inset-0 grid place-items-center">
              <Spinner color="current" size="sm" />
            </span>
          ) : null}
        </Button>
        <span className="ld-small text-muted">{form.submitNote}</span>
      </div>

      <p className="ld-fine flex items-start gap-2.5 border-t border-separator pt-4">
        <CountryFlag className="mt-0.5" code="IT" label={hostingFlag} size="xs" />
        <LegalSpan>
          {fillNodes(form.privacyNote, {
            link: (
              <SmartLink
                className="rounded-[2px] text-link underline underline-offset-3 hover:decoration-2 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={form.privacy.href}
              >
                {form.privacy.label}
              </SmartLink>
            ),
          })}
        </LegalSpan>
      </p>
    </Form>
  );
}
