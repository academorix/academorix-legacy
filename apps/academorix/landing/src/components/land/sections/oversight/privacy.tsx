/**
 * Privacy by levels (`ovsPrivacy`, LandOversightP2): the worry, the promise and its four rules on
 * the start side; on the end side a named-record request with its two approvals and the four
 * levels, two windows on the pale panel, cut by its edges. Under it what an authority never sees, at
 * any level, and how safeguarding reaches it.
 */
import { Xmark } from "@gravity-ui/icons";

import { Checks } from "#components/land/kit/base";
import type { OvsPrivacySection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { OvsLabelLine, OvsSec, OvsPanel, OvsStatementBox, anchorOf } from "./parts";

export function OvsPrivacy({ section, site }: SectionProps<OvsPrivacySection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  const neverId = `${id}-never`;
  return (
    <OvsSec id={id} labelledBy={headingId} wrapClassName="ov-stack-48">
      <div className="ov-split">
        <div className="ov-split-words">
          <OvsLabelLine label={section.label} />
          <OvsStatementBox item={section.worry} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
          <Checks items={section.checks} />
        </div>
        <div className="ov-split-pic">
          <OvsPanel
            className={section.phoneShot ? "ov-fill ov-wide-only" : "ov-fill"}
            shot={section.shot}
            site={site}
            sizes="(max-width: 767px) 1px, 700px"
          />
          {section.phoneShot ? (
            <OvsPanel
              className="ov-fill ov-phone-only"
              shot={section.phoneShot}
              site={site}
              sizes="(max-width: 767px) 100vw, 1px"
            />
          ) : null}
        </div>
      </div>
      <div className="ov-never-block">
        <div className="ov-never-h">
          <h3 className="ld-h3" id={neverId}>
            {section.never.title}
          </h3>
          <span className="ld-small text-muted">{section.never.note}</span>
        </div>
        <ul aria-labelledby={neverId} className="ov-never">
          {section.never.items.map((item) => (
            <li key={item}>
              <Xmark aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        {section.never.footnote ? (
          <p className="ld-small text-muted ov-never-foot">{section.never.footnote}</p>
        ) : null}
      </div>
    </OvsSec>
  );
}
