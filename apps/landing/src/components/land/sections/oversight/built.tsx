/**
 * "Built for how authorities work" (`ovsBuilt`, LandOversightP2): what is in the beta as three
 * checklists, then more of the beta as chips, and the sign-in and map providers by name.
 */
import { Check } from "@gravity-ui/icons";

import type { OvsBuiltSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { OvsIcon, OvsLabelLine, OvsSec, anchorOf } from "./parts";

export function OvsBuilt({ section }: SectionProps<OvsBuiltSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  return (
    <OvsSec id={id} labelledBy={headingId}>
      <div className="ov-built">
        <div className="ov-head">
          <OvsLabelLine label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.note ? <p className="ld-small text-muted m-0">{section.note}</p> : null}
        </div>
        <div>
          <div className="ov-cols">
            {section.columns.map((col) => (
              <div key={col.title} className="ov-col">
                <h3>
                  <OvsIcon name={col.icon} />
                  {col.title}
                </h3>
                <ul className="ov-ck">
                  {col.items.map((item) => (
                    <li key={item}>
                      <Check aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="ov-also">
            <span className="ov-also-l">{section.also.label}</span>
            <ul aria-label={section.also.label} className="ov-also-list">
              {section.also.items.map((item) => (
                <li key={item} className="ld-chip">
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="ov-also ov-also-providers">
            <span className="ov-also-l">{section.providers.label}</span>
            <ul aria-label={section.providers.label} className="ov-also-list">
              {section.providers.items.map((item) => (
                <li key={item} className="ov-name">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </OvsSec>
  );
}
