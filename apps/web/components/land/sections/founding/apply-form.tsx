"use client";

import { Check, CircleCheck } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Form,
  Input,
  Label,
  ListBox,
  Select,
  TextArea,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { localizeFieldErrors, submitForm } from "@/lib/forms/submit";
import { fill, fillNodes } from "@/lib/marketing/copy";
import type { FormsCopy, FoundingApplySection, LabeledOption } from "@/lib/marketing/content";

import { Marked, MoreLabel } from "../../kit/base";
import { FormAlert, Honeypot } from "../../util/honeypot";
import { SmartLink } from "../../util/smart-link";
import { WHY_NOW_MAX } from "./limits";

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
type Errors = Partial<Record<keyof Values, string>>;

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

/**
 * The founding application. It reuses the book-a-demo endpoint (`/api/forms/demo`, the same
 * schema, rate limit, honeypot, team email and CRM hand-off) and marks the request as a founding
 * application: the plan is the offer's plan and the message starts with `marker` (the offer key),
 * followed by what the academy uses today and the visitor's own words.
 *
 * Labels the demo form shares (name, email, phone, academy, country, role, sizes, errors) are
 * `siteSettings.forms`; the rest is the section's `form` copy.
 */
export function FoundingApplyForm({
  copy,
  form,
  success,
  sports,
  plan,
  marker,
  formId,
}: {
  copy: FormsCopy;
  form: FoundingApplySection["form"];
  /** Success words with the offer's tokens already filled (`{email}` is left for here). */
  success: FoundingApplySection["success"];
  sports: LabeledOption[];
  /** The offer's plan id (`pro`), sent as the request's plan. */
  plan: "starter" | "pro" | "business" | "enterprise";
  /** First line of the message: marks the request as a founding application for the team. */
  marker: string;
  formId: string;
}) {
  const { common, demo } = copy;
  const m: Required<Errors> = {
    name: common.errors.fullName,
    email: common.errors.email,
    phone: demo.errors.phone,
    academy: demo.errors.academy,
    country: common.errors.country,
    size: demo.errors.size,
    role: demo.errors.role,
    today: "",
    sports: demo.errors.sports,
    message: "",
    consent: form.consentError,
  };
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [trap, setTrap] = useState("");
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

  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    const next = { ...values, [k]: val };
    setValues(next);
    if (submitted) setErrors(validate(next));
  };

  const focusFirst = (el: HTMLFormElement, e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return false;
    el.querySelector<HTMLElement>(
      `[data-field="${first}"] input, [data-field="${first}"] button, [data-field="${first}"] textarea`,
    )?.focus();
    return true;
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const el = ev.currentTarget;
    setSubmitted(true);
    setAlert(null);
    const e = validate(values);
    setErrors(e);
    if (focusFirst(el, e)) return;
    setPending(true);
    const lines = [marker];
    if (values.today) lines.push(`today: ${values.today}`);
    if (values.message.trim()) lines.push("", values.message.trim());
    const res = await submitForm("demo", {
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
      const server = localizeFieldErrors<keyof Values>(res.errors, m);
      setErrors(server);
      setAlert(common.server[res.failure]);
      focusFirst(el, server);
      return;
    }
    setDone(values.email.trim());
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
        <span className="ld-st ok self-start">
          <CircleCheck aria-hidden="true" />
          {success.chip}
        </span>
        <h3 className="ld-h2">
          <Marked mark={success.titleMark} title={success.title} />
        </h3>
        <p className="ld-body text-muted">
          {fillNodes(success.body, {
            email: <strong className="text-foreground">{done}</strong>,
          })}
        </p>
        <ol className="ld-next">
          {success.next.map((s) => (
            <li key={s}>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <SmartLink className="self-start" href={success.link.href} icon={false}>
          <MoreLabel>{success.link.label}</MoreLabel>
        </SmartLink>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;
  const optional = (label: ReactNode) => (
    <>
      {label} <span className="ld-opt">{form.optional}</span>
    </>
  );
  const select = (
    key: "country" | "size" | "role" | "today",
    label: ReactNode,
    options: readonly LabeledOption[],
    required: boolean,
  ) => (
    <Select
      className={fieldCls}
      data-field={key}
      isInvalid={Boolean(errors[key])}
      isRequired={required}
      placeholder={common.chooseOne}
      selectedKey={values[key]}
      variant="secondary"
      onSelectionChange={(k) => set(key, k === null ? null : String(k))}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <FieldError>{errors[key]}</FieldError>
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );

  return (
    <Form
      aria-labelledby={`${formId}-title`}
      className="ld-form relative gap-5!"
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
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount })
          : ""}
      </p>

      <div className="ld-fgrid2">
        <TextField
          isRequired
          autoComplete="name"
          className={fieldCls}
          data-field="name"
          isInvalid={Boolean(errors.name)}
          name="name"
          value={values.name}
          variant="secondary"
          onChange={(v) => set("name", v)}
        >
          <Label>{common.fullName}</Label>
          <Input placeholder={common.namePlaceholder} />
          <FieldError>{errors.name}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="email"
          className={fieldCls}
          data-field="email"
          isInvalid={Boolean(errors.email)}
          name="email"
          type="email"
          value={values.email}
          variant="secondary"
          onChange={(v) => set("email", v)}
        >
          <Label>{common.email}</Label>
          <Input dir="ltr" placeholder={common.emailPlaceholder} />
          <FieldError>{errors.email}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="organization"
          className={fieldCls}
          data-field="academy"
          isInvalid={Boolean(errors.academy)}
          name="academy"
          value={values.academy}
          variant="secondary"
          onChange={(v) => set("academy", v)}
        >
          <Label>{demo.academy}</Label>
          <Input placeholder={demo.academyPlaceholder} />
          <FieldError>{errors.academy}</FieldError>
        </TextField>
        <TextField
          autoComplete="tel"
          className={fieldCls}
          data-field="phone"
          isInvalid={Boolean(errors.phone)}
          name="phone"
          type="tel"
          value={values.phone}
          variant="secondary"
          onChange={(v) => set("phone", v)}
        >
          <Label>{demo.phone}</Label>
          <Input dir="ltr" placeholder={demo.phonePlaceholder} />
          <FieldError>{errors.phone}</FieldError>
        </TextField>
        {select("country", common.country, common.countries, true)}
        {select("size", form.size, demo.sizes, true)}
        {select("role", demo.role, demo.roles, true)}
        {select("today", optional(form.today), form.todayOptions, false)}
      </div>

      <div
        aria-describedby={errors.sports ? `${formId}-sports-error` : undefined}
        aria-labelledby={`${formId}-sports`}
        className="flex flex-col gap-2.5"
        data-field="sports"
        role="group"
      >
        <span className="text-sm font-medium" id={`${formId}-sports`}>
          {demo.sports} <span className="ld-opt">{form.sportsHint}</span>
        </span>
        <span className="flex flex-wrap gap-2">
          {sports.map((s) => {
            const on = values.sports.includes(s.id);
            return (
              <button
                key={s.id}
                aria-pressed={on}
                className={cn(
                  "ld-chip h-9! px-3! text-[13.5px]! font-medium transition-colors hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:h-11!",
                  on && "border-mark! bg-accent-soft! text-accent-soft-foreground!",
                )}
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
          <p className="text-sm text-danger" id={`${formId}-sports-error`}>
            {errors.sports}
          </p>
        ) : null}
      </div>

      <TextField
        className={fieldCls}
        data-field="message"
        name="message"
        value={values.message}
        variant="secondary"
        onChange={(v) => set("message", v.slice(0, WHY_NOW_MAX))}
      >
        <Label>{optional(form.whyNow)}</Label>
        <TextArea maxLength={WHY_NOW_MAX} placeholder={form.whyNowPlaceholder} rows={3} />
        <Description>{form.whyNowHint}</Description>
      </TextField>

      <div className="flex flex-col gap-2" data-field="consent">
        <Checkbox
          isInvalid={Boolean(errors.consent)}
          isSelected={values.consent}
          variant="secondary"
          onChange={(on) => set("consent", on)}
        >
          <Checkbox.Content className="text-sm">
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {form.consent}
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          className="h-12 rounded-(--radius) px-5 text-base shadow-[0_0_0_1.5px_var(--keyline)]"
          data-volt=""
          isPending={pending}
          size="lg"
          type="submit"
        >
          {form.submit}
        </Button>
        <span className="ld-small text-muted">{form.submitNote}</span>
      </div>

      <p className="ld-fine border-t border-separator pt-4">
        {fillNodes(form.privacyNote, {
          link: (
            <SmartLink
              className="rounded-(--radius) text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={form.privacy.href}
            >
              {form.privacy.label}
            </SmartLink>
          ),
        })}
      </p>
    </Form>
  );
}
