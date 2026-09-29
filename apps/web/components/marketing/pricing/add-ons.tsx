"use client";

import { formatMoney } from "@academorix/domain";
import { cn } from "@heroui/styles";

import type { PricingAddOnsSection, PricingRegion } from "@/lib/marketing/content";

import { useSiteCopy } from "../../site/site-copy";
import { Badge } from "../badge";
import { Pictogram } from "../pictogram";
import { cardCls } from "../sections/shell";
import { usePricingState } from "./controls";
import { priceIn } from "./pricing-math";

export function PricingAddOns({
  section,
  regions,
}: {
  section: PricingAddOnsSection;
  regions: readonly PricingRegion[];
}) {
  const s = usePricingState(regions[0]?.currency ?? "AED");
  const t = useSiteCopy().settings.labels.pricing;
  const region = regions.find((r) => r.currency === s.currency) ?? regions[0];
  return (
    <>
      <ul className="grid gap-4 md:grid-cols-3">
        {section.items.map((a) => (
          <li key={a.id} className={cn(cardCls, "flex flex-col gap-4 p-6")}>
            <div className="flex items-start justify-between gap-3">
              {a.pictogram ? (
                <Pictogram className="text-mark" name={a.pictogram} size={32} />
              ) : null}
              {a.badge ? <Badge tone="soon">{a.badge}</Badge> : null}
            </div>
            <h3 className="type-h3">{a.name}</h3>
            <p className="type-body text-muted">{a.body}</p>
            <p className="mt-auto border-t border-separator pt-4 text-sm tabular-nums">
              {a.price ? (
                <>
                  <span className="type-data text-lg font-semibold">
                    {formatMoney(priceIn(a.price, s.currency))}
                  </span>{" "}
                  <span className="text-muted">{a.unit}</span>
                </>
              ) : (
                <span className="text-muted">{t.notPricedYet}</span>
              )}
            </p>
          </li>
        ))}
      </ul>
      <p className="type-caption mt-3 text-muted">
        {region?.taxNote} {section.note}
      </p>
    </>
  );
}
