import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  AI_TOKEN_CREDITS_PER_MONTH,
  MOST_POPULAR_PLAN,
  formatMoney,
  money,
  type AcademyPlanId,
} from "@academorix/domain";
import { cn } from "@heroui/styles";

import type { Locale } from "@/lib/i18n/locale";
import type { HomePricingSection, PricingTeaserSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { More, Section, Status } from "../../kit/base";
import { getPlanSummaries } from "../../util/pricing-data";
import type { PlanSummary, SectionProps } from "../types";
import { PlanPrice } from "./plan-price";

type Labels = HomePricingSection["labels"];

/** Latin digits in every language (the brand's rule), grouped the locale's way. */
function count(n: number, locale: Locale) {
  return new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-latn" : locale).format(n);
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
}: {
  labels: Labels;
  site: SectionProps<HomePricingSection>["site"];
  plans: { named: readonly PlanSummary[]; priced: readonly PlanSummary[] };
}) {
  const { locale } = site;
  const limit = (n: number | null) => (n === null ? labels.unlimited : count(n, locale));
  return (
    <ul className="ld-plans home-plans">
      {ACADEMY_PLAN_IDS.map((id: AcademyPlanId) => {
        const plan = ACADEMY_PLANS[id];
        const summary = plans.named.find((p) => p.id === id);
        const priced = plans.priced.find((p) => p.id === id);
        const listed = priced?.monthly ?? priced?.fromPrice ?? null;
        // The AED amount is the price book's own; the other currencies are the pricing document's.
        const table = listed ? { ...listed, AED: plan.monthlyPriceMinor } : null;
        const from = plan.priceFrom && labels.from ? labels.from : undefined;
        const featured = id === MOST_POPULAR_PLAN;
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
              <span className="ld-price">
                {from ? <span>{from}</span> : null}
                <b dir="ltr">{formatMoney(money(plan.monthlyPriceMinor, "AED"))}</b>
                <span>{labels.perMonth}</span>
              </span>
            )}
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
          </li>
        );
      })}
    </ul>
  );
}

/**
 * `homePricing` — the home's plans: the head with the way to /pricing on its far side, the four
 * plan cards, and short notes under them (safety is never capped, nothing stops mid-month, VAT).
 */
export async function HomePricing({ section, site }: SectionProps<HomePricingSection>) {
  // The page context loads the plans only for the earlier teaser types; read them here otherwise.
  // Names come in the page's language; amounts from the English pricing document, the one the
  // price book is written into (a translated copy can lag behind a price change).
  const named = site.plans.length ? site.plans : (await getPlanSummaries(site.locale)).plans;
  const priced = site.locale === "en" ? named : (await getPlanSummaries("en")).plans;
  const plans = { named, priced };
  return (
    <Section
      headAside={<More href={section.link.href}>{section.link.label}</More>}
      section={section}
      tight
    >
      <PlanCards labels={section.labels} plans={plans} site={site} />
      {section.notes?.length ? (
        <ul className="mt-6 flex flex-wrap gap-x-8 gap-y-3">
          {section.notes.map((n) => (
            <li key={n.text} className="flex items-start gap-2 text-[14px] text-muted">
              {n.icon ? <Icon className="mt-0.5 size-4 shrink-0 text-mark" name={n.icon} /> : null}
              {n.text}
            </li>
          ))}
        </ul>
      ) : null}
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
