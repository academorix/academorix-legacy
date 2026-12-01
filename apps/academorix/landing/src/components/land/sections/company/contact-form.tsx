"use client";

/**
 * The contact page's form ("Write to us" on the contact desk, ACA-2339): name, email, what the
 * question is about and the message. Validated here for inline errors, then posted to
 * `/api/forms/contact` (`name, email, topic, message, website`, topic ids unchanged). Common words
 * (server messages, the honeypot) come from `siteSettings.forms.common`; the rest from the section.
 * "Send message" is the page's one lime action.
 *
 * ACA-2339: the fields show placeholders, never sample values; the button is always enabled (an
 * empty submit shows the field notes); the topic is one tap on a row of radio chips (the Pro
 * RadioButtonGroup) instead of a select. The visitor's choice in the hero's picker
 * (`contact-audience.ts`) fills the topic while they have not picked one themself, with a note
 * saying so; "Worried about a child" shows the safeguarding notice above the fields.
 *
 * Cloudflare Turnstile (ACA-2952 wave 2): while the server hands a site key (`GET
 * /api/forms/contact`, switch `CONTACT_TURNSTILE`, off everywhere), each send asks for one fresh
 * single-use token (action `contact`, interaction-only, in the box above the button) and posts it
 * as `turnstileToken`. No token (script blocked, error, timeout) means nothing is sent and the form
 * shows its error state; without a site key nothing loads from Cloudflare.
 */
import { Check, TriangleExclamation } from "@gravity-ui/icons";
import {
  Button,
  FieldError,
  Form,
  Input,
  Label,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { RadioButtonGroup } from "@heroui-pro/react/radio-button-group";
import { cn } from "@heroui/styles";
import { useEffect, useId, useRef, useState } from "react";

import { postForm } from "@/src/functions/forms/post.function";
import { localeOfPath, localePath } from "@/src/functions/i18n/locale.function";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";
import type {
  ContactAudience,
  ContactFormCopy,
  FormCommonCopy,
  FormServerCopy,
} from "@/src/constants/marketing/content";

import { More } from "../../kit/base";
import { clock, FieldNote, FormBanner, RetryIcon, StateTile } from "../../kit/form-states";
import { fromAnswer, useLandForm } from "../../kit/use-land-form";
import { Honeypot } from "../../util/honeypot";
import {
  contactSiteKey,
  CONTACT_TURNSTILE_ACTION,
  turnstileToken,
} from "../../help-chat/turnstile";
import { useContactAudience } from "./contact-audience";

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
  if (!EMAIL.test(v.email.trim())) e.email = copy.errors.email ?? common.errors.email;
  if (!v.topic) e.topic = copy.errors.topic;
  if (v.message.trim().length < 2) e.message = copy.errors.message;
  return e;
}

const fieldCls = "flex min-w-0 flex-col gap-1.5";

