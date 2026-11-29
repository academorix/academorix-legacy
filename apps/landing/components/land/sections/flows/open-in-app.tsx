"use client";

import { buttonVariants, cn } from "@heroui/styles";
import { useEffect, useState, type ReactNode } from "react";

/**
 * The app's own scheme (`academorix://…`) as the page's main action: for in-app browsers that do
 * not hand a universal link over. A plain link (never prefetched), no Referer. Nothing happens on load:
 * the link is only followed when the person presses it. On the press the token leaves the address bar
 * (`history.replaceState`; the link in the page keeps it, so a second press works) and the card says it
 * is opening the app; if the app did not take over, one sentence says what to do next.
 */
export function OpenInApp({
  href,
  children,
  opening,
  stillHere,
}: {
  href: string;
  children: ReactNode;
  /** Shown in the button while the app opens. */
  opening?: string;
  /** One sentence if the app did not open after a few seconds. */
  stillHere?: string;
}) {
  const [state, setState] = useState<"idle" | "opening" | "stuck">("idle");
  useEffect(() => {
    if (state !== "opening") return;
    const t = window.setTimeout(() => setState("stuck"), 4000);
    return () => window.clearTimeout(t);
  }, [state]);
  return (
    <div className="flex flex-col items-start gap-3">
      <a
        aria-busy={state === "opening" || undefined}
        className={String(
          cn(
            buttonVariants({ variant: "primary", size: "lg" }),
            "h-12 rounded-(--radius) px-5 text-base whitespace-nowrap shadow-[0_0_0_1.5px_var(--keyline)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
          ) ?? "",
        )}
        data-cta="flow.open-in-app"
        data-volt=""
        href={href}
        rel="noreferrer"
        onClick={() => {
          try {
            // The credential leaves the address bar once it is used (a back press or a copy shows none).
            const { pathname, search } = window.location;
            const clean = new URLSearchParams(search).has("token")
              ? pathname
              : pathname.replace(/\/(join|documents\/sign|s)\/[^/]+\/?$/, "/");
            // The router's own entry state is handed back as it is: Next.js then changes the address
            // bar only. A fresh state (`null`) would make the router adopt the new address, so the page
            // would count as the home page: the analytics provider, the consent banner and the help chat
            // would mount on this token page and this button would start over (`isTokenPage`).
            window.history.replaceState(window.history.state, "", clean || "/");
          } catch {
            /* an in-app browser without history access: the link still opens */
          }
          setState("opening");
        }}
      >
        {state === "opening" && opening ? opening : children}
      </a>
      <p aria-live="polite" className="ld-fine text-muted">
        {state === "stuck" ? stillHere : null}
      </p>
    </div>
  );
}
