import { cn } from "@heroui/styles";
import { AE, BH, KW, OM, QA, SA, US } from "country-flag-icons/react/3x2";

const COUNTRY = { AE, BH, KW, OM, QA, SA, US } as const;

export type FlagCode = keyof typeof COUNTRY;

/**
 * A country's flag, 3:2 with rounded corners and a 1px inner hairline, so white fields (and the
 * dark theme's dark ones) keep their edge. Decorative: the row or trigger names the option.
 * Only a currency may carry one (a flag is a country): a language is shown in its own script,
 * never a flag, a globe or any other mark (owner's rule, `LOCALE_META` labels).
 */
export function Flag({ code, className }: { code: FlagCode; className?: string }) {
  const Country = COUNTRY[code];
  return (
    <span
      aria-hidden
      className={cn(
        "relative block h-4 w-6 shrink-0 overflow-hidden rounded-[3px]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_rgb(0_0_0/0.14)] dark:after:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)]",
        className,
      )}
    >
      <Country aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
    </span>
  );
}
