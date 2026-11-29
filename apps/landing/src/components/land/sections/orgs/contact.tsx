/**
 * "Talk to us" (`entContact`, anchor `talk-to-us`; LandEnterprise v2 P2–P3 / PhoneP4): who reads the
 * message, the three next steps, the Enterprise plan in short (its values filled from the price book
 * by the content document) and the form (`contact-form.tsx`, the client island).
 */
import type { EntContactSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { EnterpriseForm } from "./contact-form";
import { EntLabel, EntSec } from "./parts";

export function EntContact({ section, site }: SectionProps<EntContactSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <EntSec id={id} labelledBy={headingId} noTop>
      <div className="en-talk">
        <div className="en-head en-talk-words">
          <EntLabel label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.lede ? <p className="en-lead">{section.lede}</p> : null}
          <ol className="ld-next">
            {section.steps.map((s) => (
              <li key={s}>
                <span>{s}</span>
              </li>
            ))}
          </ol>
          <div className="en-plan en-cardbox">
            <dl aria-label={section.plan.label}>
              {section.plan.rows.map((r) => (
                <div key={r.term} className="contents">
                  <dt>{r.term}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <EnterpriseForm
          common={site.settings.forms.common}
          copy={section.form}
          labelledBy={headingId}
        />
      </div>
    </EntSec>
  );
}
