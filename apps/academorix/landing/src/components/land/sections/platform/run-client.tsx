"use client";

/**
 * The one-time run of a `/product` band (ACA-2306, apps/academorix/help/src/internal/standards/ui.md 5g.11 "In view"): the box
 * gets `data-run` the first time it meets the in-view rule (`useDemoInView`, the shared observer),
 * and keeps it; its CSS plays once from there (src/styles/land/platform.css, `[data-run]`). Under reduced
 * motion, on the server and without script it never gets it: the band shows its settled frame. No
 * loop, no timer, no observer of its own.
 */
import { useRef, type ElementType, type ReactNode } from "react";

import { useDemoInView } from "#components/land/kit/in-view";

export function RunOnView({
  as = "div",
  className,
  label,
  role,
  children,
}: {
  as?: "div" | "nav" | "ul" | "section";
  className?: string;
  /** `aria-label` of the box (a `nav` or a `role="group"`). */
  label?: string;
  role?: "group" | "img";
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  // `entered` never goes back once the box has met the rule, so the run is set once.
  const { entered, reduced } = useDemoInView(ref, { hold: false });
  const ran = entered && !reduced;
  const Tag = as as ElementType;
  return (
    <Tag
      ref={ref}
      aria-label={label}
      className={className}
      data-run={ran ? "" : undefined}
      role={role}
    >
      {children}
    </Tag>
  );
}
