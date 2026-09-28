import { CtaLink } from "./cta-link";
import { Display } from "./display";
import { DEMO_HREF } from "./nav";

/** Closing band on a volt field — ink text on volt in both themes. */
export function FinalCta({
  title = "Bring your whole academy with you",
  body = "See Academorix with your own sports, branches and squads in a 30-minute demo.",
}: {
  title?: string;
  body?: string;
}) {
  return (
    <section aria-labelledby="final-cta-heading" className="px-4 pb-16 sm:px-6 md:pb-[72px] lg:px-10">
      <div className="relative mx-auto flex max-w-7xl flex-col gap-6 overflow-hidden rounded-[6px] bg-volt p-8 text-ink shadow-[0_0_0_1.5px_var(--graphite)] md:flex-row md:items-end md:justify-between md:p-14">
        <div className="flex max-w-2xl flex-col gap-4">
          <Display className="text-ink" id="final-cta-heading">
            {title}
          </Display>
          <p className="type-body-lg text-ink/80">{body}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <CtaLink
            className="shadow-none [--button-bg-hover:var(--graphite)] [--button-bg-pressed:var(--graphite)] [--button-bg:var(--ink)] [--button-fg:var(--chalk)] focus-visible:outline-ink"
            href={DEMO_HREF}
            size="lg"
            variant="primary"
          >
            Book a demo
          </CtaLink>
          <CtaLink
            className="border-ink [--button-bg-hover:oklch(0.135_0.006_125/0.1)] [--button-fg:var(--ink)] focus-visible:outline-ink"
            href="/pricing"
            size="lg"
            variant="outline"
          >
            See pricing
          </CtaLink>
        </div>
      </div>
    </section>
  );
}
