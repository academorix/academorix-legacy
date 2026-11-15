"use client";

/**
 * An email sign-up (the academy letter, each release by email): one field and a button. The
 * address goes to `/api/forms/newsletter` with the list's name and the page's language, through
 * the same plumbing as the site's other forms (honeypot, rate limit, server words for a failure).
 * Once it is in, the form gives way to a thank-you line of the same height.
 */
import { buttonVariants, cn } from "@heroui/styles";
import { useId, useState, type FormEvent } from "react";

import { Honeypot } from "@/components/land/util/honeypot";
import { PAGE_LOCALE_HEADER } from "@/lib/forms/acknowledge";
import { HONEYPOT } from "@/lib/forms/schemas";
import { localeOfPath } from "@/lib/i18n/locale";
import type { FormServerCopy, LibrarySubscribeWords } from "@/lib/marketing/content";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FAILURES: Record<string, keyof FormServerCopy> = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};

export function SubscribeForm({
  words,
  list,
  server,
  showLabel,
  className,
}: {
  words: LibrarySubscribeWords;
  /** Which list: the monthly letter or each release. */
  list: "letter" | "releases";
  server: FormServerCopy;
  /** Show the field's label above it (else it is for assistive technology only). */
  showLabel?: boolean;
  className?: string;
}) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!EMAIL.test(email.trim())) {
      setError(words.invalid);
      return;
    }
    setError(null);
    setState("sending");
    try {
      const res = await fetch("/api/forms/newsletter", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
        },
        body: JSON.stringify({ email: email.trim(), list, [HONEYPOT]: trap }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        setState("done");
        return;
      }
      const failure =
        FAILURES[body.error ?? ""] ?? (res.status >= 500 ? "deliveryFailed" : "invalid");
      setError(failure === "invalid" ? words.invalid : server[failure]);
    } catch {
      setError(navigator.onLine === false ? server.offline : server.deliveryFailed);
    }
    setState("idle");
  }

  if (state === "done")
    return (
      <p className={cn("min-h-12 text-base font-medium", className)} role="status">
        {words.done}
      </p>
    );

  return (
    <form noValidate className={cn("rs-form relative", className)} onSubmit={submit}>
      <div className="rs-field">
        <label className={showLabel ? "text-sm font-medium" : "sr-only"} htmlFor={`${id}-e`}>
          {words.label}
        </label>
        <input
          aria-describedby={error ? `${id}-err` : undefined}
          aria-invalid={error ? true : undefined}
          autoComplete="email"
          id={`${id}-e`}
          inputMode="email"
          name="email"
          placeholder={words.placeholder}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {error ? (
          <p className="rs-err" id={`${id}-err`} role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <Honeypot label={words.label} value={trap} onChange={setTrap} />
      <button
        aria-busy={state === "sending" || undefined}
        className={cn(
          String(buttonVariants({ variant: "secondary", size: "lg" })),
          "h-12 flex-none rounded-(--radius) px-5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
          showLabel && "min-[768px]:mt-[26px]",
        )}
        disabled={state === "sending"}
        type="submit"
      >
        {words.submit}
      </button>
    </form>
  );
}
