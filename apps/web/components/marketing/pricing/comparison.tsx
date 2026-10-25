"use client";

import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { Accordion } from "@heroui/react";
import { cn } from "@heroui/styles";
import { formatPrice } from "@/lib/marketing/money";

import type {
  PricingCell,
  PricingComparisonSection,
  PricingPlan,
  PricingRegion,
} from "@/lib/marketing/content";

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { Pictogram } from "../pictogram";
import { cardCls } from "../sections/shell";
import { usePricingState } from "./controls";
import { LIMIT_KEYS, limitCell, limitRowLabel } from "./plan-limits";
import { billed, priceIn } from "./pricing-math";

/** Included / not included are always icon + word; status is teal (success), never green. */
function Cell({ cell }: { cell: PricingCell | undefined }) {
  const t = useSiteCopy().settings.labels.pricing;
  if (cell === undefined) return <span className="text-muted">—</span>;
  if (typeof cell === "object") return <span className="text-sm font-medium">{cell.text}</span>;
  if (cell === "yes") {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
        {t.included}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
      <CircleXmark aria-hidden className="size-4 shrink-0" />
      {t.notIncluded}
    </span>
  );
}

function PlanPrice({
  plan,
  currency,
  billing,
}: {
  plan: PricingPlan;
  currency: PricingRegion["currency"];
  billing: "monthly" | "annual";
}) {
  const { settings, locale } = useSiteCopy();
  const t = settings.labels.pricing;
  const p = billed(plan, billing, currency);
  if (!p) {
    return (
      <span className="text-sm text-muted tabular-nums">
        {plan.fromPrice
          ? fill(t.fromPerMonth, { price: formatPrice(priceIn(plan.fromPrice, currency), locale) })
          : t.pricedWithYou}
      </span>
    );
  }
  return (
    <span className="text-sm text-muted tabular-nums">
      <span className="font-semibold text-foreground">{formatPrice(p.perMonth, locale)}</span>{" "}
      {t.perMonth}
    </span>
  );
}

export function PricingComparison({
  section,
  plans,
  regions,
}: {
  section: PricingComparisonSection;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
}) {
  const s = usePricingState(regions);
  const { settings, locale } = useSiteCopy();
  const t = settings.labels.pricing;
  const cols = section.planIds
    .map((id) => plans.find((p) => p.id === id))
    .filter((p): p is PricingPlan => Boolean(p));
  const featuredCol = (i: number) => cols[i]?.featured === true;
  // The limits group is generated from the plans' numbers, so it follows the display currency.
  const groups = [
    ...(section.limitsTitle
      ? [
          {
            module: section.limitsTitle,
            pictogram: section.limitsPictogram,
            rows: LIMIT_KEYS.map((k) => ({
              feature: limitRowLabel(k, t),
              values: cols.map((p): PricingCell => ({
                text: limitCell(p, k, s.currency, t, locale),
              })),
            })),
          },
        ]
      : []),
    ...section.groups,
  ];

  return (
    <>
      {/* Desktop: one table, plan header sticks below the site header while scrolling. */}
      <div className={cn(cardCls, "hidden lg:block")}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">
            {fill(t.comparisonCaption, { title: section.title ?? t.planComparison })}
          </caption>
          <thead>
            <tr>
              <th
                className="sticky top-16 z-10 rounded-ss-[6px] border-b border-separator bg-surface px-5 py-4 text-start align-bottom"
                scope="col"
              >
                <span className="type-label text-muted">{t.feature}</span>
              </th>
              {cols.map((p, i) => (
                <th
                  key={p.id}
                  className={cn(
                    "sticky top-16 z-10 w-[14%] border-b border-separator bg-surface px-5 py-4 text-start align-bottom",
                    i === cols.length - 1 && "rounded-se-[6px]",
                  )}
                  scope="col"
                >
                  <span className="flex flex-col gap-1">
                    <span className="type-h3 inline-flex items-center gap-2">
                      {p.name}
                      {featuredCol(i) ? (
                        <span
                          aria-hidden
                          className="h-1 w-6 bg-mark [transform:skewX(var(--lean))]"
                        />
                      ) : null}
                    </span>
                    <PlanPrice billing={s.billing} currency={s.currency} plan={p} />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.module}>
              <tr>
                <th
                  className="border-b border-separator bg-surface-secondary/60 px-5 pt-6 pb-3 text-start"
                  colSpan={cols.length + 1}
                  scope="colgroup"
                >
                  <span className="inline-flex items-center gap-2 type-label text-foreground">
                    {g.pictogram ? (
                      <Pictogram name={g.pictogram} size={20} className="text-mark" />
                    ) : null}
                    {g.module}
                  </span>
                </th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.feature}>
                  <th
                    className="border-b border-separator px-5 py-3 text-start font-medium"
                    scope="row"
                  >
                    {r.feature}
                  </th>
                  {cols.map((p, i) => (
                    <td
                      key={p.id}
                      className={cn(
                        "border-b border-separator px-5 py-3",
                        featuredCol(i) && "bg-accent-soft/40",
                      )}
                    >
                      <Cell cell={r.values[i]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {/* Mobile and tablet: one disclosure per module; each row lists every plan. */}
      <Accordion
        allowsMultipleExpanded
        className={cn(cardCls, "px-4 lg:hidden")}
        defaultExpandedKeys={[groups[0]?.module ?? ""]}
      >
        {groups.map((g) => (
          <Accordion.Item key={g.module} id={g.module}>
            <Accordion.Heading>
              <Accordion.Trigger className="flex w-full items-center gap-3 py-4 text-start">
                {g.pictogram ? (
                  <Pictogram name={g.pictogram} size={20} className="text-mark" />
                ) : null}
                <span className="type-h3 flex-1">{g.module}</span>
                <Accordion.Indicator />
              </Accordion.Trigger>
            </Accordion.Heading>
            <Accordion.Panel>
              <Accordion.Body>
                <ul className="flex flex-col divide-y divide-separator pb-2">
                  {g.rows.map((r) => (
                    <li key={r.feature} className="flex flex-col gap-2 py-3">
                      <p className="font-medium">{r.feature}</p>
                      <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
                        {cols.map((p, i) => (
                          <div
                            key={p.id}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-(--radius) px-2 py-1 sm:flex-col sm:items-start",
                              featuredCol(i) && "bg-accent-soft/40",
                            )}
                          >
                            <dt className="text-xs text-muted">{p.name}</dt>
                            <dd>
                              <Cell cell={r.values[i]} />
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
              </Accordion.Body>
            </Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion>
    </>
  );
}
