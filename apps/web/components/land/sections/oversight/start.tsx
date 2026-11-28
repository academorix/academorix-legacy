/**
 * "From a briefing to a pilot" (`ovsStart`, LandOversightP3): four steps with their status, then
 * "Asked in briefings": pricing in short beside the questions (native disclosures in the kit
 * `Faq`'s classes, with the first one open as the board draws it; the kit's `Faq` has no open item).
 */
import { ChevronDown } from "@gravity-ui/icons";

import type { OvsStartSection } from "@/lib/marketing/content";

import { LIST_GROUP } from "../../kit/surface";
import type { SectionProps } from "../types";
import { OvsLabelLine, OvsSec, StatusChip, anchorOf } from "./parts";

export function OvsStart({ section, site }: SectionProps<OvsStartSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  const askedId = `${id}-asked`;
  return (
    <OvsSec id={id} labelledBy={headingId} wrapClassName="ov-stack-64">
      <div className="ov-head ov-head-760 ov-head-centre">
        <OvsLabelLine label={section.label} />
        <h2 className="ld-h2" id={headingId}>
          {section.title}
        </h2>
      </div>
      <ol className="ov-steps">
        {section.steps.map((s) => (
          <li key={s.number} className={s.status === "beta" ? "ov-st on" : "ov-st"}>
            <span className="ov-st-top">
              <b aria-hidden="true" className="ov-st-n">
                {s.number}
              </b>
              <StatusChip site={site} status={s.status} />
            </span>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>
      <div className="ov-asked">
        <div className="ov-asked-l">
          <h3 className="ld-h3 m-0" id={askedId}>
            {section.askedTitle}
          </h3>
          <div className="ov-plan">
            <span className="ov-plan-h">
              <b className="ld-small">{section.plan.title}</b>
              {section.plan.status ? <StatusChip site={site} status={section.plan.status} /> : null}
            </span>
            <dl aria-label={section.plan.title}>
              {section.plan.rows.map((r) => (
                <div key={r.term} className="contents">
                  <dt>{r.term}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <div className={`ld-faq ov-faq ${LIST_GROUP}`}>
          {section.faq.map((item, i) => (
            <details key={item.q} name={`${id}-faq`} open={i === 0}>
              <summary className="ld-faq-q">
                <span>{item.q}</span>
                <ChevronDown aria-hidden="true" />
              </summary>
              <p className="ld-faq-a">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </OvsSec>
  );
}
