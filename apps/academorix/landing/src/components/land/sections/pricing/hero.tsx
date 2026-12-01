/**
 * `pricingHero` — each pricing page's own hero (canvas v43: LandPricing, LandPricingAddOns). The
 * words on the reading-start side (breadcrumb, eyebrow, the h1 with its marked words, the lead,
 * the actions and small chips) and the page's own subject beside them: on `/pricing` the plan
 * picker with the bill preview (`picker`, a client island priced from the page's plans), on
 * `/pricing/add-ons` the Apps shelf (`shot`, a captured screen in its tray). `toast` is the one
 * element lifted in front of it. Light, no slanted lime panel; "Start free trial" is never lime
 * (an action without `variant: "primary"` is the flat secondary button).
 */
import { Check, ChevronRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";

import type { Cta as CtaRef, PricingHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow, More, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { Lift } from "#components/land/kit/frames";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";
import { HeroPicker } from "./hero-picker";
import { plansFor } from "./plans-source";

/** A document action as a button: lime only when the document says `primary`. */
const variantOf = (c: CtaRef) =>
  c.variant === "primary" ? "primary" : c.variant === "tertiary" ? "ghost" : "secondary";

/** The note lifted in front of the picture: a lime tick, its title and one line. */
function Toast({ title, body, className }: { title: string; body: string; className?: string }) {
  return (
    <Lift className={cn("pr-toast", className)}>
      <span aria-hidden="true" className="pr-toast-tick">
        <Check />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="text-[13px] font-semibold">{title}</b>
        <span className="text-[12.5px] text-muted">{body}</span>
      </span>
    </Lift>
  );
}

export async function PricingHero({ section, doc, site }: SectionProps<PricingHeroSection>) {
  const id = section.anchor ?? section._key;
  const plans = section.picker ? await plansFor(doc, site.locale) : undefined;
  const crumbs = section.breadcrumb ?? [];
  return (
    <section aria-labelledby={`${id}-heading`} className="pr-hero" id={id}>
      <div className="ld-wrap pr-hero-grid">
        <div className="pr-hero-t">
          {crumbs.length ? (
            <nav aria-label={section.breadcrumbLabel}>
              <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                {crumbs.map((c, i) => (
                  <li key={c.label} className="inline-flex items-center gap-1.5">
                    {i > 0 ? (
                      // rtl-physical: mirrored with rtl:-scale-x-100
                      <ChevronRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
                    ) : null}
                    {c.href && i < crumbs.length - 1 ? (
                      <Link
                        className="rounded-(--radius-mark) transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        href={c.href}
                      >
                        {c.label}
                      </Link>
                    ) : (
                      <span aria-current="page">{c.label}</span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title
            as="h1"
            className="pr-hero-h1"
            id={`${id}-heading`}
            mark={section.titleMark}
            size="display"
          >
            {section.title}
          </Title>
          <p className="ld-lead max-w-[46ch] text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <Actions>
              {section.ctas.map((c) =>
                c.variant === "tertiary" ? (
                  <More key={c.href} href={c.href}>
                    {c.label}
                  </More>
                ) : (
                  <Cta key={c.href} href={c.href} size="lg" variant={variantOf(c)}>
                    {c.label}
                  </Cta>
                ),
              )}
            </Actions>
          ) : null}
          {section.chips?.length ? (
            <ul aria-label={section.chipsLabel} className="flex flex-wrap items-center gap-2">
              {section.chips.map((c) => (
                <li key={c} className="ld-chip">
                  {section.picker ? <Check aria-hidden="true" /> : null}
                  {c}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className={cn("pr-hero-scene", section.picker ? "is-picker" : "is-shot")}>
          {section.picker && plans ? (
            <HeroPicker
              annualMonthsCharged={plans.annualMonthsCharged}
              picker={section.picker}
              plans={plans.plans}
              regions={plans.regions}
            />
          ) : null}
          {section.shot ? (
            <Shot
              caption={false}
              className="pr-hero-shot"
              priority
              shot={section.shot}
              sizes="(max-width: 899px) 92vw, 664px"
              words={site.settings.land.status}
            />
          ) : null}
          {section.toast ? (
            <Toast
              body={section.toast.body}
              className={section.picker ? "pr-toast-picker" : "pr-toast-shot"}
              title={section.toast.title}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
