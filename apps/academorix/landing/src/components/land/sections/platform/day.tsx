/**
 * `platformDay` — "01 · Run the academy" as a day at the academy (ACA-2306, "The one showcase" in
 * apps/academorix/help/src/internal/standards/ui.md 5g.2): the band's label, its pain as the title and the lede, then one tab per
 * moment of a sample day (a time and a caption). Each panel is the capability's title, its line, a
 * link to its page and the small product moment its old hero tile drew, now at a readable size.
 * Under the panels, the area's other capabilities as arrow links. Server component; the tabs and
 * their timing are the client island (`./day-client`).
 *
 * The moment answers a press (ui.md "Frames", ACA-2302; local state only, back as drawn after 20 s
 * untouched): it is drawn `live` inside a `MomentRegion` (./moment-live-client), so a row opens its
 * detail, the stages of a flow are a segment that switches, a switch flips and the site's button
 * answers with the example note. The panel is not a link, so nothing pressable sits inside one.
 *
 * Motion (5g.11): the only auto-advancing showcase on the page, 6 s a tab, paused on hover, focus,
 * a hidden tab and off screen; reduced motion shows the first tab with manual tabs.
 */
import type { PlatformDaySection } from "@/src/constants/marketing/content";

import { More, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { DayTabs } from "./day-client";
import { MomentRegion } from "./moment-live-client";
import { SplitHead } from "./overview";
import { Moment } from "./parts";

export function PlatformDay({ section, site }: SectionProps<PlatformDaySection>) {
  const id = section.anchor ?? section._key;
  const steps = section.steps.slice(0, 6);
  const also = section.also ?? [];
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <DayTabs
        also={
          also.length ? (
            <p className="pf-day-also">
              {section.alsoLabel ? <b>{section.alsoLabel}</b> : null}
              {also.map((l) => (
                <More key={l._key ?? l.href + l.label} href={l.href}>
                  {l.label}
                </More>
              ))}
            </p>
          ) : null
        }
        label={section.tabsLabel}
        panels={steps.map((s) => (
          <div key={s._key ?? s.time} className="pf-day-dp">
            <div className="pf-day-txt">
              <h3 className="pf-t pf-day-h">{s.title}</h3>
              <p className="pf-p">{s.body}</p>
              <More href={s.href}>{s.link}</More>
            </div>
            <MomentRegion className="pf-mini">
              <Moment live locale={site.locale} moment={s.moment} />
            </MomentRegion>
          </div>
        ))}
        tabs={steps.map((s, i) => ({
          key: s._key ?? `step-${i + 1}`,
          time: s.time,
          label: s.label,
        }))}
      />
    </Section>
  );
}
