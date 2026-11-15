/**
 * The pricing page in the 2026-11 design (LandPricing, LandPricingAddOns, LandPricingPhone boards).
 * Server components; the parts that follow the visitor's currency or billing period are client
 * islands (`./plan-cards`, `./estimator`, `./comparison`, `./price`).
 */
import { Check, ChevronDown, Clock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  PricingAddOnsSection,
  PricingBandSection,
  PricingCurrenciesSection,
  PricingComparisonSection,
  PricingEnterpriseSection,
  PricingEstimatorSection,
  PricingIncludedSection,
  PricingPlansSection,
} from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { Bars, Checks, Eyebrow, More, Picto, Section, Slab, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { FOUNDING_PLAN, FoundingPricingCallout } from "../founding/pricing-callout";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";
import { PricingComparison } from "./comparison";
import { PricingCurrencies } from "./currencies";
import { PricingEstimator } from "./estimator";
import { PlanCards, PlanSwitches } from "./plan-cards";
import { FromPrice } from "./price";
import { plansSectionOf } from "./pricing-math";

/**
 * `pricingPlans` — the page head (h1 when `isPageHeading`), the billing and currency switches,
 * the plan cards with the founding callout, the free-trial band with the assurances, the VAT note.
 */
function Plans({ section, site }: SectionProps<PricingPlansSection>) {
  const id = section.anchor ?? section._key;
  const Heading = section.isPageHeading ? "h1" : "h2";
  const land = section.land;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero pb-12!" id={id}>
      <Slab className="w-[40%]!" tone="soft" />
      <Bars className="abs end-24 top-14 max-[899px]:hidden" />
      <div className="ld-wrap flex flex-col gap-12 max-md:gap-8">
        <div className="flex flex-col gap-8 min-[900px]:flex-row min-[900px]:items-end min-[900px]:justify-between">
          <div className="flex max-w-[720px] flex-col items-start gap-5">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as={Heading} id={`${id}-heading`} mark={section.titleMark} size="display">
              {section.title ?? ""}
            </Title>
            {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          </div>
          <PlanSwitches
            annualMonthsCharged={section.annualMonthsCharged}
            currency={land?.currency}
            note={land?.headNote}
            regions={section.regions}
          />
        </div>
        {land ? (
          <PlanCards
            callout={<FoundingPricingCallout className="rounded-b-none" locale={site.locale} />}
            calloutPlan={FOUNDING_PLAN}
            land={land}
            section={section}
          />
        ) : null}
        {section.trialBand ? (
          <div className="flex flex-col gap-5 rounded-(--radius-lg) bg-surface p-5 shadow-(--surface-shadow) min-[1100px]:flex-row min-[1100px]:items-center min-[1100px]:justify-between md:px-6">
            <div className="flex items-start gap-3">
              <Picto size="sm">
                <Clock />
              </Picto>
              <div className="flex flex-col gap-1">
                <p className="ld-h4 font-semibold">{section.trialBand.title}</p>
                <p className="ld-small text-muted">{section.trialBand.body}</p>
              </div>
            </div>
            {section.assurances?.length ? (
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm min-[1100px]:max-w-[660px] min-[1100px]:justify-end max-md:flex-col">
                {section.assurances.map((a) => (
                  <li key={a} className="inline-flex items-center gap-1.5">
                    <Check aria-hidden="true" className="size-4 shrink-0 text-mark" />
                    {a}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {section.note ? (
          <p className="ld-fine -mt-6 text-muted max-md:-mt-2">{section.note}</p>
        ) : null}
      </div>
    </section>
  );
}

/** `pricingIncluded` — what every plan includes, four to a row, and a line for the rest. */
function Included({ section, site }: SectionProps<PricingIncludedSection>) {
  return (
    <Section section={section} tight>
      <ul className="ld-fgrid c4 max-md:gap-2!">
        {section.items.map((f) => (
          <li
            key={f.title}
            className="ld-feat max-md:flex-row max-md:items-center max-md:gap-3 max-md:px-4! max-md:py-3!"
          >
            <span className="flex items-start justify-between gap-3 md:w-full max-md:contents">
              {f.ai ? (
                <Picto>
                  <AiMark className="size-6" />
                </Picto>
              ) : (
                <Picto icon={f.icon} />
              )}
              <ShipChip className="max-md:order-last" settings={site.settings} status={f.status} />
            </span>
            <h3 className="ld-h3 max-md:flex-1 max-md:text-base!">{f.title}</h3>
            <p className="ld-small max-md:hidden">{f.body}</p>
          </li>
        ))}
      </ul>
      {section.note ? <p className="ld-fine mt-6 text-muted">{section.note}</p> : null}
    </Section>
  );
}

/** `pricingBand` — a dark band: the claim on the start side, the sentence and chips beside it. */
function Band({ section, site }: SectionProps<PricingBandSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec tight dark ld-band" id={id}>
      <div className="ld-wrap grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col items-start gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <ShipChip settings={site.settings} status={section.status} />
          </div>
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
        </div>
        <div className="flex flex-col gap-5">
          <p className="ld-lead">{section.body}</p>
          {section.chips?.length ? (
            <ul className="flex flex-wrap gap-2">
              {section.chips.map((c) => (
                <li key={c} className="ld-chip">
                  <Check aria-hidden="true" className="text-mark" />
                  {c}
                </li>
              ))}
            </ul>
          ) : null}
          {section.note ? <p className="ld-small text-muted">{section.note}</p> : null}
        </div>
      </div>
    </section>
  );
}

/** `pricingEnterprise` — the words and points on the start side, the plan's card beside them. */
function Enterprise({ section, doc }: SectionProps<PricingEnterpriseSection>) {
  const id = section.anchor ?? section._key;
  const plans = plansSectionOf(doc);
  const card = section.card;
  const plan = card ? plans?.plans.find((p) => p.id === card.id) : undefined;
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div
        className={cn(
          "grid items-center gap-(--ld-col-gap)",
          plan && card && "min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
        )}
      >
        <div className="flex flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          <Checks items={section.points} />
          {!card ? (
            <Cta href={section.cta.href} variant="outline">
              {section.cta.label}
            </Cta>
          ) : null}
        </div>
        {plan && card && plans ? (
          <div className="ld-plan gap-4! p-8! max-md:p-5!">
            <p className="ld-plan-n">{plan.name}</p>
            <FromPrice
              from={card.from}
              perMonth={card.perMonth}
              plan={plan}
              regions={plans.regions}
            />
            <p className="ld-small text-muted">{card.note}</p>
            <Actions>
              <Cta href={section.cta.href} variant="outline">
                {section.cta.label}
              </Cta>
              {card.link ? <More href={card.link.href}>{card.link.label}</More> : null}
            </Actions>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

/**
 * `pricingAddOns` — the add-on cards: icon, status, name, one sentence and short facts. The first
 * (`featured`) show; the rest open under "See every add-on". Never a price for an add-on that is not
 * on sale (the document's facts come from the pricing catalogue).
 */
function AddOns({ section, site }: SectionProps<PricingAddOnsSection>) {
  const land = section.land;
  const meta = (id: string) => land?.items.find((m) => m.id === id);
  const featured = land ? section.items.filter((a) => meta(a.id)?.featured) : section.items;
  const rest = land ? section.items.filter((a) => !meta(a.id)?.featured) : [];
  const card = (a: PricingAddOnsSection["items"][number]) => {
    const m = meta(a.id);
    return (
      <li key={a.id} className="ld-feat">
        <span className="flex w-full items-start justify-between gap-3">
          <Picto icon={m?.icon} pictogram={m?.icon ? undefined : a.pictogram} />
          <ShipChip settings={site.settings} status={m?.status} />
        </span>
        <h3 className="ld-h3">{a.name}</h3>
        <p className="ld-small">{a.body}</p>
        {m?.facts?.length ? (
          <dl className="ld-allow mt-auto w-full border-t border-separator pt-3 text-[13px]! [&_dd]:font-medium! [&_dd]:text-end">
            {m.facts.map((f) => (
              <div key={f.label} className="contents">
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </li>
    );
  };
  return (
    <Section
      headAside={land?.link ? <More href={land.link.href}>{land.link.label}</More> : null}
      section={section}
      tight
    >
      <ul className="ld-fgrid">{featured.map(card)}</ul>
      {rest.length ? (
        <details className="group mt-6">
          <summary className="ld-more w-fit list-none rounded-(--radius) py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
            {land?.more}
            <ChevronDown
              aria-hidden="true"
              className="transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="ld-fgrid mt-4">{rest.map(card)}</ul>
        </details>
      ) : null}
      {section.note ? (
        <p className="ld-fine mt-6 flex flex-wrap items-center gap-2 text-muted">
          <Status kind="coming">{site.settings.land.status.coming}</Status>
          {section.note}
        </p>
      ) : null}
    </Section>
  );
}

/** `pricingEstimator` — sliders and steppers beside the result (a client island). */
function Estimator({ section, doc }: SectionProps<PricingEstimatorSection>) {
  const plans = plansSectionOf(doc);
  if (!plans) return null;
  return (
    <Section section={section} tone={section.tone ?? "muted"}>
      <PricingEstimator
        annualMonthsCharged={plans.annualMonthsCharged}
        plans={plans.plans}
        regions={plans.regions}
        section={section}
      />
    </Section>
  );
}

/** `pricingComparison` — every plan side by side: a table on wide screens, groups on phones. */
function Comparison({ section, doc }: SectionProps<PricingComparisonSection>) {
  const plans = plansSectionOf(doc);
  if (!plans) return null;
  return (
    <Section
      className="overflow-visible"
      head={false}
      id={section.anchor ?? section._key}
      tone={section.tone}
    >
      <PricingComparison
        annualMonthsCharged={plans.annualMonthsCharged}
        plans={plans.plans}
        regions={plans.regions}
        section={section}
      />
      {section.note ? <p className="ld-fine mt-6 text-muted">{section.note}</p> : null}
    </Section>
  );
}

/** `pricingCurrencies` — every plan in every currency, the visitor's marked (a client island). */
function Currencies({ section, doc }: SectionProps<PricingCurrenciesSection>) {
  const plans = plansSectionOf(doc);
  if (!plans) return null;
  return (
    <Section section={section} tight tone={section.tone ?? "muted"}>
      <PricingCurrencies
        plans={plans.plans}
        regions={plans.regions}
        section={section}
        words={plans.land?.currency}
      />
    </Section>
  );
}

export const PRICING_SECTIONS = {
  pricingPlans: Plans,
  pricingIncluded: Included,
  pricingBand: Band,
  pricingEnterprise: Enterprise,
  pricingAddOns: AddOns,
  pricingEstimator: Estimator,
  pricingComparison: Comparison,
  pricingCurrencies: Currencies,
};
