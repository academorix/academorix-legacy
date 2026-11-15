import { cn } from "@heroui/styles";

import type { HomeDaySection, HomeTimeChip } from "@/lib/marketing/content";

import { Cap, Eyebrow, Title } from "../../kit/base";
import { BrowserFrame, Lift, PhoneCrop } from "../../kit/frames";
import type { SectionProps } from "../types";
import { DayThread } from "./day-thread";
import { ShotScreen } from "./shot-parts";

/** The time a frame of the scene stands for: "17:02 Register", on the brand's slanted bar. */
function TimeChip({ chip, className }: { chip: HomeTimeChip; className: string }) {
  return (
    <span aria-hidden="true" className={cn("hd-time", className)}>
      <i />
      <b dir="ltr">{chip.time}</b>
      <span>{chip.label}</span>
    </span>
  );
}

/**
 * `homeDay` — a day at the academy (direction A of the home hero, LandHomeHeroA, made a section,
 * with the day thread of LandHome): the head, the busiest hour as one scene (the console's
 * register at 17:02, the kiosk at 16:58, the family's pickup at 18:05 with the code lifted out in
 * front of the zoomed phone), then the whole day as one thread of stops.
 */
export function HomeDay({ section }: SectionProps<HomeDaySection>) {
  const id = section.anchor ?? section._key;
  const { scene } = section;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight", section.tone === "muted" && "alt")}
      id={id}
    >
      <div className="ld-wrap">
        <div className="hd-head">
          <div className="flex flex-col items-start gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
              {section.title ?? ""}
            </Title>
          </div>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <figure className="hd-figure">
          <div aria-label={scene.alt} className="hd-scene" role="img">
            <div className="hd-con">
              <TimeChip chip={scene.console.chip} className="hd-time-con" />
              <BrowserFrame flush="r" theme={scene.console.shot.theme} url={scene.console.shot.url}>
                <ShotScreen shot={scene.console.shot} sizes="720px" />
              </BrowserFrame>
            </div>
            <div className="hd-kiosk">
              <TimeChip chip={scene.kiosk.chip} className="hd-time-kiosk" />
              <BrowserFrame theme={scene.kiosk.shot.theme} tray url={scene.kiosk.shot.url}>
                <ShotScreen shot={scene.kiosk.shot} sizes="280px" />
              </BrowserFrame>
            </div>
            <div className="hd-phone">
              <TimeChip chip={scene.phone.chip} className="hd-time-phone" />
              <PhoneCrop show={0.72} theme={scene.phone.shot.theme} width={320}>
                <ShotScreen shot={scene.phone.shot} sizes="320px" />
              </PhoneCrop>
            </div>
            {scene.phone.lift ? (
              <Lift className="hd-lift">
                <ShotScreen shot={scene.phone.lift} sizes="332px" />
              </Lift>
            ) : null}
          </div>
          {scene.caption ? <Cap>{scene.caption}</Cap> : null}
        </figure>
        <DayThread labels={section.labels} open={section.open} stops={section.stops} />
      </div>
    </section>
  );
}
