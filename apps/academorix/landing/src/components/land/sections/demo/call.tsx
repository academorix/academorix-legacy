/**
 * `demoCall` (ACA-2344 design, §2 "On the call"): how the 30 minutes of a demo are spent. The title
 * and lede on the reading-start side; on the other a bar split by minutes and one column per part,
 * each under a rule in its part's colour. The bar is a picture with one accessible name that says
 * every part in words ("5 minutes: Your academy, 15 minutes: …"); the columns say it again as text,
 * so colour is never the only signal. The parts are an ordered list but never numbered: the minutes
 * are the information.
 *
 * Motion: the bar's parts grow once from the reading-start edge when it first comes into view
 * (`./call-bar.tsx`, the shared in-view rule); the server render and a thumbnail draw the full bar.
 */
import { intlTag } from "@/src/functions/i18n/locale.function";
import type { DemoCallSection } from "@/src/constants/marketing/content/schema/land/demo.constant";
import { fill } from "@/src/constants/marketing/copy.constant";

import { Eyebrow, Section, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { DemoCallBar } from "./call-bar";

export function DemoCall({ section, site }: SectionProps<DemoCallSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const parts = section.parts.filter((p) => p.minutes > 0);
  const total = parts.reduce((n, p) => n + p.minutes, 0);
  const label = new Intl.ListFormat(intlTag(site.locale), {
    style: "long",
    type: "conjunction",
  }).format(parts.map((p) => fill(section.barPart, { minutes: p.minutes, total, title: p.title })));

  return (
    <Section ownHead head={false} section={section}>
      <div className="dm-call">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={headingId} mark={section.titleMark}>
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <DemoCallBar label={label} shares={parts.map((p) => p.minutes / (total || 1))} />
          <ol className="dm-call-parts">
            {parts.map((p) => (
              <li key={p.title}>
                <span className="dm-call-min" dir="auto">
                  {fill(section.unit, { minutes: p.minutes, total })}
                </span>
                <h3 className="ld-h4">{p.title}</h3>
                <p className="ld-small text-muted">{p.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}
