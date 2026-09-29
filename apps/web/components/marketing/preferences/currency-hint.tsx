"use client";

import { cn } from "@heroui/styles";
import type { MouseEvent } from "react";

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { linkFocus } from "../nav-utils";
import { CURRENCY_PICKER_ID } from "./currency-picker";

/**
 * "Prices in AED · change currency in the footer" beside prices. The link scrolls to the
 * footer's currency picker and moves focus to it, so Enter or Space opens it next.
 */
export function CurrencyHint({ currency, className }: { currency: string; className?: string }) {
  const { preferences } = useSiteCopy().settings;
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const picker = document.getElementById(CURRENCY_PICKER_ID);
    if (!picker) return;
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    picker.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    picker.focus({ preventScroll: true });
  };
  return (
    <p className={cn("text-sm text-muted", className)}>
      {fill(preferences.pricesIn, { currency })}
      <span aria-hidden className="mx-1.5">
        ·
      </span>
      <a
        className={cn(
          "font-medium text-foreground underline decoration-separator underline-offset-4 hover:decoration-current",
          linkFocus,
        )}
        href={`#${CURRENCY_PICKER_ID}`}
        onClick={onClick}
      >
        {preferences.changeCurrency}
      </a>
    </p>
  );
}
