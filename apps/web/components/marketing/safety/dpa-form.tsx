"use client";

import { CircleCheck } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  FieldError,
  Form,
  Input,
  Label,
  ListBox,
  Select,
  TextField,
} from "@heroui/react";
import { useRef, useState, type FormEvent } from "react";

import { submitForm } from "@/lib/forms/submit";

import { Display } from "../display";
import { FormAlert, Honeypot } from "../honeypot";

const COUNTRIES = [
  "United Arab Emirates",
  "Saudi Arabia",
  "Bahrain",
  "Qatar",
  "Kuwait",
  "Oman",
  "Somewhere else",
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Values {
  name: string;
  email: string;
  organisation: string;
  country: string | null;
  consent: boolean;
}
type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { name: "", email: "", organisation: "", country: null, consent: false };

function validate(v: Values): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = "Enter your full name.";
  if (!EMAIL.test(v.email.trim())) e.email = "Enter a work email, like name@academy.com.";
  if (v.organisation.trim().length < 2) e.organisation = "Enter your organisation's name.";
  if (!v.country) e.country = "Choose a country.";
  if (!v.consent) e.consent = "We need your permission to email you the DPA.";
  return e;
}

const fieldCls = "flex flex-col gap-1.5";

/**
 * DPA request form. Validated here for inline errors, then posted to `/api/forms/dpa`
 * (same schema server-side, emailed to the team).
 */
export function DpaForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [done, setDone] = useState<Values | null>(null);
  const [pending, setPending] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [trap, setTrap] = useState("");
  const successRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    const next = { ...values, [k]: val };
    setValues(next);
    if (submitted) setErrors(validate(next));
  };

  const focusFirst = (form: HTMLFormElement, e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return false;
    form
      .querySelector<HTMLElement>(
        `[data-field="${first}"] input, [data-field="${first}"] button, [data-field="${first}"] label`,
      )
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
    const res = await submitForm("dpa", { ...values, website: trap });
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
        className="flex flex-col gap-4 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) focus:outline-none md:p-8"
        role="status"
        tabIndex={-1}
      >
        <span className="flex size-12 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          <CircleCheck aria-hidden className="size-6" />
        </span>
        <Display as="h3" size="title">
          Request received
        </Display>
        <p className="type-body text-muted">
          We&apos;ll send the DPA for {done.organisation.trim()} to{" "}
          <strong className="text-foreground">{done.email.trim()}</strong>.
        </p>
        <Button
          className="self-start rounded-(--radius)"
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
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <Form
      aria-label="Request the data processing agreement"
      className="relative flex flex-col gap-5 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) md:p-8"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <Honeypot value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? `${errorCount} ${errorCount === 1 ? "field needs" : "fields need"} attention.`
          : ""}
      </p>
      <div className="grid gap-5 sm:grid-cols-2">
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
          <Label>Full name</Label>
          <Input placeholder="Your name" />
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
          <Label>Work email</Label>
          <Input placeholder="name@academy.com" />
          <FieldError>{errors.email}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="organization"
          className={fieldCls}
          data-field="organisation"
          isInvalid={Boolean(errors.organisation)}
          name="organisation"
          value={values.organisation}
          variant="secondary"
          onChange={(v) => set("organisation", v)}
        >
          <Label>Organisation</Label>
          <Input placeholder="Your academy or club" />
          <FieldError>{errors.organisation}</FieldError>
        </TextField>
        <Select
          isRequired
          className={fieldCls}
          data-field="country"
          isInvalid={Boolean(errors.country)}
          placeholder="Choose a country"
          selectedKey={values.country}
          variant="secondary"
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
            Academorix may email me the DPA and follow up about it.
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-muted">All fields are required.</p>
        <Button
          className="rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)]"
          isPending={pending}
          size="lg"
          type="submit"
        >
          Request the DPA
        </Button>
      </div>
    </Form>
  );
}
