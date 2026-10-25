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

import { localizeFieldErrors, submitForm } from "@/lib/forms/submit";
import { useSiteCopy } from "@/components/site/site-copy";
import { fill, fillNodes } from "@/lib/marketing/copy";
import type { FormsCopy } from "@/lib/marketing/content";

import { Display } from "../display";
import { FormAlert, Honeypot } from "../honeypot";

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

function messages({ common, dpa }: FormsCopy): Required<Errors> {
  return {
    name: common.errors.fullName,
    email: common.errors.email,
    organisation: dpa.errors.organisation,
    country: common.errors.country,
    consent: dpa.errors.consent,
  };
}

function validate(v: Values, m: Required<Errors>): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = m.name;
  if (!EMAIL.test(v.email.trim())) e.email = m.email;
  if (v.organisation.trim().length < 2) e.organisation = m.organisation;
  if (!v.country) e.country = m.country;
  if (!v.consent) e.consent = m.consent;
  return e;
}

const fieldCls = "flex flex-col gap-1.5";

/**
 * DPA request form. Validated here for inline errors, then posted to `/api/forms/dpa`
 * (same schema server-side, emailed to the team).
 */
export function DpaForm({ copy }: { copy: FormsCopy }) {
  const { common, dpa } = copy;
  const { locale } = useSiteCopy();
  const m = messages(copy);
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
    if (submitted) setErrors(validate(next, m));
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
    const e = validate(values, m);
    setErrors(e);
    if (focusFirst(form, e)) return;
    setPending(true);
    const res = await submitForm("dpa", { ...values, website: trap });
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
        className="scroll-mt-24 flex flex-col gap-4 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) focus:outline-none md:p-8"
        role="status"
        tabIndex={-1}
      >
        <span className="flex size-12 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          <CircleCheck aria-hidden className="size-6" />
        </span>
        <Display as="h3" size="title">
          {dpa.successTitle}
        </Display>
        <p className="type-body text-muted">
          {fillNodes(dpa.successBody, {
            organisation: done.organisation.trim(),
            email: <strong className="text-foreground">{done.email.trim()}</strong>,
          })}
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
          {common.sendAnother}
        </Button>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <Form
      aria-label={dpa.formLabel}
      className="relative flex flex-col gap-5 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) md:p-8"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <Honeypot label={common.honeypot} value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount }, locale)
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
          <Input placeholder={common.emailPlaceholder} />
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
          <Label>{dpa.organisation}</Label>
          <Input placeholder={dpa.organisationPlaceholder} />
          <FieldError>{errors.organisation}</FieldError>
        </TextField>
        <Select
          isRequired
          className={fieldCls}
          data-field="country"
          isInvalid={Boolean(errors.country)}
          placeholder={common.countryPlaceholder}
          selectedKey={values.country}
          variant="secondary"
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
            {dpa.consent}
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-muted">{common.allRequired}</p>
        <Button
          className="rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)]"
          isPending={pending}
          size="lg"
          type="submit"
        >
          {dpa.submit}
        </Button>
      </div>
    </Form>
  );
}
