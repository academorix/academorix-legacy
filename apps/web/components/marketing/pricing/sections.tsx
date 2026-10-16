/**
 * `_type → component` map for the pricing sections. Server components: each resolves the
 * page-level data it references (plans, regions, add-ons) from the document and hands plain
 * props to a client island. Currency and billing are shared between the islands.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  PricingAddOnsSection,
  PricingComparisonSection,
  PricingEnterpriseSection,
  PricingEstimatorSection,
  PricingFoundingSection,
  PricingPlansSection,
  PricingSection,
} from "@/lib/marketing/content";

import { CtaLink } from "../cta-link";
import { Display, Eyebrow } from "../display";
import { Pictogram } from "../pictogram";
import { PricingCards, PricingSwitches } from "../pricing-cards";
import { MarkedTitle, SectionShell } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SpeedBar } from "../speed-bar";
import { PricingAddOns } from "./add-ons";
import { PricingComparison } from "./comparison";
import { PricingEstimator } from "./estimator";
import { plansSectionOf } from "./pricing-math";

/** The page head: title (h1 when `isPageHeading`), billing + currency switches, plan cards. */
function Plans({ section }: SectionProps<PricingPlansSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "relative scroll-mt-20 px-4 pt-14 pb-16 sm:px-6 md:pt-20 md:pb-[72px] lg:px-10",
        section.tone === "night" && "dark bg-background text-foreground",
        section.tone === "muted" && "bg-surface-secondary/60",
      )}
      id={id}
    >
      {/* Brand tick rows behind the page head, fading out before the plan cards. */}
      <div
        aria-hidden
        className="brand-pattern-tick-rows brand-pattern-fade-down pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60"
      />
      <div className="relative mx-auto flex max-w-7xl flex-col gap-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <header className="flex max-w-3xl flex-col gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <div className="flex gap-4">
              <SpeedBar className="w-2.5 sm:w-3.5" />
              <Display
                as={section.isPageHeading ? "h1" : "h2"}
                id={headingId}
                size={section.isPageHeading ? "xl" : "md"}
              >
                <MarkedTitle mark={section.titleMark} title={section.title ?? ""} />
              </Display>
            </div>
            {section.lede ? (
              <p className="type-body-lg max-w-[60ch] text-muted">{section.lede}</p>
            ) : null}
          </header>
          <PricingSwitches
            annualMonthsCharged={section.annualMonthsCharged}
            regions={section.regions}
          />
        </div>
        <PricingCards
          assurances={section.assurances}
          note={section.note}
          plans={section.plans}
          regions={section.regions}
          trialBand={section.trialBand}
        />
      </div>
    </section>
  );
}

function Estimator({ section, doc }: SectionProps<PricingEstimatorSection>) {
  const plans = plansSectionOf(doc);
  if (!plans) return null;
  return (
    <SectionShell section={section}>
      <PricingEstimator plans={plans.plans} regions={plans.regions} section={section} />
    </SectionShell>
  );
}

function Comparison({ section, doc }: SectionProps<PricingComparisonSection>) {
  const plans = plansSectionOf(doc);
  if (!plans) return null;
  return (
    // `overflow-visible` so the table's plan header can stick while the page scrolls.
    <SectionShell className="overflow-visible" section={section}>
      <PricingComparison plans={plans.plans} regions={plans.regions} section={section} />
      {section.note ? <p className="type-caption mt-3 text-muted">{section.note}</p> : null}
    </SectionShell>
  );
}

function AddOns({ section, doc }: SectionProps<PricingAddOnsSection>) {
  const regions = plansSectionOf(doc)?.regions ?? [];
  return (
    <SectionShell section={section}>
      <PricingAddOns regions={regions} section={section} />
    </SectionShell>
  );
}

/**
 * Schools & enterprise band, and the Founding Academy offer (the same band plus its terms).
 * Secondary action: the page's volt action is the popular plan's CTA.
 */
function Band({ section }: SectionProps<PricingEnterpriseSection | PricingFoundingSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-20 px-4 py-16 sm:px-6 md:py-[72px] lg:px-10"
      id={id}
    >
      <div className="mx-auto grid max-w-7xl gap-8 rounded-[6px] bg-surface-secondary p-8 shadow-(--surface-shadow) md:p-12 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div className="flex flex-col gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Display id={`${id}-heading`}>
            <MarkedTitle mark={section.titleMark} title={section.title} />
          </Display>
          <p className="type-body-lg max-w-[56ch] text-muted">{section.body}</p>
          {"terms" in section ? (
            <ul className="type-caption flex max-w-[56ch] list-disc flex-col gap-1 ps-4 text-muted">
              {section.terms.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          ) : null}
          <CtaLink
            className="mt-2 self-start"
            href={section.cta.href}
            size="lg"
            variant="secondary"
          >
            {section.cta.label}
          </CtaLink>
        </div>
        <div className="flex flex-col gap-5">
          {section.pictogram ? (
            <Pictogram className="text-mark" name={section.pictogram} size={48} />
          ) : null}
          <ul className="flex flex-col gap-3">
            {section.points.map((p) => (
              <li key={p} className="flex gap-2.5">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" />
                <span className="type-body">{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export const PRICING_SECTIONS: SectionRenderers<PricingSection> = {
  pricingPlans: Plans,
  pricingEstimator: Estimator,
  pricingComparison: Comparison,
  pricingAddOns: AddOns,
  pricingEnterprise: Band,
  pricingFounding: Band,
};
