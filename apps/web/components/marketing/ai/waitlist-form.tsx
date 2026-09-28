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

import type { AiWaitlistSection } from "@/lib/marketing/content";

import { Display } from "../display";
import { FormAlert, Honeypot } from "../honeypot";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Values {
  name: string;
  email: string;
  role: string | null;
  assistants: string[];
  consent: boolean;
}

type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { name: "", email: "", role: null, assistants: [], consent: false };

function validate(v: Values): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = "Enter your name.";
  if (!EMAIL.test(v.email.trim())) e.email = "Enter a work email, like name@academy.com.";
  if (!v.role) e.role = "Choose your role.";
  if (v.assistants.length === 0) e.assistants = "Choose at least one assistant.";
  if (!v.consent) e.consent = "We need your permission to email you about the waitlist.";
  return e;
}

const fieldCls = "flex flex-col gap-1.5";

/**
 * "Join the waitlist" form. Validated here for inline errors, then posted to
 * `/api/forms/waitlist` (same schema server-side, emailed to the team). Its submit button is the one volt action in this view.
 */
export function WaitlistForm({ section }: { section: AiWaitlistSection }) {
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
    const res = await submitForm("waitlist", { ...values, website: trap });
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
    const picked = section.assistants
      .filter((a) => done.assistants.includes(a.id))
      .map((a) => a.label);
    return (
      <div
        ref={successRef}
        aria-live="polite"
        className="flex flex-col gap-5 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) focus:outline-none md:p-8"
        role="status"
        tabIndex={-1}
      >
        <span className="flex size-12 items-center justify-center rounded-(--radius) bg-success-soft text-success-soft-foreground">
          <CircleCheck aria-hidden className="size-6" />
        </span>
        <Display as="h3" size="title">
          You&apos;re on the list, {done.name.trim().split(/\s+/)[0]}
        </Display>
        <p className="type-body-lg text-muted">
          We&apos;ll email <strong className="text-foreground">{done.email.trim()}</strong> when
          previews open. You picked: {picked.join(", ")}.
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
          Start again
        </Button>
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
          <Label>Name</Label>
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
        <Select
          isRequired
          className={`${fieldCls} sm:col-span-2`}
          data-field="role"
          isInvalid={Boolean(errors.role)}
          placeholder="Choose one"
          selectedKey={values.role}
          variant="secondary"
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
              {section.roles.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  {o.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </div>

      <fieldset
        aria-describedby={errors.assistants ? "ai-assistants-error" : undefined}
        aria-invalid={errors.assistants ? true : undefined}
        className="flex flex-col gap-3"
        data-field="assistants"
      >
        <legend className="mb-3 text-sm font-medium">
          Which assistants interest you? <span className="text-muted">(choose all that apply)</span>
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {section.assistants.map((a) => (
            <Checkbox
              key={a.id}
              isSelected={values.assistants.includes(a.id)}
              value={a.id}
              variant="secondary"
              onChange={(on) =>
                set(
                  "assistants",
                  on ? [...values.assistants, a.id] : values.assistants.filter((x) => x !== a.id),
                )
              }
            >
              <Checkbox.Content className="text-sm">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                {a.label}
              </Checkbox.Content>
            </Checkbox>
          ))}
        </div>
        {errors.assistants ? (
          <p className="text-sm text-danger" id="ai-assistants-error">
            {errors.assistants}
          </p>
        ) : null}
      </fieldset>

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
            {section.consentLabel}
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-muted">
          All fields are required.
        </p>
        <Button
          className="rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)]"
          isPending={pending}
          size="lg"
          type="submit"
        >
          {section.submitLabel}
        </Button>
      </div>
    </Form>
  );
}
