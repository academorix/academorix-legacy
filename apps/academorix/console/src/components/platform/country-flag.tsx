import { clsx } from "clsx";
import type { AE as OneFlag } from "country-flag-icons/react/3x2";
import { useEffect, useState } from "react";

/*
 * Any country's 3:2 flag from `country-flag-icons` (apps/academorix/docs/src/internal/standards/ui.md "Flags": a country name is
 * preceded by its flag, decorative, never an emoji), for a code known only at run time (the personal
 * sign-in history, ACA-2771). The set loads once, on first use, in its own chunk; until then, and for
 * a code the set lacks, nothing is drawn (the name beside it carries the meaning). The few fixed flags
 * of data-region.tsx and realm-academies.tsx keep their direct imports.
 */

/** The set's own component type (one per country code). */
type Flag = typeof OneFlag;
type FlagSet = Readonly<Record<string, Flag>>;

let loaded: FlagSet | null = null;
let loading: Promise<FlagSet> | null = null;

function loadFlags(): Promise<FlagSet> {
  loading ??= import("country-flag-icons/react/3x2").then((mod) => {
    const set: Record<string, Flag> = {};
    for (const [code, flag] of Object.entries(mod))
      if (/^[A-Z]{2}$/.test(code) && typeof flag === "function") set[code] = flag;
    loaded = set;
    return set;
  });
  return loading;
}

/** The flag of an ISO 3166 alpha-2 `code`, aria-hidden; nothing for none or a code the set lacks. */
export function CountryFlag({ code, className }: { code: string | null; className?: string }) {
  const [flags, setFlags] = useState<FlagSet | null>(loaded);
  useEffect(() => {
    if (flags || !code) return;
    let live = true;
    void loadFlags().then((set) => {
      if (live) setFlags(set);
    });
    return () => {
      live = false;
    };
  }, [flags, code]);
  const F = code ? flags?.[code] : undefined;
  if (!F) return null;
  // The same frame as the data region's flag (data-region.tsx): control corners, a hairline edge.
  return (
    <span
      aria-hidden
      className={clsx(
        "relative inline-block h-3 w-[18px] shrink-0 overflow-hidden rounded-control bg-surface-secondary",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-control after:shadow-[inset_0_0_0_1px_var(--color-separator)]",
        className,
      )}
    >
      <F aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
    </span>
  );
}
