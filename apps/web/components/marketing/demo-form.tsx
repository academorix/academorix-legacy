"use client";

import { CircleCheck } from "@gravity-ui/icons";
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
import { useEffect, useRef, useState, type FormEvent } from "react";

import { localizeFieldErrors, submitForm } from "@/lib/forms/submit";
import { useSiteCopy } from "@/components/site/site-copy";
import { fill, fillNodes } from "@/lib/marketing/copy";
import type { FormsCopy, LabeledOption } from "@/lib/marketing/content";

import { Display } from "./display";
import { CtaLink } from "./cta-link";
import { FormAlert, Honeypot } from "./honeypot";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Values {
  name: string;
  email: string;
  phone: string;
  academy: string;
  role: string | null;
  size: string | null;
  country: string | null;
  sports: string[];
  message: string;
  consent: boolean;
}

type Errors = Partial<Record<keyof Values, string>>;

/** Every field's error message, from `siteSettings.forms`. */
function messages(copy: FormsCopy): Required<Errors> {
  const { common, demo } = copy;
  return {
    name: common.errors.fullName,
    email: common.errors.email,
    phone: demo.errors.phone,
    academy: demo.errors.academy,
    role: demo.errors.role,
    size: demo.errors.size,
    country: common.errors.country,
    sports: demo.errors.sports,
    message: "",
    consent: demo.errors.consent,
  };
}

function validate(v: Values, m: Required<Errors>): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = m.name;
  if (!EMAIL.test(v.email.trim())) e.email = m.email;
  if (v.phone.trim() && !/^\+?[\d\s()-]{7,20}$/.test(v.phone.trim())) e.phone = m.phone;
  if (v.academy.trim().length < 2) e.academy = m.academy;
  if (!v.role) e.role = m.role;
  if (!v.size) e.size = m.size;
  if (!v.country) e.country = m.country;
  if (v.sports.length === 0) e.sports = m.sports;
  if (!v.consent) e.consent = m.consent;
  return e;
}

const EMPTY: Values = {
  name: "",
  email: "",
  phone: "",
  academy: "",
  role: null,
  size: null,
  country: null,
  sports: [],
  message: "",
  consent: false,
};

const fieldCls = "flex flex-col gap-1.5";

/**
 * Book-a-demo form. Validated here for inline errors, then posted to `/api/forms/demo`, which
 * validates again with the same schema and emails the team. `?plan=` preselects a plan.
 *
 * Every label and message is `siteSettings.forms` (`copy`); plan names come from the pricing
 * document and sport names from the sport documents (both passed in by the server section).
 * Option ids (roles, sizes, countries, sports) are what the endpoint accepts.
 */
