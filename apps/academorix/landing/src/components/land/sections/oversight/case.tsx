/**
 * The sample story (`ovsCase`, LandOversightP3; the "For academies" topic): the label and title
 * beside a sentence, then one card: the academy's requirements and its score, two windows on the
 * pale panel (marked "Sample"), beside the story and its dated timeline.
 */
import type { OvsCaseSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { OvsLabelLine, OvsPanel, OvsSec, StatusChip, anchorOf } from "./parts";

export function OvsCase({ section, site }: SectionProps<OvsCaseSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  const caseId = `${id}-case`;
  return (
    <OvsSec id={id} labelledBy={headingId}>
      <div className="ov-ovh ov-ovh-32">
        <div className="ov-head">
          <OvsLabelLine label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
        </div>
        {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
      </div>
      <article aria-labelledby={caseId} className="ov-case">
        <div className="ov-case-pic">
          <OvsPanel
            className={section.phoneShot ? "ov-fill ov-wide-only" : "ov-fill"}
            shot={section.shot}
            site={site}
            sizes="(max-width: 767px) 1px, 660px"
          />
          {section.phoneShot ? (
            <OvsPanel
              className="ov-fill ov-phone-only"
              shot={section.phoneShot}
              site={site}
              sizes="(max-width: 767px) 92vw, 1px"
            />
          ) : null}
          <span className="ov-case-chip">
            <StatusChip site={site} status="sample" />
          </span>
        </div>
        <div className="ov-case-b">
          <span className="ov-case-meta">
            <StatusChip site={site} status="sample" />
            <span className="ld-small text-muted">{section.meta}</span>
          </span>
          <h3 id={caseId}>{section.caseTitle}</h3>
          <p>{section.body}</p>
          <ol className="ov-tl">
            {section.timeline.map((t) => (
              <li key={t.when}>
                <b>{t.when}</b>
                <span>{t.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </article>
    </OvsSec>
  );
}
