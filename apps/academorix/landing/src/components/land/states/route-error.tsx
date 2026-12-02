"use client";

import { useEffect } from "react";

import { ErrorPage } from "@/src/components/site/error-page";
import { reportError } from "@/src/functions/error-reporting.function";

import { useSiteCopy } from "../util/site-copy";
import { ErrorScreen, referenceOf } from "./error-screen";

/**
 * The route error boundary's page (`src/app/[locale]/error.tsx`): the 500 of board LandErrorPages with
 * a retry beside the two ways on. The error goes to the existing reporting as before (the area and
 * Next's digest only, no personal data); the visitor sees a short reference made from the digest,
 * never a message or a stack. Until the dataset carries `states`, the earlier page draws.
 */
export function LandRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { locale, settings } = useSiteCopy();
  useEffect(() => {
    reportError(error, error.digest ? { area: "route", digest: error.digest } : { area: "route" });
  }, [error]);
  const { states } = settings;
  if (!states) return <ErrorPage reset={reset} />;
  return (
    <ErrorScreen
      copy={states.serverError}
      kind="500"
      locale={locale}
      onRetry={{ label: states.serverError.retry, run: reset }}
      reference={referenceOf(error.digest)}
      search={states.search}
    />
  );
}
