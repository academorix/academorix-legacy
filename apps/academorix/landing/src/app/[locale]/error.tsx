"use client";

import { LandRouteError } from "@/src/components/land/states/route-error";

/** Route error boundary: the brand 500 page inside the shell instead of Next's default. */
export default function RouteError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <LandRouteError {...props} />;
}
