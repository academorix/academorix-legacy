import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { HomeDaySection, HomeTimeChip } from "@/lib/marketing/content";

import { Cap, Eyebrow, Section, Title } from "../../kit/base";
import { BrowserFrame, Lift, PhoneCrop } from "../../kit/frames";
import { MotionRuntime, WipeBars, motion } from "../../kit/motion";
import type { SectionProps } from "../types";
import { DayScene, type DaySceneStep, DayStep } from "./day-scene";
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
 * with the day thread of LandHome): the head, the busiest hour as one step scene (the console's
 * register at 17:02, the kiosk at 16:58, the family's pickup at 18:05 with the code lifted out in
 * front of the zoomed phone; the rail's step brings its frame forward, ui.md 5g.11 "Step scenes").
 * The screens follow the visitor's language (`locale`, kit/live-shot.tsx). The day thread is its
 * own section (`homeThread`) after it.
 */
export function HomeDay({ section, site }: SectionProps<HomeDaySection>) {
  const id = section.anchor ?? section._key;
  const { scene } = section;
  // The rail's steps, in the order of the hour: 16:58 Kiosk, 17:02 Register, 18:05 Pickup.
  const steps: DaySceneStep[] = [
    { key: "kiosk" as const, ...scene.kiosk.chip },
    { key: "console" as const, ...scene.console.chip },
    { key: "phone" as const, ...scene.phone.chip },
  ].sort((a, b) => a.time.localeCompare(b.time));
  return (
    <Section
      bare
      before={<MotionRuntime />}
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      tight
      tone={section.tone === "muted" ? "muted" : "default"}
    >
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
        <DayScene label={scene.railLabel} steps={steps}>
          <div
            aria-label={scene.alt}
            className="hd-scene"
            role="group"
            style={
              {
                "--wipe-bg":
                  section.tone === "muted" ? "var(--surface-secondary)" : "var(--background)",
              } as CSSProperties
            }
            {...motion("wipe")}
          >
            {/* Each frame is the panel of its step: the selected one comes forward, the others dim. */}
            <DayStep className="hd-con" id="console">
              <TimeChip chip={scene.console.chip} className="hd-time-con" />
              <BrowserFrame flush="r" theme={scene.console.shot.theme} url={scene.console.shot.url}>
                <ShotScreen
                  preferLive
                  locale={site.locale}
                  shot={scene.console.shot}
                  sizes="720px"
                />
              </BrowserFrame>
            </DayStep>
            <DayStep className="hd-kiosk" id="kiosk">
              <TimeChip chip={scene.kiosk.chip} className="hd-time-kiosk" />
              {/* One border: the kiosk is a card of its own, so no tray ring around its window (owner, 16 Nov: double border). */}
              <BrowserFrame theme={scene.kiosk.shot.theme} url={scene.kiosk.shot.url}>
                <ShotScreen preferLive locale={site.locale} shot={scene.kiosk.shot} sizes="280px" />
              </BrowserFrame>
            </DayStep>
            <DayStep className="hd-phone" id="phone">
              <TimeChip chip={scene.phone.chip} className="hd-time-phone" />
              <PhoneCrop show={0.72} theme={scene.phone.shot.theme} width={320}>
                <ShotScreen preferLive locale={site.locale} shot={scene.phone.shot} sizes="320px" />
              </PhoneCrop>
            </DayStep>
            {scene.phone.lift ? (
              // The code lifted out of the phone repeats what the phone panel shows: decoration (no
              // alt), and it comes forward and dims with the phone (styles/land/home.css).
              <Lift className="hd-lift">
                <ShotScreen
                  preferLive
                  locale={site.locale}

                  shot={{ ...scene.phone.lift, alt: "" }}
                  sizes="332px"
                />
              </Lift>
            ) : null}
            <WipeBars />
          </div>
        </DayScene>
        {scene.caption ? <Cap>{scene.caption}</Cap> : null}
      </figure>
    </Section>
  );
}