export function DemoForm({
  copy,
  plans = [],
  sports = [],
}: {
  copy: FormsCopy;
  plans?: LabeledOption[];
  sports?: LabeledOption[];
}) {
  const { common, demo } = copy;
  const { locale } = useSiteCopy();
  const m = messages(copy);
  const sportOptions = [...sports, { id: "other", label: demo.otherSport }];
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [done, setDone] = useState<Values | null>(null);
  const [pending, setPending] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [trap, setTrap] = useState("");
  const [plan, setPlan] = useState<string | undefined>(undefined);
  const successRef = useRef<HTMLDivElement>(null);
  const planLabel = plan ? plans.find((p) => p.id === plan)?.label : undefined;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("plan") ?? undefined;
    if (p && plans.some((x) => x.id === p)) setPlan(p);
  }, [plans]);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    const next = { ...values, [k]: val };
    setValues(next);
    if (submitted) setErrors(validate(next, m));
  };

  const focusFirst = (form: HTMLFormElement, e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return false;
    // Move focus to the first field that needs attention.
    form
      .querySelector<HTMLElement>(
        `[data-field="${first}"] input, [data-field="${first}"] button, [data-field="${first}"] textarea`,
      )
      ?.focus();
    return true;
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    setSubmitted(true);
    setAlert(null);
    const e = validate(values, m);
    setErrors(e);
    if (focusFirst(form, e)) return;
    setPending(true);
    const res = await submitForm("demo", { ...values, plan, website: trap });
    setPending(false);
    if (!res.ok) {
      const server = localizeFieldErrors<keyof Values>(res.errors, m);
      setErrors(server);
      setAlert(common.server[res.failure]);
      focusFirst(form, server);
      return;
    }
    setDone(values);
    requestAnimationFrame(() => successRef.current?.focus());
  };

  if (done) {
    return (
      <div
        ref={successRef}
        aria-live="polite"
        className="scroll-mt-24 flex flex-col gap-5 rounded-[6px] bg-surface p-8 shadow-(--surface-shadow) focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        <span className="flex size-12 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          <CircleCheck aria-hidden className="size-6" />
        </span>
        <Display as="h2" size="title">
          {fill(demo.successTitle, { name: done.name.trim().split(/\s+/)[0] ?? "" })}
        </Display>
        <p className="type-body-lg text-muted">
          {fillNodes(demo.successBody, {
            email: <strong className="text-foreground">{done.email.trim()}</strong>,
            academy: done.academy.trim(),
          })}
        </p>
        <div className="flex flex-wrap gap-3">
          <CtaLink href={demo.successLink.href} variant="secondary">
            {demo.successLink.label}
          </CtaLink>
          <Button
            className="rounded-(--radius)"
            variant="ghost"
            onPress={() => {
              setDone(null);
              setValues(EMPTY);
              setErrors({});
              setSubmitted(false);
            }}
          >
            {common.sendAnother}
          </Button>
        </div>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <Form
      className="relative flex flex-col gap-6 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) md:p-8"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <Honeypot label={common.honeypot} value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      {planLabel ? (
        <p className="type-small rounded-(--radius) bg-accent-soft px-3 py-2 text-accent-soft-foreground">
          {fillNodes(demo.planNotice, { plan: <strong>{planLabel}</strong> })}
        </p>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount }, locale)
          : ""}
      </p>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          variant="secondary"
          isRequired
          autoComplete="name"
          className={fieldCls}
          data-field="name"
          isInvalid={Boolean(errors.name)}
          name="name"
          value={values.name}
          onChange={(v) => set("name", v)}
        >
          <Label>{common.fullName}</Label>
          <Input placeholder={common.namePlaceholder} />
          <FieldError>{errors.name}</FieldError>
        </TextField>
        <TextField
          variant="secondary"
          isRequired
          autoComplete="email"
          className={fieldCls}
          data-field="email"
          isInvalid={Boolean(errors.email)}
          name="email"
          type="email"
          value={values.email}
          onChange={(v) => set("email", v)}
        >
          <Label>{common.email}</Label>
          <Input placeholder={common.emailPlaceholder} />
          <FieldError>{errors.email}</FieldError>
        </TextField>
        <TextField
          variant="secondary"
          autoComplete="tel"
          className={fieldCls}
          data-field="phone"
          isInvalid={Boolean(errors.phone)}
          name="phone"
          type="tel"
          value={values.phone}
          onChange={(v) => set("phone", v)}
        >
          <Label>{demo.phone}</Label>
          <Input dir="ltr" placeholder={demo.phonePlaceholder} />
          <FieldError>{errors.phone}</FieldError>
        </TextField>
        <TextField
          variant="secondary"
          isRequired
          autoComplete="organization"
          className={fieldCls}
          data-field="academy"
          isInvalid={Boolean(errors.academy)}
          name="academy"
          value={values.academy}
          onChange={(v) => set("academy", v)}
        >
          <Label>{demo.academy}</Label>
          <Input placeholder={demo.academyPlaceholder} />
          <FieldError>{errors.academy}</FieldError>
        </TextField>

        <Select
          isRequired
          variant="secondary"
          className={fieldCls}
          data-field="role"
          isInvalid={Boolean(errors.role)}
          placeholder={common.chooseOne}
          selectedKey={values.role}
          onSelectionChange={(k) => set("role", k === null ? null : String(k))}
        >
          <Label>{demo.role}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.role}</FieldError>
          <Select.Popover>
            <ListBox>
              {demo.roles.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  {o.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>

        <Select
          isRequired
          variant="secondary"
          className={fieldCls}
          data-field="size"
          isInvalid={Boolean(errors.size)}
          placeholder={common.chooseOne}
          selectedKey={values.size}
          onSelectionChange={(k) => set("size", k === null ? null : String(k))}
        >
          <Label>{demo.size}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.size}</FieldError>
          <Select.Popover>
            <ListBox>
              {demo.sizes.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  {o.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>

        <Select
          isRequired
          variant="secondary"
          className={`${fieldCls} sm:col-span-2`}
          data-field="country"
          isInvalid={Boolean(errors.country)}
          placeholder={common.countryPlaceholder}
          selectedKey={values.country}
          onSelectionChange={(k) => set("country", k === null ? null : String(k))}
        >
          <Label>{common.country}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.country}</FieldError>
          <Select.Popover>
            <ListBox>
              {common.countries.map((c) => (
                <ListBox.Item key={c.id} id={c.id} textValue={c.label}>
                  {c.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </div>

      <fieldset
        aria-describedby={errors.sports ? "sports-error" : undefined}
        aria-invalid={errors.sports ? true : undefined}
        className="flex flex-col gap-3"
        data-field="sports"
      >
        <legend className="mb-3 text-sm font-medium">
          {demo.sports} <span className="text-muted">{common.chooseAll}</span>
        </legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {sportOptions.map((s) => (
            <Checkbox
              key={s.id}
              variant="secondary"
              isSelected={values.sports.includes(s.id)}
              value={s.id}
              onChange={(on) =>
                set(
                  "sports",
                  on ? [...values.sports, s.id] : values.sports.filter((x) => x !== s.id),
                )
              }
            >
              <Checkbox.Content className="text-sm">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                {s.label}
              </Checkbox.Content>
            </Checkbox>
          ))}
        </div>
        {errors.sports ? (
          <p className="text-sm text-danger" id="sports-error">
            {errors.sports}
          </p>
        ) : null}
      </fieldset>

      <TextField
        className={fieldCls}
        data-field="message"
        variant="secondary"
        name="message"
        value={values.message}
        onChange={(v) => set("message", v)}
      >
        <Label>{demo.message}</Label>
        <TextArea placeholder={demo.messagePlaceholder} rows={4} />
        <Description>{demo.messageHint}</Description>
      </TextField>

      <div className="flex flex-col gap-2" data-field="consent">
        <Checkbox
          variant="secondary"
          isInvalid={Boolean(errors.consent)}
          isSelected={values.consent}
          onChange={(on) => set("consent", on)}
        >
          <Checkbox.Content className="text-sm">
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {demo.consent}
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-muted" id="demo-form-note">
          {common.requiredUnlessOptional}
        </p>
        <Button
          className="rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)]"
          isPending={pending}
          size="lg"
          type="submit"
        >
          {demo.submit}
        </Button>
      </div>
    </Form>
  );
}
