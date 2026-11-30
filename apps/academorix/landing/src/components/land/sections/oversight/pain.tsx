/**
 * "Oversight that runs on what academies already record" (`ovsPain`, LandOversightP1): the note
 * about the sample data under the hero's picture, the title and three "Today" statements.
 */
import type { OvsPainSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { OvsSec, OvsStatementBox, anchorOf } from "./parts";

export function OvsPain({ section }: SectionProps<OvsPainSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  return (
    <OvsSec
      className="ov-sec-pain"
      id={id}
      labelledBy={headingId}
      wrapClassName="ov-stack ov-centre"
    >
      {section.note ? <p className="ld-cap">{section.note}</p> : null}
      <h2 className="ld-h2 ov-pain-h" id={headingId}>
        {section.title}
      </h2>
      <div className="ov-pains">
        {section.items.map((item) => (
          <OvsStatementBox key={item.title} item={item} />
        ))}
      </div>
    </OvsSec>
  );
}
