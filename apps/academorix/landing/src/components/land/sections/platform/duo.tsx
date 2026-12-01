/**
 * `platformDuo` — "05 · Families and growth" (ACA-2306, "Duo with a runner" in apps/academorix/help/src/internal/standards/ui.md
 * 5g.2): the band's head, then the family's app on a phone beside the academy's own site, and under
 * the site the enquiry's outcome in words (a new lead in Enrolment, the count going up by one). Then
 * the area's other capabilities as a row of linked cards. Sample data, no person's name on the
 * phone; the site's address is the invented sample academy's. Server component; the run-once island
 * (`./run-client`) only adds `data-run`.
 *
 * The phone answers a press (ui.md "Frames"; `kit/example-picture`): its tabs switch, its button shows
 * the example note; a change goes back after 20 s untouched. The site beside it is a captured screen
 * and stays as it is; the cards under it are links.
 *
 * Motion (5g.11): ONCE on view, a mark-colour dot runs from the site's trial form across the gap to
 * the phone side (mirrored right to left by logical insets), then the count rolls. Nothing loops.
 * Reduced motion and phone width: no dot, the outcome line is already there in words.
 */
import type { PlatformDuoSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { ExamplePicture } from "#components/land/kit/example-picture";
import { BrowserFrame, PhoneFrame } from "#components/land/kit/frames";
import { Roll } from "#components/land/kit/motion";
import { ShotScreen } from "../home/shot-parts";
import type { SectionProps } from "../types";
import { SplitHead } from "./overview";
import { CardRow, Pill } from "./parts";
import { PhoneScreen } from "./phone-screen";
import { PhoneButton, PhoneTabs } from "./phone-screen-client";
import { RunOnView } from "./run-client";

export function PlatformDuo({ section }: SectionProps<PlatformDuoSection>) {
  const id = section.anchor ?? section._key;
  const site = section.site;
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <RunOnView className="pf-duo">
        <ExamplePicture className="pf-duo-phone" label={section.phoneLabel}>
          <PhoneFrame>
            <span className="pf-duo-screen">
              <PhoneScreen
                button={section.phone.button ? <PhoneButton text={section.phone.button} /> : null}
                screen={section.phone}
                tabs={section.phone.tabs?.length ? <PhoneTabs tabs={section.phone.tabs} /> : null}
              />
            </span>
          </PhoneFrame>
        </ExamplePicture>
        <span aria-hidden="true" className="pf-duo-run">
          <i />
        </span>
        <div className="pf-duo-site">
          <BrowserFrame bar="address" theme={site.theme} url={site.url}>
            <ShotScreen shot={site} sizes="(max-width: 899px) 100vw, 760px" />
          </BrowserFrame>
          <p className="pf-duo-lead">
            <Pill pill={{ text: section.lead.chip, tone: "new" }} />
            <span className="pf-duo-text">{section.lead.text}</span>
            <span className="pf-duo-count">
              <Roll value={section.lead.count} />
            </span>
          </p>
        </div>
      </RunOnView>
      <CardRow cards={section.cards} />
    </Section>
  );
}
