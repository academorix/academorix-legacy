"use client";

import { useEffect } from "react";

import { ErrorPage } from "@/components/site/error-page";
import { reportError } from "@/lib/error-reporting";

/** Route error boundary: the brand error page instead of Next's default; the error is reported. */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The digest is an opaque server hash (it joins a server log line), never a value.
    reportError(error, { area: "route", ...(error.digest ? { digest: error.digest } : {}) });
  }, [error]);
  return <ErrorPage reset={reset} />;
}
