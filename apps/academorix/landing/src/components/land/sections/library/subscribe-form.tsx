"use client";

/**
 * An email sign-up (the academy letter, each release by email): one field and a button. The
 * address goes to `/api/forms/newsletter` with the list's name and the page's language, through
 * the same plumbing as the site's other forms (honeypot, rate limit, server words for a failure).
 * States (board LandFormStates 9 to 13): the field; sending (the button's spinner place, fields
 * at rest); sent and already subscribed (the endpoint's idempotent answer), each a tile with a
 * title and a line of the same height; an error under the field with the button turned into
 * "Try again". The address the visitor typed is never thrown away.
 */
import { Button, FieldError, Input, Label, Spinner, TextField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useState, type FormEvent } from "react";

import { Honeypot } from "@/src/components/land/util/honeypot";
import { postForm } from "@/src/functions/forms/post.function";
import { HONEYPOT } from "@/src/functions/forms/schemas.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import type { FormServerCopy, LibrarySubscribeWords } from "@/src/constants/marketing/content";

import { FieldNote, RetryIcon, StateTile } from "#components/land/kit/form-states";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type State = "idle" | "sending" | "sent" | "already";

export function SubscribeForm({
  words,
  list,
  server,
  showLabel,
  showNote,
  className,
}: {
  words: LibrarySubscribeWords;
  /** Which list: the monthly letter or each release. */
  list: "letter" | "releases";
  server: FormServerCopy;
  /** Show the field's label above it (else it is for assistive technology only). */
  showLabel?: boolean;
  /** Show the list's fine print ("One email per release…") under the form, tied to the field. */
  showNote?: boolean;
  className?: string;
}) {
  const noteId = `${useId()}-note`;
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);
  /** The last try failed on the server: the button reads "Try again". */
  const [retry, setRetry] = useState(false);
  const st = words.states;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (state === "sending") return;
    if (!EMAIL.test(email.trim())) {
      setError(words.invalid);
      setRetry(false);
      return;
    }
    setError(null);
    setState("sending");
    const res = await postForm("/api/forms/newsletter", {
      email: email.trim(),
      list,
      [HONEYPOT]: trap,
    });
    if (res.kind === "sent") {
      setState("sent");
      return;
    }
    if (res.kind === "already") {
      setState("already");
      return;
    }
    setRetry(true);
    setError(
      res.kind === "invalid"
        ? words.invalid
        : res.kind === "limit"
          ? server.rateLimited
          : res.failure === "deliveryFailed"
            ? st.error
            : server[res.failure],
    );
    setState("idle");
  }

  if (state === "sent" || state === "already")
    return (
      <div
        className={cn("fs-line", className)}
        data-tone={state === "sent" ? "ok" : "info"}
        role="status"
      >
        <StateTile size="sm" tone={state === "sent" ? "ok" : "info"} />
        <div>
          <p className="fs-line-t">{state === "sent" ? st.sentTitle : st.alreadyTitle}</p>
          <p className="fs-line-b">
            {state === "sent" ? words.done : fill(st.alreadyBody, { email: email.trim() })}
          </p>
        </div>
      </div>
    );

  const sending = state === "sending";
  return (
    <form
      noValidate
      aria-busy={sending || undefined}
      className={cn("rs-form relative", className)}
      onSubmit={submit}
    >
      <TextField
        autoComplete="email"
        className="rs-field"
        isDisabled={sending}
        isInvalid={Boolean(error)}
        name="email"
        type="email"
        validationBehavior="aria"
        value={email}
        variant="secondary"
        onChange={setEmail}
      >
        <Label className={showLabel ? undefined : "sr-only"}>{words.label}</Label>
        <Input
          aria-describedby={showNote ? noteId : undefined}
          dir="ltr"
          inputMode="email"
          placeholder={words.placeholder}
        />
        {error ? (
          <FieldError>
            <span role="alert">
              <FieldNote>{error}</FieldNote>
            </span>
          </FieldError>
        ) : null}
        <span aria-live="polite" className="sr-only">
          {sending ? st.sending : ""}
        </span>
      </TextField>
      <Honeypot label={words.label} value={trap} onChange={setTrap} />
      <Button
        aria-busy={sending || undefined}
        className={cn(
          "relative h-(--ld-control-lg) flex-none",
          showLabel && "min-[768px]:mt-[26px]",
        )}
        isDisabled={sending}
        size="lg"
        type="submit"
        variant="secondary"
      >
        <span className={cn("inline-flex items-center gap-2", sending && "invisible")}>
          {retry ? <RetryIcon /> : null}
          {retry ? st.retry : words.submit}
        </span>
        {sending ? (
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner color="current" size="sm" />
          </span>
        ) : null}
      </Button>
      {showNote ? (
        <p className="rs-note" id={noteId}>
          {words.fine}
        </p>
      ) : null}
    </form>
  );
}
