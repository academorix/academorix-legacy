/**
 * `platformPicture` — the overview's one picture band (ACA-2306; PAGE-TYPES 18 panel): the label and
 * the title on the reading-start side, the lede with its sample-data caption on the far side, then
 * one live console screen (the owner's home at 17:00) standing on the panel's floor, with two parts
 * lifted out in front of it. The screens are live shots (`ShotScreen`), so they follow the page's
 * theme. Server component.
 *
 * Motion (5g.11): the frame wipes in once behind the speed bars; the lifts come in with the frames'
 * entrance (the enter runtime). Nothing loops; reduced motion shows it still. Fixed aspect ratios, so
 * nothing shifts.
 */
import { cn } from "@heroui/styles";

import type { PlatformPictureSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { BrowserFrame, Lift } from "#components/land/kit/frames";
import { WipeBars, motion } from "#components/land/kit/motion";
import { ShotScreen } from "../home/shot-parts";
import type { SectionProps } from "../types";
import { Label } from "./overview";

export function PlatformPicture({ section }: SectionProps<PlatformPictureSection>) {
  const id = section.anchor ?? section._key;
  const shot = section.shot;
  return (
    <Section
      bare
      className="pf-pic"
      head={false}
      id={id}
      kind="pf-sec"
      labelledBy={`${id}-heading`}
      stage="picture"
    >
      <header className="pf-pic-head">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
          <h2 className="ld-h2" id={`${id}-heading`}>
            {section.title}
          </h2>
        </div>
        {section.lede || section.note ? (
          <p className="pf-lead">
            {section.lede}
            {section.note ? <span className="pf-cap pf-pic-note"> {section.note}</span> : null}
          </p>
        ) : null}
      </header>
      <div className="pf-pic-stage">
        <div className="pf-pic-fr" {...motion("wipe")}>
          <BrowserFrame flush="b" theme={shot.theme} url={shot.url}>
            <ShotScreen shot={shot} sizes="(max-width: 767px) 100vw, 1200px" />
          </BrowserFrame>
          <WipeBars />
        </div>
        {(section.lifts ?? []).map((l) => (
          <Lift key={l._key ?? l.place} className={cn("pf-pic-lift", `is-${l.place}`)}>
            <ShotScreen shot={l.shot} sizes="360px" />
          </Lift>
        ))}
      </div>
    </Section>
  );
}
