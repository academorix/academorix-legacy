"use client";

/**
 * The app beta sign-up on `/download` (moved here from `components/marketing/ai/beta-form.tsx`, same
 * logic): TestFlight / Google Play testing and, for a desktop app with no public installer yet,
 * "email me when it's ready". Validated here for inline errors, then posted to `/api/forms/beta`
 * (the same schema server-side, emailed to the team). Words from `siteSettings.forms`.
 */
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
  Spinner,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect } from "react";

import { localizeFieldErrors, submitForm } from "@/src/functions/forms/submit.function";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";
import { BETA_PLATFORM_EVENT } from "@/src/functions/marketing/store-link.function";

import type { FormServerCopy, FormsCopy } from "@/src/constants/marketing/content";

import { useLandForm } from "../../kit/use-land-form";
import { FormAlert, Honeypot } from "../../util/honeypot";
import { LegalText } from "../../util/legal-lang";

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

/** The choice sign-up form: the mobile beta (`/download`, choices = platforms, posted as `platforms`). */
export interface ChoiceFormSpec {
  kind: "beta";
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
const CHOICES_FIELD = { beta: "platforms" } as const;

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

/** What takes focus for a field with an error: its input, button or (a check group) label. */
const FOCUS_TARGETS = ["input", "button", "label"] as const;

/**
 * "Join the beta" (`/download`): TestFlight / Google Play testing and, for a desktop app with no
 * public installer yet, "email me when it's ready". `forms.beta` copy; `hide` drops the options
 * of platforms that can already be downloaded.
 */
export function BetaForm({
  copy,
  hide = [],
  labelledBy,
}: {
  copy: FormsCopy;
  hide?: readonly string[];
  /** The id of the section's heading, which names the form. */
  labelledBy?: string;
}) {
  const { beta } = copy;
  return (
    <ChoiceForm
      copy={copy}
      labelledBy={labelledBy}
      spec={{
        kind: "beta",
        roles: beta.roles,
        choices: beta.platformOptions.filter((o) => !hide.includes(o.id)),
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
 * secondary (outline): on `/download` the one lime action is the download (canvas v43 rule).
 */
function ChoiceForm({
  spec,
  copy,
  labelledBy,
}: {
  spec: ChoiceFormSpec;
  copy: FormsCopy;
  labelledBy?: string;
}) {
  const { common } = copy;
  const m = messages(copy, spec);
  const section = { roles: spec.roles, assistants: spec.choices };
  const form = useLandForm<Values, keyof FormServerCopy>({
    empty: EMPTY,
    validate: (v) => validate(v, m),
    post: async (v) => {
      const { assistants, website, ...rest } = v;
      const res = await submitForm(spec.kind, {
        ...rest,
        [CHOICES_FIELD[spec.kind]]: assistants,
        website,
      });
      if (res.ok) return { kind: "sent" };
      const { [CHOICES_FIELD[spec.kind]]: choicesError, ...others } = res.errors ?? {};
      const server = localizeFieldErrors<keyof Values>(
        choicesError ? { ...others, assistants: choicesError } : others,
        m,
      );
      return { kind: "failed", failure: res.failure, errors: server as Record<string, string> };
    },
    focusTargets: FOCUS_TARGETS,
  });
  const { values, errors, submitted, done, pending, failure } = form.state;
  const { successRef, adopt } = form;
  const set = form.set;
  const onSubmit = form.submit;
  const alert = failure === null ? null : common.server[failure];

  // A "notify me" / "join the beta" button elsewhere on the page ticks its device here.
  useEffect(() => {
    const onPick = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!spec.choices.some((c) => c.id === id)) return;
      adopt((v) => (v.assistants.includes(id) ? v : { ...v, assistants: [...v.assistants, id] }));
    };
    window.addEventListener(BETA_PLATFORM_EVENT, onPick);
    return () => window.removeEventListener(BETA_PLATFORM_EVENT, onPick);
  }, [spec.choices, adopt]);

  if (done) {
    const picked = section.assistants
      .filter((a) => done.values.assistants.includes(a.id))
      .map((a) => a.label);
    return (
      <div
        ref={successRef}
        aria-live="polite"
        className="ld-form gap-5! focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        <h3 className="ld-h3 flex items-center gap-2">
          <CircleCheck aria-hidden="true" className="size-5 text-mark" />
          {fill(spec.successTitle, { name: done.values.name.trim().split(/\s+/)[0] ?? "" })}
        </h3>
        <p className="ld-body text-muted">
          {fillNodes(spec.successBody, {
            email: <strong className="text-foreground">{done.values.email.trim()}</strong>,
            picked: picked.join(", "),
          })}
        </p>
        <Button className="self-start" variant="ghost" onPress={form.reset}>
          {common.startAgain}
        </Button>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <Form
      aria-labelledby={labelledBy}
      className="ld-form relative gap-6!"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <Honeypot label={common.honeypot} value={form.state.trap} onChange={form.setTrap} />
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount })
          : ""}
      </p>

      <div className="ld-fgrid2 max-sm:grid-cols-1!">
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
          className={`${fieldCls} col-span-full`}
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
              isInvalid={Boolean(errors.assistants)}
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
            <LegalText>{spec.consentLabel}</LegalText>
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? (
          <p className="text-sm text-danger">
            <LegalText>{errors.consent}</LegalText>
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="ld-fine text-muted">{common.allRequired}</p>
        {/* loading: the spinner takes the label's place and the button keeps its size */}
        <Button
          className="relative h-(--ld-control-lg)"
          isPending={pending}
          size="lg"
          type="submit"
          variant="secondary"
        >
          <span className={cn(pending && "invisible")}>{spec.submitLabel}</span>
          {pending ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Spinner color="current" size="sm" />
            </span>
          ) : null}
        </Button>
      </div>
    </Form>
  );
}
