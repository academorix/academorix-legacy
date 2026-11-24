/**
 * The pricing pages in the 2026-11 design, canvas v43 (batch v21-4): `/pricing` (LandPricing,
 * LandPricingPhone, LandPricingCurrencies) and `/pricing/add-ons` (LandPricingAddOns). Server
 * components; the parts that follow the visitor's currency or billing period are client islands
 * (`./plan-cards`, `./hero-picker`, `./estimator`, `./comparison`, `./currencies`, `./price`).
 * Plans and regions come from the pricing document's plans section (`./plans-source`).
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import type { CSSProperties } from "react";

import type {
  PricingAddOnsSection,
  PricingBandSection,
  PricingBestPriceSection,
  PricingCurrenciesSection,
  PricingComparisonSection,
  PricingEnterpriseSection,
  PricingEstimatorSection,
  PricingFaqSection,
  PricingFoundingSection,
  PricingIncludedSection,
  PricingNextSection,
  PricingPlansSection,
} from "@/lib/marketing/content";
import { faqLd } from "@/lib/marketing/ld";

import { AiMark } from "../../brand/ai-mark";
import {
  Checks,
  Eyebrow,
  Head,
  More,
  MoreLabel,
  Picto,
  Section,
  Status,
  Title,
} from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Faq } from "../../kit/faq";
import { RelatedFor } from "../../util/related-products";
import { JsonLd } from "../../util/json-ld";
import { FOUNDING_PLAN, FoundingPricingCallout } from "../founding/pricing-callout";
import { foundingNow } from "../founding/load";
import { offerText } from "../founding/offer";
import { ShipChip } from "../land-core";
import { AddOnMoment } from "./addon-moments";
import type { SectionProps } from "../types";
import { PricingComparison } from "./comparison";
import { PricingCurrencies } from "./currencies";
import { PricingEstimator } from "./estimator";
import { PricingHero } from "./hero";
import { PlanCards, PlanSwitches } from "./plan-cards";
import { FromPrice } from "./price";
import { plansSectionOf } from "./pricing-math";
import { plansFor } from "./plans-source";

/**
 * `pricingPlans` (`#plans`) — the head with the billing and currency switches beside it, the plan
 * cards with the founding callout above the offer's plan, the free-trial band, a note.
 */
