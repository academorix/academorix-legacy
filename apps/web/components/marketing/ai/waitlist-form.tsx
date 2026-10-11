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
import { fill, fillNodes } from "@/lib/marketing/copy";

import type { AiWaitlistSection, FormsCopy } from "@/lib/marketing/content";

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

/**
 * What differs between the sign-up forms built on this one: the AI waitlist (`/ai`, choices =
 * assistants) and the mobile beta (`/download`, choices = platforms, posted as `platforms`).
 */
export interface ChoiceFormSpec {
  kind: "waitlist" | "beta";
  roles: readonly { id: string; label: string }[];
  choices: readonly { id: string; label: string }[];
  roleLabel: string;
  choicesLabel: string;
  consentLabel: string;
  submitLabel: string;
  /** `{name}`. */
  successTitle: string;
  /** `{email}`, `{picked}`. */
  successBody: string;
  errors: { role: string; choices: string; consent: string };
}

/** The body field the endpoint expects for the choices (the form state calls it `assistants`). */
const CHOICES_FIELD = { waitlist: "assistants", beta: "platforms" } as const;

function messages({ common }: FormsCopy, spec: ChoiceFormSpec): Required<Errors> {
  return {
    name: common.errors.name,
    email: common.errors.email,
    role: spec.errors.role,
    assistants: spec.errors.choices,
    consent: spec.errors.consent,
  };
}

function validate(v: Values, m: Required<Errors>): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = m.name;
  if (!EMAIL.test(v.email.trim())) e.email = m.email;
  if (!v.role) e.role = m.role;
  if (v.assistants.length === 0) e.assistants = m.assistants;
  if (!v.consent) e.consent = m.consent;
  return e;
}

const fieldCls = "flex flex-col gap-1.5";

/** "Join the waitlist" (`/ai`): the AI section's options and `forms.waitlist` copy. */
export function WaitlistForm({ section, copy }: { section: AiWaitlistSection; copy: FormsCopy }) {
  const { waitlist } = copy;
  return (
    <ChoiceForm
      copy={copy}
      spec={{
        kind: "waitlist",
        roles: section.roles,
        choices: section.assistants,
        roleLabel: waitlist.role,
        choicesLabel: waitlist.assistants,
        consentLabel: section.consentLabel,
        submitLabel: section.submitLabel,
        successTitle: waitlist.successTitle,
        successBody: waitlist.successBody,
        errors: { ...waitlist.errors, choices: waitlist.errors.assistants },
      }}
    />
  );
}

/** "Join the beta" (`/download`): TestFlight / Google Play testing, `forms.beta` copy. */
export function BetaForm({ copy }: { copy: FormsCopy }) {
  const { beta } = copy;
  return (
    <ChoiceForm
      copy={copy}
      spec={{
        kind: "beta",
        roles: beta.roles,
        choices: beta.platformOptions,
        roleLabel: beta.role,
        choicesLabel: beta.platforms,
        consentLabel: beta.consent,
        submitLabel: beta.submit,
        successTitle: beta.successTitle,
        successBody: beta.successBody,
        errors: { ...beta.errors, choices: beta.errors.platforms },
      }}
    />
  );
}

/**
 * A sign-up with a role and a set of choices. Validated here for inline errors, then posted to
 * `/api/forms/<kind>` (same schema server-side, emailed to the team). Its submit button is the
 * one volt action in this view.
 */
function ChoiceForm({ spec, copy }: { spec: ChoiceFormSpec; copy: FormsCopy }) {
  const { common } = copy;
  const m = messages(copy, spec);
  const section = { roles: spec.roles, assistants: spec.choices };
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
    const { assistants, ...rest } = values;
    const res = await submitForm(spec.kind, {
      ...rest,
      [CHOICES_FIELD[spec.kind]]: assistants,
      website: trap,
    });
    setPending(false);
    if (!res.ok) {
      const { [CHOICES_FIELD[spec.kind]]: choicesError, ...others } = res.errors ?? {};
      const server = localizeFieldErrors<keyof Values>(
        choicesError ? { ...others, assistants: choicesError } : others,
        m,
      );
      setErrors(server);
      setAlert(common.server[res.failure]);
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
          {fill(spec.successTitle, { name: done.name.trim().split(/\s+/)[0] ?? "" })}
        </Display>
        <p className="type-body-lg text-muted">
          {fillNodes(spec.successBody, {
            email: <strong className="text-foreground">{done.email.trim()}</strong>,
            picked: picked.join(", "),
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
          {common.startAgain}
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
      <Honeypot label={common.honeypot} value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount })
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
          <Label>{common.name}</Label>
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
        <Select
          isRequired
          className={`${fieldCls} sm:col-span-2`}
          data-field="role"
          isInvalid={Boolean(errors.role)}
          placeholder={common.chooseOne}
          selectedKey={values.role}
          variant="secondary"
          onSelectionChange={(k) => set("role", k === null ? null : String(k))}
        >
          <Label>{spec.roleLabel}</Label>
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
        aria-describedby={errors.assistants ? `${spec.kind}-choices-error` : undefined}
        aria-invalid={errors.assistants ? true : undefined}
        className="flex flex-col gap-3"
        data-field="assistants"
      >
        <legend className="mb-3 text-sm font-medium">
          {spec.choicesLabel} <span className="text-muted">{common.chooseAll}</span>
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
          <p className="text-sm text-danger" id={`${spec.kind}-choices-error`}>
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
            {spec.consentLabel}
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
          {spec.submitLabel}
        </Button>
      </div>
    </Form>
  );
}
