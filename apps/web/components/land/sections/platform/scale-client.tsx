"use client";

/**
 * The organisation picture of the scale story (docs/standards/ui.md 5g.2 "Scale story"; board
 * LandModuleBranchesP1): the branch cards are a choice (a React Aria radio group) and the roll-up bar
 * under them is its first option. Choosing a branch narrows the roll-up to that branch (its name and
 * its three figures) and lights its connector bar; choosing the roll-up brings back the totals. The
 * chosen card is tinted, ringed and ticked, so colour is never the only signal.
 *
 * Everything shown is formatted on the server (`./stack`): this part only picks which figures the bar
 * shows. Its state is the example picture's (`useExampleState`): back to the totals after 20 s
 * untouched; it starts nothing on mount. LOCAL STATE ONLY: nothing is fetched, saved or sent.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { Radio, RadioGroup } from "react-aria-components";

import { useExampleState } from "../../kit/example-picture";

/** One branch as drawn: its name, place and three figures, already formatted. */
export interface ScaleBranchView {
  id: string;
  name: string;
  place: string;
  figures: readonly [string, string, string];
}

export const ALL = "all";

export function ScaleTree({
  label,
  branches,
  figureLabels,
  allLabel,
  totals,
}: {
  /** The group's accessible name (the sample note). */
  label: string;
  branches: readonly ScaleBranchView[];
  /** "Athletes", "Attendance", "Collected". */
  figureLabels: readonly [string, string, string];
  /** "All branches". */
  allLabel: string;
  /** The roll-up's figures for every branch: per currency, never converted. */
  totals: readonly [string, string, string];
}) {
  const [value, setValue] = useExampleState<string>(ALL);
  const chosen = branches.find((b) => b.id === value);
  const shown = chosen ? chosen.figures : totals;
  return (
    <RadioGroup
      aria-label={label}
      className="pf-org-choice"
      data-chosen={chosen ? chosen.id : ALL}
      value={value}
      onChange={setValue}
    >
      <span aria-hidden="true" className="pf-org-links">
        {branches.map((b) => (
          <i key={b.id} className={cn(b.id === value && "on")} />
        ))}
      </span>
      <span className="pf-org-branches">
        {branches.map((b) => (
          <Radio
            key={b.id}
            className={({ isSelected }) => cn("ld-ex-opt pf-org-branch", isSelected && "on") ?? ""}
            value={b.id}
          >
            <span className="pf-org-bh">
              <b>{b.name}</b>
              <Check aria-hidden="true" className="pf-org-tick" />
            </span>
            <span className="pf-cap">{b.place}</span>
            <span className="pf-org-figs">
              {b.figures.map((f, i) => (
                <span key={figureLabels[i]} className="pf-org-fig">
                  <small>{figureLabels[i]}</small>
                  <b dir="ltr">{f}</b>
                </span>
              ))}
            </span>
          </Radio>
        ))}
      </span>
      <Radio
        aria-label={allLabel}
        className={({ isSelected }) => cn("ld-ex-opt pf-org-roll", isSelected && "on") ?? ""}
        value={ALL}
      >
        <span aria-hidden="true" className="pf-org-roll-bars">
          <i />
          <i />
          <i />
        </span>
        <b className="pf-org-roll-name">{chosen ? chosen.name : allLabel}</b>
        <span aria-live="polite" className="pf-org-figs">
          {shown.map((f, i) => (
            <span key={figureLabels[i]} className="pf-org-fig">
              <small>{figureLabels[i]}</small>
              <b dir="ltr">{f}</b>
            </span>
          ))}
        </span>
      </Radio>
    </RadioGroup>
  );
}
