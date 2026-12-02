"use client";

/**
 * The delete-account page's form (ACA-2557): one address, posted to `/api/account-deletion`
 * (identity emails a single-use link to the account's own address). The sent view says the same
 * for every address ("if an account uses …"), as identity does, so the page never tells whether an
 * address has an account. A wait is counted down; a failure keeps the address typed.
 */
import { CircleCheck } from "@gravity-ui/icons";
import { Button, FieldError, Form, Input, Label, Spinner, TextField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useRef, useState, type FormEvent } from "react";

import { postForm } from "@/src/functions/forms/post.function";
import { HONEYPOT } from "@/src/functions/forms/schemas.function";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";

import { useCountdown } from "../../kit/form-states";
import { FormAlert, Honeypot } from "../../util/honeypot";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface DeletionRequestCopy {
  emailLabel: string;
  emailPlaceholder: string;
  submit: string;
  note: string;
  sentTitle: string;
  /** `{email}`. */
  sentBody: string;
  again: string;
  invalidEmail: string;
  /** `{seconds}`. */
  limited: string;
  failed: string;
  honeypot: string;
}

export function DeletionRequestForm({
  copy,
  labelledBy,
}: {
  copy: DeletionRequestCopy;
  /** The id of the section's heading, which names the form. */
  labelledBy: string;
}) {
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [wait, setWait] = useState<{ seconds: number; key: number } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const inFlight = useRef(false);
  const successRef = useRef<HTMLDivElement>(null);
  const left = useCountdown(wait?.seconds ?? null, wait?.key);
  const limited = wait !== null && left > 0;

  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (inFlight.current || limited) return;
    const typed = email.trim();
    if (!EMAIL.test(typed)) {
      setInvalid(true);
      ev.currentTarget.querySelector<HTMLInputElement>("input[name=email]")?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    const answer = await postForm("/api/account-deletion", { email: typed, [HONEYPOT]: trap });
    setPending(false);
    inFlight.current = false;
    if (answer.kind === "sent" || answer.kind === "already") {
      setSentTo(typed);
      requestAnimationFrame(() => successRef.current?.focus());
    } else if (answer.kind === "invalid") setInvalid(true);
    else if (answer.kind === "limit") setWait({ seconds: answer.retryAfter, key: Date.now() });
    else setFailed(true);
  };

  if (sentTo !== null)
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
          {copy.sentTitle}
        </h3>
        <p className="ld-body text-muted">
          {fillNodes(copy.sentBody, {
            email: (
              <strong className="text-foreground">
                <bdi>{sentTo}</bdi>
              </strong>
            ),
          })}
        </p>
        <Button
          className="self-start"
          variant="ghost"
          onPress={() => {
            setSentTo(null);
            setEmail("");
          }}
        >
          {copy.again}
        </Button>
      </div>
    );

  const alert = limited ? fill(copy.limited, { seconds: left }) : failed ? copy.failed : null;

  return (
    <Form
      aria-labelledby={labelledBy}
      className="ld-form relative gap-5!"
      validationBehavior="aria"
      onSubmit={(ev) => void submit(ev)}
    >
      <Honeypot label={copy.honeypot} value={trap} onChange={setTrap} />
      <FormAlert message={alert} />
      <TextField
        isRequired
        autoComplete="email"
        className="flex flex-col gap-1.5"
        data-field="email"
        isInvalid={invalid}
        name="email"
        type="email"
        value={email}
        variant="secondary"
        onChange={(v) => {
          setEmail(v);
          if (invalid) setInvalid(!EMAIL.test(v.trim()));
        }}
      >
        <Label>{copy.emailLabel}</Label>
        <Input dir="ltr" placeholder={copy.emailPlaceholder} />
        <FieldError>{invalid ? copy.invalidEmail : null}</FieldError>
      </TextField>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          className="relative h-(--ld-control-lg)"
          data-volt=""
          isDisabled={limited}
          isPending={pending}
          size="lg"
          type="submit"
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
