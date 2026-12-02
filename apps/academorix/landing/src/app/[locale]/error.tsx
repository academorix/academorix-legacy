"use client";

import { useChunkReloadOnError } from "@academorix/chunk-reload/react";

import { LandRouteError } from "@/src/components/land/states/route-error";

/** Route error boundary: the brand 500 page inside the shell instead of Next's default. */
export default function RouteError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // A chunk the new deploy removed: one guarded reload; any other fault shows the 500 page.
  useChunkReloadOnError(props.error);
  return <LandRouteError {...props} />;
}
