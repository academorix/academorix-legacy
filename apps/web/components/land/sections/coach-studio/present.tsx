import { ChevronLeft, ChevronRight, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties } from "react";

import type { StudioPresentSection } from "@/lib/marketing/content";

import { Cap, Eyebrow } from "../../kit/base";
import { Lift, TabletFrame } from "../../kit/frames";
import { LiveShot, liveShotKey } from "../../kit/live-shot";
import type { SectionProps } from "../types";

const TONE = { default: "", muted: "alt", night: "dark ld-band" } as const;

/**
 * `studioPresent` — "Live on the touchline" (board LandCoachStudioLayersP3): the head on one line,
 * then the tablet in Present mode, larger than its panel and cut by the panel's bottom edge, with the
 * step control lifted in front of it at full size (PAGE-TYPES section 7: a part of the screen, one
 * element lifted), and the caption under the panel. The control is a picture of the product: its
 * buttons never take a press.
 *
 * Motion: one live moment (5 s loop, in view only): the play button is pressed, then the drill's
 * runs on the board are drawn (`styles/land/coach-studio.css`).
 */
export function StudioPresent({ section }: SectionProps<StudioPresentSection>) {
  const id = section.anchor ?? section._key;
  const { lift, shot } = section;
  // The board's own markup when it has been built live, else the captured picture.
  const live = liveShotKey(shot.src);
  const screen = live ? (
    <LiveShot alt={shot.alt} name={live} theme={shot.theme} />
  ) : (
    <Image
      alt={shot.alt}
      height={shot.height}
      sizes="(max-width: 899px) 200vw, 960px"
      src={shot.src}
      width={shot.width}
    />
  );
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight", TONE[section.tone ?? "default"])}
      id={id}
    >
      <div className="ld-wrap flex flex-col gap-10 max-[899px]:gap-6">
        <div className="csl-states-head">
          <div className="flex max-w-[640px] flex-col gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <h2 className="ld-h2 m-0" id={`${id}-heading`}>
              {section.title}
            </h2>
          </div>
          {section.lede ? (
            <p
              className={cn(
                "ld-lead m-0 max-w-[500px] text-muted",
                section.ledeShort && "max-[899px]:hidden",
              )}
            >
              {section.lede}
            </p>
          ) : null}
          {section.ledeShort ? (
            <p className="ld-lead m-0 text-muted min-[900px]:hidden">{section.ledeShort}</p>
          ) : null}
        </div>
        <figure className="m-0 flex flex-col gap-4">
          <div
            className="csl-liveb lk-crop"
            data-motion="live"
            style={{ "--live-dur": "5000ms" } as CSSProperties}
          >
            <div className="csl-tab">
              <TabletFrame theme={shot.theme}>{screen}</TabletFrame>
            </div>
            <Lift className="csl-lift">
              <span aria-hidden="true" className="csl-pbtn">
                <ChevronLeft className="rtl:-scale-x-100" />
              </span>
              <span
                aria-hidden="true"
                className="csl-pbtn csl-play"
                data-live-fx="press"
                style={{ "--at": "0.5s" } as CSSProperties}
              >
                <Play />
              </span>
              <span aria-hidden="true" className="csl-pbtn">
                <ChevronRight className="rtl:-scale-x-100" />
              </span>
              <span className="csl-pstep">
                <b>{lift.title}</b>
                <small className={lift.bodyShort ? "max-[899px]:hidden" : undefined}>
                  {lift.body}
                </small>
                {lift.bodyShort ? (
                  <small className="min-[900px]:hidden">{lift.bodyShort}</small>
                ) : null}
              </span>
            </Lift>
          </div>
          {shot.caption ? <Cap>{shot.caption}</Cap> : null}
        </figure>
      </div>
    </section>
  );
}
