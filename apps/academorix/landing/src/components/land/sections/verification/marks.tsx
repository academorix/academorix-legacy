/**
 * `verifyMarks` — the four marks, the page's "tiers" (design section 2; board VerifyMap): one card
 * per mark with its shield, who carries it, its one job and the same four facts for each (what is
 * checked, who sees it, when it is checked again, when it goes off), then how the marks fit
 * together (the people's marks under the academy's). There is no ladder of academy levels: four
 * marks for four subjects (owner question 1). The cards stagger in once in view (kit `Stagger`).
 */
import type { VerifyMarksSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { Stagger } from "#components/land/kit/motion";
import type { SectionProps } from "../types";
import { VerifyMark } from "./mark";

export function VerifyMarks({ section }: SectionProps<VerifyMarksSection>) {
  const { labels } = section;
  return (
    <Section className="vf-sec" section={section}>
      <Stagger as="ul" className="vf-marks">
        {section.items.map((m) => (
          <li key={m.kind} className="vf-mcard">
            <span aria-hidden="true" className="vf-art">
              <VerifyMark kind={m.kind} size={64} />
            </span>
            <div>
              <h3 className="ld-h4">{m.name}</h3>
              <p className="ld-fine text-muted">{m.for}</p>
            </div>
            <p className="ld-small">{m.job}</p>
            <dl className="vf-facts">
              <div>
                <dt>{labels.checked}</dt>
                <dd>
                  {m.checked.length > 1 ? (
                    <ul className="vf-ticks">
                      {m.checked.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  ) : (
                    m.checked[0]
                  )}
                </dd>
              </div>
              <div>
                <dt>{labels.seenBy}</dt>
                <dd>{m.seenBy}</dd>
              </div>
              <div>
                <dt>{labels.renewed}</dt>
                <dd>{m.renewed}</dd>
              </div>
              <div>
                <dt>{labels.off}</dt>
                <dd>{m.off}</dd>
              </div>
            </dl>
          </li>
        ))}
      </Stagger>
      {section.fit ? (
        <div className="vf-fit">
          <p className="ld-label text-muted">{section.fit.label}</p>
          <div className="vf-fit-row">
            <ul className="vf-fit-in">
              {section.fit.inputs.map((f) => (
                <li key={f.kind} className="vf-fit-pill">
                  <VerifyMark kind={f.kind} size={22} />
                  <span>
                    <b>{f.name}</b> {f.text}
                  </span>
                </li>
              ))}
            </ul>
            <span aria-hidden="true" className="vf-fit-arrow" />
            <p className="vf-fit-out">
              <VerifyMark kind={section.fit.output.kind} size={40} />
              <span>
                <b>{section.fit.output.name}</b> {section.fit.output.text}
              </span>
            </p>
          </div>
        </div>
      ) : null}
    </Section>
  );
}
