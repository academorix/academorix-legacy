"use client";

/**
 * "Tell me when it is ready" (a Coming add-on): the secondary button and the dialog behind it.
 *
 * The dialog is a library `Modal` (React Aria): it sits over the scrim (land.css), the page behind is
 * inert, Escape closes it, a press on the scrim closes it and focus goes back to what opened it.
 * One field and a button; the address goes to
 * `/api/forms/newsletter` with the page's language through the same plumbing as the site's other
 * forms (honeypot, rate limit, server words). States (board LandFormStates 14 to 16): the field,
 * sending (the button's spinner place, size unchanged), the thank-you tile with the address it
 * will write to (same height), and an error under the field with the button as "Try again".
 *
 * The hero's button opens it; the sticky page bar's button asks for it with the `ao:notify` event
 * (`AddOnNotifyOpen`), so there is one dialog per page.
 */
import { Button, Input, Label, Modal, Spinner, TextField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";

import { Honeypot } from "@/src/components/land/util/honeypot";
import { postForm } from "@/src/functions/forms/post.function";
import { HONEYPOT } from "@/src/functions/forms/schemas.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import type { AoNotify, FormServerCopy } from "@/src/constants/marketing/content";

import { FieldNote, RetryIcon, StateTile } from "#components/land/kit/form-states";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OPEN_EVENT = "ao:notify";

/** The button of the page bar (and anywhere else): asks the page's dialog to open. */
export function AddOnNotifyOpen({
  children,
  className,
  size = "sm",
}: {
  children: string;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <Button
      className={cn("whitespace-nowrap", className)}
      size={size}
      variant="secondary"
      onPress={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT))}
    >
      {children}
    </Button>
  );
}

/** The dialog, and the hero's button that opens it. */
export function AddOnNotify({
  words,
  server,
  size = "lg",
}: {
  words: AoNotify;
  server: FormServerCopy;
  size?: "sm" | "md" | "lg";
}) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  /** The last try failed on the server: the button reads "Try again". */
  const [retry, setRetry] = useState(false);

  const open = useCallback(() => setOpen(true), []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, [open]);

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
      list: words.list,
      [HONEYPOT]: trap,
    });
    // An address that is already on this list is the same good news for the visitor.
    if (res.kind === "sent" || res.kind === "already") {
      setState("done");
      return;
    }
    setRetry(true);
    setError(
      res.kind === "invalid"
        ? words.invalid
        : res.kind === "limit"
          ? server.rateLimited
          : server[res.failure],
    );
    setState("idle");
  }

  return (
    <>
      <Button
        className="whitespace-nowrap"
        data-ao-notify=""
        size={size}
        variant="secondary"
        onPress={open}
      >
        {words.button}
      </Button>
      <Modal.Backdrop isOpen={isOpen} onOpenChange={setOpen}>
        <Modal.Container size="md">
          <Modal.Dialog className="ao-dialog">
            <Modal.CloseTrigger aria-label={words.close} />
            <Modal.Header>
              <Modal.Heading className="ao-dialog-t">{words.title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="ao-dialog-in">
              <p className="ao-dialog-b text-muted">{words.body}</p>
              {state === "done" ? (
                <div className="fs-line ao-dialog-done" data-tone="ok" role="status">
                  <StateTile size="sm" tone="ok" />
                  <div>
                    <p className="fs-line-t">{words.doneTitle}</p>
                    <p className="fs-line-b">{fill(words.done, { email: email.trim() })}</p>
                  </div>
                </div>
              ) : (
                <form
                  noValidate
                  aria-busy={state === "sending" || undefined}
                  className="ao-dialog-f"
                  onSubmit={submit}
                >
                  <TextField
                    isDisabled={state === "sending"}
                    isInvalid={Boolean(error)}
                    name="email"
                    type="email"
                    validationBehavior="aria"
                    value={email}
                    onChange={setEmail}
                  >
                    <Label>{words.label}</Label>
                    <Input
                      aria-describedby={error ? `${id}-err` : undefined}
                      autoComplete="email"
                      dir="ltr"
                      inputMode="email"
                      placeholder={words.placeholder}
                    />
                  </TextField>
                  {error ? (
                    <p className="ao-dialog-err" id={`${id}-err`} role="alert">
                      <FieldNote>{error}</FieldNote>
                    </p>
                  ) : null}
                  <span aria-live="polite" className="sr-only">
                    {state === "sending" ? words.sending : ""}
                  </span>
                  <Honeypot label={words.label} value={trap} onChange={setTrap} />
                  <Button
                    aria-busy={state === "sending" || undefined}
                    className="relative"
                    isDisabled={state === "sending"}
                    size="lg"
                    type="submit"
                    variant="secondary"
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-2",
                        state === "sending" && "invisible",
                      )}
                    >
                      {retry ? <RetryIcon /> : null}
                      {retry ? words.retry : words.submit}
                    </span>
                    {state === "sending" ? (
                      <span className="absolute inset-0 flex items-center justify-center">
                        <Spinner color="current" size="sm" />
                      </span>
                    ) : null}
                  </Button>
                </form>
              )}
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
