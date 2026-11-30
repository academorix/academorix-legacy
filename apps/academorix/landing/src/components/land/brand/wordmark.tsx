import type { Locale } from "@/src/functions/i18n/locale.function";

import { WORDMARK_AR } from "./wordmark-ar-geometry";
import { WORDMARK_NAME } from "./wordmark-geometry";

/**
 * The Academorix wordmark, drawn inline so it follows the theme without swapping files:
 * the mark takes `--mark` (grass volt on paper, volt on night) and the name takes the
 * ambient foreground (LOGO.md — the two never share one colour rule). The name is drawn from
 * the brand file's outlines, not live text, so no font or phone text layout can respace it
 * (ACA-2363). Geometry is the brand file's
 * (`public/brand/wordmark.*.svg`), unchanged. Never render below 96px wide.
 */
export function Wordmark({
  className,
  locale,
  title,
}: {
  className?: string;
  /** `ar` renders the brand kit's Arabic wordmark; everything else the Latin one. */
  locale?: Locale;
  title?: string;
}) {
  if (locale === "ar") {
    return (
      <svg
        // words-ok: the brand name in its Arabic wordmark, the fallback when no title is given
        aria-label={title ?? "أكاديموريكس"}
        className={className}
        role="img"
        viewBox={WORDMARK_AR.viewBox}
        xmlns="http://www.w3.org/2000/svg"
      >
        <polygon points={WORDMARK_AR.bar} style={{ fill: "var(--mark)" }} />
        <path
          d={WORDMARK_AR.name}
          style={{ fill: "var(--foreground)" }}
          transform={WORDMARK_AR.nameTransform}
        />
      </svg>
    );
  }
  return (
    <svg
      // words-ok: the brand name, the fallback when no title is given
      aria-label={title ?? "Academorix"}
      className={className}
      role="img"
      viewBox="0 0 420 64"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g aria-hidden="true" style={{ fill: "var(--mark)" }}>
        <path d="M4 56 L26 8 H38 L16 56 Z" />
        <path d="M26 8 H38 L50 56 H38 Z" />
        <path d="M0 42 L3.21 35 H40 V42 Z" />
        <path d="M44 18 L46.75 12 H62 L59.25 18 Z" />
        <polygon points="80,4 108.875,4 100.55,59 71.675,59" />
      </g>
      <path
        aria-hidden="true"
        d={WORDMARK_NAME.d}
        style={{ fill: "var(--foreground)" }}
        transform={WORDMARK_NAME.transform}
      />
    </svg>
  );
}
