"use client";

import { SPORTS, sport } from "@academorix/domain";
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

import { submitForm } from "@/lib/forms/submit";

import { Display } from "./display";
import { CtaLink } from "./cta-link";
import { FormAlert, Honeypot } from "./honeypot";

const ROLES = [
  { id: "owner", label: "Owner or director" },
  { id: "admin", label: "Admin or finance" },
  { id: "coach", label: "Head coach" },
  { id: "other", label: "Something else" },
] as const;

const SIZES = [
  { id: "lt50", label: "Fewer than 50 athletes" },
  { id: "50-150", label: "50 – 150 athletes" },
  { id: "150-750", label: "150 – 750 athletes" },
  { id: "gt750", label: "More than 750 athletes" },
] as const;

const COUNTRIES = [
  "United Arab Emirates",
  "Saudi Arabia",
  "Bahrain",
  "Qatar",
  "Kuwait",
  "Oman",
  "Somewhere else",
] as const;

const PLAN_LABEL: Record<string, string> = {
  starter: "Starter",
  academy: "Academy",
  enterprise: "Enterprise",
};

/** Coded sports from the registry, plus "Other" for anything not yet coded. */
const FALLBACK = sport(null);
const SPORT_OPTIONS = [
  ...Object.values(SPORTS)
    .filter((s) => s.key !== FALLBACK.key)
    .map((s) => ({ id: s.key as string, label: s.name })),
  { id: "other", label: "Other sport" },
];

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

function validate(v: Values): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = "Enter your full name.";
  if (!EMAIL.test(v.email.trim())) e.email = "Enter a work email, like name@academy.com.";
  if (v.phone.trim() && !/^\+?[\d\s()-]{7,20}$/.test(v.phone.trim()))
    e.phone = "Enter a phone number with digits only, or leave it empty.";
  if (v.academy.trim().length < 2) e.academy = "Enter your academy's name.";
  if (!v.role) e.role = "Choose your role.";
  if (!v.size) e.size = "Choose the closest size.";
  if (!v.country) e.country = "Choose a country.";
  if (v.sports.length === 0) e.sports = "Choose at least one sport.";
  if (!v.consent) e.consent = "We need your permission to contact you about the demo.";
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
 */
export function DemoForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [done, setDone] = useState<Values | null>(null);
  const [pending, setPending] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [trap, setTrap] = useState("");
  const [plan, setPlan] = useState<string | undefined>(undefined);
  const successRef = useRef<HTMLDivElement>(null);
  const planLabel = plan ? PLAN_LABEL[plan] : undefined;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("plan") ?? undefined;
    if (p && p in PLAN_LABEL) setPlan(p);
  }, []);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    const next = { ...values, [k]: val };
    setValues(next);
    if (submitted) setErrors(validate(next));
  };

  const focusFirst = (form: HTMLFormElement, e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return false;
    // Move focus to the first field that needs attention.
    form
      .querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] button, [data-field="${first}"] textarea`)
      ?.focus();
    return true;
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    setSubmitted(true);
    setAlert(null);
    const e = validate(values);
    setErrors(e);
    if (focusFirst(form, e)) return;
    setPending(true);
    const res = await submitForm("demo", { ...values, plan, website: trap });
    setPending(false);
    if (!res.ok) {
      const server = (res.errors ?? {}) as Errors;
      setErrors(server);
      setAlert(res.message);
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
        className="flex flex-col gap-5 rounded-[6px] bg-surface p-8 shadow-(--surface-shadow) focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        <span className="flex size-12 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          <CircleCheck aria-hidden className="size-6" />
        </span>
        <Display as="h2" size="title">
          Thanks, {done.name.trim().split(/\s+/)[0]}
        </Display>
        <p className="type-body-lg text-muted">
          We&apos;ll email <strong className="text-foreground">{done.email.trim()}</strong> to find
          a time that suits {done.academy.trim()}. Bring your questions — and your trickiest
          timetable.
        </p>
        <div className="flex flex-wrap gap-3">
          <CtaLink href="/features" variant="secondary">
            Explore features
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
            Send another request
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
      <Honeypot value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      {planLabel ? (
        <p className="type-small rounded-(--radius) bg-accent-soft px-3 py-2 text-accent-soft-foreground">
          You&apos;re asking about the <strong>{planLabel}</strong> plan.
        </p>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? `${errorCount} ${errorCount === 1 ? "field needs" : "fields need"} attention.`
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
          <Label>Full name</Label>
          <Input placeholder="Your name" />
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
          <Label>Work email</Label>
          <Input placeholder="name@academy.com" />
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
          <Label>Phone (optional)</Label>
          <Input placeholder="+971 50 000 0000" />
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
          <Label>Academy name</Label>
          <Input placeholder="Your academy" />
          <FieldError>{errors.academy}</FieldError>
        </TextField>

        <Select
          isRequired
          variant="secondary"
          className={fieldCls}
          data-field="role"
          isInvalid={Boolean(errors.role)}
          placeholder="Choose one"
          selectedKey={values.role}
          onSelectionChange={(k) => set("role", k === null ? null : String(k))}
        >
          <Label>Your role</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.role}</FieldError>
          <Select.Popover>
            <ListBox>
              {ROLES.map((o) => (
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
          placeholder="Choose one"
          selectedKey={values.size}
          onSelectionChange={(k) => set("size", k === null ? null : String(k))}
        >
          <Label>Academy size</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.size}</FieldError>
          <Select.Popover>
            <ListBox>
              {SIZES.map((o) => (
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
          placeholder="Choose a country"
          selectedKey={values.country}
          onSelectionChange={(k) => set("country", k === null ? null : String(k))}
        >
          <Label>Country</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.country}</FieldError>
          <Select.Popover>
            <ListBox>
              {COUNTRIES.map((c) => (
                <ListBox.Item key={c} id={c} textValue={c}>
                  {c}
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
          Sports you run <span className="text-muted">(choose all that apply)</span>
        </legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SPORT_OPTIONS.map((s) => (
            <Checkbox
              key={s.id}
              variant="secondary"
              isSelected={values.sports.includes(s.id)}
              value={s.id}
              onChange={(on) =>
                set("sports", on ? [...values.sports, s.id] : values.sports.filter((x) => x !== s.id))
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
        <Label>Anything we should know? (optional)</Label>
        <TextArea placeholder="Branches, programmes, what you use today…" rows={4} />
        <Description>For example: three branches, football and swimming, invoices in a spreadsheet.</Description>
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
            Academorix may contact me about this demo. No newsletters unless I ask.
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-muted" id="demo-form-note">
          All fields are required unless marked optional.
        </p>
        <Button className="rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)]" isPending={pending} size="lg" type="submit">
          Book my demo
        </Button>
      </div>
    </Form>
  );
}
