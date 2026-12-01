/**
 * `verifyLifecycle` — "A mark is never permanent" (design section 4): checked, shown, checked
 * again, off, back on, as five nodes on one track (an ordered list; logical properties, so the
 * track runs from the reading start; the shield inside never mirrors). Phones stack it, the node in
 * the start column. "Off" draws an empty shield outline (`VerifyMarkOutline`) and says so in words: never red, never an
 * alarm, and never a greyed-out mark (ui.md "Mark lifecycle").
 *
 * Motion: one lime slash runs the track once when it comes into view (`LifeTrack`, the client
 * island on `useDemoInView`). It is decoration only: the steps are complete without it, it is
 * hidden on phones and never drawn under reduced motion.
 */
import { ArrowsRotateRight } from "@gravity-ui/icons";

import type { VerifyLifecycleSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { LifeTrack } from "./life-track";
import { VerifyMark, VerifyMarkOutline } from "./mark";

export function VerifyLifecycle({ section }: SectionProps<VerifyLifecycleSection>) {
  return (
    <Section className="vf-sec" section={section}>
      <LifeTrack>
        <ol className="vf-life">
          {section.steps.map((s, i) => (
            <li key={`${s.kind}-${i}`}>
              <span aria-hidden="true" className={`vf-node is-${s.kind}`}>
                {s.kind === "on" ? <VerifyMark kind="academy" size={26} /> : <VerifyMarkOutline />}
              </span>
              <h3 className="vf-lt">{s.title}</h3>
              <p className="vf-ld">{s.body}</p>
              <span className="vf-when">{s.chip}</span>
            </li>
          ))}
        </ol>
      </LifeTrack>
      {section.loop ? (
        <p className="vf-loop">
          <ArrowsRotateRight aria-hidden="true" />
          {section.loop}
        </p>
      ) : null}
    </Section>
  );
}
