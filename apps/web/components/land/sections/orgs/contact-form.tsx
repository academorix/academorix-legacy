"use client";

/**
 * The Enterprise contact form (LandEnterpriseP2 / PhoneP4): name, work email, organization, role,
 * how many academies, an optional message and consent. Validated here for inline errors, then
 * posted to `/api/forms/enterprise` (the endpoint and its shared schema are the foundation's to
 * add, see the area's report). Common words (name, email, server messages) come from
 * `siteSettings.forms.common`; the rest from the section.
 *
 * The academies choice is one radio group: a segmented row on wide screens, stacked choices with
 * their dot on phones (CSS decides; the group and its keyboard behaviour are the same).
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
  Radio,
  RadioGroup,
  Select,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import { useRef, useState, type FormEvent } from "react";

import { PAGE_LOCALE_HEADER } from "@/lib/forms/acknowledge";
import { HONEYPOT } from "@/lib/forms/schemas";
import { localeOfPath } from "@/lib/i18n/locale";
import { fill, fillNodes } from "@/lib/marketing/copy";
import type { EntContactSection, FormCommonCopy, FormServerCopy } from "@/lib/marketing/content";

import { FormAlert, Honeypot } from "../../util/honeypot";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Values {
  name: string;
  email: string;
  organization: string;
  role: string | null;
  academies: string | null;
  message: string;
  consent: boolean;
}
type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = {
  name: "",
  email: "",
  organization: "",
  role: null,
  academies: null,
  message: "",
  consent: false,
};

type Copy = EntContactSection["form"];

function validate(v: Values, common: FormCommonCopy, copy: Copy): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = common.errors.fullName;
  if (!EMAIL.test(v.email.trim())) e.email = common.errors.email;
  if (v.organization.trim().length < 2) e.organization = copy.errors.organization;
  if (!v.role) e.role = copy.errors.role;
  if (!v.academies) e.academies = copy.errors.academies;
  if (!v.consent) e.consent = copy.errors.consent;
  return e;
}

type Result =
  | { ok: true }
  | { ok: false; errors?: Record<string, string>; failure: keyof FormServerCopy };

const FAILURES: Record<string, keyof FormServerCopy> = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};

async function post(values: Record<string, unknown>): Promise<Result> {
  try {
    const res = await fetch("/api/forms/enterprise", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      errors?: Record<string, string>;
    };
    if (res.ok && body.ok) return { ok: true };
    const failure =
      FAILURES[body.error ?? ""] ??
      (res.status === 404 || res.status >= 500 ? "unavailable" : "invalid");
    return { ok: false, errors: body.errors, failure };
  } catch {
    return { ok: false, failure: "offline" };
  }
}

const fieldCls = "flex flex-col gap-1.5";

export function EnterpriseForm({
  copy,
  common,
  labelledBy,
}: {
  copy: Copy;
  common: FormCommonCopy;
  /** The id of the section's heading, which names the form. */
  labelledBy: string;
}) {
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
    if (submitted) setErrors(validate(next, common, copy));
  };

  const focusFirst = (form: HTMLFormElement, e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return false;
    form
      .querySelector<HTMLElement>(
        `[data-field="${first}"] input, [data-field="${first}"] textarea, [data-field="${first}"] button, [data-field="${first}"] label`,
      )
      ?.focus();
    return true;
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const form = ev.currentTarget;
    setSubmitted(true);
    setAlert(null);
    const e = validate(values, common, copy);
    setErrors(e);
    if (focusFirst(form, e)) return;
    setPending(true);
    const res = await post({ ...values, [HONEYPOT]: trap });
    setPending(false);
    if (!res.ok) {
      const server: Errors = {};
      for (const [k, v] of Object.entries(res.errors ?? {})) server[k as keyof Values] = v;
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
        className="ld-form en-form gap-5! focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        <h3 className="ld-h3 flex items-center gap-2">
          <CircleCheck aria-hidden="true" className="size-5 text-mark" />
          {copy.successTitle}
        </h3>
        <p className="ld-body text-muted">
          {fillNodes(copy.successBody, {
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
      aria-labelledby={labelledBy}
      className="ld-form en-form relative gap-5!"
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
          <Input placeholder={copy.emailPlaceholder} />
          <FieldError>{errors.email}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="organization"
          className={fieldCls}
          data-field="organization"
          isInvalid={Boolean(errors.organization)}
          name="organization"
          value={values.organization}
          variant="secondary"
          onChange={(v) => set("organization", v)}
        >
          <Label>{copy.organization}</Label>
          <Input placeholder={copy.organizationPlaceholder} />
          <FieldError>{errors.organization}</FieldError>
        </TextField>
        <Select
          isRequired
          className={fieldCls}
          data-field="role"
          isInvalid={Boolean(errors.role)}
          placeholder={copy.rolePlaceholder}
          selectedKey={values.role}
          variant="secondary"
          onSelectionChange={(k) => set("role", k === null ? null : String(k))}
        >
          <Label>{copy.role}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.role}</FieldError>
          <Select.Popover>
            <ListBox>
              {copy.roles.map((r) => (
                <ListBox.Item key={r.id} id={r.id} textValue={r.label}>
                  {r.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </div>

      <RadioGroup
        isRequired
        className="flex flex-col gap-2"
        data-field="academies"
        isInvalid={Boolean(errors.academies)}
        name="academies"
        orientation="horizontal"
        value={values.academies ?? ""}
        variant="secondary"
        onChange={(v) => set("academies", v || null)}
      >
        <Label>{copy.academies}</Label>
        <div className="en-acad">
          {copy.academyOptions.map((o) => (
            <Radio key={o.id} className="en-acad-o" value={o.id}>
              <Radio.Content className="en-acad-c">
                <Radio.Control className="en-acad-dot">
                  <Radio.Indicator />
                </Radio.Control>
                <span className="en-acad-long">{o.label}</span>
                <span className="en-acad-short">{o.short ?? o.label}</span>
              </Radio.Content>
            </Radio>
          ))}
        </div>
        {errors.academies ? <p className="text-sm text-danger">{errors.academies}</p> : null}
      </RadioGroup>

      <TextField
        className={fieldCls}
        data-field="message"
        name="message"
        value={values.message}
        variant="secondary"
        onChange={(v) => set("message", v)}
      >
        <Label>
          {copy.message} <span className="ld-opt">{copy.optional}</span>
        </Label>
        <TextArea placeholder={copy.messagePlaceholder} rows={4} />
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
            {copy.consent}
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? <p className="text-sm text-danger">{errors.consent}</p> : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:flex-col max-sm:items-stretch">
        {/* loading: the spinner takes the label's place and the button keeps its size */}
        {/* the page's one lime action is the hero's "Talk to us": the form's own is the outline */}
        <Button
          className="relative h-12 rounded-(--radius) px-5 text-base active:scale-[0.98] motion-reduce:active:scale-100"
          isPending={pending}
          type="submit"
          variant="outline"
        >
          <span className={cn(pending && "invisible")}>{copy.submit}</span>
          {pending ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Spinner color="current" size="sm" />
            </span>
          ) : null}
        </Button>
        <span className="ld-small text-muted">{copy.note}</span>
      </div>
    </Form>
  );
}
