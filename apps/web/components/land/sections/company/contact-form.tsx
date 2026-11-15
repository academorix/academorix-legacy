"use client";

/**
 * The contact page's form (board LandContact, the hero's "Write to us" card): name, work email,
 * what the question is about and the message. Validated here for inline errors, then posted to
 * `/api/forms/contact` (the endpoint and its shared schema are the foundation's to add, see the
 * area's report; until then the server's "unavailable" message shows and the address beside the
 * button still works). Common words (server messages, the honeypot) come from
 * `siteSettings.forms.common`; the rest from the section. "Send message" is the page's one lime
 * action.
 */
import { CircleCheck } from "@gravity-ui/icons";
import {
  Button,
  FieldError,
  Form,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useRef, useState, type FormEvent } from "react";

import { PAGE_LOCALE_HEADER } from "@/lib/forms/acknowledge";
import { HONEYPOT } from "@/lib/forms/schemas";
import { localeOfPath } from "@/lib/i18n/locale";
import { fill, fillNodes } from "@/lib/marketing/copy";
import type { ContactFormCopy, FormCommonCopy, FormServerCopy } from "@/lib/marketing/content";

import { FormAlert, Honeypot } from "../../util/honeypot";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Values {
  name: string;
  email: string;
  topic: string | null;
  message: string;
}
type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { name: "", email: "", topic: null, message: "" };

function validate(v: Values, common: FormCommonCopy, copy: ContactFormCopy): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = common.errors.name;
  if (!EMAIL.test(v.email.trim())) e.email = common.errors.email;
  if (!v.topic) e.topic = copy.errors.topic;
  if (v.message.trim().length < 2) e.message = copy.errors.message;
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
    const res = await fetch("/api/forms/contact", {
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

const fieldCls = "flex min-w-0 flex-col gap-1.5";

export function ContactForm({ copy, common }: { copy: ContactFormCopy; common: FormCommonCopy }) {
  const titleId = useId();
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
        `[data-field="${first}"] input, [data-field="${first}"] textarea, [data-field="${first}"] button`,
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

  const head = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="text-base font-semibold" id={titleId}>
        {done ? copy.successTitle : copy.title}
      </h2>
      <span className="ld-small text-muted">{copy.reply}</span>
    </div>
  );

  // Both states keep the same box (the form's height), so nothing below moves.
  if (done) {
    return (
      <div
        ref={successRef}
        aria-labelledby={titleId}
        aria-live="polite"
        className="co-form flex flex-col gap-4 focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        {head}
        <p className="ld-body flex items-start gap-2 text-muted">
          <CircleCheck aria-hidden="true" className="mt-1 size-5 flex-none text-mark" />
          <span>
            {fillNodes(copy.successBody, {
              email: <strong className="text-foreground">{done.email.trim()}</strong>,
            })}
          </span>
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
  const [before, after] = copy.alternative.split("{email}");

  return (
    <Form
      aria-labelledby={titleId}
      className="co-form relative flex flex-col gap-4"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      {head}
      <Honeypot label={common.honeypot} value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount })
          : ""}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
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
          <Label>{copy.name}</Label>
          <Input placeholder={copy.namePlaceholder} />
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
          <Label>{copy.email}</Label>
          <Input placeholder={copy.emailPlaceholder} />
          <FieldError>{errors.email}</FieldError>
        </TextField>
      </div>
      <Select
        isRequired
        className={fieldCls}
        data-field="topic"
        isInvalid={Boolean(errors.topic)}
        placeholder={common.chooseOne}
        selectedKey={values.topic}
        variant="secondary"
        onSelectionChange={(k) => set("topic", k === null ? null : String(k))}
      >
        <Label>{copy.topic}</Label>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <FieldError>{errors.topic}</FieldError>
        <Select.Popover>
          <ListBox>
            {copy.topics.map((t) => (
              <ListBox.Item key={t.id} id={t.id} textValue={t.label}>
                {t.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
      <TextField
        isRequired
        className={fieldCls}
        data-field="message"
        isInvalid={Boolean(errors.message)}
        name="message"
        value={values.message}
        variant="secondary"
        onChange={(v) => set("message", v)}
      >
        <Label>{copy.message}</Label>
        <TextArea placeholder={copy.messagePlaceholder} rows={2} />
        <FieldError>{errors.message}</FieldError>
      </TextField>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* loading: the spinner takes the label's place and the button keeps its size */}
        <Button
          className="relative rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)] active:scale-[0.98] motion-reduce:active:scale-100"
          data-volt=""
          isPending={pending}
          type="submit"
        >
          <span className={cn(pending && "invisible")}>{copy.submit}</span>
          {pending ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Spinner color="current" size="sm" />
            </span>
          ) : null}
        </Button>
        <span className="ld-small text-muted">
          {before}
          <a
            className="font-medium text-foreground underline-offset-3 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            dir="ltr"
            href={`mailto:${copy.alternativeEmail}`}
          >
            {copy.alternativeEmail}
          </a>
          {after}
        </span>
      </div>
    </Form>
  );
}
