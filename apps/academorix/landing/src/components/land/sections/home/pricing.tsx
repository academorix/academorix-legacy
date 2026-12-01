import { money } from "@academorix/domain";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  AI_TOKEN_CREDITS_PER_MONTH,
  MOST_POPULAR_PLAN,
  type AcademyPlanId,
} from "@/src/functions/marketing/plan-facts.function";
import { cn } from "@heroui/styles";

import { intlTag, type Locale } from "@/src/functions/i18n/locale.function";
import type { HomePricingSection, PricingTeaserSection } from "@/src/constants/marketing/content";

import { Eyebrow, More, Section, Status, Title } from "#components/land/kit/base";
import { getPlanSummaries } from "#components/land/util/pricing-data";
import { formatPrice } from "../pricing/format";
import { PriceLine } from "../pricing/price-line";
import type { PlanSummary, SectionProps } from "../types";
import { PlanPrice } from "./plan-price";

type Labels = HomePricingSection["labels"];

/** Latin digits in every language (the brand's rule), grouped the locale's way. */
function count(n: number, locale: Locale) {
  return new Intl.NumberFormat(intlTag(locale)).format(n);
}

/**
 * The four plans as cards: name, price per month in the visitor's currency and three allowances.
 * Prices come from the pricing document's tables (the price book in each currency); allowances
 * and the AI credits from the price book in `@academorix/domain`. Without the pricing document the
 * price is the price book's own (AED).
 */
function PlanCards({
  labels,
  site,
  plans,
  compact,
}: {
  labels: Labels;
  site: SectionProps<HomePricingSection>["site"];
  plans: { named: readonly PlanSummary[]; priced: readonly PlanSummary[] };
  /** The home's two-by-two cards: name and price only (board LandHome). */
  compact?: boolean;
}) {
  const { locale } = site;
  const limit = (n: number | null) => (n === null ? labels.unlimited : count(n, locale));
  return (
    <ul className={cn("ld-plans home-plans", compact && "hpr-plans")}>
      {ACADEMY_PLAN_IDS.map((id: AcademyPlanId) => {
        const plan = ACADEMY_PLANS[id];
        const summary = plans.named.find((p) => p.id === id);
        const priced = plans.priced.find((p) => p.id === id);
        const listed = priced?.monthly ?? priced?.fromPrice ?? null;
        // The AED amount is the price book's own; the other currencies are the pricing document's.
        const table = listed ? { ...listed, AED: plan.monthlyPriceMinor } : null;
        const from = plan.priceFrom && labels.from ? labels.from : undefined;
        const featured = !compact && id === MOST_POPULAR_PLAN;
        const ai = AI_TOKEN_CREDITS_PER_MONTH[id];
        return (
          <li key={id} className={cn("ld-plan", featured && "pick")}>
            <span className="flex items-center justify-between gap-2">
              <h3 className="ld-plan-n">{summary?.name ?? plan.name}</h3>
              {featured && labels.mostPopular ? (
                <Status kind="new">{labels.mostPopular}</Status>
              ) : null}
            </span>
            {table ? (
              <PlanPrice from={from} locale={locale} perMonth={labels.perMonth} table={table} />
            ) : (
              <PriceLine
                as="span"
                from={from}
                perMonth={labels.perMonth}
                price={formatPrice(money(plan.monthlyPriceMinor, "AED"))}
              />
            )}
            {compact ? null : (
              <dl className="ld-allow">
                <dt>{labels.athletes}</dt>
                <dd>{limit(plan.limits.athletes)}</dd>
                <dt>{labels.staff}</dt>
                <dd>{limit(plan.limits.staffLogins)}</dd>
                {labels.aiCredits ? (
                  <>
                    <dt>{labels.aiCredits}</dt>
                    <dd>{limit(ai)}</dd>
                  </>
                ) : null}
              </dl>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * `homePricing` — the home's plans (board LandHome): the head with the way to /pricing on the
 * reading-start side; on the other, the four plans as small cards (name and price from the price
 * book) with short lines under them (nothing stops mid-month, safety is never capped, add-ons).
 */
export async function HomePricing({ section, site }: SectionProps<HomePricingSection>) {
  // The page context loads the plans only for the earlier teaser types; read them here otherwise.
  // Names come in the page's language; amounts from the English pricing document, the one the
  // price book is written into (a translated copy can lag behind a price change).
  const named = site.plans.length ? site.plans : (await getPlanSummaries(site.locale)).plans;
  const priced = site.locale === "en" ? named : (await getPlanSummaries("en")).plans;
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone} tight>
      <div className="hpr-grid">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <More href={section.link.href}>{section.link.label}</More>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <PlanCards compact labels={section.labels} plans={{ named, priced }} site={site} />
          {section.notes?.length ? (
            <ul className="ld-checks">
              {section.notes.map((n) => (
                <li key={n.text}>{n.text}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

/**
 * `pricingTeaser` — the earlier teaser type (no page uses it after the 2026-11 home), drawn the
 * same way with the site's pricing labels, since it carries no words of its own for the cards:
 * athletes and staff rows, no AI row or chip, and the pricing document's footnote.
 */
export function PricingTeaser({ section, site, doc }: SectionProps<PricingTeaserSection>) {
  const t = site.settings.labels.pricing;
  return (
    <HomePricing
      doc={doc}
      section={{
        _type: "homePricing",
        _key: section._key,
        anchor: section.anchor,
        eyebrow: section.eyebrow,
        title: section.title,
        titleMark: section.titleMark,
        lede: section.lede,
        tone: section.tone,
        link: section.link,
        labels: {
          athletes: t.rowAthletes,
          staff: t.rowStaff,
          aiCredits: "",
          perMonth: t.perMonth,
          from: "",
          mostPopular: "",
          unlimited: t.unlimited,
        },
        notes: site.priceNote ? [{ text: site.priceNote }] : undefined,
      }}
      site={site}
    />
  );
}
