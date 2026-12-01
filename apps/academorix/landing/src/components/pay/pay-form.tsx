"use client";

import { Lock } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";

import { FieldNote } from "@/src/components/land/kit/form-states";
import type { Locale } from "@/src/functions/i18n/locale.function";
import { cardStep, stripeLocale } from "@/src/functions/pay/state.function";

import { PayNotice } from "./pay-notice";

/**
 * The card step of `/pay#token=…`: Stripe's Payment Element on the academy's connected account
 * (direct charge, ADR 0006). Stripe.js is loaded from js.stripe.com as Stripe requires (no npm
 * wrapper needed), and only after the page took the token out of the address bar (`PayOpen`
 * renders this form once it holds the token). The intent comes from `POST /api/pay/intent` with the
 * token in the BODY (ACA-2952 u5); settlement is only the signed `payment_intent.succeeded`
 * webhook, never this page.
 */

export interface PayFormLabels {
  pay: string;
  loading: string;
  /** The card step's label for assistive tech (the Payment Element is a frame of Stripe's). */
  cardLabel: string;
  notSetUpTitle: string;
  notSetUpBody: string;
  failed: string;
  /** The confirmation call threw (offline, script error): it may have gone through, so no word of paid or failed. */
  confirmUnknown: string;
  /** Stripe.js or the intent did not arrive (offline, blocked, service down): said with a retry. */
  loadFailedTitle: string;
  loadFailedBody: string;
  retry: string;
  secure: string;
}

// The slice of Stripe.js this page uses.
interface StripeElements {
  create(type: "payment"): { mount(node: HTMLElement): void; destroy(): void };
}
interface StripeJs {
  elements(options: {
    clientSecret: string;
    locale: string;
    appearance: Record<string, unknown>;
  }): StripeElements;
  confirmPayment(options: {
    elements: StripeElements;
    confirmParams: { return_url: string };
  }): Promise<{ error?: { message?: string; type?: string } }>;
}
declare global {
  interface Window {
    Stripe?: (key: string, options?: { stripeAccount?: string }) => StripeJs;
  }
}

const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

/** The intent request may stall without erroring: it gives up after this long (ms) and says so. */
const INTENT_TIMEOUT_MS = 15_000;
/** The card step must be on screen by now (script, intent and Payment Element), else the retry notice shows. */
const LOAD_TIMEOUT_MS = 25_000;
/** Stripe's own words are shown only for errors the payer can act on (they follow the Element's locale). */
const PAYER_ERRORS = new Set(["card_error", "validation_error"]);

