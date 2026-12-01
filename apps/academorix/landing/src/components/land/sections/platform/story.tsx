/**
 * `platformStory` — "03 · People and safety" as the page's one inverse band (ACA-2306): the page's
 * inverse stage (Night on a light page, Paper on a dark one, kit/inverse-stage), the band's head,
 * then three parts side by side: the chapters (at the gate, in the medical room, in the log) as
 * upright tabs, a phone showing the chosen chapter's screen of the app, and the area's other
 * capabilities as a list of checks, each a link. No child's name and no diagnosis on any screen.
 * Server component; the chapter tabs are the client island (`./story-client`). Each screen answers
 * a press (ui.md "Frames"): its button shows the example note, its tab bar switches
 * (`./phone-screen-client`).
 *
 * Motion (5g.11): the pickup steps (Code, Photo, Released) rise once on view, 400 ms apart; a
 * chapter change crossfades the screen. Manual only, nothing advances on its own. Reduced motion:
 * still, an instant swap.
 */
import { Check } from "@gravity-ui/icons";

import type { PlatformStorySection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { InverseStage } from "#components/land/kit/inverse-stage";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { SplitHead } from "./overview";
import { PhoneScreen } from "./phone-screen";
import { PhoneButton, PhoneTabs } from "./phone-screen-client";
import { RunOnView } from "./run-client";
import { StoryTabs } from "./story-client";

export function PlatformStory({ section }: SectionProps<PlatformStorySection>) {
  const id = section.anchor ?? section._key;
  const chapters = section.chapters.slice(0, 4);
  return (
    <Section
      bare
      className="pf-story-sec"
      head={false}
      id={id}
      kind="pf-sec"
      labelledBy={`${id}-heading`}
      nightFrame={InverseStage}
      tone="night"
    >
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <div className="pf-story">
        <RunOnView className="pf-story-run">
          <StoryTabs
            chapters={chapters.map((c, i) => ({
              key: c._key ?? `chapter-${i + 1}`,
              title: c.title,
              body: c.body,
            }))}
            label={section.chaptersLabel}
            phoneLabel={section.phoneLabel ?? section.chaptersLabel}
            screens={chapters.map((c, i) => (
              <PhoneScreen
                key={c._key ?? i}
                button={c.screen.button ? <PhoneButton text={c.screen.button} /> : null}
                screen={c.screen}
                tabs={c.screen.tabs?.length ? <PhoneTabs tabs={c.screen.tabs} /> : null}
              />
            ))}
          />
        </RunOnView>
        <ul aria-label={section.checksLabel} className="pf-story-checks">
          {section.checks.map((c) => (
            <li key={c._key ?? c.title}>
              <SmartLink className="pf-check" href={c.href} icon={false}>
                <Check aria-hidden="true" />
                <b>{c.title}</b>
                <span>{c.body}</span>
              </SmartLink>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
