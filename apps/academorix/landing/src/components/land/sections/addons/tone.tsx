/**
 * A state drawn inside a mock screen of an add-on page (a key that is Active, a delivery that
 * failed, a check that is Clear): its word, always, and a small mark for the good and the bad
 * ones, so colour is never the only signal. `.ao-t` in `src/styles/land/addons-developer-tools.css`
 * (28 px high, 13 px text, the chip box of PAGE-TYPES 22).
 */
import { Check, Minus, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { AoTone } from "@/src/constants/marketing/content";

export function ToneChip({
  tone = "none",
  children,
  mark,
  className,
}: {
  tone?: AoTone["tone"];
  children: ReactNode;
  /** `minus` for "Not in this key"; the good and the bad tones carry their own mark. */
  mark?: "minus" | "none";
  className?: string;
}) {
  const Icon =
    mark === "none"
      ? null
      : mark === "minus"
        ? Minus
        : tone === "ok"
          ? Check
          : tone === "bad"
            ? Xmark
            : null;
  return (
    <span className={cn("ao-t", `ao-t-${tone}`, className)}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
