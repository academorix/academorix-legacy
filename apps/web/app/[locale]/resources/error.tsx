"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { SectionFailure } from "@/components/land/states/section-failure";
import { stripLocale } from "@/lib/i18n/locale";
import { reportError } from "@/lib/error-reporting";

/**
 * The Resources hub or an entry failed to load: the shell stays and one card offers a retry
 * (board LandErrorPages, "This page could not load"). The hub keeps its own title over the card.
 */
export default function ResourcesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const hub = stripLocale(usePathname() ?? "/").replace(/\/$/, "") === "/resources";
  useEffect(() => {
    reportError(
      error,
      error.digest ? { area: "resources", digest: error.digest } : { area: "resources" },
    );
  }, [error]);
  return <SectionFailure heading={hub} onRetry={reset} />;
}
