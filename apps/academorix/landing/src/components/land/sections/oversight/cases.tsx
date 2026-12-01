/**
 * "Findings become cases with an owner" (`ovsCases`, LandOversightP2, the "Cases" topic): the
 * eyebrow, title and sentence on the start side, and the short list of checks beside them (the
 * board's compare row, `lr-cmp`).
 */
import { Check } from "@gravity-ui/icons";

import { Eyebrow } from "#components/land/kit/base";
import type { OvsCasesSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { OvsSec, anchorOf } from "./parts";

export function OvsCases({ section }: SectionProps<OvsCasesSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  return (
    <OvsSec id={id} labelledBy={headingId} wrapClassName="ov-cmp ov-centre">
      <div className="ov-head">
        <Eyebrow>{section.eyebrow}</Eyebrow>
        <h2 className="ld-h2" id={headingId}>
          {section.title}
        </h2>
        <p className="ov-lead">{section.lede}</p>
      </div>
      <ul className="ov-cmp-list">
        {section.items.map((item) => (
          <li key={item}>
            <Check aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </OvsSec>
  );
}
