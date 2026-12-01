"use client";

import { Archive, TrashBin } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState } from "react";

import { Cta } from "@/src/components/land/kit/cta";
import { PayNotice } from "@/src/components/pay/pay-notice";
import { confirmViewOf, type ConfirmView } from "@/src/functions/account-deletion/state";
import { takeFragmentToken } from "@/src/functions/fragment-token";

/**
 * The one step of `/delete-account/<token>` (ACA-2557): what deleting does, then "Delete my
 * account" (a danger button, never the page's lime) and "Keep my account". One request per press:
 * a ref stops a second press in the same frame. The answer is one of the board's notices; nothing
 * the visitor typed is shown, and the token is never written anywhere but the request body.
 */

export interface ConfirmDeletionLabels {
  intro: string;
  kept: string;
  confirm: string;
  deleting: string;
  keep: string;
  doneTitle: string;
  doneBody: string;
  ownerTitle: string;
  ownerBody: string;
  operatorTitle: string;
  operatorBody: string;
  goneTitle: string;
  goneBody: string;
  limitedTitle: string;
  limitedBody: string;
  errorTitle: string;
  errorBody: string;
  newLink: string;
  retry: string;
}

async function confirm(token: string): Promise<ConfirmView> {
  try {
    const res = await fetch("/api/account-deletion/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const body: unknown = await res.json().catch(() => null);
    return confirmViewOf({ status: res.status, body });
  } catch {
    return confirmViewOf(null);
  }
}

export function ConfirmDeletion({
  token,
  labels,
  home,
  requestPage,
}: {
  /**
   * The link's token. ACA-2952: null on the fragment form (`/delete-account#token=…`), whose token
   * the server never sees: it is read here, in the browser, and taken out of the address bar.
   */
  token: string | null;
  labels: ConfirmDeletionLabels;
  /** Where "Keep my account" goes (the home page in this language). */
  home: string;
  /** The delete-account page's form, for a new link. */
  requestPage: string;
}) {
  const [view, setView] = useState<ConfirmView>("ready");
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [held, setHeld] = useState<string | null>(token);
  useEffect(() => {
    if (token) return;
    const found = takeFragmentToken();
    if (found) setHeld(found);
    else setView("gone");
  }, [token]);

  const press = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    if (!held) {
      inFlight.current = false;
      setPending(false);
      return;
    }
    const next = await confirm(held);
    setView(next);
    setPending(false);
    // A wait or a failure can be pressed again; every other answer is final.
    inFlight.current = !(next === "limited" || next === "error");
  };

  if (view === "requested")
    return (
      <PayNotice tone="paid" title={labels.doneTitle}>
        {labels.doneBody}
      </PayNotice>
    );
  if (view === "owner")
    return (
      <PayNotice tone="gone" title={labels.ownerTitle}>
        {labels.ownerBody}
      </PayNotice>
    );
  if (view === "operator")
    return (
      <PayNotice tone="gone" title={labels.operatorTitle}>
        {labels.operatorBody}
      </PayNotice>
    );
  if (view === "gone")
    return (
      <>
        <PayNotice tone="gone" title={labels.goneTitle}>
          {labels.goneBody}
        </PayNotice>
        <Cta
          className="self-start"
          href={requestPage}
          size="md"
          track="delete-account.new-link"
          variant="secondary"
        >
          {labels.newLink}
        </Cta>
      </>
    );

  return (
    <>
      {view === "limited" ? (
        <PayNotice tone="error" title={labels.limitedTitle}>
          {labels.limitedBody}
        </PayNotice>
      ) : view === "error" ? (
        <PayNotice tone="error" title={labels.errorTitle}>
          {labels.errorBody}
        </PayNotice>
      ) : null}
      <ul className="flex flex-col gap-2">
        <li className="flex items-start gap-3 rounded-(--radius-lg) border border-separator bg-surface p-3">
          <TrashBin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-foreground" />
          <span className="ld-body text-foreground">{labels.intro}</span>
        </li>
        <li className="flex items-start gap-3 rounded-(--radius-lg) border border-separator bg-surface p-3">
          <Archive aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-foreground" />
          <span className="ld-body text-foreground">{labels.kept}</span>
        </li>
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          className="relative h-(--ld-control-lg)"
          isPending={pending}
          size="lg"
          variant="danger"
          onPress={() => void press()}
        >
          <span className={cn(pending && "invisible")}>
            {view === "ready" ? labels.confirm : labels.retry}
          </span>
          {pending ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Spinner color="current" size="sm" />
              <span className="sr-only">{labels.deleting}</span>
            </span>
          ) : null}
        </Button>
        <Cta href={home} size="lg" track="delete-account.keep" variant="ghost" volt={false}>
          {labels.keep}
        </Cta>
      </div>
    </>
  );
}
