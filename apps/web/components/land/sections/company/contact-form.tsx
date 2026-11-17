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
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { HONEYPOT } from "@/lib/forms/schemas";
import { postForm } from "@/lib/forms/post";
import { localeOfPath, localePath } from "@/lib/i18n/locale";
import { fill, fillNodes } from "@/lib/marketing/copy";
import type { ContactFormCopy, FormCommonCopy, FormServerCopy } from "@/lib/marketing/content";

import { More } from "../../kit/base";
import {
  clock,
  FieldNote,
  FormBanner,
  RetryIcon,
  StateTile,
  useCountdown,
} from "../../kit/form-states";
import { Honeypot } from "../../util/honeypot";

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

const fieldCls = "flex min-w-0 flex-col gap-1.5";

export function ContactForm({ copy, common }: { copy: ContactFormCopy; common: FormCommonCopy }) {
  const titleId = useId();
  const bannerId = useId();
  const st = copy.states;
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [done, setDone] = useState<{ values: Values; reference?: string } | null>(null);
  const [pending, setPending] = useState(false);
  /** A server error: the words to show under the title (the visitor's text stays below). */
  const [failure, setFailure] = useState<keyof FormServerCopy | null>(null);
  /** A rate limit: the seconds the server asked to wait, and a key so a second limit restarts. */
  const [limit, setLimit] = useState<{ seconds: number; key: number } | null>(null);
  const [trap, setTrap] = useState("");
  const successRef = useRef<HTMLDivElement>(null);
  const left = useCountdown(limit?.seconds ?? null, limit?.key);
  const limited = limit !== null && left > 0;
  // The wait is over: the form is ready again (the visitor's text was never lost).
  useEffect(() => {
    if (limit && left === 0) setLimit(null);
  }, [limit, left]);

  const resting = pending || limited;
  const untouched = !submitted && !values.name && !values.email && !values.topic && !values.message;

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
    if (resting) return;
    const form = ev.currentTarget;
    setSubmitted(true);
    setFailure(null);
    const e = validate(values, common, copy);
    setErrors(e);
    if (focusFirst(form, e)) return;
    setPending(true);
    const res = await postForm("/api/forms/contact", { ...values, [HONEYPOT]: trap });
    setPending(false);
    if (res.kind === "sent" || res.kind === "already") {
      setDone({ values, reference: res.kind === "sent" ? res.reference : undefined });
      requestAnimationFrame(() => successRef.current?.focus());
      return;
    }
    if (res.kind === "limit") {
      setLimit({ seconds: res.retryAfter, key: Date.now() });
      return;
    }
    if (res.kind === "invalid") {
      const server: Errors = {};
      for (const [k, v] of Object.entries(res.errors)) server[k as keyof Values] = v;
      setErrors(server);
      setFailure("invalid");
      focusFirst(form, server);
      return;
    }
    setFailure(res.failure);
  };

  const head = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="text-base font-semibold" id={titleId}>
        {copy.title}
      </h2>
      <span className="ld-small text-muted">{copy.reply}</span>
    </div>
  );

  // Both states keep the form's box, so nothing below moves.
  if (done) {
    return (
      <div
        ref={successRef}
        aria-labelledby={titleId}
        aria-live="polite"
        className="co-form fs-sent flex flex-col gap-4 focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        {head}
        <StateTile tone="ok" />
        <p className="fs-sent-t">
          {fill(copy.successTitle, { name: firstName(done.values.name) })}
        </p>
        <p className="ld-body text-muted">
          {fillNodes(copy.successBody, {
            email: <strong className="text-foreground">{done.values.email.trim()}</strong>,
          })}
        </p>
        {done.reference ? (
          <p className="fs-ref" dir="ltr">
            {fill(st.reference, { ref: done.reference })}
          </p>
        ) : null}
        <More
          className="self-start"
          href={localePath(st.next.href, localeOfPath(window.location.pathname))}
        >
          {st.next.label}
        </More>
        <Button
          className="self-start rounded-(--radius)"
          variant="ghost"
          onPress={() => {
            setDone(null);
            setValues(EMPTY);
            setErrors({});
            setSubmitted(false);
            setFailure(null);
          }}
        >
          {common.sendAnother}
        </Button>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;
  const [before, after] = copy.alternative.split("{email}");
  const [stuckBefore, stuckAfter] = st.stuck.split("{email}");
  const failed = failure !== null && failure !== "invalid";
  const mail = (
    <a
      className="font-medium text-foreground underline-offset-3 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      dir="ltr"
      href={`mailto:${copy.alternativeEmail}`}
    >
      {copy.alternativeEmail}
    </a>
  );

  return (
    <Form
      aria-busy={pending || undefined}
      aria-labelledby={titleId}
      className="co-form relative flex flex-col gap-4"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      {head}
      <Honeypot label={common.honeypot} value={trap} onChange={setTrap} />
      {limited ? (
        <FormBanner id={bannerId} title={st.limitTitle} tone="limit">
          {st.limitBody}
        </FormBanner>
      ) : failed ? (
        <FormBanner id={bannerId} title={st.errorTitle} tone="error">
          {failure === "deliveryFailed" ? st.errorBody : common.server[failure]}
        </FormBanner>
      ) : failure === "invalid" ? (
        <FormBanner id={bannerId} title={common.server.invalid} tone="error" />
      ) : null}
      <p aria-live="polite" className="sr-only">
        {pending
          ? st.sending
          : submitted && errorCount > 0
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
          isDisabled={resting}
          isInvalid={Boolean(errors.name)}
          name="name"
          value={values.name}
          variant="secondary"
          onChange={(v) => set("name", v)}
        >
          <Label>{copy.name}</Label>
          <Input placeholder={copy.namePlaceholder} />
          <FieldError>{errors.name ? <FieldNote>{errors.name}</FieldNote> : null}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="email"
          className={fieldCls}
          data-field="email"
          isDisabled={resting}
          isInvalid={Boolean(errors.email)}
          name="email"
          type="email"
          value={values.email}
          variant="secondary"
          onChange={(v) => set("email", v)}
        >
          <Label>{copy.email}</Label>
          {/* An address reads left to right in every language. */}
          <Input dir="ltr" placeholder={copy.emailPlaceholder} />
          <FieldError>{errors.email ? <FieldNote>{errors.email}</FieldNote> : null}</FieldError>
        </TextField>
      </div>
      <Select
        isRequired
        className={fieldCls}
        data-field="topic"
        isDisabled={resting}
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
        <FieldError>{errors.topic ? <FieldNote>{errors.topic}</FieldNote> : null}</FieldError>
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
        isDisabled={resting}
        isInvalid={Boolean(errors.message)}
        name="message"
        value={values.message}
        variant="secondary"
        onChange={(v) => set("message", v)}
      >
        <Label>{copy.message}</Label>
        <TextArea placeholder={copy.messagePlaceholder} rows={2} />
        <FieldError>{errors.message ? <FieldNote>{errors.message}</FieldNote> : null}</FieldError>
      </TextField>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/*
          Ready: the page's one lime action (disabled until something is typed). After a server
          error it steps down to "Try again"; while a limit lasts it counts the wait.
          Sending: the spinner takes the label's place and the button keeps its size.
        */}
        {limited ? (
          <Button isDisabled className="rounded-(--radius)" type="submit" variant="secondary">
            {fill(st.retryIn, { time: clock(left) })}
          </Button>
        ) : failed ? (
          <Button
            className="rounded-(--radius) active:scale-[0.98] motion-reduce:active:scale-100"
            isPending={pending}
            type="submit"
            variant="secondary"
          >
            <RetryIcon />
            {st.retry}
          </Button>
        ) : (
          <Button
            className="relative rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)] active:scale-[0.98] motion-reduce:active:scale-100"
            data-volt=""
            isDisabled={untouched}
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
        )}
        <span className="ld-small text-muted">
          {failed ? (
            <>
              {stuckBefore}
              {mail}
              {stuckAfter}
            </>
          ) : (
            <>
              {before}
              {mail}
              {after}
            </>
          )}
        </span>
      </div>
    </Form>
  );
}

/** The first word of a name ("Khalid Al Mansoori" is "Khalid"). */
function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}
