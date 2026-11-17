// Academorix file contract:
// Purpose: The help centre's logo component.
// Boundary: what logo declares and nothing the rest of the site module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { Lang } from "@/src/modules/site/functions/i18n.function";

/**
 * The Academorix wordmark (packages/academorix/brand/LOGO.md): the brand's own artwork, the light
 * file on Paper and the dark one on Night; the Arabic wordmark on /ar. Never the academy colour.
 */
export function Logo({ lang, label }: { lang: Lang; label: string }) {
  const art = lang === "ar" ? "wordmark-ar" : "logo-en";
  return (
    <span className="inline-flex items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG, no resizing */}
      <img
        alt="Academorix"
        className="h-5 w-auto dark:hidden"
        height={20}
        src={`/brand/${art}.light.svg`}
        width={130}
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG, no resizing */}
      <img
        alt="Academorix"
        className="hidden h-5 w-auto dark:block"
        height={20}
        src={`/brand/${art}.dark.svg`}
        width={130}
      />
      <span className="help-display text-sm font-extrabold tracking-wide whitespace-nowrap text-fd-muted-foreground uppercase rtl:normal-case">
        {label}
      </span>
    </span>
  );
}
