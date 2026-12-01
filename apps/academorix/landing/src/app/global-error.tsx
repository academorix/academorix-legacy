"use client";

import { useChunkReloadOnError } from "@academorix/chunk-reload/react";
import { useEffect } from "react";

import "@/src/styles/globals.css";

import { LastResort } from "@/src/components/land/states/last-resort";
import { reportError } from "@/src/functions/error-reporting.function";

/**
 * The error boundary of the root layout itself: it replaces the whole document, so it brings its
 * own `<html>` and `<body>` and cannot use the shell, the stylesheet or the content layer. The
 * error goes to the existing reporting (area and digest only).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // A chunk the new deploy removed: one guarded reload; any other fault shows the last-resort page.
  useChunkReloadOnError(error);
  useEffect(() => {
    reportError(
      error,
      error.digest ? { area: "global", digest: error.digest } : { area: "global" },
    );
  }, [error]);
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <LastResort digest={error.digest} kind="500" onRetry={reset} />
      </body>
    </html>
  );
}
