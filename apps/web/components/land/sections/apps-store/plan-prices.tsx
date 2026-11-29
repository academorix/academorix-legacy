"use client";

/**
 * The plan switch of the store's add-on shelf (ACA-2603): a segmented control (four plans, all
 * visible, one choice, the prices change at once: docs/standards/ui.md "Choosing a value"; HeroUI Pro
 * `Segment`, as the pricing page's billing switch). Every plan's list was drawn on the server and
 * comes in as nodes; this only shows the chosen one, so the shelf is complete without script (the
 * first plan's list shows). Instant, no motion.
 */
import { Segment } from "@heroui-pro/react/segment";
import { useState, type ReactNode } from "react";

export function PlanPrices({
  label,
  plans,
  initial,
  panels,
}: {
  /** The switch's name: "Prices for". */
  label: string;
  plans: readonly { key: string; name: string }[];
  initial: string;
  /** One list per plan, with the line that names the plan ("Prices on Pro"). */
  panels: readonly { key: string; note: string; node: ReactNode }[];
}) {
  const [chosen, setChosen] = useState(initial);
  return (
    <div className="flex flex-col gap-3">
      <Segment
        aria-label={label}
        className="self-start"
        selectedKey={chosen}
        size="sm"
        onSelectionChange={(key) => {
          if (typeof key === "string") setChosen(key);
        }}
      >
        {plans.map((p) => (
          <Segment.Item key={p.key} className="w-auto" id={p.key}>
            {p.name}
          </Segment.Item>
        ))}
      </Segment>
      <div aria-live="polite">
        {panels.map((p) => (
          <div key={p.key} className="flex flex-col gap-2" hidden={p.key !== chosen}>
            <p className="text-muted">{p.note}</p>
            {p.node}
          </div>
        ))}
      </div>
    </div>
  );
}
