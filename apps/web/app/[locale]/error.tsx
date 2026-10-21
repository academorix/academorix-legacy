"use client";

import { useEffect } from "react";

import { ErrorPage } from "@/components/site/error-page";
import { reportError } from "@/lib/error-reporting";

/** Route error boundary: the brand error page instead of Next's default; the error goes to Sentry. */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportError(error, error.digest ? { area: "route", digest: error.digest } : { area: "route" });
  }, [error]);
  return <ErrorPage reset={reset} />;
}
