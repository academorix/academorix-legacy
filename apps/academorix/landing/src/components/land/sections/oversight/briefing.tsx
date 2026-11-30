/**
 * "Request a briefing" (`ovsBriefing`, anchor `request-a-briefing`; LandOversightP3 / PhoneP4): who
 * reads the request, the three next steps and the form (`briefing-form.tsx`, the client island).
 */
import type { OvsBriefingSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { BriefingForm } from "./briefing-form";
import { OvsLabelLine, anchorOf } from "./parts";

export function OvsBriefing({ section, site }: SectionProps<OvsBriefingSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  return (
    <section aria-labelledby={headingId} className="lk-cta ov-slab" data-ld-lime-slab="" id={id}>
      <div className="ov-in ld-wrap">
        <div className="ov-talk">
          <div className="ov-head ov-talk-words">
            <OvsLabelLine label={section.label} />
            <h2 className="ld-h2" id={headingId}>
              {section.title}
            </h2>
            {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
            <ol className="ld-next">
              {section.steps.map((s) => (
                <li key={s}>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </div>
          <BriefingForm
            common={site.settings.forms.common}
            copy={section.form}
            labelledBy={headingId}
          />
        </div>
      </div>
    </section>
  );
}
