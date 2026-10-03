"use client";

import { cn } from "@heroui/styles";
import Link from "next/link";

import type { NavigationDoc } from "@/lib/marketing/content";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { CtaLink } from "./cta-link";
import { linkFocus } from "./nav-utils";
import { useSignedInHint } from "./signed-in-hint";

/**
 * The header's account actions: "Sign in" and the primary "Start free trial", or "Open dashboard"
 * for a visitor the console has marked as signed in (`amx_signed_in=1`). The server and the
 * first client render show the default pair; the swap happens after mount, so hydration
 * always matches.
 */
export function HeaderActions({
  ctas,
  volt,
}: {
  ctas: NavigationDoc["ctas"];
  /** Whether the primary action may be volt (no other volt action is on screen). */
  volt: boolean;
}) {
  const signedIn = useSignedInHint() && CONSOLE_AVAILABLE;
  if (signedIn) {
    return (
      <CtaLink
        className="whitespace-nowrap transition-colors"
        href={ctas.dashboard.href}
        size="sm"
        track="cta.header.dashboard"
        variant={volt ? "primary" : "secondary"}
      >
        {ctas.dashboard.label}
      </CtaLink>
    );
  }
  return (
    <>
      {CONSOLE_AVAILABLE ? (
        <Link
          className={cn(
            "hidden h-10 items-center px-2 text-sm font-medium whitespace-nowrap hover:text-mark sm:inline-flex",
            linkFocus,
          )}
          data-cta="cta.header.signIn"
          href={ctas.signIn.href}
        >
          {ctas.signIn.label}
        </Link>
      ) : null}
      <CtaLink
        className="whitespace-nowrap transition-colors"
        href={ctas.startTrial.href}
        size="sm"
        track="cta.header.startTrial"
        variant={volt ? "primary" : "secondary"}
      >
        {ctas.startTrial.label}
      </CtaLink>
    </>
  );
}