/** A brand token as rgb(): the Payment Element's iframe can't read CSS variables or oklch. */
function tokenColor(name: string): string | undefined {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const ctx = document.createElement("canvas").getContext("2d");
  if (!value || !ctx) return undefined;
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

export function PayForm({
  token,
  locale,
  amountLabel,
  labels,
  declined = false,
}: {
  token: string;
  locale: Locale;
  amountLabel: string;
  labels: PayFormLabels;
  /** Stripe sent the payer back with a failed payment: the decline line shows at once. */
  declined?: boolean;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [ready, setReady] = useState<{ stripe: StripeJs; elements: StripeElements } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(declined ? labels.failed : null);
  const [pending, setPending] = useState(false);
  // The confirmation call threw: it may have reached Stripe, so Pay stays off until the page is reloaded.
  const [unknown, setUnknown] = useState(false);
  const errRef = useRef<HTMLDivElement>(null);
  // Set once the payer pressed Pay: only then does a new error take focus (a decline on load does not).
  const answered = useRef(false);

  // The notice that appears after a press takes focus, so a keyboard or screen-reader user lands on it.
  useEffect(() => {
    if (error && answered.current) errRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!scriptReady || !PUBLISHABLE_KEY || !window.Stripe || !mountRef.current) return;
    let cancelled = false;
    let destroy: (() => void) | null = null;
    void (async () => {
      // Any throw (network, bad JSON, Stripe.js) ends in the retry notice, never a skeleton that stays.
      try {
        const res = await fetch("/api/pay/intent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
          cache: "no-store",
          signal: AbortSignal.timeout(INTENT_TIMEOUT_MS),
        }).catch(() => null);
        const intent = res?.ok
          ? ((await res.json()) as { clientSecret: string; stripeAccountId: string | null })
          : null;
        if (cancelled) return;
        // No intent, no mount point or no Stripe.js after it said it was ready: the retry notice, never a skeleton that stays.
        if (!intent || !mountRef.current || !window.Stripe) {
          setLoadFailed(true);
          return;
        }
        const stripe = window.Stripe(
          PUBLISHABLE_KEY,
          intent.stripeAccountId ? { stripeAccount: intent.stripeAccountId } : undefined,
        );
        const elements = stripe.elements({
          clientSecret: intent.clientSecret,
          locale: stripeLocale(locale),
          appearance: {
            // Read once at mount: a re-mount on theme toggle would ask for a second intent.
            theme: document.documentElement.classList.contains("dark") ? "night" : "stripe",
            variables: {
              colorPrimary: tokenColor("--volt"),
              colorText: tokenColor("--foreground"),
              colorDanger: tokenColor("--danger"),
              borderRadius: getComputedStyle(document.documentElement)
                .getPropertyValue("--radius")
                .trim(),
            },
          },
        });
        const element = elements.create("payment");
        element.mount(mountRef.current);
        destroy = () => element.destroy();
        setReady({ stripe, elements });
      } catch {
        if (!cancelled) setLoadFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
      setReady(null);
    };
  }, [scriptReady, token, locale]);

  // Whatever else goes wrong (a script that never answers, a stalled request), the skeleton ends too.
  useEffect(() => {
    if (ready || loadFailed || !PUBLISHABLE_KEY) return;
    const timer = window.setTimeout(() => setLoadFailed(true), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [ready, loadFailed]);

  async function pay() {
    if (!ready || unknown) return;
    answered.current = true;
    setPending(true);
    setError(null);
    // On success Stripe redirects back here with `redirect_status`; it returns only on failure.
    try {
      const { error: failure } = await ready.stripe.confirmPayment({
        elements: ready.elements,
        confirmParams: { return_url: `${window.location.origin}${window.location.pathname}` },
      });
      // Stripe's words only for a card or validation error (localised); anything else is our own line.
      if (failure)
        setError(
          (failure.type && PAYER_ERRORS.has(failure.type) ? failure.message : "") || labels.failed,
        );
    } catch {
      // The call may have reached Stripe before it threw, so the page claims neither paid nor failed,
      // and Pay stays off: a second press would meet an intent in another state.
      setUnknown(true);
      setError(labels.confirmUnknown);
    } finally {
      setPending(false);
    }
  }

  const step = cardStep({
    configured: Boolean(PUBLISHABLE_KEY),
    failed: loadFailed,
    mounted: ready !== null,
  });

  if (step === "notSetUp")
    return (
      <PayNotice tone="notSetUp" title={labels.notSetUpTitle}>
        {labels.notSetUpBody}
      </PayNotice>
    );

  if (step === "loadFailed")
    return (
      <div className="pay-form">
        <PayNotice tone="error" title={labels.loadFailedTitle}>
          {labels.loadFailedBody}
        </PayNotice>
        {/* A reload asks for a fresh intent and loads Stripe.js again: the same path as the first visit. */}
        <Button
          className="self-start"
          autoFocus
          size="md"
          variant="secondary"
          onPress={() => window.location.reload()}
        >
          {labels.retry}
        </Button>
      </div>
    );

  return (
    <div className="pay-form">
      <Script
        src="https://js.stripe.com/v3/"
        strategy="afterInteractive"
        onError={() => setLoadFailed(true)}
        onReady={() => (window.Stripe ? setScriptReady(true) : setLoadFailed(true))}
      />
      {step === "ready" ? null : (
        <div aria-busy="true" aria-label={labels.loading} className="pay-load" role="status">
          <Skeleton className="h-11 rounded-(--radius)" />
          <Skeleton className="h-11 rounded-(--radius)" />
        </div>
      )}
      <div ref={mountRef} aria-label={labels.cardLabel} role="group" />
      {/* The live region exists before its words do, so a decline is announced when it arrives. */}
      <div ref={errRef} aria-live="assertive" className="pay-err" role="alert" tabIndex={-1}>
        {error ? <FieldNote>{error}</FieldNote> : null}
      </div>
      {unknown ? (
        // The payment's state is unknown here: a reload asks the server (the link answers "no longer valid" once it settled).
        <Button
          className="self-start"
          size="md"
          variant="secondary"
          onPress={() => window.location.reload()}
        >
          {labels.retry}
        </Button>
      ) : null}
      <Button
        className="pay-go w-full"
        data-volt=""
        isDisabled={step !== "ready" || unknown}
        isPending={pending}
        size="lg"
        onPress={() => void pay()}
      >
        {labels.pay.replace("{amount}", amountLabel)}
      </Button>
      <p className="ld-fine pay-secure">
        <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span>{labels.secure}</span>
      </p>
    </div>
  );
}
