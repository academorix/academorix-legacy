"use client";

import { ErrorPage } from "@/components/site/error-page";

/** Route error boundary: the brand error page instead of Next's default. */
export default function RouteError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorPage reset={reset} />;
}
