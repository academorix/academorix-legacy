"use client";

import { useEffect, useState } from "react";

import { Eyebrow, Title } from "@/src/components/land/kit/base";
import { Cta } from "@/src/components/land/kit/cta";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { dropHeldToken, heldFragmentToken } from "@/src/functions/fragment-token.function";
import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  payState,
  redirectStatusOf,
  type PayLinkDisplay,
} from "@/src/functions/pay/state.function";

import { PayForm, type PayFormLabels } from "./pay-form";
import { PayNotice } from "./pay-notice";

/**
 * The browser part of `/pay#token=…` (row 2.59; ACA-2952 u5: the pay link's token in the FRAGMENT).
 * The server never sees the token in an address: this reads it in the browser and takes it out of
 * the address bar at once (`heldFragmentToken`, which also holds it for this tab for 30 minutes so
 * Stripe's return trip to the bare `/pay` still knows the link), then POSTs it to `/api/pay/view`
 * in the body. Only after that does the card step mount, so Stripe.js loads after the address is
 * clean. Stripe's `redirect_status` on the return trip only chooses the message (`src/functions/pay/state.function.ts`);
 * settlement is the signed webhook. A dead link drops the held token.
 */

export const PAY_HOLD_KEY = "academorix.pay";
const PAY_HOLD_MS = 30 * 60 * 1000;

export interface PayPageLabels {
  eyebrow: string;
  title: string;
  invoice: string;
  amountDue: string;
  dueOn: string;
  afterPaying: string;
  goneTitle: string;
  goneBody: string;
  paidTitle: string;
  paidBody: string;
  processingTitle: string;
  processingBody: string;
  errorTitle: string;
  errorBody: string;
  back: string;
  form: PayFormLabels;
}

/** The link's display by POST (never a URL); null for any dead or unknown link. */
export async function readPayLink(
  token: string,
  f: typeof fetch = fetch,
): Promise<PayLinkDisplay | null> {
  try {
    const res = await f("/api/pay/view", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    });
    return res.ok ? ((await res.json()) as PayLinkDisplay) : null;
  } catch {
    return null;
  }
}

type Loaded = { token: string | null; display: PayLinkDisplay | null; returned: string | null };

/** The academy, first on the page (board: crest, then the name). Nothing when the link is gone. */
function AcademyRow({ academy }: { academy: PayLinkDisplay["academy"] }) {
  if (!academy.name && !academy.logoUrl) return null;
  return (
    <div className="pay-academy">
      {academy.logoUrl ? (
        <img
          alt=""
          className="pay-crest"
          height={32}
          referrerPolicy="no-referrer"
          src={academy.logoUrl}
          width={32}
        />
      ) : academy.initials ? (
        <span aria-hidden="true" className="pay-crest">
          {academy.initials}
        </span>
      ) : null}
      {academy.name ? <b>{academy.name}</b> : null}
    </div>
  );
}

export function PayOpen({
  labels,
  locale,
  dateLocale,
  payPath,
}: {
  labels: PayPageLabels;
  locale: Locale;
  /** The `Intl` tag the due date is written in (day first, Latin digits). */
  dateLocale: string;
  /** This page's own address in this language (`/pay`, `/ar/pay`): the error state's way back. */
  payPath: string;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    const token = heldFragmentToken(PAY_HOLD_KEY, PAY_HOLD_MS);
    const returned = redirectStatusOf(
      new URLSearchParams(window.location.search).get("redirect_status") ?? undefined,
    );
    void (async () => {
      const display = token ? await readPayLink(token) : null;
      if (cancelled) return;
      if (!display) dropHeldToken(PAY_HOLD_KEY);
      setLoaded({ token, display, returned });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const head = (
    <div className="pay-head">
      <Eyebrow>{labels.eyebrow}</Eyebrow>
      <Title as="h1" className="pay-t" id="pay-title" size="h1">
        {labels.title}
      </Title>
    </div>
  );

  if (!loaded) return head;

  const { token, display, returned } = loaded;
  const state = payState(returned, display !== null);
  const dateFmt = new Intl.DateTimeFormat(dateLocale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const ended =
    state === "paid" || state === "processing" || state === "gone" || state === "error" || !display;
  return (
    <>
      {display ? <AcademyRow academy={display.academy} /> : null}
      {head}
      {ended ? (
        // The link's end states replace the form: each carries its brand illustration (ui.md,
        // "Full-page states always carry a brand illustration"); the words carry the meaning.
        <div aria-hidden="true" className="pointer-events-none w-full max-w-[200px] select-none">
          <BrandIllustration
            name={
              state === "paid"
                ? "pennant-win"
                : state === "processing"
                  ? "payment"
                  : state === "gone" || !display
                    ? "error"
                    : "payment"
            }
          />
        </div>
      ) : null}
      {state === "paid" ? (
        <PayNotice tone="paid" title={labels.paidTitle}>
          {labels.paidBody}
        </PayNotice>
      ) : state === "processing" ? (
        <PayNotice tone="processing" title={labels.processingTitle}>
          {labels.processingBody}
        </PayNotice>
      ) : state === "gone" || !display || !token ? (
        <PayNotice tone="gone" title={labels.goneTitle}>
          {labels.goneBody}
        </PayNotice>
      ) : state === "error" ? (
        <>
          <PayNotice tone="error" title={labels.errorTitle}>
            {labels.errorBody}
          </PayNotice>
          {/* Back to the bare page: the tab still holds the token, so it reads the link again. */}
          <Cta className="self-start" href={payPath} size="md" track="pay.back" variant="secondary">
            {labels.back}
          </Cta>
        </>
      ) : (
        <>
          <dl className="pay-sheet">
            <div className="pay-kv">
              <dt>{labels.invoice}</dt>
              <dd>
                <bdi>{display.invoiceNumber}</bdi>
              </dd>
            </div>
            <div className="pay-kv">
              <dt>{labels.amountDue}</dt>
              <dd>
                <bdi>{display.amountLabel}</bdi>
              </dd>
            </div>
            <div className="pay-kv">
              <dt>{labels.dueOn}</dt>
              <dd>
                <bdi>{dateFmt.format(new Date(display.dueOn))}</bdi>
              </dd>
            </div>
          </dl>
          <p className="pay-note">{labels.afterPaying}</p>
          <PayForm
            amountLabel={display.amountLabel}
            declined={state === "declined"}
            labels={labels.form}
            locale={locale}
            token={token}
          />
        </>
      )}
    </>
  );
}
