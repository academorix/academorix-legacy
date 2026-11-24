/**
 * A country's (or the EU's) flag beside its name, from `country-flag-icons` (docs/standards/ui.md:
 * a flag is a country, always beside its name, never alone). Decorative: the name says it.
 */
import { cn } from "@heroui/styles";
import { AE, EU, QA, SA, US } from "country-flag-icons/react/3x2";

import type { FlagCode } from "./geo";

const FLAGS = { AE, EU, QA, SA, US } as const;

export function isFlagCode(v: string | undefined): v is FlagCode {
  return v === "AE" || v === "EU" || v === "SA" || v === "US" || v === "QA";
}

export function Flag({ code, className }: { code: FlagCode; className?: string }) {
  const F = FLAGS[code];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block h-3.5 w-[21px] flex-none overflow-hidden rounded-[2px] shadow-[0_0_0_1px_var(--separator)]",
        className,
      )}
    >
      <F className="block size-full" />
    </span>
  );
}