function Plans({ section, site }: SectionProps<PricingPlansSection>) {
  const id = section.anchor ?? section._key;
  const land = section.land;
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className="flex flex-col gap-10 max-md:gap-8">
        <div className="flex flex-col gap-6 min-[900px]:flex-row min-[900px]:items-end min-[900px]:justify-between min-[900px]:gap-12">
          <Head
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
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
              <Picto icon="clock" size="sm" />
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
        {section.note ? <p className="ld-fine text-muted">{section.note}</p> : null}
      </div>
    </Section>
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

/**
 * `pricingBand` — "Safety is never counted" (LandPricing v52): centred on the page's ground, no
 * stage (the page's one inverse stage is "Never blocked"): the claim, the sentence, the chips in a
 * row and the fine note.
 */
function Band({ section, site }: SectionProps<PricingBandSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec" id={id}>
      <div className="ld-wrap flex flex-col items-center gap-5 text-center">
        <div className="flex flex-wrap items-center justify-center gap-3">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <ShipChip settings={site.settings} status={section.status} />
        </div>
        <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
          {section.title}
        </Title>
        <p className="ld-lead max-w-[56ch] text-muted">{section.body}</p>
        {section.chips?.length ? (
          <ul className="flex flex-wrap justify-center gap-2">
            {section.chips.map((c) => (
              <li key={c} className="ld-chip">
                <Check aria-hidden="true" className="text-mark" />
                {c}
              </li>
            ))}
          </ul>
        ) : null}
        {section.note ? <p className="ld-small max-w-[56ch] text-muted">{section.note}</p> : null}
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

const ADD_ONS_PATH = "/pricing/add-ons";

/**
 * `pricingAddOns` — on `/pricing` (`land.href`) the teaser: the featured add-ons, each a card that
 * links to `/pricing/add-ons` with its price line and one sentence, and the link beside the head.
 * On `/pricing/add-ons` every add-on with its short facts, under the hero (no head of its own).
 * Prices are the pricing catalogue's (the document's facts); a chip where the board shows one.
 */
function AddOns({ section, site }: SectionProps<PricingAddOnsSection>) {
  const id = section.anchor ?? section._key;
  const land = section.land;
  const meta = (aid: string) => land?.items.find((m) => m.id === aid);
  const teaser = Boolean(land?.href);
  const items = teaser ? section.items.filter((a) => meta(a.id)?.featured) : section.items;
  const hasHead = Boolean(section.title);
  const Name = hasHead ? "h3" : "h2";
  return (
    <section
      aria-label={hasHead ? undefined : land?.label}
      aria-labelledby={hasHead ? `${id}-heading` : undefined}
      className={cn("ld-sec tight", section.tone === "muted" && "alt")}
      id={id}
    >
      <div className="ld-wrap">
        {hasHead ? (
          <div className="ld-head-row">
            <Head
              eyebrow={section.eyebrow}
              id={`${id}-heading`}
              lede={section.lede}
              mark={section.titleMark}
              title={section.title}
            />
            {land?.link ? <More href={land.link.href}>{land.link.label}</More> : null}
          </div>
        ) : null}
        <ul className="ld-fgrid">
          {items.map((a, index) => {
            const m = meta(a.id);
            const top = (
              <span className="flex w-full items-start justify-between gap-3">
                <Picto icon={m?.icon} pictogram={m?.icon ? undefined : a.pictogram} />
                <ShipChip settings={site.settings} status={m?.status} />
              </span>
            );
            if (teaser && land?.href) {
              return (
                <li key={a.id} className="flex">
                  {/* states: styled by `.ld-feat` as a link in land.css (hover, pressed, focus) */}
                  <Link className="ld-feat w-full no-underline" href={land.href}>
                    {top}
                    <h3 className="ld-h3">{a.name}</h3>
                    {m?.price ? <p className="ld-h4 tabular-nums">{m.price}</p> : null}
                    {m?.summary ? <p className="ld-small">{m.summary}</p> : null}
                    <MoreLabel className="sr-only">{land.link?.label}</MoreLabel>
                  </Link>
                </li>
              );
            }
            // the full catalogue (LandPricingAddOns v52): a card with its moment strip, a pictogram
            // beside the title, the same facts and a link to the add-on's own page
            const soon = m?.status === "coming";
            const how = land?.how;
            return (
              <li
                key={a.id}
                className={cn("ld-feat am-card", soon && "am-soon")}
                style={{ "--n": index } as CSSProperties}
              >
                {m?.moment ? (
                  <AddOnMoment alt={m.moment.alt} id={a.id} words={m.moment.words} />
                ) : null}
                <div className="am-body">
                  <div className="am-head">
                    <Picto icon={m?.icon} pictogram={m?.icon ? undefined : a.pictogram} />
                    {/* under the hero (no head of its own) the names are the page's next level */}
                    <Name className="ld-h3">{a.name}</Name>
                    <ShipChip settings={site.settings} status={m?.status} />
                  </div>
                  <p className="ld-small am-lede">{a.body}</p>
                  {m?.facts?.length ? (
                    <dl className="pr-facts">
                      {m.facts.map((f) => (
                        <div key={f.label} className="contents">
                          <dt>{f.label}</dt>
                          <dd>{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {m?.slug && how ? (
                    <More className="am-how" href={`${ADD_ONS_PATH}/${m.slug}`}>
                      <span aria-hidden="true">{how.label}</span>
                      <span className="sr-only">{how.aria.replace("{name}", a.name)}</span>
                    </More>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {section.note && !teaser ? <p className="ld-fine mt-6 text-muted">{section.note}</p> : null}
      </div>
    </section>
  );
}

/**
 * `pricingBestPrice` — the best-price promise (LandPricingAddOns): a dark band, the claim on the
 * start side and the example month beside it (amounts rated by the pricing catalogue).
 */
function BestPrice({ section, site }: SectionProps<PricingBestPriceSection>) {
  const id = section.anchor ?? section._key;
  const ex = section.example;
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
          <p className="ld-lead">{section.body}</p>
        </div>
        <div className="light overflow-hidden rounded-(--radius-lg) bg-surface text-foreground shadow-(--surface-shadow)">
          <div className="flex items-center justify-between gap-3 border-b border-separator px-4 py-3">
            <h3 className="ld-h4">{ex.title}</h3>
            {ex.note ? <span className="text-xs text-muted">{ex.note}</span> : null}
          </div>
          <table className="w-full text-sm">
            <tbody>
              {ex.rows.map((r) => (
                <tr key={r.label} className="border-b border-separator last:border-b-0">
                  <td className={cn("px-4 py-3", r.strong && "font-semibold")}>{r.label}</td>
                  <td
                    className={cn(
                      "px-4 py-3 text-end whitespace-nowrap tabular-nums",
                      r.strong && "font-semibold",
                    )}
                  >
                    {r.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {ex.footer ? (
            <p className="border-t border-separator bg-surface-secondary px-4 py-3 text-xs text-muted">
              {ex.footer}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** `pricingEstimator` — sliders, steppers and add-ons beside the result (a client island). */
async function Estimator({ section, doc, site }: SectionProps<PricingEstimatorSection>) {
  const plans = await plansFor(doc, site.locale);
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
async function Comparison({ section, doc, site }: SectionProps<PricingComparisonSection>) {
  const plans = await plansFor(doc, site.locale);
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
        statusWords={site.settings.land.status}
      />
      {section.note ? <p className="ld-fine mt-6 text-muted">{section.note}</p> : null}
    </Section>
  );
}

/** `pricingCurrencies` — every plan in every currency, the visitor's marked (a client island). */
async function Currencies({ section, doc, site }: SectionProps<PricingCurrenciesSection>) {
  const plans = await plansFor(doc, site.locale);
  if (!plans) return null;
  return (
    <Section section={section} tight tone={section.tone}>
      <PricingCurrencies
        plans={plans.plans}
        regions={plans.regions}
        section={section}
        words={plans.land?.currency}
      />
    </Section>
  );
}

/**
 * `pricingFounding` (`#founding-offer`) — the founding offer: words, points and actions on the
 * start side, the offer's plan card beside them, its large figure the free months (the offer
 * charges nothing during them). The founding `{tokens}` are filled from the offer's live terms
 * (`foundingNow`). Drawn only while the offer is open (places remain; there is no closing date).
 */
async function Founding({ section, site }: SectionProps<PricingFoundingSection>) {
  const now = await foundingNow(site.locale);
  if (!now || now.state !== "open") return null;
  const id = section.anchor ?? section._key;
  const card = section.card;
  const t = (s: string) => offerText(s, now.values);
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className="grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex flex-col items-start gap-4">
          <Head
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            lede={section.body ? t(section.body) : undefined}
            mark={section.titleMark ? t(section.titleMark) : undefined}
            title={t(section.title)}
          />
          {section.points?.length ? <Checks items={section.points.map(t)} /> : null}
          <Actions>
            <Cta href={section.apply.href} variant="outline">
              {section.apply.label}
            </Cta>
            {section.terms ? <More href={section.terms.href}>{section.terms.label}</More> : null}
          </Actions>
        </div>
        <div className="ld-plan pick gap-3! p-7! max-md:p-5!">
          <div className="flex items-center justify-between gap-3">
            <p className="ld-plan-n">{card.plan}</p>
            <Status kind="new">{card.chip}</Status>
          </div>
          {/* The free months, not a price: words of the page's language, so no left-to-right isolate. */}
          <p className="ld-price">
            <b className="ld-price-fig">{t(card.price)}</b>
            <span className="ld-price-w">{t(card.perMonth)}</span>
          </p>
          <p className="ld-fine text-muted">{t(card.note)}</p>
          <dl className="ld-allow">
            {card.rows.map((r) => (
              <div key={r.label} className="contents">
                <dt>{r.label}</dt>
                <dd>{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Section>
  );
}

/**
 * `pricingFaq` (`#questions`) — the head and a line on the start side, the questions beside it,
 * the first open (FAQPage JSON-LD when asked).
 */
function PricingFaq({ section }: SectionProps<PricingFaqSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className="grid items-start gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <Head
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <Faq group={`${id}-faq`} items={section.items} openFirst />
      </div>
      {section.structuredData ? <JsonLd data={faqLd(section.items)} /> : null}
    </Section>
  );
}

/** `pricingNext` — the previous / next cards of the Pricing group, above the closing band. */
function Next({ section, site }: SectionProps<PricingNextSection>) {
  return <RelatedFor id={section.anchor ?? section._key} locale={site.locale} path="/pricing" />;
}

export const PRICING_SECTIONS = {
  pricingHero: PricingHero,
  pricingPlans: Plans,
  pricingIncluded: Included,
  pricingBand: Band,
  pricingEnterprise: Enterprise,
  pricingAddOns: AddOns,
  pricingBestPrice: BestPrice,
  pricingEstimator: Estimator,
  pricingComparison: Comparison,
  pricingCurrencies: Currencies,
  pricingFounding: Founding,
  pricingFaq: PricingFaq,
  pricingNext: Next,
};
