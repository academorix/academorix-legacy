/**
 * One flag set for the whole site (ACA-2321): a country's (or the EU's) real flag from the pinned
 * `country-flag-icons`, 3:2, rounded corners and a 1px separator ring so a white field keeps its
 * edge in both themes. A flag is a country, always beside its name (apps/academorix/docs/src/internal/standards/ui.md): it is
 * decorative unless `label` is given, then it is an image with that name.
 *
 * Only the codes the site shows are imported (a whole-set import would ship every flag); add a code
 * here, never a local wrapper.
 */
import { cn } from "@heroui/styles";
import { AE, BH, EU, FI, FR, IT, KW, OM, QA, SA, SE, US } from "country-flag-icons/react/3x2";

// FI, IT and FR: the interim EU hosting places on /trust (Helsinki since ACA-4070; Milan, Paris: ACA-3137).
const FLAGS = { AE, BH, EU, FI, FR, IT, KW, OM, QA, SA, SE, US } as const;

/** An ISO 3166 code the site shows, or `EU`. */
export type CountryCode = keyof typeof FLAGS;

/** Whether `code` is a flag the set has (content carries codes as plain strings). */
export function isCountryCode(code: string | undefined | null): code is CountryCode {
  return !!code && Object.hasOwn(FLAGS, code);
}

/** xs 18 × 12, sm 21 × 14, md 24 × 16 (px). */
export type CountryFlagSize = "xs" | "sm" | "md";

const SIZE: Readonly<Record<CountryFlagSize, string>> = {
  xs: "h-3 w-[18px] rounded-[2px]",
  sm: "h-3.5 w-[21px] rounded-[2px]",
  md: "h-4 w-6 rounded-[3px]",
};

export function CountryFlag({
  code,
  size = "sm",
  label,
  className,
}: {
  code: string;
  size?: CountryFlagSize;
  /** The country's name when nothing beside the flag says it; otherwise leave it out. */
  label?: string;
  className?: string;
}) {
  if (!isCountryCode(code)) return null;
  const F = FLAGS[code];
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={cn(
        "relative inline-block shrink-0 overflow-hidden align-middle",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--separator)]",
        SIZE[size],
        className,
      )}
      role={label ? "img" : undefined}
    >
      <F aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
    </span>
  );
}
