"use client";

/**
 * Every plan side by side. Wide screens: one table whose plan row sticks under the site header,
 * the featured plan's column tinted, each plan's action at the foot. Phones and small tablets: one
 * disclosure per group (native `<details>`, the first open), each row listing the plans in a grid.
 * The first group is each plan's price in the visitor's currency and billing period; the others are
 * the document's rows (numbers there come from the price list, see the pricing document).
 */
import { isAcademyPlanId, PLAN_CATALOGUE } from "@academorix/domain";
import { ChevronDown, CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  PricingCell,
  PricingComparisonSection,
  PricingPlan,
  PricingRegion,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Head } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { useSiteCopy } from "../../util/site-copy";
import { formatPrice } from "./format";
import { BillingSwitch } from "./controls";
import { billed, priceIn } from "./pricing-math";
import { usePricing } from "./state";

interface Group {
  module: string;
  rows: { feature: string; values: PricingCell[] }[];
}

function Cell({ cell }: { cell: PricingCell | undefined }) {
  const t = useSiteCopy().settings.labels.pricing;
  if (cell === undefined) return null;
  if (typeof cell === "object") return <span className="tabular-nums">{cell.text}</span>;
  if (cell === "yes") {
    return (
      <span className="ld-yes">
        <CircleCheck aria-hidden="true" />
        {t.included}
      </span>
    );
  }
  return (
    <span className="ld-no">
      <CircleXmark aria-hidden="true" />
      {t.notIncluded}
    </span>
  );
}

/** The price group's rows, in the visitor's currency and billing period. */
function priceRows(
  section: PricingComparisonSection,
  cols: readonly PricingPlan[],
  currency: PricingRegion["currency"],
  fromWord: string,
): Group | null {
  const g = section.priceGroup;
  if (!g) return null;
  const text = (s: string): PricingCell => ({ text: s });
  return {
    module: g.title,
    rows: [
      {
        feature: g.monthly,
        values: cols.map((p) => {
          const m = billed(p, "monthly", currency);
          if (m) return text(formatPrice(m.perMonth));
          return text(
            p.fromPrice
              ? fill(fromWord, { price: formatPrice(priceIn(p.fromPrice, currency)) })
              : g.agreed,
          );
        }),
      },
      {
        feature: g.yearly,
        values: cols.map((p) => {
          const y = billed(p, "annual", currency);
          return text(y?.year ? formatPrice(y.perMonth) : g.agreed);
        }),
      },
      {
        feature: g.term,
        values: cols.map((p) => {
          const months = isAcademyPlanId(p.id) ? PLAN_CATALOGUE[p.id].minimumTermMonths : 1;
          return text(months > 1 ? fill(g.termMonths, { count: months }) : g.termMonthly);
        }),
      },
    ],
  };
}

export function PricingComparison({
  section,
  plans,
  regions,
  annualMonthsCharged,
}: {
  section: PricingComparisonSection;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
  annualMonthsCharged: number;
}) {
  const s = usePricing(regions);
  const t = useSiteCopy().settings.labels.pricing;
  const id = section.anchor ?? section._key;
  const cols = section.planIds
    .map((pid) => plans.find((p) => p.id === pid))
    .filter((p): p is PricingPlan => Boolean(p));
  const price = priceRows(section, cols, s.currency, t.fromPerMonth);
  const groups: Group[] = [...(price ? [price] : []), ...section.groups];
  const pick = (i: number) => cols[i]?.featured === true;
  const caption = section.priceGroup
    ? fill(section.priceGroup.caption, { currency: s.region?.label ?? s.currency })
    : null;

  return (
    <>
      <div className="ld-head-row">
        <Head
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <BillingSwitch
          annualMonthsCharged={annualMonthsCharged}
          billing={s.billing}
          onChange={s.setBilling}
        />
      </div>

      {/* Wide screens: one table. */}
      <div className="max-[899px]:hidden">
        <table aria-labelledby={`${id}-heading`} className="ld-compare table-fixed">
          <colgroup>
            <col className="w-[30%]" />
            {cols.map((p) => (
              <col key={p.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="sticky top-(--ld-header-h) z-10 bg-background" scope="col">
                {caption ? (
                  <span className="ld-fine font-sans! text-[13px]! font-medium! normal-case! not-italic text-muted">
                    {caption}
                  </span>
                ) : null}
              </th>
              {cols.map((p, i) => (
                <th
                  key={p.id}
                  className={cn(
                    "sticky top-(--ld-header-h) z-10 bg-background",
                    pick(i) && "border-t-2 border-t-mark bg-surface-secondary",
                  )}
                  scope="col"
                >
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.module}>
              <tr className="ld-grp">
                <th colSpan={cols.length + 1} scope="colgroup">
                  {g.module}
                </th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.feature}>
                  <th scope="row">{r.feature}</th>
                  {cols.map((p, i) => (
                    <td key={p.id} className={cn(pick(i) && "bg-surface-secondary")}>
                      <Cell cell={r.values[i]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
          <tbody>
            <tr>
              <td />
              {cols.map((p, i) => (
                <td key={p.id} className={cn(pick(i) && "bg-surface-secondary")}>
                  <Cta href={p.cta.href} size="sm" variant="outline">
                    {p.cta.label}
                    <span className="sr-only">{fill(t.planCta, { plan: p.name })}</span>
                  </Cta>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Phones and small tablets: one disclosure per group. */}
      <div className="flex flex-col border-t border-separator min-[900px]:hidden">
        {caption ? <p className="ld-fine py-3 text-muted">{caption}</p> : null}
        {groups.map((g, gi) => (
          <details key={g.module} className="group border-b border-separator" open={gi === 0}>
            <summary className="ld-faq-q">
              <span>{g.module}</span>
              <ChevronDown aria-hidden="true" />
            </summary>
            <div className="flex flex-col pb-4">
              <div
                aria-hidden="true"
                className="grid gap-2 pb-2 text-xs font-semibold"
                style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}
              >
                {cols.map((p, i) => (
                  <span key={p.id} className={cn("truncate", pick(i) && "text-mark")}>
                    {p.name}
                  </span>
                ))}
              </div>
              {g.rows.map((r) => (
                <div
                  key={r.feature}
                  className="flex flex-col gap-1.5 border-t border-separator py-3"
                >
                  <p className="text-sm text-muted">{r.feature}</p>
                  <dl
                    className="grid gap-2 text-[13px] font-semibold [&_.ld-no]:text-[12px] [&_.ld-yes]:text-[12px] [&_.ld-yes]:justify-start [&_.ld-no]:justify-start [&_.ld-yes]:whitespace-normal [&_.ld-no]:whitespace-normal"
                    style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}
                  >
                    {cols.map((p, i) => (
                      <div key={p.id} className="min-w-0 break-words">
                        <dt className="sr-only">{p.name}</dt>
                        <dd>
                          <Cell cell={r.values[i]} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
