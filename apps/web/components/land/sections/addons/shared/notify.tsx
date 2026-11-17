"use client";

/**
 * "Tell me when it is ready" (a Coming add-on): the secondary button and the dialog behind it.
 *
 * The dialog is a native `<dialog>` opened with `showModal()`: it sits over the scrim (land.css
 * styles `dialog::backdrop`), the page behind is inert, Escape closes it, a press on the scrim
 * closes it and focus goes back to what opened it. One field and a button; the address goes to
 * `/api/forms/newsletter` with the page's language through the same plumbing as the site's other
 * forms (honeypot, rate limit, server words). States (board LandFormStates 14 to 16): the field,
 * sending (the button's spinner place, size unchanged), the thank-you tile with the address it
 * will write to (same height), and an error under the field with the button as "Try again".
 *
 * The hero's button opens it; the sticky page bar's button asks for it with the `ao:notify` event
 * (`AddOnNotifyOpen`), so there is one dialog per page.
 */
import { buttonVariants, cn } from "@heroui/styles";
import { Spinner } from "@heroui/react";
import { Xmark } from "@gravity-ui/icons";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Honeypot } from "@/components/land/util/honeypot";
import { postForm } from "@/lib/forms/post";
import { HONEYPOT } from "@/lib/forms/schemas";
import { fill } from "@/lib/marketing/copy";
import type { AoNotify, FormServerCopy } from "@/lib/marketing/content";

import { FieldNote, RetryIcon, StateTile } from "../../../kit/form-states";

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
    <button
      className={cn(
        String(buttonVariants({ variant: "secondary", size })),
        "rounded-(--radius) whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        size === "lg" && "h-12 px-5 text-base",
        className,
      )}
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT))}
    >
      {children}
    </button>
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
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  /** The last try failed on the server: the button reads "Try again". */
  const [retry, setRetry] = useState(false);

  const open = useCallback(() => {
    opener.current = document.activeElement;
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, [open]);

  const close = () => dialog.current?.close();
  const onClosed = () => {
    // Focus goes back to what opened the dialog (the page bar's button may be gone by then).
    const el = opener.current;
    if (el instanceof HTMLElement && el.isConnected) el.focus();
  };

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
      <button
        className={cn(
          String(buttonVariants({ variant: "secondary", size })),
          "rounded-(--radius) whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
          size === "lg" && "h-12 px-5 text-base",
        )}
        data-ao-notify=""
        type="button"
        onClick={open}
      >
        {words.button}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-t`}
        className="ao-dialog"
        onClick={(e) => {
          // A press on the scrim (the dialog's own box is the click target there) closes it.
          if (e.target === dialog.current) close();
        }}
        onClose={onClosed}
      >
        <div className="ao-dialog-in">
          <button aria-label={words.close} className="ao-dialog-x" type="button" onClick={close}>
            <Xmark aria-hidden="true" />
          </button>
          <h2 className="ao-dialog-t" id={`${id}-t`}>
            {words.title}
          </h2>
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
              <label className="ao-dialog-l" htmlFor={`${id}-e`}>
                {words.label}
              </label>
              <input
                aria-describedby={error ? `${id}-err` : undefined}
                aria-invalid={error ? true : undefined}
                autoComplete="email"
                className="ao-dialog-i"
                dir="ltr"
                disabled={state === "sending"}
                id={`${id}-e`}
                inputMode="email"
                name="email"
                placeholder={words.placeholder}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              {error ? (
                <p className="ao-dialog-err" id={`${id}-err`} role="alert">
                  <FieldNote>{error}</FieldNote>
                </p>
              ) : null}
              <span aria-live="polite" className="sr-only">
                {state === "sending" ? words.sending : ""}
              </span>
              <Honeypot label={words.label} value={trap} onChange={setTrap} />
              <button
                aria-busy={state === "sending" || undefined}
                className={cn(
                  String(buttonVariants({ variant: "secondary", size: "lg" })),
                  "relative h-12 rounded-(--radius) px-5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                )}
                disabled={state === "sending"}
                type="submit"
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
              </button>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
