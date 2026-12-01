/**
 * `aboutProblem` — the About story's prologue (ACA-2336): the patchwork an academy runs on, as
 * fragments from a group chat, a spreadsheet, a payment link and a paper form, beside the same day
 * in one place. The speed bars between them point the way (mirrored in right-to-left; turned down
 * on a phone). The page's one orchestrated moment: once in view the fragments settle from a
 * steeper tilt, then the rows of the card rise (`AboutPlay`, transform and opacity only, once).
 *
 * Server component; every word is content and the rows are sample data (no child is named).
 */
import type { AboutProblemSection } from "@/src/constants/marketing/content";

import { Bars, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { AboutPlay } from "./about-play";
import { AboutRowView } from "./about-parts";

export function AboutProblem({ section }: SectionProps<AboutProblemSection>) {
  const id = section.anchor ?? section._key;
  const { before, after } = section;
  return (
    <Section headSize="h1" section={section} tone={section.tone ?? "muted"}>
      <AboutPlay className="co-ab-problem">
        <div aria-labelledby={`${id}-before`} className="co-ab-board" role="group">
          <p className="co-ab-label" id={`${id}-before`}>
            {before.label}
          </p>
          <ul className="co-ab-frags">
            {before.fragments.map((f, i) => (
              <li key={f.source + f.line} className="co-ab-frag" style={{ ["--i" as string]: i }}>
                <span className="co-ab-src">{f.source}</span>
                <span className="co-ab-line">
                  {f.line}
                  {f.warning ? <span className="co-ab-warn">{f.warning}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <span aria-hidden="true" className="co-ab-arrow">
          <Bars />
        </span>
        <div aria-labelledby={`${id}-after`} className="co-ab-one" role="group">
          <p className="co-ab-label" id={`${id}-after`}>
            {after.label}
          </p>
          <p className="co-ab-one-t">
            <span aria-hidden="true" className="co-ab-logo">
              <i />
              <i />
              <i />
            </span>
            {after.title}
          </p>
          <ul className="co-ab-rows">
            {after.rows.map((r, i) => (
              <AboutRowView key={r.title} index={i} row={r} />
            ))}
          </ul>
          <p className="ld-fine">{section.caption}</p>
        </div>
      </AboutPlay>
    </Section>
  );
}