export function ContactForm({
  copy,
  common,
  audiences = [],
}: {
  copy: ContactFormCopy;
  common: FormCommonCopy;
  /** The contact hero's audiences: the topic each choice fills. */
  audiences?: readonly ContactAudience[];
}) {
  const titleId = useId();
  const bannerId = useId();
  const presetId = useId();
  const st = copy.states;
  // The Turnstile site key while the check is on (null: no widget, nothing loads).
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const checkBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    void contactSiteKey().then((k) => {
      if (live) setSiteKey(k);
    });
    return () => {
      live = false;
    };
  }, []);
  const form = useLandForm<Values, keyof FormServerCopy>({
    empty: EMPTY,
    validate: (v) => validate(v, common, copy),
    post: async (v) => {
      if (!siteKey) return fromAnswer(await postForm("/api/forms/contact", v));
      const box = checkBox.current;
      const token = box
        ? await turnstileToken({
            siteKey,
            box,
            locale: localeOfPath(window.location.pathname),
            action: CONTACT_TURNSTILE_ACTION,
          })
        : null;
      // Fail closed: no token, nothing is sent; "try again" asks Cloudflare for a new one.
      if (!token) return { kind: "failed", failure: "deliveryFailed" };
      return fromAnswer(await postForm("/api/forms/contact", { ...v, turnstileToken: token }));
    },
  });
  const { values, errors, submitted, done, pending, failure, trap } = form.state;
  const { successRef, left, limited, resting } = form;
  const set = form.set;
  const onSubmit = form.submit;

  // The hero's choice fills the topic until the visitor picks one themself (`own`); a choice with
  // no topic ("Worried about a child") takes back only a topic it had filled.
  const chosen = useContactAudience();
  const audience = chosen ? audiences.find((a) => a.id === chosen) : undefined;
  const preset = audience?.topic ?? null;
  const [own, setOwn] = useState(false);
  useEffect(() => {
    if (own || done || !audience) return;
    if (values.topic !== preset) set("topic", preset);
  }, [own, done, audience, preset, values.topic, set]);
  const presetShown =
    !own && preset !== null && values.topic === preset && Boolean(copy.presetNote);
  const childShown = audience?.tone === "warning" && Boolean(copy.childNote);
  const reset = () => {
    setOwn(false);
    form.reset();
  };

  const head = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="co-form-t" id={titleId}>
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
        <Button className="self-start" variant="ghost" onPress={reset}>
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
      <Honeypot label={common.honeypot} value={trap} onChange={form.setTrap} />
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
      {childShown ? (
        <p className="co-child-note">
          <TriangleExclamation aria-hidden="true" />
          <span>{copy.childNote}</span>
        </p>
      ) : null}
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
      <RadioButtonGroup
        isRequired
        aria-describedby={presetShown ? presetId : undefined}
        className="co-topics"
        data-field="topic"
        isDisabled={resting}
        isInvalid={Boolean(errors.topic)}
        name="topic"
        value={values.topic ?? ""}
        onChange={(v) => {
          setOwn(true);
          set("topic", v || null);
        }}
      >
        <Label className="co-topics-label">{copy.topic}</Label>
        {copy.topics.map((t) => (
          <RadioButtonGroup.Item key={t.id} className="co-topic" value={t.id}>
            <RadioButtonGroup.Indicator className="co-topic-tick">
              <Check aria-hidden="true" />
            </RadioButtonGroup.Indicator>
            <RadioButtonGroup.ItemContent>
              <Label>{t.label}</Label>
            </RadioButtonGroup.ItemContent>
          </RadioButtonGroup.Item>
        ))}
        {presetShown ? (
          <p className="co-topics-preset" id={presetId}>
            <Check aria-hidden="true" />
            {copy.presetNote}
          </p>
        ) : null}
        <FieldError className="co-topics-error">
          {errors.topic ? <FieldNote>{errors.topic}</FieldNote> : null}
        </FieldError>
      </RadioButtonGroup>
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
        <TextArea placeholder={copy.messagePlaceholder} rows={4} />
        <FieldError>{errors.message ? <FieldNote>{errors.message}</FieldNote> : null}</FieldError>
      </TextField>
      {/* Cloudflare draws the check here only when it needs the visitor to act (ACA-2952). */}
      {siteKey ? <div ref={checkBox} className="flex justify-center empty:hidden" /> : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/*
          Ready: the page's one lime action, always enabled (an empty submit shows the field notes).
          After a server error it steps down to "Try again"; while a limit lasts it counts the wait.
          Sending: the spinner takes the label's place and the button keeps its size.
        */}
        {limited ? (
          <Button isDisabled size="lg" type="submit" variant="secondary">
            {fill(st.retryIn, { time: clock(left) })}
          </Button>
        ) : failed ? (
          <Button isPending={pending} size="lg" type="submit" variant="secondary">
            <RetryIcon />
            {st.retry}
          </Button>
        ) : (
          <Button className="relative" data-volt="" isPending={pending} size="lg" type="submit">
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
