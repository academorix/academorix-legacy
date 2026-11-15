"use client";

import { Lock } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";

import { FormAlert } from "@/components/land/util/honeypot";
import type { Locale } from "@/lib/i18n/locale";

/**
 * The card step of `/pay/<token>`: Stripe's Payment Element on the academy's connected account
 * (direct charge, ADR 0006). Stripe.js is loaded from js.stripe.com as Stripe requires (no npm
 * wrapper needed). The intent comes from `/api/pay/<token>/intent`; settlement is only the
 * signed `payment_intent.succeeded` webhook, never this page.
 */

export interface PayFormLabels {
  pay: string;
  loading: string;
  notSetUp: string;
  failed: string;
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
  }): Promise<{ error?: { message?: string } }>;
}
declare global {
  interface Window {
    Stripe?: (key: string, options?: { stripeAccount?: string }) => StripeJs;
  }
}

const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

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
}: {
  token: string;
  locale: Locale;
  amountLabel: string;
  labels: PayFormLabels;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [ready, setReady] = useState<{ stripe: StripeJs; elements: StripeElements } | null>(null);
  const [unavailable, setUnavailable] = useState(!PUBLISHABLE_KEY);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!scriptReady || !PUBLISHABLE_KEY || !window.Stripe || !mountRef.current) return;
    let cancelled = false;
    let destroy: (() => void) | null = null;
    void (async () => {
      const res = await fetch(`/api/pay/${encodeURIComponent(token)}/intent`, {
        method: "POST",
      }).catch(() => null);
      const intent = res?.ok
        ? ((await res.json()) as { clientSecret: string; stripeAccountId: string | null })
        : null;
      if (cancelled || !mountRef.current || !window.Stripe) return;
      if (!intent) {
        setUnavailable(true);
        return;
      }
      const stripe = window.Stripe(
        PUBLISHABLE_KEY,
        intent.stripeAccountId ? { stripeAccount: intent.stripeAccountId } : undefined,
      );
      const elements = stripe.elements({
        clientSecret: intent.clientSecret,
        locale,
        appearance: {
          // Read once at mount: a re-mount on theme toggle would ask for a second intent.
          theme: document.documentElement.classList.contains("dark") ? "night" : "stripe",
          variables: {
            colorPrimary: tokenColor("--volt"),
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
    })();
    return () => {
      cancelled = true;
      destroy?.();
      setReady(null);
    };
  }, [scriptReady, token, locale]);

  async function pay() {
    if (!ready) return;
    setPending(true);
    setError(null);
    // On success Stripe redirects back here with `redirect_status`; it returns only on failure.
    const { error: failure } = await ready.stripe.confirmPayment({
      elements: ready.elements,
      confirmParams: { return_url: `${window.location.origin}${window.location.pathname}` },
    });
    setPending(false);
    if (failure) setError(failure.message ?? labels.failed);
  }

  if (unavailable) return <FormAlert message={labels.notSetUp} />;

  return (
    <div className="flex flex-col gap-4">
      <Script
        src="https://js.stripe.com/v3/"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
      />
      {ready ? null : (
        <div aria-busy="true" aria-label={labels.loading} className="flex flex-col gap-3">
          <Skeleton className="h-11 rounded-(--radius)" />
          <Skeleton className="h-11 rounded-(--radius)" />
        </div>
      )}
      <div ref={mountRef} />
      <FormAlert message={error} />
      <Button
        className="h-12 w-full rounded-(--radius) text-base shadow-[0_0_0_1.5px_var(--keyline)]"
        data-volt=""
        isDisabled={!ready}
        isPending={pending}
        size="lg"
        onPress={() => void pay()}
      >
        {labels.pay.replace("{amount}", amountLabel)}
      </Button>
      <p className="ld-fine flex items-start gap-1.5">
        <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span>{labels.secure}</span>
      </p>
    </div>
  );
}
