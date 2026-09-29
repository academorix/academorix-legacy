import { cn } from "@heroui/styles";

import type { FreeBand as FreeBandCopy, LinkRef } from "@/lib/marketing/content";

import { CtaLink } from "../cta-link";

/**
 * The free-forever plan as a slim full-width band under the paid plan cards ("Just starting?
 * Free for up to 5 athletes and 1 branch" + "Get started free"). Used on the pricing page and
 * the home teaser. Stacks on phones. Never volt: the recommended plan holds the page's one
 * volt action.
 */
export function FreeBand({
  band,
  cta,
  ctaLabelSuffix,
  className,
}: {
  band: FreeBandCopy;
  cta: LinkRef;
  /** Screen-reader suffix naming the plan, e.g. "Free plan". */
  ctaLabelSuffix?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative isolate flex flex-col gap-4 overflow-hidden rounded-[6px] bg-surface p-5 shadow-(--surface-shadow) sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6",
        className,
      )}
      data-free-band=""
    >
      <div
        aria-hidden
        className="brand-pattern-lanes brand-pattern-fade-end pointer-events-none absolute inset-y-0 end-0 -z-[1] w-2/3 opacity-70 sm:w-1/2"
      />
      <span
        aria-hidden
        className="absolute inset-y-0 start-0 w-1 bg-mark [transform:skewX(var(--lean))]"
      />
      <p className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-3">
        <span className="font-display text-[22px] leading-none font-black uppercase italic">
          {band.title}
        </span>
        <span className="type-body text-muted">{band.body}</span>
      </p>
      <CtaLink
        className="w-full shrink-0 sm:w-auto"
        href={cta.href}
        size="md"
        track="cta.pricing.freeBand"
        variant="outline"
      >
        {cta.label}
        {ctaLabelSuffix ? <span className="sr-only">{ctaLabelSuffix}</span> : null}
      </CtaLink>
    </div>
  );
}
